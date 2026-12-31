import { describe, expect, it } from "vitest"
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import {
    decodeBase64Url,
    decryptAnySyncPayload,
    decryptSyncPayload,
    derivePairWriteToken,
    encodeBase64Url,
    encryptSyncPayload,
    generateSyncKey,
    SYNC_KEY_BYTES,
    XCHACHA_NONCE_BYTES,
} from "./crypto"
import { MAX_ENCRYPTED_CIPHERTEXT_CHARS, type SyncPayloadV1, type SyncStateV2 } from "./sync"

const PAYLOAD: SyncPayloadV1 = {
    version: 1,
    sources: [
        {
            kind: "m3u",
            source: "url",
            name: "panel.example",
            url: "http://panel.example/list.m3u",
        },
        {
            kind: "xtream",
            source: "creds",
            name: "panel.example",
            origin: "http://panel.example",
            user: "user",
            pass: "pass",
        },
    ],
}

describe("sync crypto constants", () => {
    it("matches the E2EE contract", () => {
        expect(SYNC_KEY_BYTES).toBe(32)
        expect(XCHACHA_NONCE_BYTES).toBe(24)
    })
})

describe("base64url", () => {
    it("encodes without padding using the url-safe alphabet", () => {
        expect(encodeBase64Url(new Uint8Array([]))).toBe("")
        expect(encodeBase64Url(new TextEncoder().encode("hello"))).toBe("aGVsbG8")
        expect(encodeBase64Url(new Uint8Array([0xfb, 0xff, 0xbf]))).toBe("-_-_")
    })

    it("round-trips every byte length", () => {
        for (let length = 0; length <= 40; length++) {
            const bytes = new Uint8Array(length)
            for (let i = 0; i < length; i++) bytes[i] = (i * 37 + length) & 0xff
            const encoded = encodeBase64Url(bytes)
            expect(encoded).not.toContain("=")
            expect(decodeBase64Url(encoded)).toEqual(bytes)
        }
    })

    it("rejects malformed input", () => {
        expect(() => decodeBase64Url("not valid!")).toThrow("Invalid base64url string")
        expect(() => decodeBase64Url("a")).toThrow("Invalid base64url string")
        expect(() => decodeBase64Url(null as never)).toThrow("Invalid base64url string")
        expect(() => decodeBase64Url(42 as never)).toThrow("Invalid base64url string")
    })

    it("rejects padded or non-canonical input", () => {
        expect(() => decodeBase64Url("aGVsbG8=")).toThrow("Invalid base64url string")
        expect(() => decodeBase64Url("A=")).toThrow("Invalid base64url string")
        expect(() => decodeBase64Url("AB")).toThrow("Invalid base64url string")
        expect(() => decodeBase64Url("AAB")).toThrow("Invalid base64url string")
        expect(decodeBase64Url("AA")).toEqual(new Uint8Array([0]))
        expect(decodeBase64Url("AAA")).toEqual(new Uint8Array([0, 0]))
    })
})

describe("derivePairWriteToken", () => {
    it("derives a deterministic 43-character base64url token from the key", () => {
        const key = generateSyncKey()
        const first = derivePairWriteToken(key)
        const second = derivePairWriteToken(key)
        expect(first).toBe(second)
        expect(first).toHaveLength(43)
        expect(first).toMatch(/^[A-Za-z0-9_-]+$/)
        expect(first).not.toContain("=")
        expect(decodeBase64Url(first)).toHaveLength(32)
        expect(derivePairWriteToken(generateSyncKey())).not.toBe(first)
        expect(() => derivePairWriteToken(new Uint8Array(16))).toThrow("Sync key must be 32 bytes")
    })
})

