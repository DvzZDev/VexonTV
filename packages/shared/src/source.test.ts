import { describe, expect, it } from "vitest"
import {
    hostOf,
    isValidMac,
    normalizeSourceDraft,
    originOf,
    parseAuto,
    parseLiveUrl,
    parsePortal,
    parseXtreamUrl,
} from "./source"

describe("URL parsing", () => {
    it("originOf and hostOf extract origins and hosts", () => {
        expect(originOf("https://example.com:8080/a/b?x=1")).toBe("https://example.com:8080")
        expect(originOf("bad")).toBeNull()
        expect(hostOf("https://example.com:8080/a/b")).toBe("example.com:8080")
        expect(hostOf("")).toBe("Lista")
    })

    it("parseXtreamUrl accepts portal PHP URLs and rejects others", () => {
        expect(
            parseXtreamUrl("http://panel.example:8080/player_api.php?username=u%20s&password=p%2B"),
        ).toEqual({ origin: "http://panel.example:8080", user: "u s", pass: "p+" })
        expect(parseXtreamUrl("http://panel.example/list.m3u")).toBeNull()
        expect(parseXtreamUrl("http://panel.example/get.php?username=u")).toBeNull()
        expect(parseXtreamUrl("")).toBeNull()
    })

    it("parsePortal falls back to origin and credentials", () => {
        expect(parsePortal("http://panel.example/get.php?username=u&password=p", "u", "p")).toEqual(
            { origin: "http://panel.example", user: "u", pass: "p" },
        )
        expect(parsePortal("http://panel.example/x", "u", "p")).toEqual({
            origin: "http://panel.example",
            user: "u",
            pass: "p",
        })
        expect(parsePortal("http://panel.example/x", "", "p")).toBeNull()
        expect(parsePortal("not a url", "u", "p")).toBeNull()
    })

    it("parseLiveUrl parses live stream URLs", () => {
        expect(parseLiveUrl("http://panel.example/live/u%20s/p%2B/12.m3u8")).toEqual({
            origin: "http://panel.example",
            user: "u s",
            pass: "p+",
            id: "12",
        })
        expect(parseLiveUrl("http://panel.example/movie/u/p/1.mp4")).toBeNull()
    })
})

describe("MAC validation", () => {
    it("accepts valid MACs with whitespace and mixed case", () => {
        expect(isValidMac("AA:BB:CC:DD:EE:FF")).toBe(true)
        expect(isValidMac(" aa:bb:cc:dd:ee:ff ")).toBe(true)
    })

    it("rejects malformed MACs", () => {
        expect(isValidMac("AA:BB:CC:DD:EE")).toBe(false)
        expect(isValidMac("GG:BB:CC:DD:EE:FF")).toBe(false)
        expect(isValidMac("")).toBe(false)
    })
})

describe("parseAuto", () => {
    it("detects M3U text, M3U URL, Xtream URL, Xtream creds and Stalker", () => {
        expect(parseAuto("  #EXTM3U\n#EXTINF:-1,A\nhttp://x/a  ", "Mi lista")).toEqual({
            list: {
                kind: "m3u",
                source: "text",
                text: "#EXTM3U\n#EXTINF:-1,A\nhttp://x/a",
                name: "Mi lista",
            },
        })
        expect(parseAuto("http://panel.example/list.m3u")).toEqual({
            list: {
                kind: "m3u",
                source: "url",
                url: "http://panel.example/list.m3u",
                name: "panel.example",
            },
        })
        expect(parseAuto("http://panel.example/get.php?username=u&password=p")).toEqual({
            list: {
                kind: "xtream",
                source: "url",
                url: "http://panel.example/get.php?username=u&password=p",
                name: "panel.example",
                user: "u",
                pass: "p",
                origin: "http://panel.example",
            },
        })
        expect(parseAuto("http://panel.example\nusuario: u\nclave: p", "Panel")).toEqual({
            list: {
                kind: "xtream",
                source: "creds",
                origin: "http://panel.example",
                user: "u",
                pass: "p",
                name: "Panel",
            },
        })
        expect(parseAuto("http://portal.example/c/\nmac aa:bb:cc:dd:ee:ff")).toEqual({
            list: {
                kind: "stalker",
                source: "mac",
                mac: "AA:BB:CC:DD:EE:FF",
                origin: "http://portal.example",
                name: "portal.example",
            },
        })
    })

    it("returns descriptive errors for empty or unknown text", () => {
        expect(parseAuto("   ")).toEqual({
            error: "Paste the address, the credentials or the playlist text",
        })
        expect(parseAuto("hola")).toEqual({
            error: "No playlist, portal or MAC found in that text",
        })
    })
})

