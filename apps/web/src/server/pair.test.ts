import { describe, expect, it } from "vitest"
import type { KVNamespace } from "@cloudflare/workers-types"
import {
    decodeBase64Url,
    decryptAnySyncPayload,
    decryptSyncPayload,
    derivePairWriteToken,
    encryptSyncPayload,
    generateSyncKey,
    isValidPairCode,
    type PairPollResponse,
    type PairSessionResponse,
    type PairStatusResponse,
    type SyncPayloadV1,
    type SyncStateV2,
} from "@vexontv/shared"
import {
    CORS_HEADERS,
    hashTokenSha256,
    MAX_PAIR_CREATE_REQUEST_BYTES,
    MAX_PAIR_PAYLOAD_REQUEST_BYTES,
    PAIR_CODE_RATE_LIMIT_MAX,
    PAIR_RATE_LIMIT_MAX,
    PAIR_WRITE_TOKEN_HEADER,
    timingSafeEqualStr,
    type PairRouteContext,
} from "./http"
import {
    KvPairStore,
    MemoryPairStore,
    resetFallbackPairStore,
    resolvePairStore,
    type StoredPairSession,
} from "./pairStore"
import {
    handleCreatePair,
    OPTIONS as createOptions,
    POST as createPost,
} from "../pages/api/pair/index"
import {
    DELETE as statusDelete,
    handleDeletePair,
    handleGetPairStatus,
    OPTIONS as statusOptions,
} from "../pages/api/pair/[code]"
import {
    handleSubmitPairPayload,
    OPTIONS as payloadOptions,
} from "../pages/api/pair/[code]/payload"
import { handlePollPair, OPTIONS as pollOptions } from "../pages/api/pair/[code]/poll"

const SAMPLE_PAYLOAD: SyncPayloadV1 = {
    version: 1,
    sources: [
        {
            kind: "m3u",
            source: "url",
            url: "https://example.com/playlist.m3u",
            name: "Example",
        },
    ],
}

type ContextOptions = {
    method?: string
    url?: string
    params?: Record<string, string | undefined>
    body?: string
    headers?: Record<string, string>
    omitContentType?: boolean
}

function context(options: ContextOptions = {}): PairRouteContext {
    const {
        method = "GET",
        url = "http://localhost/api/pair",
        params,
        body,
        headers = {},
        omitContentType = false,
    } = options
    const finalHeaders = new Headers(headers)
    if (
        !omitContentType &&
        method !== "GET" &&
        method !== "HEAD" &&
        body !== undefined &&
        !finalHeaders.has("content-type")
    ) {
        finalHeaders.set("content-type", "application/json")
    }
    const request = new Request(url, {
        method,
        headers: finalHeaders,
        body: method === "GET" || method === "HEAD" ? undefined : body,
    })
    return { request, params, locals: {} }
}

function streamingContext(options: {
    url?: string
    params?: Record<string, string | undefined>
    ip?: string
    chunks: string[]
}): PairRouteContext {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of options.chunks) controller.enqueue(encoder.encode(chunk))
            controller.close()
        },
    })
    const headers = new Headers({ "content-type": "application/json" })
    if (options.ip) headers.set("cf-connecting-ip", options.ip)
    const init = {
        method: "POST",
        headers,
        body: stream,
        duplex: "half",
    } as RequestInit & { duplex: "half" }
    const request = new Request(options.url ?? "http://localhost/api/pair", init)
    return { request, params: options.params, locals: {} }
}

class CountingPairStore extends MemoryPairStore {
    puts = 0

    override async putSession(session: StoredPairSession, ttlSeconds: number): Promise<void> {
        this.puts += 1
        await super.putSession(session, ttlSeconds)
    }
}

async function readJson<T>(response: Response): Promise<T> {
    return (await response.json()) as T
}

async function createSession(
    store: MemoryPairStore,
    ip = "203.0.113.10",
    body?: unknown,
): Promise<PairSessionResponse> {
    const response = await handleCreatePair(
        context({
            method: "POST",
            headers: { "cf-connecting-ip": ip },
            ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        }),
        store,
    )
    expect(response.status).toBe(201)
    return readJson<PairSessionResponse>(response)
}

class FakeKv {
    readonly values = new Map<string, string>()
    readonly ttls = new Map<string, number>()

    async get(key: string, type?: string): Promise<unknown> {
        const raw = this.values.get(key)
        if (raw === undefined) return null
        return type === "json" ? JSON.parse(raw) : raw
    }

    async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
        this.values.set(key, value)
        if (options?.expirationTtl !== undefined) this.ttls.set(key, options.expirationTtl)
    }

    async delete(key: string): Promise<void> {
        this.values.delete(key)
        this.ttls.delete(key)
    }
}

describe("MemoryPairStore", () => {
    it("stores, expires and deletes sessions", async () => {
        let now = 1_000_000
        const store = new MemoryPairStore(() => now)
        const session: StoredPairSession = {
            code: "ABC234",
            pollToken: "poll-token",
            status: "pending",
            expiresAt: now + 1000,
            rev: 0,
            live: false,
            phoneConnected: false,
        }

        await store.putSession(session, 600)
        expect(await store.getSession("ABC234")).toEqual(session)

        now += 1001
        expect(await store.getSession("ABC234")).toBeNull()

        await store.putSession(session, 600)
        await store.deleteSession("ABC234")
        expect(await store.getSession("ABC234")).toBeNull()
    })

    it("rate limits per key with a fixed window", async () => {
        let now = 2_000_000
        const store = new MemoryPairStore(() => now)

        expect(await store.checkRateLimit("ip:1", 3, 60)).toBe(true)
        expect(await store.checkRateLimit("ip:1", 3, 60)).toBe(true)
        expect(await store.checkRateLimit("ip:1", 3, 60)).toBe(true)
        expect(await store.checkRateLimit("ip:1", 3, 60)).toBe(false)
        expect(await store.checkRateLimit("ip:2", 3, 60)).toBe(true)

        now += 60_001
        expect(await store.checkRateLimit("ip:1", 3, 60)).toBe(true)
    })
})