describe("sync keys and payloads", () => {
    it("generates 32-byte random keys", () => {
        const first = generateSyncKey()
        const second = generateSyncKey()
        expect(first).toBeInstanceOf(Uint8Array)
        expect(first).toHaveLength(SYNC_KEY_BYTES)
        expect(second).toHaveLength(SYNC_KEY_BYTES)
        expect(Array.from(first)).not.toEqual(Array.from(second))
    })

    it("encrypts and decrypts a payload round-trip", () => {
        const key = generateSyncKey()
        const envelope = encryptSyncPayload(PAYLOAD, key)
        expect(envelope.encrypted).toBe(true)
        expect(envelope.alg).toBe("xchacha20poly1305")
        expect(decodeBase64Url(envelope.nonce)).toHaveLength(XCHACHA_NONCE_BYTES)
        expect(envelope.ciphertext.length).toBeGreaterThan(0)
        expect(decryptSyncPayload(envelope, key)).toEqual(PAYLOAD)
    })

    it("normalizes and validates payloads before encrypting and after decrypting", () => {
        const key = generateSyncKey()
        const envelope = encryptSyncPayload(
            {
                version: 1,
                sources: [
                    {
                        kind: "stalker",
                        source: "mac",
                        origin: " http://portal.example ",
                        mac: " aa:bb:cc:dd:ee:ff ",
                    },
                ],
            },
            key,
        )
        expect(decryptSyncPayload(envelope, key)).toEqual({
            version: 1,
            sources: [
                {
                    kind: "stalker",
                    source: "mac",
                    name: "portal.example",
                    origin: "http://portal.example",
                    mac: "AA:BB:CC:DD:EE:FF",
                },
            ],
        })
    })

    it("encrypts and decrypts a v2 sync state round-trip", () => {
        const key = generateSyncKey()
        const state: SyncStateV2 = {
            version: 2,
            mode: "replace",
            rev: 4,
            sources: [
                {
                    id: "src-1",
                    kind: "m3u",
                    source: "text",
                    name: "Big list",
                    textOmitted: true,
                    channelCount: 42,
                },
            ],
        }
        const envelope = encryptSyncPayload(state, key)
        expect(decryptAnySyncPayload(envelope, key)).toEqual(state)
        expect(() => decryptSyncPayload(envelope, key)).toThrow("Unsupported sync payload version")
    })

    it("fails when ciphertext is tampered with", () => {
        const key = generateSyncKey()
        const envelope = encryptSyncPayload(PAYLOAD, key)
        const first = envelope.ciphertext[0]
        const replacement = first === "A" ? "B" : "A"
        const tampered = {
            ...envelope,
            ciphertext: replacement + envelope.ciphertext.slice(1),
        }
        expect(() => decryptSyncPayload(tampered, key)).toThrow(
            "Unable to decrypt sync payload: authentication failed",
        )
    })

    it("fails with the wrong key", () => {
        const envelope = encryptSyncPayload(PAYLOAD, generateSyncKey())
        expect(() => decryptSyncPayload(envelope, generateSyncKey())).toThrow(
            "Unable to decrypt sync payload: authentication failed",
        )
    })

    it("binds direction and revision as AAD and rejects reflection and replay", () => {
        const key = generateSyncKey()
        const state: SyncStateV2 = {
            version: 2,
            mode: "replace",
            rev: 3,
            sources: [],
        }
        const envelope = encryptSyncPayload(state, key, { direction: "tv->phone", rev: 3 })
        expect(decryptAnySyncPayload(envelope, key, { direction: "tv->phone", rev: 3 })).toEqual(
            state,
        )
        expect(() =>
            decryptAnySyncPayload(envelope, key, { direction: "phone->tv", rev: 3 }),
        ).toThrow("authentication failed")
        expect(() =>
            decryptAnySyncPayload(envelope, key, { direction: "tv->phone", rev: 4 }),
        ).toThrow("authentication failed")
        expect(() => decryptAnySyncPayload(envelope, key, { direction: "tv->phone" })).toThrow(
            "authentication failed",
        )
        expect(() => encryptSyncPayload(state, key, { direction: "phone->tv", rev: 4 })).toThrow(
            "Sync payload revision mismatch",
        )
        expect(
            decryptAnySyncPayload(
                encryptSyncPayload(state, key, { direction: "phone->tv", rev: 3 }),
                key,
                { direction: "phone->tv", rev: 3 },
            ),
        ).toEqual(state)
    })

    it("rejects a v2 payload whose embedded revision does not match the AAD context", () => {
        const key = generateSyncKey()
        const nonce = new Uint8Array(XCHACHA_NONCE_BYTES).fill(7)
        const state: SyncStateV2 = { version: 2, mode: "replace", rev: 4, sources: [] }
        const aad = new TextEncoder().encode("vexontv-sync|phone->tv|5")
        const ciphertext = xchacha20poly1305(key, nonce, aad).encrypt(
            new TextEncoder().encode(JSON.stringify(state)),
        )
        const envelope = {
            encrypted: true as const,
            alg: "xchacha20poly1305" as const,
            nonce: encodeBase64Url(nonce),
            ciphertext: encodeBase64Url(ciphertext),
        }
        expect(() =>
            decryptAnySyncPayload(envelope, key, { direction: "phone->tv", rev: 5 }),
        ).toThrow("Sync payload revision mismatch")
    })

    it("binds direction-only AAD for v1 payloads", () => {
        const key = generateSyncKey()
        const envelope = encryptSyncPayload(PAYLOAD, key, { direction: "phone->tv" })
        expect(decryptSyncPayload(envelope, key, { direction: "phone->tv" })).toEqual(PAYLOAD)
        expect(() => decryptSyncPayload(envelope, key, { direction: "tv->phone" })).toThrow(
            "authentication failed",
        )
        const withRev = encryptSyncPayload(PAYLOAD, key, { direction: "phone->tv", rev: 9 })
        expect(decryptSyncPayload(withRev, key, { direction: "phone->tv", rev: 9 })).toEqual(
            PAYLOAD,
        )
        expect(() => decryptSyncPayload(withRev, key, { direction: "phone->tv" })).toThrow(
            "authentication failed",
        )
    })

    it("rejects invalid keys and envelopes", () => {
        expect(() => encryptSyncPayload(PAYLOAD, new Uint8Array(16))).toThrow(
            "Sync key must be 32 bytes",
        )
        expect(() => decryptSyncPayload(null as never, generateSyncKey())).toThrow(
            "Unsupported sync envelope",
        )
        expect(() =>
            decryptSyncPayload(
                {
                    encrypted: true,
                    alg: "xchacha20poly1305",
                    nonce: encodeBase64Url(new Uint8Array(23)),
                    ciphertext: encodeBase64Url(new Uint8Array(18)),
                },
                generateSyncKey(),
            ),
        ).toThrow("Invalid sync nonce length")
        const key = generateSyncKey()
        const envelope = encryptSyncPayload(PAYLOAD, key)
        expect(() => decryptSyncPayload({ ...envelope, nonce: 123 as never }, key)).toThrow(
            "Invalid sync envelope",
        )
        expect(() => decryptSyncPayload({ ...envelope, ciphertext: null as never }, key)).toThrow(
            "Invalid sync envelope",
        )
        expect(() =>
            decryptSyncPayload(
                { ...envelope, ciphertext: "A".repeat(MAX_ENCRYPTED_CIPHERTEXT_CHARS + 1) },
                key,
            ),
        ).toThrow("Invalid sync envelope")
    })
})
