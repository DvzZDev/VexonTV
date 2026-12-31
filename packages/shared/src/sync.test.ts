import { describe, expect, it } from "vitest"
import {
    buildSyncUrl,
    DEFAULT_SYNC_API_URL,
    formatPairCode,
    generatePairCode,
    inspectSyncHashKey,
    isValidPairCode,
    MAX_ENCRYPTED_CIPHERTEXT_CHARS,
    MAX_SYNC_PAYLOAD_BYTES,
    MAX_SYNC_SOURCES,
    normalizePairCode,
    normalizeSyncSourceItem,
    PAIR_CODE_ALPHABET,
    PAIR_CODE_LENGTH,
    PAIR_PAYLOAD_TTL_SECONDS,
    PAIR_SESSION_TTL_SECONDS,
    PAIR_WRITE_TOKEN_HEADER,
    parseSyncHashKey,
    validateAnySyncPayload,
    validatePairEnvelope,
    validateSyncPayload,
    validateSyncStateV2,
} from "./sync"

const VALID_KEY = "A".repeat(43)
const VALID_NONCE = "A".repeat(32)
const VALID_CIPHERTEXT = "A".repeat(22)

describe("sync constants", () => {
    it("matches the versioned QR sync contract", () => {
        expect(PAIR_CODE_LENGTH).toBe(6)
        expect(PAIR_CODE_ALPHABET).toBe("ABCDEFGHJKLMNPQRSTUVWXYZ23456789")
        expect(PAIR_SESSION_TTL_SECONDS).toBe(600)
        expect(PAIR_PAYLOAD_TTL_SECONDS).toBe(180)
        expect(MAX_SYNC_PAYLOAD_BYTES).toBe(1_200_000)
        expect(MAX_SYNC_SOURCES).toBe(20)
        expect(DEFAULT_SYNC_API_URL).toBe("https://vexontv.app")
        expect(PAIR_WRITE_TOKEN_HEADER).toBe("X-Pair-Token")
    })
})

describe("pair codes", () => {
    it("normalizes and validates codes", () => {
        expect(normalizePairCode(" abc-234 ")).toBe("ABC234")
        expect(isValidPairCode("ABC-234")).toBe(true)
        expect(isValidPairCode("ABC234")).toBe(true)
        expect(isValidPairCode("ABC-23")).toBe(false)
        expect(isValidPairCode("ABC-12O")).toBe(false)
        expect(isValidPairCode("ABC-120")).toBe(false)
        expect(isValidPairCode("ABC-123")).toBe(false)
    })

    it("formats codes as ABC-123", () => {
        expect(formatPairCode("abc123")).toBe("ABC-123")
        expect(formatPairCode(" ABC-123 ")).toBe("ABC-123")
        expect(formatPairCode("short")).toBe("SHORT")
    })

    it("generates unambiguous codes from the contract alphabet", () => {
        const valid = new RegExp(`^[${PAIR_CODE_ALPHABET}]{${PAIR_CODE_LENGTH}}$`)
        for (let i = 0; i < 50; i++) {
            const code = generatePairCode()
            expect(code).toMatch(valid)
            expect(code).not.toMatch(/[IO01]/)
        }
    })
})

