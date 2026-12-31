import { describe, expect, it } from "vitest"
import {
    decodeBase64Url,
    decryptAnySyncPayload,
    decryptSyncPayload,
    encodeBase64Url,
    encryptSyncPayload,
    generateSyncKey,
    SYNC_KEY_BYTES,
    XCHACHA_NONCE_BYTES,
} from "./crypto"
import type { SyncPayloadV1, SyncStateV2 } from "./sync"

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
    })
})
