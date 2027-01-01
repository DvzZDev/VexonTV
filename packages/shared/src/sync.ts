import type { SourceDraft } from "./source"
import { normalizeSourceDraft, parseProxyUrl } from "./source"

export const PAIR_CODE_LENGTH = 6
export const PAIR_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
export const PAIR_SESSION_TTL_SECONDS = 600
export const PAIR_PAYLOAD_TTL_SECONDS = 180
export const MAX_SYNC_PAYLOAD_BYTES = 1_200_000
export const MAX_ENCRYPTED_CIPHERTEXT_CHARS = Math.ceil(((MAX_SYNC_PAYLOAD_BYTES + 16) * 4) / 3)
export const MAX_SYNC_SOURCES = 20
export const DEFAULT_SYNC_API_URL = "https://vexontv.app"
export const PAIR_WRITE_TOKEN_HEADER = "X-Pair-Token"

export type SyncPayloadV1 = {
    version: 1
    sources: SourceDraft[]
}

export type SyncSourceItem = SourceDraft & {
    id: string
    channelCount?: number
    textOmitted?: boolean
}

export type SyncStateV2 = {
    version: 2
    mode: "replace"
    rev: number
    sources: SyncSourceItem[]
}

export type SyncPayload = SyncPayloadV1 | SyncStateV2

export type EncryptedEnvelope = {
    encrypted: true
    alg: "xchacha20poly1305"
    nonce: string
    ciphertext: string
}

export type PlainEnvelope = {
    encrypted: false
    payload: SyncPayloadV1
}

export type PairPayloadEnvelope = EncryptedEnvelope | PlainEnvelope

export type PairSessionResponse = {
    code: string
    pollToken: string
    expiresAt: number
    expiresInMs?: number
    rev: number
}

export type PairStatusResponse = {
    status: "pending" | "connected" | "ready" | "expired"
    expiresAt?: number
    expiresInMs?: number
    rev?: number
    live?: boolean
    snapshot?: EncryptedEnvelope
    snapshotRev?: number
    envelope?: PairPayloadEnvelope
}

export type SyncHashKeyState =
    { status: "absent" } | { status: "valid"; key: string } | { status: "invalid" }

export type PairPollResponse =
    | { status: "pending"; rev: number; phoneConnected: boolean }
    | { status: "connected"; rev: number; phoneConnected: boolean }
    | {
          status: "ready"
          rev: number
          phoneConnected: boolean
          envelope: PairPayloadEnvelope
      }
    | { status: "expired" }

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/

export function normalizePairCode(value: string): string {
    return (value || "")
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, "")
}

export function isValidPairCode(value: string): boolean {
    const code = normalizePairCode(value)
    if (code.length !== PAIR_CODE_LENGTH) return false
    for (const char of code) {
        if (!PAIR_CODE_ALPHABET.includes(char)) return false
    }
    return true
}

export function formatPairCode(value: string): string {
    const code = normalizePairCode(value)
    if (code.length !== PAIR_CODE_LENGTH) return code
    return `${code.slice(0, 3)}-${code.slice(3)}`
}

export function generatePairCode(): string {
    const alphabet = PAIR_CODE_ALPHABET
    const limit = 256 - (256 % alphabet.length)
    const buffer = new Uint8Array(1)
    let code = ""
    while (code.length < PAIR_CODE_LENGTH) {
        globalThis.crypto.getRandomValues(buffer)
        if (buffer[0] >= limit) continue
        code += alphabet[buffer[0] % alphabet.length]
    }
    return code
}

function payloadByteLength(payload: SyncPayload): number {
    return new TextEncoder().encode(JSON.stringify(payload)).length
}

const MAX_SYNC_SOURCE_ID_CHARS = 120
const SYNC_SOURCE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,120}$/
const FORBIDDEN_SYNC_SOURCE_IDS: ReadonlySet<string> = new Set([
    "__proto__",
    "constructor",
    "prototype",
])

function readOptionalChannelCount(record: Record<string, unknown>): number | undefined {
    const value = record.channelCount
    if (typeof value !== "number") return undefined
    if (!Number.isSafeInteger(value) || value < 0) return undefined
    return value
}

export function normalizeSyncSourceItem(input: unknown): SyncSourceItem {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
        throw new Error("Source must be an object")
    }
    const record = input as Record<string, unknown>
    const rawId = record.id
    if (typeof rawId !== "string") throw new Error("Sync source id must be a string")
    const id = rawId.trim()
    if (!id) throw new Error("Sync source id is required")
    if (id.length > MAX_SYNC_SOURCE_ID_CHARS) {
        throw new Error(`Sync source id cannot exceed ${MAX_SYNC_SOURCE_ID_CHARS} characters`)
    }
    if (FORBIDDEN_SYNC_SOURCE_IDS.has(id)) {
        throw new Error("Sync source id is not allowed")
    }
    if (!SYNC_SOURCE_ID_PATTERN.test(id)) {
        throw new Error("Sync source id contains invalid characters")
    }
    const channelCount = readOptionalChannelCount(record)

    if (record.textOmitted === true && record.kind === "m3u") {
        const rawName = record.name
        if (rawName !== undefined && rawName !== null && typeof rawName !== "string") {
            throw new Error('Source field "name" must be a string')
        }
        const name = typeof rawName === "string" && rawName.trim() ? rawName.trim() : "Pasted list"
        const item: SyncSourceItem = {
            id,
            kind: "m3u",
            source: "text",
            name,
            textOmitted: true,
        }
        const rawProxyUrl = record.proxyUrl
        if (rawProxyUrl !== undefined && rawProxyUrl !== null) {
            if (typeof rawProxyUrl !== "string") {
                throw new Error('Source field "proxyUrl" must be a string')
            }
            const trimmedProxy = rawProxyUrl.trim()
            if (trimmedProxy) {
                const validProxy = parseProxyUrl(trimmedProxy)
                if (!validProxy) throw new Error("Proxy URL must start with http:// or https://")
                item.proxyUrl = validProxy
            }
        }
        if (channelCount !== undefined) item.channelCount = channelCount
        return item
    }

    const draft = normalizeSourceDraft(input)
    const item: SyncSourceItem = { ...draft, id }
    if (channelCount !== undefined) item.channelCount = channelCount
    return item
}