describe("validateSyncPayload", () => {
    it("validates and normalizes sources", () => {
        const payload = validateSyncPayload({
            version: 1,
            sources: [
                { kind: "m3u", url: " http://panel.example/list.m3u " },
                { kind: "stalker", origin: "http://portal.example", mac: "aa:bb:cc:dd:ee:ff" },
            ],
        })
        expect(payload).toEqual({
            version: 1,
            sources: [
                {
                    kind: "m3u",
                    source: "url",
                    name: "panel.example",
                    url: "http://panel.example/list.m3u",
                },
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

    it("rejects unsupported versions and malformed payloads", () => {
        expect(() => validateSyncPayload(null)).toThrow("Sync payload must be an object")
        expect(() => validateSyncPayload({ version: 2, sources: [] })).toThrow(
            "Unsupported sync payload version",
        )
        expect(() => validateSyncPayload({ version: 1, sources: "nope" })).toThrow(
            "Sync payload sources must be an array",
        )
        expect(() => validateSyncPayload({ version: 1, sources: [] })).toThrow(
            "Sync payload must contain at least one source",
        )
        expect(() => validateSyncPayload({ version: 1, sources: [{ kind: "m3u" }] })).toThrow(
            "M3U source needs a playlist URL or text",
        )
    })

    it("enforces the source count limit", () => {
        const sources = Array.from({ length: MAX_SYNC_SOURCES + 1 }, () => ({
            kind: "m3u",
            url: "http://panel.example/list.m3u",
        }))
        expect(() => validateSyncPayload({ version: 1, sources })).toThrow(
            `Sync payload cannot contain more than ${MAX_SYNC_SOURCES} sources`,
        )
    })

    it("enforces the payload byte limit", () => {
        const chunk = "A".repeat(61_000)
        const sources = Array.from({ length: MAX_SYNC_SOURCES }, () => ({
            kind: "m3u",
            source: "text",
            text: chunk,
        }))
        expect(() => validateSyncPayload({ version: 1, sources })).toThrow(
            "Sync payload is too large",
        )
    })
})

describe("SyncStateV2", () => {
    it("allows an empty source list so all playlists can be deleted", () => {
        expect(validateSyncStateV2({ version: 2, mode: "replace", rev: 0, sources: [] })).toEqual({
            version: 2,
            mode: "replace",
            rev: 0,
            sources: [],
        })
    })

    it("normalizes sources with ids and optional channelCount", () => {
        expect(
            validateSyncStateV2({
                version: 2,
                mode: "replace",
                rev: 3,
                sources: [
                    {
                        id: " src-1 ",
                        kind: "m3u",
                        url: "http://panel.example/list.m3u",
                        channelCount: 120,
                    },
                    {
                        id: "src-2",
                        kind: "m3u",
                        source: "text",
                        name: "Big list",
                        textOmitted: true,
                        channelCount: 900,
                    },
                ],
            }),
        ).toEqual({
            version: 2,
            mode: "replace",
            rev: 3,
            sources: [
                {
                    id: "src-1",
                    kind: "m3u",
                    source: "url",
                    name: "panel.example",
                    url: "http://panel.example/list.m3u",
                    channelCount: 120,
                },
                {
                    id: "src-2",
                    kind: "m3u",
                    source: "text",
                    name: "Big list",
                    textOmitted: true,
                    channelCount: 900,
                },
            ],
        })
    })

    it("rejects duplicate ids, invalid rev, bad mode and bad sources", () => {
        expect(() =>
            validateSyncStateV2({
                version: 2,
                mode: "replace",
                rev: 0,
                sources: [
                    { id: "same", kind: "m3u", url: "http://panel.example/a.m3u" },
                    { id: "same", kind: "m3u", url: "http://panel.example/b.m3u" },
                ],
            }),
        ).toThrow("Duplicate sync source id: same")
        expect(() =>
            validateSyncStateV2({ version: 2, mode: "replace", rev: -1, sources: [] }),
        ).toThrow("Sync payload rev must be a non-negative integer")
        expect(() =>
            validateSyncStateV2({ version: 2, mode: "merge", rev: 0, sources: [] }),
        ).toThrow("Sync payload mode must be replace")
        expect(() =>
            validateSyncStateV2({ version: 2, mode: "replace", rev: 0, sources: "nope" }),
        ).toThrow("Sync payload sources must be an array")
        expect(() =>
            validateSyncStateV2({
                version: 2,
                mode: "replace",
                rev: 0,
                sources: [{ id: "", kind: "m3u", url: "http://panel.example/a.m3u" }],
            }),
        ).toThrow("Sync source id is required")
        expect(() =>
            normalizeSyncSourceItem({
                id: "x".repeat(121),
                kind: "m3u",
                url: "http://panel.example/a.m3u",
            }),
        ).toThrow("Sync source id cannot exceed 120 characters")
    })

    it("rejects prototype-pollution keys and unsafe source ids", () => {
        for (const id of ["__proto__", "constructor", "prototype"]) {
            expect(() =>
                normalizeSyncSourceItem({
                    id,
                    kind: "m3u",
                    url: "http://panel.example/list.m3u",
                }),
            ).toThrow("Sync source id is not allowed")
        }
        for (const id of ["bad id", "bad/id", "bad!id", "bad\nid", "bad&#id"]) {
            expect(() =>
                normalizeSyncSourceItem({
                    id,
                    kind: "m3u",
                    url: "http://panel.example/list.m3u",
                }),
            ).toThrow("Sync source id contains invalid characters")
        }
        expect(
            normalizeSyncSourceItem({
                id: "src_1.test:abc-DEF",
                kind: "m3u",
                url: "http://panel.example/list.m3u",
            }).id,
        ).toBe("src_1.test:abc-DEF")
    })

    it("rejects more than the maximum number of sources", () => {
        const sources = Array.from({ length: MAX_SYNC_SOURCES + 1 }, (_, index) => ({
            id: `src-${index}`,
            kind: "m3u",
            url: "http://panel.example/list.m3u",
        }))
        expect(() => validateSyncStateV2({ version: 2, mode: "replace", rev: 0, sources })).toThrow(
            `Sync payload cannot contain more than ${MAX_SYNC_SOURCES} sources`,
        )
    })

    it("dispatches v1 and v2 payloads through validateAnySyncPayload", () => {
        const v1 = validateAnySyncPayload({
            version: 1,
            sources: [{ kind: "m3u", url: "http://panel.example/list.m3u" }],
        })
        expect(v1.version).toBe(1)
        const v2 = validateAnySyncPayload({
            version: 2,
            mode: "replace",
            rev: 1,
            sources: [],
        })
        expect(v2).toEqual({ version: 2, mode: "replace", rev: 1, sources: [] })
        expect(() => validateAnySyncPayload({ version: 3 })).toThrow(
            "Unsupported sync payload version",
        )
    })
})

describe("validatePairEnvelope", () => {
    it("accepts encrypted envelopes", () => {
        expect(
            validatePairEnvelope({
                encrypted: true,
                alg: "xchacha20poly1305",
                nonce: VALID_NONCE,
                ciphertext: VALID_CIPHERTEXT,
            }),
        ).toEqual({
            encrypted: true,
            alg: "xchacha20poly1305",
            nonce: VALID_NONCE,
            ciphertext: VALID_CIPHERTEXT,
        })
    })

    it("accepts plain envelopes after payload validation", () => {
        expect(
            validatePairEnvelope({
                encrypted: false,
                payload: {
                    version: 1,
                    sources: [{ kind: "m3u", url: "http://panel.example/list.m3u" }],
                },
            }),
        ).toEqual({
            encrypted: false,
            payload: {
                version: 1,
                sources: [
                    {
                        kind: "m3u",
                        source: "url",
                        name: "panel.example",
                        url: "http://panel.example/list.m3u",
                    },
                ],
            },
        })
    })

    it("rejects malformed envelopes", () => {
        expect(() => validatePairEnvelope(null)).toThrow("Pair envelope must be an object")
        expect(() => validatePairEnvelope({ encrypted: "yes" })).toThrow(
            "Pair envelope must declare encrypted: true or false",
        )
        expect(() =>
            validatePairEnvelope({
                encrypted: true,
                alg: "aes-gcm",
                nonce: VALID_NONCE,
                ciphertext: VALID_CIPHERTEXT,
            }),
        ).toThrow("Unsupported pair envelope encryption algorithm")
        expect(() =>
            validatePairEnvelope({
                encrypted: true,
                alg: "xchacha20poly1305",
                nonce: "short",
                ciphertext: VALID_CIPHERTEXT,
            }),
        ).toThrow("Pair envelope nonce must be a base64url 24-byte nonce")
        expect(() =>
            validatePairEnvelope({
                encrypted: true,
                alg: "xchacha20poly1305",
                nonce: VALID_NONCE,
                ciphertext: "short",
            }),
        ).toThrow("Pair envelope ciphertext is invalid")
        expect(() =>
            validatePairEnvelope({
                encrypted: true,
                alg: "xchacha20poly1305",
                nonce: VALID_NONCE,
                ciphertext: "A".repeat(MAX_ENCRYPTED_CIPHERTEXT_CHARS + 1),
            }),
        ).toThrow("Pair envelope ciphertext is too large")
    })
})

describe("sync URLs and hash keys", () => {
    it("builds sync URLs with the key in the fragment", () => {
        expect(buildSyncUrl("https://vexontv.app/", "abc-234", VALID_KEY)).toBe(
            `https://vexontv.app/sync/ABC234#k=${VALID_KEY}`,
        )
        expect(buildSyncUrl("https://sync.example/base", "ABC234")).toBe(
            "https://sync.example/base/sync/ABC234",
        )
        expect(buildSyncUrl("", "ABC-234", VALID_KEY)).toBe(
            `${DEFAULT_SYNC_API_URL}/sync/ABC234#k=${VALID_KEY}`,
        )
        expect(() => buildSyncUrl(DEFAULT_SYNC_API_URL, "bad")).toThrow("Invalid pair code")
        expect(() => buildSyncUrl(DEFAULT_SYNC_API_URL, "ABC-234", "not a key")).toThrow(
            "Invalid sync key",
        )
    })

    it("parses bare and key= hash fragments", () => {
        expect(parseSyncHashKey(`#${VALID_KEY}`)).toBe(VALID_KEY)
        expect(parseSyncHashKey(`#key=${VALID_KEY}`)).toBe(VALID_KEY)
        expect(parseSyncHashKey(`k=${VALID_KEY}`)).toBe(VALID_KEY)
        expect(parseSyncHashKey("")).toBeNull()
        expect(parseSyncHashKey("#")).toBeNull()
        expect(parseSyncHashKey("#key=not valid")).toBeNull()
    })

    it("inspects hash keys as absent, valid, or invalid", () => {
        expect(inspectSyncHashKey("")).toEqual({ status: "absent" })
        expect(inspectSyncHashKey("#")).toEqual({ status: "absent" })
        expect(inspectSyncHashKey("   ")).toEqual({ status: "absent" })
        expect(inspectSyncHashKey("#other=value")).toEqual({ status: "absent" })
        expect(inspectSyncHashKey(`#${VALID_KEY}`)).toEqual({
            status: "valid",
            key: VALID_KEY,
        })
        expect(inspectSyncHashKey(`#key=${VALID_KEY}`)).toEqual({
            status: "valid",
            key: VALID_KEY,
        })
        expect(inspectSyncHashKey(`k=${VALID_KEY}`)).toEqual({
            status: "valid",
            key: VALID_KEY,
        })
        expect(inspectSyncHashKey("#key=not valid")).toEqual({ status: "invalid" })
        expect(inspectSyncHashKey("#k=")).toEqual({ status: "invalid" })
        expect(inspectSyncHashKey("#bad key")).toEqual({ status: "invalid" })
    })
})
