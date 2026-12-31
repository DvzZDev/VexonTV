import { afterEach, describe, expect, it, vi } from "vitest"
import {
    buildSyncUrl,
    decodeBase64Url,
    decryptAnySyncPayload,
    DEFAULT_SYNC_API_URL,
    derivePairWriteToken,
    encodeBase64Url,
    encryptSyncPayload,
    generateSyncKey,
    parseSyncHashKey,
    type SyncPayloadV1,
    type SyncStateV2,
} from "@vexontv/shared"
import type { QrPairSession } from "./sync"
import { closeQrPairSession, createQrPairSession, pollQrPairSession } from "./sync"

function jsonResponse(data: unknown, status = 200): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: () => Promise.resolve(data),
    } as unknown as Response
}

function abortableFetch(_url: string, init?: RequestInit): Promise<Response> {
    return new Promise((_resolve, reject) => {
        const signal = init?.signal
        if (!signal) return
        if (signal.aborted) {
            const error = new Error("Aborted")
            error.name = "AbortError"
            reject(error)
            return
        }
        signal.addEventListener(
            "abort",
            () => {
                const error = new Error("Aborted")
                error.name = "AbortError"
                reject(error)
            },
            { once: true },
        )
    })
}

function sessionWithKey(key?: Uint8Array): QrPairSession {
    const sessionKey = key ?? generateSyncKey()
    const url = buildSyncUrl("https://sync.example", "ABC234", encodeBase64Url(sessionKey))
    return {
        code: "ABC234",
        formattedCode: "ABC-234",
        pollToken: "poll-token",
        expiresAt: 1_900_000_000_000,
        url,
        key: sessionKey,
        apiBaseUrl: "https://sync.example",
        rev: 0,
    }
}

const PAYLOAD: SyncPayloadV1 = {
    version: 1,
    sources: [
        {
            kind: "m3u",
            source: "url",
            url: "https://lists.example/playlist.m3u8",
            name: "lists.example",
        },
    ],
}

const SNAPSHOT: SyncStateV2 = {
    version: 2,
    mode: "replace",
    rev: 0,
    sources: [
        {
            id: "s1",
            name: "Main",
            kind: "m3u",
            source: "url",
            url: "https://lists.example/playlist.m3u8",
            channelCount: 3,
        },
    ],
}