describe("KvPairStore", () => {
    it("uses Cloudflare KV with a minimum 60 second expirationTtl", async () => {
        const kv = new FakeKv()
        const store = new KvPairStore(kv as unknown as KVNamespace)
        const session: StoredPairSession = {
            code: "ABC234",
            pollToken: "poll-token",
            status: "pending",
            expiresAt: Date.now() + 60_000,
            rev: 0,
            live: false,
            phoneConnected: false,
        }

        await store.putSession(session, 10)
        expect(kv.ttls.get("pair:ABC234")).toBe(60)
        expect(await store.getSession("ABC234")).toEqual(session)

        await store.putSession(session, 180)
        expect(kv.ttls.get("pair:ABC234")).toBe(180)

        await store.deleteSession("ABC234")
        expect(await store.getSession("ABC234")).toBeNull()
    })

    it("rate limits with a minimum 60 second expirationTtl", async () => {
        const kv = new FakeKv()
        const store = new KvPairStore(kv as unknown as KVNamespace)

        expect(await store.checkRateLimit("pair:create:1.2.3.4", 2, 60)).toBe(true)
        expect(await store.checkRateLimit("pair:create:1.2.3.4", 2, 60)).toBe(true)
        expect(await store.checkRateLimit("pair:create:1.2.3.4", 2, 60)).toBe(false)
        expect(kv.ttls.get("rate:pair:create:1.2.3.4")).toBeGreaterThanOrEqual(60)
    })
})

describe("resolvePairStore", () => {
    it("falls back to a singleton memory store when KV is not bound", async () => {
        resetFallbackPairStore()
        const first = await resolvePairStore({})
        const second = await resolvePairStore({ runtime: { env: {} } })
        expect(first).toBeInstanceOf(MemoryPairStore)
        expect(second).toBe(first)
    })
})

describe("timingSafeEqualStr", () => {
    it("compares matching and mismatched tokens", () => {
        expect(timingSafeEqualStr("token", "token")).toBe(true)
        expect(timingSafeEqualStr("token", "tokem")).toBe(false)
        expect(timingSafeEqualStr("token", "token-longer")).toBe(false)
    })
})