describe("normalizeSourceDraft", () => {
    it("normalizes M3U URL and text drafts", () => {
        expect(
            normalizeSourceDraft({
                kind: " m3u ",
                source: " url ",
                url: "  http://panel.example/list.m3u  ",
                name: "  My list  ",
            }),
        ).toEqual({
            kind: "m3u",
            source: "url",
            name: "My list",
            url: "http://panel.example/list.m3u",
        })
        expect(
            normalizeSourceDraft({ kind: "m3u", text: " #EXTM3U\n#EXTINF:-1,A\nhttp://x/a " }),
        ).toEqual({
            kind: "m3u",
            source: "text",
            name: "Pasted list",
            text: "#EXTM3U\n#EXTINF:-1,A\nhttp://x/a",
        })
        expect(normalizeSourceDraft({ kind: "m3u", url: "http://panel.example/list.m3u" })).toEqual(
            {
                kind: "m3u",
                source: "url",
                name: "panel.example",
                url: "http://panel.example/list.m3u",
            },
        )
    })

    it("normalizes Xtream drafts and trims credentials", () => {
        expect(
            normalizeSourceDraft({
                kind: "xtream",
                origin: " http://panel.example ",
                user: " user ",
                pass: " pass ",
            }),
        ).toEqual({
            kind: "xtream",
            source: "creds",
            origin: "http://panel.example",
            user: "user",
            pass: "pass",
            name: "panel.example",
        })
        expect(
            normalizeSourceDraft({
                kind: "xtream",
                source: "url",
                url: " http://panel.example/get.php?username=u&password=p ",
                origin: "http://panel.example",
                user: "u",
                pass: "p",
                name: "Panel",
            }),
        ).toEqual({
            kind: "xtream",
            source: "url",
            url: "http://panel.example/get.php?username=u&password=p",
            origin: "http://panel.example",
            user: "u",
            pass: "p",
            name: "Panel",
        })
    })

    it("normalizes Stalker drafts and uppercases MAC", () => {
        expect(
            normalizeSourceDraft({
                kind: "stalker",
                origin: " http://portal.example ",
                mac: " aa:bb:cc:dd:ee:ff ",
            }),
        ).toEqual({
            kind: "stalker",
            source: "mac",
            origin: "http://portal.example",
            mac: "AA:BB:CC:DD:EE:FF",
            name: "portal.example",
        })
    })

    it("rejects invalid drafts with descriptive errors", () => {
        expect(() => normalizeSourceDraft(null)).toThrow("Source must be an object")
        expect(() => normalizeSourceDraft([])).toThrow("Source must be an object")
        expect(() => normalizeSourceDraft({ kind: "ftp" })).toThrow(
            "Source kind must be m3u, xtream or stalker",
        )
        expect(() => normalizeSourceDraft({ kind: "m3u" })).toThrow(
            "M3U source needs a playlist URL or text",
        )
        expect(() => normalizeSourceDraft({ kind: "xtream", user: "u", pass: "p" })).toThrow(
            "Xtream source needs a portal origin",
        )
        expect(() =>
            normalizeSourceDraft({ kind: "xtream", origin: "http://x", pass: "p" }),
        ).toThrow("Xtream source needs a username")
        expect(() =>
            normalizeSourceDraft({ kind: "xtream", origin: "http://x", user: "u" }),
        ).toThrow("Xtream source needs a password")
        expect(() => normalizeSourceDraft({ kind: "stalker", mac: "AA:BB:CC:DD:EE:FF" })).toThrow(
            "Stalker source needs a portal origin",
        )
        expect(() =>
            normalizeSourceDraft({ kind: "stalker", origin: "http://x", mac: "nope" }),
        ).toThrow("Stalker source needs a valid MAC address")
        expect(() => normalizeSourceDraft({ kind: "m3u", url: 42 })).toThrow(
            'Source field "url" must be a string',
        )
        expect(() => normalizeSourceDraft({ kind: "m3u", url: "javascript:alert(1)" })).toThrow(
            "M3U playlist URL must start with http:// or https://",
        )
        expect(() =>
            normalizeSourceDraft({
                kind: "xtream",
                origin: "ftp://panel.example",
                user: "u",
                pass: "p",
            }),
        ).toThrow("Xtream portal origin must start with http:// or https://")
        expect(() =>
            normalizeSourceDraft({
                kind: "stalker",
                origin: "not-a-url",
                mac: "AA:BB:CC:DD:EE:FF",
            }),
        ).toThrow("Stalker portal origin must start with http:// or https://")
    })
})
