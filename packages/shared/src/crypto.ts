import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import type { EncryptedEnvelope, SyncPayload, SyncPayloadV1 } from "./sync"
import { MAX_ENCRYPTED_CIPHERTEXT_CHARS, validateAnySyncPayload, validateSyncPayload } from "./sync"

export const SYNC_KEY_BYTES = 32
export const XCHACHA_NONCE_BYTES = 24

export type SyncDirection = "tv->phone" | "phone->tv"

export type SyncCryptoContext = {
    direction: SyncDirection
    rev?: number
}

const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
const BASE64URL_LOOKUP: Record<string, number> = {}
for (let i = 0; i < BASE64URL_ALPHABET.length; i++) {
    BASE64URL_LOOKUP[BASE64URL_ALPHABET[i]] = i
}

const FIXED_WRITE_TOKEN_NONCE = new TextEncoder().encode("vexontv-write-token-v1!!")
const WRITE_TOKEN_AAD = new TextEncoder().encode("vexontv-pair-write-token-v1")
const WRITE_TOKEN_BYTES = 16

function randomBytes(length: number): Uint8Array {
    const bytes = new Uint8Array(length)
    globalThis.crypto.getRandomValues(bytes)
    return bytes
}

function assertKey(key: Uint8Array): void {
    if (!(key instanceof Uint8Array) || key.length !== SYNC_KEY_BYTES) {
        throw new Error(`Sync key must be ${SYNC_KEY_BYTES} bytes`)
    }
}

function contextAad(context?: SyncCryptoContext): Uint8Array | undefined {
    if (!context) return undefined
    const canonical =
        context.rev !== undefined
            ? `vexontv-sync|${context.direction}|${context.rev}`
            : `vexontv-sync|${context.direction}`
    return new TextEncoder().encode(canonical)
}

function assertContextRev(payload: SyncPayload, context?: SyncCryptoContext): void {
    if (context?.rev === undefined) return
    if (payload.version === 2 && payload.rev !== context.rev) {
        throw new Error("Sync payload revision mismatch")
    }
}

export function generateSyncKey(): Uint8Array {
    return randomBytes(SYNC_KEY_BYTES)
}

export function derivePairWriteToken(key: Uint8Array): string {
    assertKey(key)
    const cipher = xchacha20poly1305(key, FIXED_WRITE_TOKEN_NONCE, WRITE_TOKEN_AAD)
    const tokenBytes = cipher.encrypt(new Uint8Array(WRITE_TOKEN_BYTES))
    return encodeBase64Url(tokenBytes)
}

export function encodeBase64Url(bytes: Uint8Array): string {
    let out = ""
    let i = 0
    for (; i + 2 < bytes.length; i += 3) {
        const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
        out +=
            BASE64URL_ALPHABET[(n >> 18) & 63] +
            BASE64URL_ALPHABET[(n >> 12) & 63] +
            BASE64URL_ALPHABET[(n >> 6) & 63] +
            BASE64URL_ALPHABET[n & 63]
    }
    const remaining = bytes.length - i
    if (remaining === 1) {
        const n = bytes[i] << 16
        out += BASE64URL_ALPHABET[(n >> 18) & 63] + BASE64URL_ALPHABET[(n >> 12) & 63]
    } else if (remaining === 2) {
        const n = (bytes[i] << 16) | (bytes[i + 1] << 8)
        out +=
            BASE64URL_ALPHABET[(n >> 18) & 63] +
            BASE64URL_ALPHABET[(n >> 12) & 63] +
            BASE64URL_ALPHABET[(n >> 6) & 63]
    }
    return out
}

export function decodeBase64Url(value: string): Uint8Array {
    if (typeof value !== "string") throw new Error("Invalid base64url string")
    const clean = value.trim()
    if (!/^[A-Za-z0-9_-]*$/.test(clean) || clean.length % 4 === 1) {
        throw new Error("Invalid base64url string")
    }
    if (clean.length > 0) {
        const last = BASE64URL_LOOKUP[clean[clean.length - 1]]
        if (clean.length % 4 === 2 && (last & 0x0f) !== 0) {
            throw new Error("Invalid base64url string")
        }
        if (clean.length % 4 === 3 && (last & 0x03) !== 0) {
            throw new Error("Invalid base64url string")
        }
    }
    const out = new Uint8Array(Math.floor((clean.length * 6) / 8))
    let buffer = 0
    let bits = 0
    let index = 0
    for (const char of clean) {
        const digit = BASE64URL_LOOKUP[char]
        if (digit === undefined) throw new Error("Invalid base64url string")
        buffer = (buffer << 6) | digit
        bits += 6
        if (bits >= 8) {
            bits -= 8
            out[index++] = (buffer >> bits) & 0xff
            buffer &= bits === 0 ? 0 : (1 << bits) - 1
        }
    }
    return out
}

export function encryptSyncPayload(
    payload: SyncPayload,
    key: Uint8Array,
    context?: SyncCryptoContext,
): EncryptedEnvelope {
    assertKey(key)
    const normalized = validateAnySyncPayload(payload)
    assertContextRev(normalized, context)
    const nonce = randomBytes(XCHACHA_NONCE_BYTES)
    const data = new TextEncoder().encode(JSON.stringify(normalized))
    const aad = contextAad(context)
    const ciphertext = xchacha20poly1305(key, nonce, aad).encrypt(data)
    return {
        encrypted: true,
        alg: "xchacha20poly1305",
        nonce: encodeBase64Url(nonce),
        ciphertext: encodeBase64Url(ciphertext),
    }
}

export function decryptAnySyncPayload(
    envelope: EncryptedEnvelope,
    key: Uint8Array,
    context?: SyncCryptoContext,
): SyncPayload {
    assertKey(key)
    if (!envelope || envelope.encrypted !== true || envelope.alg !== "xchacha20poly1305") {
        throw new Error("Unsupported sync envelope")
    }
    if (typeof envelope.nonce !== "string" || typeof envelope.ciphertext !== "string") {
        throw new Error("Invalid sync envelope")
    }
    if (envelope.ciphertext.length > MAX_ENCRYPTED_CIPHERTEXT_CHARS) {
        throw new Error("Invalid sync envelope")
    }
    const nonce = decodeBase64Url(envelope.nonce)
    if (nonce.length !== XCHACHA_NONCE_BYTES) throw new Error("Invalid sync nonce length")
    const ciphertext = decodeBase64Url(envelope.ciphertext)
    const aad = contextAad(context)
    let plaintext: Uint8Array
    try {
        plaintext = xchacha20poly1305(key, nonce, aad).decrypt(ciphertext)
    } catch {
        throw new Error("Unable to decrypt sync payload: authentication failed")
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(new TextDecoder().decode(plaintext))
    } catch {
        throw new Error("Sync payload is not valid JSON")
    }
    const payload = validateAnySyncPayload(parsed)
    assertContextRev(payload, context)
    return payload
}

export function decryptSyncPayload(
    envelope: EncryptedEnvelope,
    key: Uint8Array,
    context?: SyncCryptoContext,
): SyncPayloadV1 {
    const payload = decryptAnySyncPayload(envelope, key, context)
    if (payload.version !== 1) {
        throw new Error("Unsupported sync payload version")
    }
    return validateSyncPayload(payload)
}