const PAYLOAD_V2: SyncStateV2 = {
    version: 2,
    mode: "replace",
    rev: 5,
    sources: [
        {
            id: "s1",
            name: "Living room",
            kind: "m3u",
            source: "url",
            url: "https://lists.example/playlist.m3u8",
        },
    ],
}

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe("createQrPairSession", () => {
    it("POSTs /api/pair and builds the local key and QR URL", async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            jsonResponse({
                code: "abc234",
                pollToken: "token-1",
                expiresAt: 1_900_000_000_000,
            }),
        )
        vi.stubGlobal("fetch", fetchMock)

        const session = await createQrPairSession({ apiBaseUrl: "https://sync.example///" })

        expect(fetchMock).toHaveBeenCalledWith(
            "https://sync.example/api/pair",
            expect.objectContaining({
                method: "POST",
                headers: {
                    Accept: "application/json",
                    "Content-Type": "application/json",
                },
                body: expect.any(String),
            }),
        )
        const sentBody = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as {
            live: boolean
            writeToken: string
        }
        expect(sentBody.live).toBe(true)
        expect(sentBody.writeToken).toBe(derivePairWriteToken(session.key))
        expect(sentBody.writeToken).toHaveLength(43)
        expect(session.code).toBe("ABC234")
        expect(session.formattedCode).toBe("ABC-234")
        expect(session.pollToken).toBe("token-1")
        expect(session.expiresAt).toBe(1_900_000_000_000)
        expect(session.apiBaseUrl).toBe("https://sync.example")
        expect(session.rev).toBe(0)
        expect(session.key).toBeInstanceOf(Uint8Array)
        expect(session.key).toHaveLength(32)
        const keyEncoded = encodeBase64Url(session.key)
        expect(decodeBase64Url(keyEncoded)).toHaveLength(32)
        expect(session.url).toBe(`https://sync.example/sync/ABC234#k=${keyEncoded}`)
        expect(parseSyncHashKey(new URL(session.url).hash)).toBe(keyEncoded)
    })

    it("computes expiresAt from expiresInMs on the local clock despite server skew", async () => {
        const nowSpy = vi.spyOn(Date, "now").mockReturnValue(5_000_000)
        const fetchMock = vi.fn().mockResolvedValue(
            jsonResponse({
                code: "ABC234",
                pollToken: "token-1",
                expiresAt: 9_000_000_000_000,
                expiresInMs: 600_000,
            }),
        )
        vi.stubGlobal("fetch", fetchMock)

        const session = await createQrPairSession({ apiBaseUrl: "https://sync.example" })
        expect(session.expiresAt).toBe(5_600_000)

        fetchMock.mockResolvedValueOnce(
            jsonResponse({
                code: "ABC234",
                pollToken: "token-1",
                expiresAt: 9_000_000_000_000,
                expiresInMs: 0,
            }),
        )
        const zero = await createQrPairSession({ apiBaseUrl: "https://sync.example" })
        expect(zero.expiresAt).toBe(5_000_000)

        fetchMock.mockResolvedValueOnce(
            jsonResponse({
                code: "ABC234",
                pollToken: "token-1",
                expiresAt: 9_000_000_000_000,
                expiresInMs: -5,
            }),
        )
        const fallback = await createQrPairSession({ apiBaseUrl: "https://sync.example" })
        expect(fallback.expiresAt).toBe(9_000_000_000_000)
        expect(nowSpy).toHaveBeenCalled()
    })

    it("encrypts the provided snapshot with the session key and sends live metadata", async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            jsonResponse({
                code: "ABC234",
                pollToken: "token-1",
                expiresAt: 1_900_000_000_000,
                rev: 2,
            }),
        )
        vi.stubGlobal("fetch", fetchMock)

        const session = await createQrPairSession({
            apiBaseUrl: "https://sync.example",
            snapshot: SNAPSHOT,
        })

        expect(session.rev).toBe(2)
        const init = fetchMock.mock.calls[0]?.[1] as RequestInit
        expect(init.headers).toEqual({
            Accept: "application/json",
            "Content-Type": "application/json",
        })
        const body = JSON.parse(String(init.body)) as {
            live: boolean
            writeToken: string
            snapshot: { encrypted: boolean }
        }
        expect(body.live).toBe(true)
        expect(body.writeToken).toBe(derivePairWriteToken(session.key))
        expect(body.snapshot).toMatchObject({ encrypted: true, alg: "xchacha20poly1305" })
        expect(
            decryptAnySyncPayload(
                body.snapshot as Parameters<typeof decryptAnySyncPayload>[0],
                session.key,
                { direction: "tv->phone", rev: 0 },
            ),
        ).toEqual(SNAPSHOT)
        expect(() =>
            decryptAnySyncPayload(
                body.snapshot as Parameters<typeof decryptAnySyncPayload>[0],
                session.key,
                { direction: "phone->tv", rev: 0 },
            ),
        ).toThrow("authentication failed")
    })

    it("uses the default sync API base URL when none is provided", async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            jsonResponse({
                code: "ABC234",
                pollToken: "token-1",
                expiresAt: 1_900_000_000_000,
            }),
        )
        vi.stubGlobal("fetch", fetchMock)

        await createQrPairSession()
        expect(fetchMock.mock.calls[0]?.[0]).toMatch(
            new RegExp(`^${DEFAULT_SYNC_API_URL.replace(/[.]/g, "\\.")}/api/pair$`),
        )
    })

    it("rejects HTTP errors, invalid JSON, and malformed session payloads", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse({}, 503)))
        await expect(createQrPairSession()).rejects.toThrow(
            "Could not create pairing session (503)",
        )

        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: () => Promise.reject(new Error("bad json")),
            } as unknown as Response),
        )
        await expect(createQrPairSession()).rejects.toThrow("Sync server returned invalid JSON")

        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValueOnce(
                    jsonResponse({ code: "ABC234", pollToken: "", expiresAt: 1 }),
                ),
        )
        await expect(createQrPairSession()).rejects.toThrow("Invalid pair session token")

        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValueOnce(jsonResponse({ code: "BAD", pollToken: "t", expiresAt: 1 })),
        )
        await expect(createQrPairSession()).rejects.toThrow("Invalid pair session code")

        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValueOnce(
                    jsonResponse({ code: "ABC234", pollToken: "t", expiresAt: "soon" }),
                ),
        )
        await expect(createQrPairSession()).rejects.toThrow("Invalid pair session expiry")

        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValueOnce(
                    jsonResponse({ code: "ABC234", pollToken: "t", expiresAt: 1, rev: "x" }),
                ),
        )
        await expect(createQrPairSession()).rejects.toThrow("Invalid pair session revision")
    })
})