export function validateSyncStateV2(value: unknown): SyncStateV2 {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error("Sync payload must be an object")
    }
    const record = value as Record<string, unknown>
    if (record.version !== 2) throw new Error("Unsupported sync payload version")
    if (record.mode !== "replace") throw new Error("Sync payload mode must be replace")
    const rev = record.rev
    if (typeof rev !== "number" || !Number.isSafeInteger(rev) || rev < 0) {
        throw new Error("Sync payload rev must be a non-negative integer")
    }
    if (!Array.isArray(record.sources)) throw new Error("Sync payload sources must be an array")
    if (record.sources.length > MAX_SYNC_SOURCES) {
        throw new Error(`Sync payload cannot contain more than ${MAX_SYNC_SOURCES} sources`)
    }
    const sources = record.sources.map((source) => normalizeSyncSourceItem(source))
    const seen = new Set<string>()
    for (const source of sources) {
        if (seen.has(source.id)) throw new Error(`Duplicate sync source id: ${source.id}`)
        seen.add(source.id)
    }
    const payload: SyncStateV2 = { version: 2, mode: "replace", rev, sources }
    if (payloadByteLength(payload) > MAX_SYNC_PAYLOAD_BYTES) {
        throw new Error("Sync payload is too large")
    }
    return payload
}

export function validateAnySyncPayload(value: unknown): SyncPayload {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error("Sync payload must be an object")
    }
    const version = (value as Record<string, unknown>).version
    if (version === 1) return validateSyncPayload(value)
    if (version === 2) return validateSyncStateV2(value)
    throw new Error("Unsupported sync payload version")
}

export function validateSyncPayload(value: unknown): SyncPayloadV1 {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error("Sync payload must be an object")
    }
    const record = value as Record<string, unknown>
    if (record.version !== 1) throw new Error("Unsupported sync payload version")
    if (!Array.isArray(record.sources)) throw new Error("Sync payload sources must be an array")
    if (record.sources.length === 0) {
        throw new Error("Sync payload must contain at least one source")
    }
    if (record.sources.length > MAX_SYNC_SOURCES) {
        throw new Error(`Sync payload cannot contain more than ${MAX_SYNC_SOURCES} sources`)
    }
    const sources = record.sources.map((source) => normalizeSourceDraft(source))
    const payload: SyncPayloadV1 = { version: 1, sources }
    if (payloadByteLength(payload) > MAX_SYNC_PAYLOAD_BYTES) {
        throw new Error("Sync payload is too large")
    }
    return payload
}

export function validatePairEnvelope(value: unknown): PairPayloadEnvelope {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error("Pair envelope must be an object")
    }
    const record = value as Record<string, unknown>
    if (record.encrypted === true) {
        if (record.alg !== "xchacha20poly1305") {
            throw new Error("Unsupported pair envelope encryption algorithm")
        }
        const nonce = record.nonce
        const ciphertext = record.ciphertext
        if (typeof nonce !== "string" || !BASE64URL_PATTERN.test(nonce) || nonce.length !== 32) {
            throw new Error("Pair envelope nonce must be a base64url 24-byte nonce")
        }
        if (
            typeof ciphertext !== "string" ||
            !BASE64URL_PATTERN.test(ciphertext) ||
            ciphertext.length < 22
        ) {
            throw new Error("Pair envelope ciphertext is invalid")
        }
        if (ciphertext.length > MAX_ENCRYPTED_CIPHERTEXT_CHARS) {
            throw new Error("Pair envelope ciphertext is too large")
        }
        return { encrypted: true, alg: "xchacha20poly1305", nonce, ciphertext }
    }
    if (record.encrypted === false) {
        return { encrypted: false, payload: validateSyncPayload(record.payload) }
    }
    throw new Error("Pair envelope must declare encrypted: true or false")
}

export function buildSyncUrl(baseUrl: string, code: string, keyBase64Url?: string): string {
    const normalized = normalizePairCode(code)
    if (!isValidPairCode(normalized)) throw new Error("Invalid pair code")
    const base = (baseUrl || "").trim().replace(/\/+$/, "") || DEFAULT_SYNC_API_URL
    let url = `${base}/sync/${normalized}`
    if (keyBase64Url) {
        const key = keyBase64Url.trim()
        if (!BASE64URL_PATTERN.test(key)) throw new Error("Invalid sync key")
        url += `#k=${key}`
    }
    return url
}

export function inspectSyncHashKey(hash: string): SyncHashKeyState {
    const raw = (hash || "").trim().replace(/^#/, "")
    if (!raw) return { status: "absent" }
    let candidate = raw
    if (raw.includes("=")) {
        const params = new URLSearchParams(raw)
        if (!params.has("key") && !params.has("k")) return { status: "absent" }
        candidate = params.has("key") ? (params.get("key") ?? "") : (params.get("k") ?? "")
    }
    const key = candidate.trim()
    if (!key || !BASE64URL_PATTERN.test(key)) return { status: "invalid" }
    return { status: "valid", key }
}

export function parseSyncHashKey(hash: string): string | null {
    const state = inspectSyncHashKey(hash)
    return state.status === "valid" ? state.key : null
}
