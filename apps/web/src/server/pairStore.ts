import type { KVNamespace } from "@cloudflare/workers-types"
import type { EncryptedEnvelope, PairPayloadEnvelope } from "@vexontv/shared"
import { env as cloudflareEnv } from "cloudflare:workers"

export type StoredPairSession = {
    code: string
    pollToken: string
    status: "pending" | "ready"
    expiresAt: number
    rev: number
    live: boolean
    phoneConnected: boolean
    keyConnected?: boolean
    writeTokenHash?: string
    snapshot?: EncryptedEnvelope
    snapshotRev?: number
    envelope?: PairPayloadEnvelope
}

function normalizeStoredSession(session: StoredPairSession): StoredPairSession {
    return {
        ...session,
        rev: typeof session.rev === "number" ? session.rev : 0,
        live: Boolean(session.live),
        phoneConnected: Boolean(session.phoneConnected),
    }
}

export interface PairStore {
    getSession(code: string): Promise<StoredPairSession | null>
    putSession(session: StoredPairSession, ttlSeconds: number): Promise<void>
    deleteSession(code: string): Promise<void>
    checkRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean>
}

const MIN_KV_TTL_SECONDS = 60

function kvTtlSeconds(ttlSeconds: number): number {
    return Math.max(MIN_KV_TTL_SECONDS, Math.ceil(ttlSeconds))
}

function sessionKey(code: string): string {
    return `pair:${code}`
}

function rateKey(key: string): string {
    return `rate:${key}`
}

type RateBucket = {
    count: number
    resetAt: number
}

export class KvPairStore implements PairStore {
    constructor(private readonly kv: KVNamespace) {}

    async getSession(code: string): Promise<StoredPairSession | null> {
        const session = await this.kv.get<StoredPairSession>(sessionKey(code), "json")
        if (!session) return null
        if (session.expiresAt <= Date.now()) {
            await this.kv.delete(sessionKey(code))
            return null
        }
        return normalizeStoredSession(session)
    }

    async putSession(session: StoredPairSession, ttlSeconds: number): Promise<void> {
        await this.kv.put(
            sessionKey(session.code),
            JSON.stringify(normalizeStoredSession(session)),
            {
                expirationTtl: kvTtlSeconds(ttlSeconds),
            },
        )
    }

    async deleteSession(code: string): Promise<void> {
        await this.kv.delete(sessionKey(code))
    }

    // Best-effort fixed-window KV counter; swap for a Durable Object if strict limiting is needed.
    async checkRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
        const now = Date.now()
        const bucketKey = rateKey(key)
        const existing = await this.kv.get<RateBucket>(bucketKey, "json")
        const bucket =
            existing && typeof existing.count === "number" && existing.resetAt > now
                ? existing
                : { count: 0, resetAt: now + windowSeconds * 1000 }
        if (bucket.count >= limit) return false
        bucket.count += 1
        const ttlSeconds = Math.max(MIN_KV_TTL_SECONDS, Math.ceil((bucket.resetAt - now) / 1000))
        await this.kv.put(bucketKey, JSON.stringify(bucket), {
            expirationTtl: ttlSeconds,
        })
        return true
    }
}

export class MemoryPairStore implements PairStore {
    private readonly sessions = new Map<string, StoredPairSession>()
    private readonly buckets = new Map<string, RateBucket>()
    private readonly now: () => number

    constructor(now: () => number = () => Date.now()) {
        this.now = now
    }

    async getSession(code: string): Promise<StoredPairSession | null> {
        const session = this.sessions.get(code)
        if (!session) return null
        if (session.expiresAt <= this.now()) {
            this.sessions.delete(code)
            return null
        }
        return normalizeStoredSession(session)
    }

    async putSession(session: StoredPairSession, _ttlSeconds: number): Promise<void> {
        this.sessions.set(session.code, normalizeStoredSession({ ...session }))
    }

    async deleteSession(code: string): Promise<void> {
        this.sessions.delete(code)
    }

    async checkRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
        const now = this.now()
        const existing = this.buckets.get(key)
        const bucket =
            existing && existing.resetAt > now
                ? existing
                : { count: 0, resetAt: now + windowSeconds * 1000 }
        if (bucket.count >= limit) return false
        bucket.count += 1
        this.buckets.set(key, bucket)
        return true
    }
}

let fallbackStore: MemoryPairStore | null = null

export function getFallbackPairStore(): MemoryPairStore {
    if (!fallbackStore) fallbackStore = new MemoryPairStore()
    return fallbackStore
}

export function resetFallbackPairStore(): void {
    fallbackStore = null
}

function kvFromLocals(locals: unknown): KVNamespace | undefined {
    if (!locals || typeof locals !== "object") return undefined
    try {
        const runtime = (locals as { runtime?: { env?: Record<string, unknown> } }).runtime
        const kv = runtime?.env?.PAIR_KV
        return kv ? (kv as KVNamespace) : undefined
    } catch {
        // Astro v6 exposes locals.runtime as throwing getters; fall through to cloudflare:workers.
        return undefined
    }
}

function kvFromCloudflareEnv(): KVNamespace | undefined {
    try {
        const kv = (cloudflareEnv as Record<string, unknown> | undefined)?.PAIR_KV
        return kv ? (kv as KVNamespace) : undefined
    } catch {
        return undefined
    }
}

export async function resolvePairStore(locals?: unknown): Promise<PairStore> {
    const localKv = kvFromLocals(locals)
    if (localKv) return new KvPairStore(localKv)
    const workerKv = kvFromCloudflareEnv()
    if (workerKv) return new KvPairStore(workerKv)
    return getFallbackPairStore()
}