describe("pollQrPairSession", () => {
    it("GETs the poll endpoint with bearer auth and since revision, returning pending", async () => {
        const session = sessionWithKey()
        const fetchMock = vi
            .fn()
            .mockResolvedValue(jsonResponse({ status: "pending", rev: 3, phoneConnected: false }))
        vi.stubGlobal("fetch", fetchMock)

        const result = await pollQrPairSession(session, 2)

        expect(result).toEqual({ status: "pending", rev: 3, phoneConnected: false })
        expect(fetchMock).toHaveBeenCalledWith(
            "https://sync.example/api/pair/ABC234/poll?since=2",
            expect.objectContaining({
                method: "GET",
                headers: {
                    Accept: "application/json",
                    Authorization: "Bearer poll-token",
                },
            }),
        )
    })

    it("returns the connected status with revision and phoneConnected", async () => {
        const session = sessionWithKey()
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValue(
                    jsonResponse({ status: "connected", rev: 4, phoneConnected: true }),
                ),
        )

        await expect(pollQrPairSession(session, 3)).resolves.toEqual({
            status: "connected",
            rev: 4,
            phoneConnected: true,
        })
    })

    it("returns expired for expired status and 401/404/410 responses", async () => {
        const session = sessionWithKey()

        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ status: "expired" })))
        await expect(pollQrPairSession(session)).resolves.toEqual({ status: "expired" })

        for (const status of [401, 404, 410]) {
            vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({}, status)))
            await expect(pollQrPairSession(session)).resolves.toEqual({ status: "expired" })
        }
    })

    it("decrypts an encrypted v2 ready envelope with the local key", async () => {
        const session = sessionWithKey()
        const envelope = encryptSyncPayload(PAYLOAD_V2, session.key, {
            direction: "phone->tv",
            rev: 5,
        })
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(
                jsonResponse({
                    status: "ready",
                    rev: 5,
                    phoneConnected: true,
                    envelope,
                }),
            ),
        )

        const result = await pollQrPairSession(session, 4)
        expect(result).toEqual({
            status: "ready",
            rev: 5,
            phoneConnected: true,
            payload: PAYLOAD_V2,
        })
    })

    it("rejects reflected tv->phone envelopes and revision mismatches", async () => {
        const session = sessionWithKey()
        const reflected = encryptSyncPayload(PAYLOAD_V2, session.key, {
            direction: "tv->phone",
            rev: 5,
        })
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValue(jsonResponse({ status: "ready", rev: 5, envelope: reflected })),
        )
        await expect(pollQrPairSession(session, 4)).rejects.toThrow("authentication failed")

        const oldRev = encryptSyncPayload({ ...PAYLOAD_V2, rev: 4 }, session.key, {
            direction: "phone->tv",
            rev: 4,
        })
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(jsonResponse({ status: "ready", rev: 5, envelope: oldRev })),
        )
        await expect(pollQrPairSession(session, 4)).rejects.toThrow("authentication failed")
    })

    it("accepts an encrypted v1 ready envelope only in the phone->tv direction", async () => {
        const session = sessionWithKey()
        const v1Envelope = encryptSyncPayload(PAYLOAD, session.key, {
            direction: "phone->tv",
        })
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValue(jsonResponse({ status: "ready", rev: 2, envelope: v1Envelope })),
        )
        await expect(pollQrPairSession(session, 1)).resolves.toEqual({
            status: "ready",
            rev: 2,
            phoneConnected: true,
            payload: PAYLOAD,
        })

        const reflectedV1 = encryptSyncPayload(PAYLOAD, session.key, {
            direction: "tv->phone",
        })
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValue(
                    jsonResponse({ status: "ready", rev: 2, envelope: reflectedV1 }),
                ),
        )
        await expect(pollQrPairSession(session, 1)).rejects.toThrow("authentication failed")
    })

    it("accepts a plain v1 ready envelope as a manual code fallback", async () => {
        const session = sessionWithKey()
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(
                jsonResponse({
                    status: "ready",
                    rev: 2,
                    phoneConnected: true,
                    envelope: { encrypted: false, payload: PAYLOAD },
                }),
            ),
        )

        const result = await pollQrPairSession(session, 1)
        expect(result).toEqual({
            status: "ready",
            rev: 2,
            phoneConnected: true,
            payload: PAYLOAD,
        })
    })

    it("fails decryption for a wrong key or tampered ciphertext", async () => {
        const session = sessionWithKey()
        const wrongKey = generateSyncKey()
        const wrongKeyEnvelope = encryptSyncPayload(PAYLOAD_V2, wrongKey, {
            direction: "phone->tv",
            rev: 5,
        })
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValue(
                    jsonResponse({ status: "ready", rev: 5, envelope: wrongKeyEnvelope }),
                ),
        )
        await expect(pollQrPairSession(session)).rejects.toThrow("authentication failed")

        const envelope = encryptSyncPayload(PAYLOAD_V2, session.key, {
            direction: "phone->tv",
            rev: 5,
        })
        const tampered = `${envelope.ciphertext.slice(0, -1)}${envelope.ciphertext.endsWith("A") ? "B" : "A"}`
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(
                jsonResponse({
                    status: "ready",
                    rev: 5,
                    envelope: { ...envelope, ciphertext: tampered },
                }),
            ),
        )
        await expect(pollQrPairSession(session)).rejects.toThrow("authentication failed")
    })

    it("rejects server errors, invalid envelopes, and unexpected statuses", async () => {
        const session = sessionWithKey()

        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({}, 500)))
        await expect(pollQrPairSession(session)).rejects.toThrow(
            "Could not check pairing session (500)",
        )

        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ status: "weird" })))
        await expect(pollQrPairSession(session)).rejects.toThrow("Unexpected pair status")

        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValue(jsonResponse({ status: "ready", envelope: { encrypted: "x" } })),
        )
        await expect(pollQrPairSession(session)).rejects.toThrow(
            "Pair envelope must declare encrypted: true or false",
        )
    })

    it("forwards the abort signal and rejects when aborted", async () => {
        const session = sessionWithKey()
        const fetchMock = vi.fn(abortableFetch)
        vi.stubGlobal("fetch", fetchMock)
        const controller = new AbortController()

        const pending = pollQrPairSession(session, 0, controller.signal)
        expect(fetchMock).toHaveBeenCalledWith(
            "https://sync.example/api/pair/ABC234/poll?since=0",
            expect.objectContaining({ signal: controller.signal }),
        )
        controller.abort()
        await expect(pending).rejects.toMatchObject({ name: "AbortError" })
    })
})

describe("closeQrPairSession", () => {
    it("sends a best-effort DELETE with bearer auth", async () => {
        const session = sessionWithKey()
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}, 200))
        vi.stubGlobal("fetch", fetchMock)

        await closeQrPairSession(session)

        expect(fetchMock).toHaveBeenCalledWith(
            "https://sync.example/api/pair/ABC234",
            expect.objectContaining({
                method: "DELETE",
                headers: {
                    Accept: "application/json",
                    Authorization: "Bearer poll-token",
                },
            }),
        )
    })

    it("swallows network failures on close", async () => {
        const session = sessionWithKey()
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))

        await expect(closeQrPairSession(session)).resolves.toBeUndefined()
    })
})