describe("pairing API handlers", () => {
    it("creates a valid session with CORS headers", async () => {
        const store = new MemoryPairStore()
        const before = Date.now()
        const response = await handleCreatePair(
            context({ method: "POST", headers: { "cf-connecting-ip": "203.0.113.10" } }),
            store,
        )

        expect(response.status).toBe(201)
        expect(response.headers.get("access-control-allow-origin")).toBe("*")
        expect(response.headers.get("cache-control")).toBe("no-store")
        expect(response.headers.get("x-content-type-options")).toBe("nosniff")

        const body = await readJson<PairSessionResponse>(response)
        expect(body.code).toHaveLength(6)
        expect(isValidPairCode(body.code)).toBe(true)
        expect(decodeBase64Url(body.pollToken)).toHaveLength(32)
        expect(body.expiresAt).toBeGreaterThanOrEqual(before + 600_000 - 1000)

        const stored = await store.getSession(body.code)
        expect(stored?.status).toBe("pending")
        expect(stored?.pollToken).toBe(body.pollToken)
    })

    it("wires the POST route through the fallback store", async () => {
        resetFallbackPairStore()
        const response = await createPost(
            context({ method: "POST", headers: { "cf-connecting-ip": "198.51.100.77" } }),
        )
        expect(response.status).toBe(201)
    })

    it("reports pending, ready and expired status and rejects invalid codes", async () => {
        const store = new MemoryPairStore()
        const session = await createSession(store, "203.0.113.11")

        const pending = await handleGetPairStatus(
            context({ params: { code: session.code } }),
            store,
        )
        expect(pending.status).toBe(200)
        expect(await readJson<PairStatusResponse>(pending)).toEqual({
            status: "pending",
            expiresAt: session.expiresAt,
            expiresInMs: expect.any(Number),
            rev: 0,
            live: false,
        })

        const submitted = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: JSON.stringify({ encrypted: false, payload: SAMPLE_PAYLOAD }),
                headers: { "cf-connecting-ip": "203.0.113.11" },
            }),
            store,
        )
        expect(submitted.status).toBe(200)

        const readyBody = await handleGetPairStatus(
            context({ params: { code: session.code } }),
            store,
        )
        expect((await readJson<PairStatusResponse>(readyBody)).status).toBe("ready")

        const expired = await handleGetPairStatus(context({ params: { code: "ZZZ999" } }), store)
        expect(expired.status).toBe(200)
        expect(await readJson<PairStatusResponse>(expired)).toEqual({ status: "expired" })

        const invalid = await handleGetPairStatus(context({ params: { code: "bad" } }), store)
        expect(invalid.status).toBe(400)
        expect((await readJson<{ error: string }>(invalid)).error).toBeTruthy()
    })

    it("accepts encrypted and plain envelopes", async () => {
        const store = new MemoryPairStore()

        const plainSession = await createSession(store, "203.0.113.12")
        const plainResponse = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: plainSession.code },
                body: JSON.stringify({ encrypted: false, payload: SAMPLE_PAYLOAD }),
                headers: { "cf-connecting-ip": "203.0.113.12" },
            }),
            store,
        )
        expect(plainResponse.status).toBe(200)
        expect(await readJson<{ ok: boolean; status: string; rev: number }>(plainResponse)).toEqual(
            {
                ok: true,
                status: "ready",
                rev: 1,
            },
        )
        const plainStored = await store.getSession(plainSession.code)
        expect(plainStored?.status).toBe("ready")
        expect(plainStored?.envelope).toEqual({ encrypted: false, payload: SAMPLE_PAYLOAD })

        const encryptedSession = await createSession(store, "203.0.113.13")
        const key = generateSyncKey()
        const envelope = encryptSyncPayload(SAMPLE_PAYLOAD, key)
        const encryptedResponse = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: encryptedSession.code },
                body: JSON.stringify(envelope),
                headers: { "cf-connecting-ip": "203.0.113.13" },
            }),
            store,
        )
        expect(encryptedResponse.status).toBe(200)
        const stored = await store.getSession(encryptedSession.code)
        expect(stored?.envelope).toEqual(envelope)
    })

    it("rejects invalid payloads with 400", async () => {
        const store = new MemoryPairStore()
        const session = await createSession(store, "203.0.113.14")

        const invalidJson = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: "not json",
                headers: { "cf-connecting-ip": "203.0.113.14" },
            }),
            store,
        )
        expect(invalidJson.status).toBe(400)

        const invalidEnvelope = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: JSON.stringify({ encrypted: true }),
                headers: { "cf-connecting-ip": "203.0.113.14" },
            }),
            store,
        )
        expect(invalidEnvelope.status).toBe(400)
        expect((await readJson<{ error: string }>(invalidEnvelope)).error).toBeTruthy()

        const invalidCode = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: "nope" },
                body: JSON.stringify({ encrypted: false, payload: SAMPLE_PAYLOAD }),
                headers: { "cf-connecting-ip": "203.0.113.14" },
            }),
            store,
        )
        expect(invalidCode.status).toBe(400)
    })

    it("rejects oversized payloads with 413", async () => {
        const store = new MemoryPairStore()
        const session = await createSession(store, "203.0.113.15")
        const ip = "203.0.113.15"

        const byHeader = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: "{}",
                headers: {
                    "cf-connecting-ip": ip,
                    "content-length": String(MAX_PAIR_PAYLOAD_REQUEST_BYTES + 1),
                },
            }),
            store,
        )
        expect(byHeader.status).toBe(413)

        const byBody = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: "x".repeat(MAX_PAIR_PAYLOAD_REQUEST_BYTES + 1),
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(byBody.status).toBe(413)
    })

    it("rejects a second submission with 409", async () => {
        const store = new MemoryPairStore()
        const session = await createSession(store, "203.0.113.16")
        const ip = "203.0.113.16"
        const body = JSON.stringify({ encrypted: false, payload: SAMPLE_PAYLOAD })

        const first = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body,
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(first.status).toBe(200)

        const second = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body,
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(second.status).toBe(409)
        expect((await readJson<{ error: string }>(second)).error).toBe(
            "Session already received a playlist",
        )
    })

    it("rejects payload submission for an expired session with 410", async () => {
        let now = Date.now()
        const store = new MemoryPairStore(() => now)
        const session = await createSession(store, "203.0.113.17")
        now += 600_001

        const response = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: JSON.stringify({ encrypted: false, payload: SAMPLE_PAYLOAD }),
                headers: { "cf-connecting-ip": "203.0.113.17" },
            }),
            store,
        )
        expect(response.status).toBe(410)
        expect((await readJson<{ error: string }>(response)).error).toBe("Session expired")
    })

    it("requires a bearer token and reports pending or expired polls", async () => {
        const store = new MemoryPairStore()
        const session = await createSession(store, "203.0.113.20")

        const missingToken = await handlePollPair(
            context({ params: { code: session.code } }),
            store,
        )
        expect(missingToken.status).toBe(401)

        const wrongToken = await handlePollPair(
            context({
                params: { code: session.code },
                headers: { authorization: "Bearer wrong-token" },
            }),
            store,
        )
        expect(wrongToken.status).toBe(401)

        const pending = await handlePollPair(
            context({
                params: { code: session.code },
                headers: { authorization: `Bearer ${session.pollToken}` },
            }),
            store,
        )
        expect(pending.status).toBe(200)
        expect(await readJson<PairPollResponse>(pending)).toEqual({
            status: "pending",
            rev: 0,
            phoneConnected: false,
        })

        const missingSession = await handlePollPair(
            context({
                params: { code: "ZZZ999" },
                headers: { authorization: "Bearer any-token" },
            }),
            store,
        )
        expect(missingSession.status).toBe(200)
        expect(await readJson<PairPollResponse>(missingSession)).toEqual({ status: "expired" })

        const invalidCode = await handlePollPair(context({ params: { code: "abc" } }), store)
        expect(invalidCode.status).toBe(400)
    })

    it("returns the envelope once and burns the session on ready poll", async () => {
        const store = new MemoryPairStore()
        const session = await createSession(store, "203.0.113.21")
        const key = generateSyncKey()
        const envelope = encryptSyncPayload(SAMPLE_PAYLOAD, key)

        const submit = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: JSON.stringify(envelope),
                headers: { "cf-connecting-ip": "203.0.113.21" },
            }),
            store,
        )
        expect(submit.status).toBe(200)

        const poll = await handlePollPair(
            context({
                params: { code: session.code },
                headers: { authorization: `Bearer ${session.pollToken}` },
            }),
            store,
        )
        expect(poll.status).toBe(200)
        const pollBody = await readJson<PairPollResponse>(poll)
        expect(pollBody).toEqual({
            status: "ready",
            rev: 1,
            phoneConnected: false,
            envelope,
        })
        if (pollBody.status !== "ready" || !pollBody.envelope.encrypted) {
            throw new Error("Expected an encrypted ready envelope")
        }
        expect(decryptSyncPayload(pollBody.envelope, key)).toEqual(SAMPLE_PAYLOAD)

        const secondPoll = await handlePollPair(
            context({
                params: { code: session.code },
                headers: { authorization: `Bearer ${session.pollToken}` },
            }),
            store,
        )
        expect(secondPoll.status).toBe(200)
        expect(await readJson<PairPollResponse>(secondPoll)).toEqual({ status: "expired" })
        expect(await store.getSession(session.code)).toBeNull()
    })

    it("answers OPTIONS preflight with 204 and CORS headers", async () => {
        const preflight = context({ method: "OPTIONS" })
        const handlers = [createOptions, statusOptions, payloadOptions, pollOptions]
        for (const handler of handlers) {
            const response = await handler(preflight)
            expect(response.status).toBe(204)
            for (const [name, value] of Object.entries(CORS_HEADERS)) {
                expect(response.headers.get(name)).toBe(value)
            }
            expect(response.headers.get("access-control-allow-methods")).toContain("DELETE")
        }
    })

    it("accepts an encrypted snapshot on create and rejects plain snapshots", async () => {
        const store = new MemoryPairStore()
        const key = generateSyncKey()
        const snapshot = encryptSyncPayload(SAMPLE_PAYLOAD, key)
        const session = await createSession(store, "203.0.113.50", {
            snapshot,
            live: true,
        })
        expect(session.rev).toBe(0)

        const stored = await store.getSession(session.code)
        expect(stored?.status).toBe("pending")
        expect(stored?.live).toBe(true)
        expect(stored?.rev).toBe(0)
        expect(stored?.phoneConnected).toBe(false)
        expect(stored?.snapshot).toEqual(snapshot)
        expect(decryptSyncPayload(snapshot, key)).toEqual(SAMPLE_PAYLOAD)

        const plainResponse = await handleCreatePair(
            context({
                method: "POST",
                headers: { "cf-connecting-ip": "203.0.113.51" },
                body: JSON.stringify({
                    snapshot: { encrypted: false, payload: SAMPLE_PAYLOAD },
                }),
            }),
            store,
        )
        expect(plainResponse.status).toBe(400)
        expect((await readJson<{ error: string }>(plainResponse)).error).toBe(
            "Snapshot must be encrypted",
        )
    })

    it("marks the phone connected and exposes the encrypted snapshot on GET", async () => {
        const now = Date.now()
        const store = new MemoryPairStore(() => now)
        const key = generateSyncKey()
        const snapshot = encryptSyncPayload(SAMPLE_PAYLOAD, key)
        const session = await createSession(store, "203.0.113.52", { snapshot })

        const connected = await handleGetPairStatus(
            context({
                params: { code: session.code },
                url: `http://localhost/api/pair/${session.code}?connect=1`,
            }),
            store,
        )
        expect(connected.status).toBe(200)
        const connectedBody = await readJson<PairStatusResponse>(connected)
        expect(connectedBody.status).toBe("connected")
        expect(connectedBody.live).toBe(true)
        expect(connectedBody.rev).toBe(0)
        expect(connectedBody.snapshot).toEqual(snapshot)
        expect(connectedBody.expiresAt).toBeGreaterThanOrEqual(now + 600_000 - 1000)
        expect(connectedBody).not.toHaveProperty("pollToken")

        const stored = await store.getSession(session.code)
        expect(stored?.phoneConnected).toBe(true)
    })

    it("supports live revision updates, rejects stale revisions and polls by since", async () => {
        const store = new MemoryPairStore()
        const ip = "203.0.113.53"
        const key = generateSyncKey()
        const snapshot = encryptSyncPayload(SAMPLE_PAYLOAD, key)
        const session = await createSession(store, ip, { snapshot })

        const stateV2: SyncStateV2 = {
            version: 2,
            mode: "replace",
            rev: 1,
            sources: [
                {
                    id: "src-1",
                    kind: "m3u",
                    source: "url",
                    name: "Example",
                    url: "https://example.com/playlist.m3u",
                    channelCount: 12,
                },
            ],
        }
        const envelopeRev1 = encryptSyncPayload(stateV2, key)
        const first = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: JSON.stringify({ rev: 1, envelope: envelopeRev1 }),
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(first.status).toBe(200)
        expect(await readJson<{ ok: boolean; status: string; rev: number }>(first)).toEqual({
            ok: true,
            status: "ready",
            rev: 1,
        })

        const envelopeRev2 = encryptSyncPayload({ ...stateV2, rev: 2 }, key)
        const second = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: JSON.stringify({ rev: 2, envelope: envelopeRev2 }),
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(second.status).toBe(200)
        expect(await readJson<{ rev: number }>(second)).toEqual({
            ok: true,
            status: "ready",
            rev: 2,
        })

        const stale = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: JSON.stringify({ rev: 2, envelope: envelopeRev2 }),
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(stale.status).toBe(409)
        expect(await readJson<{ error: string; rev: number }>(stale)).toEqual({
            error: "Stale revision",
            rev: 2,
        })

        const pollLatest = await handlePollPair(
            context({
                params: { code: session.code },
                headers: { authorization: `Bearer ${session.pollToken}` },
            }),
            store,
        )
        const latestBody = await readJson<PairPollResponse>(pollLatest)
        expect(latestBody).toEqual({
            status: "ready",
            rev: 2,
            phoneConnected: true,
            envelope: envelopeRev2,
        })
        if (latestBody.status !== "ready" || !latestBody.envelope.encrypted) {
            throw new Error("Expected an encrypted ready envelope")
        }
        expect(decryptAnySyncPayload(latestBody.envelope, key)).toEqual({
            ...stateV2,
            rev: 2,
        })

        const pollCaughtUp = await handlePollPair(
            context({
                params: { code: session.code },
                url: `http://localhost/api/pair/${session.code}/poll?since=2`,
                headers: { authorization: `Bearer ${session.pollToken}` },
            }),
            store,
        )
        expect(await readJson<PairPollResponse>(pollCaughtUp)).toEqual({
            status: "connected",
            rev: 2,
            phoneConnected: true,
        })
        expect(await store.getSession(session.code)).not.toBeNull()
    })

    it("allows a one-shot add-only envelope on a live session without overwriting snapshot", async () => {
        const store = new MemoryPairStore()
        const ip = "203.0.113.54"
        const key = generateSyncKey()
        const snapshot = encryptSyncPayload(SAMPLE_PAYLOAD, key)
        const session = await createSession(store, ip, { snapshot })

        const response = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: JSON.stringify({ encrypted: false, payload: SAMPLE_PAYLOAD }),
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(response.status).toBe(200)
        expect(await readJson<{ rev: number }>(response)).toEqual({
            ok: true,
            status: "ready",
            rev: 1,
        })
        const stored = await store.getSession(session.code)
        expect(stored?.live).toBe(true)
        expect(stored?.rev).toBe(1)
        expect(stored?.phoneConnected).toBe(true)
        expect(stored?.snapshot).toEqual(snapshot)
        expect(stored?.envelope).toEqual({ encrypted: false, payload: SAMPLE_PAYLOAD })
    })

    it("keeps snapshotRev at 0 when a V1 add increments a live session revision", async () => {
        const store = new MemoryPairStore()
        const ip = "203.0.113.56"
        const key = generateSyncKey()
        const writeToken = derivePairWriteToken(key)
        const snapshot = encryptSyncPayload(
            { version: 2, mode: "replace", rev: 0, sources: [] },
            key,
            { direction: "tv->phone", rev: 0 },
        )
        const session = await createSession(store, ip, {
            live: true,
            writeToken,
            snapshot,
        })
        const added = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: JSON.stringify({ encrypted: false, payload: SAMPLE_PAYLOAD }),
                headers: {
                    "cf-connecting-ip": ip,
                    [PAIR_WRITE_TOKEN_HEADER]: writeToken,
                },
            }),
            store,
        )
        expect(added.status).toBe(200)
        expect(await readJson<{ rev: number }>(added)).toEqual({
            ok: true,
            status: "ready",
            rev: 1,
        })
        const status = await handleGetPairStatus(
            context({
                params: { code: session.code },
                headers: {
                    "cf-connecting-ip": ip,
                    [PAIR_WRITE_TOKEN_HEADER]: writeToken,
                },
            }),
            store,
        )
        expect(status.status).toBe(200)
        const body = await readJson<PairStatusResponse>(status)
        expect(body.rev).toBe(1)
        expect(body.snapshotRev).toBe(0)
        expect(body.snapshot).toEqual(snapshot)
        if (!body.snapshot) throw new Error("expected snapshot")
        expect(
            decryptAnySyncPayload(body.snapshot, key, { direction: "tv->phone", rev: 0 }),
        ).toEqual({ version: 2, mode: "replace", rev: 0, sources: [] })
    })

    it("deletes a session with a bearer poll token", async () => {
        const store = new MemoryPairStore()
        const session = await createSession(store, "203.0.113.55")

        const missingToken = await handleDeletePair(
            context({ method: "DELETE", params: { code: session.code } }),
            store,
        )
        expect(missingToken.status).toBe(401)

        const wrongToken = await handleDeletePair(
            context({
                method: "DELETE",
                params: { code: session.code },
                headers: { authorization: "Bearer wrong" },
            }),
            store,
        )
        expect(wrongToken.status).toBe(401)
        expect(await store.getSession(session.code)).not.toBeNull()

        const deleted = await handleDeletePair(
            context({
                method: "DELETE",
                params: { code: session.code },
                headers: { authorization: `Bearer ${session.pollToken}` },
            }),
            store,
        )
        expect(deleted.status).toBe(200)
        expect(await readJson<{ ok: boolean }>(deleted)).toEqual({ ok: true })
        expect(await store.getSession(session.code)).toBeNull()

        const missingSession = await handleDeletePair(
            context({
                method: "DELETE",
                params: { code: "ZZZ999" },
                headers: { authorization: "Bearer any-token" },
            }),
            store,
        )
        expect(missingSession.status).toBe(200)
        expect(await readJson<{ ok: boolean }>(missingSession)).toEqual({ ok: true })
    })

    it("wires the DELETE route through the fallback store", async () => {
        resetFallbackPairStore()
        const response = await statusDelete(
            context({ method: "DELETE", params: { code: "ZZZ999" } }),
        )
        expect(response.status).toBe(401)
        const accepted = await statusDelete(
            context({
                method: "DELETE",
                params: { code: "ZZZ999" },
                headers: { authorization: "Bearer any-token" },
            }),
        )
        expect(accepted.status).toBe(200)
    })

    it("rate limits session creation per IP after 30 requests", async () => {
        const store = new MemoryPairStore()
        const ip = "203.0.113.30"
        for (let i = 0; i < 30; i++) {
            const response = await handleCreatePair(
                context({ method: "POST", headers: { "cf-connecting-ip": ip } }),
                store,
            )
            expect(response.status).toBe(201)
        }
        const blocked = await handleCreatePair(
            context({ method: "POST", headers: { "cf-connecting-ip": ip } }),
            store,
        )
        expect(blocked.status).toBe(429)

        const otherIp = await handleCreatePair(
            context({ method: "POST", headers: { "cf-connecting-ip": "203.0.113.31" } }),
            store,
        )
        expect(otherIp.status).toBe(201)
    })

    it("rate limits payload submissions per code after 20 requests", async () => {
        const store = new MemoryPairStore()
        const ip = "203.0.113.40"
        const session = await createSession(store, ip)
        const body = JSON.stringify({ encrypted: false, payload: SAMPLE_PAYLOAD })
        for (let i = 0; i < PAIR_CODE_RATE_LIMIT_MAX; i++) {
            const response = await handleSubmitPairPayload(
                context({
                    method: "POST",
                    params: { code: session.code },
                    body,
                    headers: { "cf-connecting-ip": ip },
                }),
                store,
            )
            expect(response.status).toBe(i === 0 ? 200 : 409)
        }
        const blocked = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body,
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(blocked.status).toBe(429)
        const otherIp = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body,
                headers: { "cf-connecting-ip": "203.0.113.41" },
            }),
            store,
        )
        expect(otherIp.status).toBe(429)
    })

    it("rate limits payload submissions per IP after 30 requests across codes", async () => {
        const store = new MemoryPairStore()
        const ip = "203.0.113.42"
        const sessions: PairSessionResponse[] = []
        for (let i = 0; i < PAIR_RATE_LIMIT_MAX; i++) {
            sessions.push(await createSession(store, ip))
        }
        const body = JSON.stringify({ encrypted: false, payload: SAMPLE_PAYLOAD })
        for (let i = 0; i < PAIR_RATE_LIMIT_MAX; i++) {
            const session = sessions[i]
            if (!session) throw new Error("missing session")
            const response = await handleSubmitPairPayload(
                context({
                    method: "POST",
                    params: { code: session.code },
                    body,
                    headers: { "cf-connecting-ip": ip },
                }),
                store,
            )
            expect(response.status).toBe(200)
        }
        const first = sessions[0]
        if (!first) throw new Error("missing session")
        const blocked = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: first.code },
                body,
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(blocked.status).toBe(429)
    })

    it("requires a JSON content-type for non-empty create and payload bodies", async () => {
        const store = new MemoryPairStore()
        const ip = "203.0.113.60"
        const missingCreate = await handleCreatePair(
            context({
                method: "POST",
                body: "{}",
                omitContentType: true,
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(missingCreate.status).toBe(415)
        const wrongCreate = await handleCreatePair(
            context({
                method: "POST",
                body: "{}",
                headers: { "cf-connecting-ip": ip, "content-type": "text/plain" },
            }),
            store,
        )
        expect(wrongCreate.status).toBe(415)
        const jsonEvilCreate = await handleCreatePair(
            context({
                method: "POST",
                body: "{}",
                headers: { "cf-connecting-ip": ip, "content-type": "application/json-evil" },
            }),
            store,
        )
        expect(jsonEvilCreate.status).toBe(415)

        const session = await createSession(store, ip)
        const missingPayload = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: JSON.stringify({ encrypted: false, payload: SAMPLE_PAYLOAD }),
                omitContentType: true,
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(missingPayload.status).toBe(415)
    })

    it("rejects oversized streamed create and payload bodies without Content-Length", async () => {
        const store = new MemoryPairStore()
        const ip = "203.0.113.61"
        const create = await handleCreatePair(
            streamingContext({
                ip,
                chunks: ["x".repeat(1_000_000), "x".repeat(1_500_000)],
            }),
            store,
        )
        expect(create.status).toBe(413)
        expect(MAX_PAIR_CREATE_REQUEST_BYTES).toBe(MAX_PAIR_PAYLOAD_REQUEST_BYTES)

        const session = await createSession(store, "203.0.113.62")
        const payload = await handleSubmitPairPayload(
            streamingContext({
                url: `http://localhost/api/pair/${session.code}/payload`,
                params: { code: session.code },
                ip,
                chunks: ["x".repeat(1_000_000), "x".repeat(1_500_000)],
            }),
            store,
        )
        expect(payload.status).toBe(413)
    })

    it("validates write tokens on create and stores only the hash", async () => {
        const store = new MemoryPairStore()
        const ip = "203.0.113.63"
        for (const writeToken of ["", "has space", "a".repeat(129), 123]) {
            const invalid = await handleCreatePair(
                context({
                    method: "POST",
                    headers: { "cf-connecting-ip": ip },
                    body: JSON.stringify({ live: true, writeToken }),
                }),
                store,
            )
            expect(invalid.status).toBe(400)
            expect((await readJson<{ error: string }>(invalid)).error).toBe("Invalid write token")
        }
        const key = generateSyncKey()
        const writeToken = derivePairWriteToken(key)
        const before = Date.now()
        const session = await createSession(store, ip, { live: true, writeToken })
        expect(session.expiresInMs).toBe(600_000)
        expect(session.expiresAt).toBeGreaterThanOrEqual(before + 600_000 - 1000)
        const stored = await store.getSession(session.code)
        expect(stored?.writeTokenHash).toBe(await hashTokenSha256(writeToken))
        expect(stored?.writeTokenHash).not.toBe(writeToken)
        expect(stored?.writeTokenHash).toHaveLength(43)
        expect(stored?.keyConnected).toBe(false)
    })

    it("hides snapshots and blocks connect mutations unless X-Pair-Token is valid", async () => {
        const now = Date.now()
        const store = new MemoryPairStore(() => now)
        const key = generateSyncKey()
        const writeToken = derivePairWriteToken(key)
        const snapshot = encryptSyncPayload(
            { version: 2, mode: "replace", rev: 0, sources: [] },
            key,
            { direction: "tv->phone", rev: 0 },
        )
        const session = await createSession(store, "203.0.113.64", {
            live: true,
            writeToken,
            snapshot,
        })

        const unauth = await handleGetPairStatus(
            context({
                params: { code: session.code },
                headers: { "cf-connecting-ip": "203.0.113.65" },
            }),
            store,
        )
        expect(unauth.status).toBe(200)
        const unauthBody = await readJson<PairStatusResponse>(unauth)
        expect(unauthBody.snapshot).toBeUndefined()
        expect(unauthBody.status).toBe("pending")
        expect(unauthBody.expiresInMs).toEqual(expect.any(Number))

        const noTokenConnect = await handleGetPairStatus(
            context({
                params: { code: session.code },
                url: `http://localhost/api/pair/${session.code}?connect=1`,
                headers: { "cf-connecting-ip": "203.0.113.65" },
            }),
            store,
        )
        expect(noTokenConnect.status).toBe(200)
        const noTokenBody = await readJson<PairStatusResponse>(noTokenConnect)
        expect(noTokenBody.snapshot).toBeUndefined()
        expect(noTokenBody.status).toBe("pending")
        expect(noTokenBody.expiresAt).toBe(session.expiresAt)
        const unchanged = await store.getSession(session.code)
        expect(unchanged?.phoneConnected).toBe(false)
        expect(unchanged?.keyConnected).toBe(false)
        expect(unchanged?.expiresAt).toBe(session.expiresAt)

        const wrongTokenConnect = await handleGetPairStatus(
            context({
                params: { code: session.code },
                url: `http://localhost/api/pair/${session.code}?connect=1`,
                headers: {
                    "cf-connecting-ip": "203.0.113.65",
                    [PAIR_WRITE_TOKEN_HEADER]: "wrong-token",
                },
            }),
            store,
        )
        expect(wrongTokenConnect.status).toBe(401)
        expect((await readJson<{ error: string }>(wrongTokenConnect)).error).toBe(
            "Invalid pair write token",
        )
        expect((await store.getSession(session.code))?.phoneConnected).toBe(false)

        const connected = await handleGetPairStatus(
            context({
                params: { code: session.code },
                url: `http://localhost/api/pair/${session.code}?connect=1`,
                headers: {
                    "cf-connecting-ip": "203.0.113.65",
                    [PAIR_WRITE_TOKEN_HEADER]: writeToken,
                },
            }),
            store,
        )
        expect(connected.status).toBe(200)
        const connectedBody = await readJson<PairStatusResponse>(connected)
        expect(connectedBody.status).toBe("connected")
        expect(connectedBody.rev).toBe(0)
        expect(connectedBody.snapshot).toEqual(snapshot)
        expect(connectedBody.expiresInMs).toEqual(expect.any(Number))
        expect(connectedBody.expiresAt).toBeGreaterThanOrEqual(now + 600_000 - 1000)
        const stored = await store.getSession(session.code)
        expect(stored?.phoneConnected).toBe(true)
        expect(stored?.keyConnected).toBe(true)

        const authorizedStatus = await handleGetPairStatus(
            context({
                params: { code: session.code },
                headers: {
                    "cf-connecting-ip": "203.0.113.65",
                    [PAIR_WRITE_TOKEN_HEADER]: writeToken,
                },
            }),
            store,
        )
        expect(await readJson<PairStatusResponse>(authorizedStatus)).toMatchObject({
            status: "connected",
            snapshot,
        })
    })

    it("skips redundant connect writes once the phone is connected", async () => {
        const store = new CountingPairStore()
        const key = generateSyncKey()
        const writeToken = derivePairWriteToken(key)
        const snapshot = encryptSyncPayload(
            { version: 2, mode: "replace", rev: 0, sources: [] },
            key,
            { direction: "tv->phone", rev: 0 },
        )
        const ip = "203.0.113.66"
        const session = await createSession(store, ip, { live: true, writeToken, snapshot })
        const connect = () =>
            handleGetPairStatus(
                context({
                    params: { code: session.code },
                    url: `http://localhost/api/pair/${session.code}?connect=1`,
                    headers: { "cf-connecting-ip": ip, [PAIR_WRITE_TOKEN_HEADER]: writeToken },
                }),
                store,
            )
        const afterCreate = store.puts
        expect((await connect()).status).toBe(200)
        expect(store.puts).toBe(afterCreate + 1)
        expect((await connect()).status).toBe(200)
        expect(store.puts).toBe(afterCreate + 1)
    })

    it("authorizes live revision updates and rejects jumps and plaintext revisions", async () => {
        const store = new MemoryPairStore()
        const ip = "203.0.113.67"
        const key = generateSyncKey()
        const writeToken = derivePairWriteToken(key)
        const snapshot = encryptSyncPayload(
            { version: 2, mode: "replace", rev: 0, sources: [] },
            key,
            { direction: "tv->phone", rev: 0 },
        )
        const session = await createSession(store, ip, { live: true, writeToken, snapshot })
        const stateRev1: SyncStateV2 = { version: 2, mode: "replace", rev: 1, sources: [] }
        const envelopeRev1 = encryptSyncPayload(stateRev1, key, {
            direction: "phone->tv",
            rev: 1,
        })
        const submit = (body: unknown, headers: Record<string, string> = {}) =>
            handleSubmitPairPayload(
                context({
                    method: "POST",
                    params: { code: session.code },
                    body: JSON.stringify(body),
                    headers: { "cf-connecting-ip": ip, ...headers },
                }),
                store,
            )
        const authHeaders = { [PAIR_WRITE_TOKEN_HEADER]: writeToken }

        const missingToken = await submit({ rev: 1, envelope: envelopeRev1 })
        expect(missingToken.status).toBe(401)
        expect((await readJson<{ error: string }>(missingToken)).error).toBe(
            "Invalid or missing pair write token",
        )
        const wrongToken = await submit(
            { rev: 1, envelope: envelopeRev1 },
            { [PAIR_WRITE_TOKEN_HEADER]: "wrong-token" },
        )
        expect(wrongToken.status).toBe(401)

        const jump = await submit({ rev: 3, envelope: envelopeRev1 }, authHeaders)
        expect(jump.status).toBe(400)
        expect((await readJson<{ error: string }>(jump)).error).toBe("Unexpected revision jump")
        const hugeJump = await submit(
            { rev: Number.MAX_SAFE_INTEGER, envelope: envelopeRev1 },
            authHeaders,
        )
        expect(hugeJump.status).toBe(400)

        const plainRevision = await submit(
            { rev: 1, envelope: { encrypted: false, payload: SAMPLE_PAYLOAD } },
            authHeaders,
        )
        expect(plainRevision.status).toBe(400)
        expect((await readJson<{ error: string }>(plainRevision)).error).toBe(
            "Live revision updates must be encrypted",
        )

        const accepted = await submit({ rev: 1, envelope: envelopeRev1 }, authHeaders)
        expect(accepted.status).toBe(200)
        expect(await readJson<{ ok: boolean; status: string; rev: number }>(accepted)).toEqual({
            ok: true,
            status: "ready",
            rev: 1,
        })
        const stored = await store.getSession(session.code)
        expect(stored?.rev).toBe(1)
        expect(stored?.snapshot).toEqual(envelopeRev1)
        expect(stored?.envelope).toEqual(envelopeRev1)
        expect(stored?.phoneConnected).toBe(true)
        expect(stored?.keyConnected).toBe(true)
        expect(
            decryptAnySyncPayload(envelopeRev1, key, { direction: "phone->tv", rev: 1 }),
        ).toEqual(stateRev1)

        const stale = await submit({ rev: 1, envelope: envelopeRev1 }, authHeaders)
        expect(stale.status).toBe(409)
        expect(await readJson<{ error: string; rev: number }>(stale)).toEqual({
            error: "Stale revision",
            rev: 1,
        })

        const plainOneShot = await submit(
            { encrypted: false, payload: SAMPLE_PAYLOAD },
            authHeaders,
        )
        expect(plainOneShot.status).toBe(403)
        expect((await readJson<{ error: string }>(plainOneShot)).error).toBe(
            "Plaintext updates are disabled once an encrypted phone is connected",
        )

        const encryptedOneShot = encryptSyncPayload(SAMPLE_PAYLOAD, key, {
            direction: "phone->tv",
        })
        const noTokenOneShot = await submit(encryptedOneShot)
        expect(noTokenOneShot.status).toBe(401)
    })

    it("returns 409 for a non-live ready session before parsing malformed bodies", async () => {
        const store = new MemoryPairStore()
        const ip = "203.0.113.68"
        const session = await createSession(store, ip)
        const first = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: JSON.stringify({ encrypted: false, payload: SAMPLE_PAYLOAD }),
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(first.status).toBe(200)
        const second = await handleSubmitPairPayload(
            context({
                method: "POST",
                params: { code: session.code },
                body: "not json",
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(second.status).toBe(409)
        expect((await readJson<{ error: string }>(second)).error).toBe(
            "Session already received a playlist",
        )
    })

    it("rate limits GET status per code and per IP", async () => {
        const store = new MemoryPairStore()
        const session = await createSession(store, "203.0.113.70")
        for (let i = 0; i < PAIR_CODE_RATE_LIMIT_MAX; i++) {
            const response = await handleGetPairStatus(
                context({
                    params: { code: session.code },
                    headers: { "cf-connecting-ip": `198.51.100.${i + 1}` },
                }),
                store,
            )
            expect(response.status).toBe(200)
        }
        const blockedCode = await handleGetPairStatus(
            context({
                params: { code: session.code },
                headers: { "cf-connecting-ip": "198.51.100.99" },
            }),
            store,
        )
        expect(blockedCode.status).toBe(429)
        const otherCode = await handleGetPairStatus(
            context({
                params: { code: "ZZZ999" },
                headers: { "cf-connecting-ip": "198.51.100.99" },
            }),
            store,
        )
        expect(otherCode.status).toBe(200)

        const ip = "203.0.113.80"
        for (let i = 0; i < PAIR_RATE_LIMIT_MAX; i++) {
            const code = i < 15 ? "AAA234" : "AAA235"
            const response = await handleGetPairStatus(
                context({ params: { code }, headers: { "cf-connecting-ip": ip } }),
                store,
            )
            expect(response.status).toBe(200)
        }
        const blockedIp = await handleGetPairStatus(
            context({
                params: { code: "AAA236" },
                headers: { "cf-connecting-ip": ip },
            }),
            store,
        )
        expect(blockedIp.status).toBe(429)
    })
})
