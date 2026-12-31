import { describe, expect, it } from "vitest"
import {
    hostOf,
    isValidMac,
    normalizeSourceDraft,
    originOf,
    parseAuto,
    parseHttpUrl,
    parseLiveUrl,
    parsePortal,
    parseXtreamUrl,
    safeDecodeURIComponent,
} from "./source"

describe("URL parsing", () => {
    it("originOf and hostOf extract origins and hosts", () => {
        expect(originOf("https://example.com:8080/a/b?x=1")).toBe("https://example.com:8080")
        expect(originOf("  https://example.com/a  ")).toBe("https://example.com")
        expect(originOf("bad")).toBeNull()
        expect(hostOf("https://example.com:8080/a/b")).toBe("example.com:8080")
        expect(hostOf("")).toBe("Lista")
    })

    it("rejects malformed, userinfo, whitespace, backslash and non-http URLs", () => {
        expect(parseHttpUrl("http://evil.com@127.0.0.1/get.php")).toBeNull()
        expect(parseHttpUrl("http://user:pass@panel.example/get.php")).toBeNull()
        expect(parseHttpUrl("http://panel.example\\@evil.com")).toBeNull()
        expect(parseHttpUrl("http://panel .example/portal.php")).toBeNull()
        expect(parseHttpUrl("http://panel.example/portal\n.php")).toBeNull()
        expect(parseHttpUrl("http://panel.example/\x00")).toBeNull()
        expect(parseHttpUrl("javascript:alert(1)")).toBeNull()
        expect(parseHttpUrl("file:///etc/passwd")).toBeNull()
        expect(parseHttpUrl("ftp://panel.example")).toBeNull()
        expect(parseHttpUrl("")).toBeNull()
        expect(originOf("http://evil.com@127.0.0.1/get.php")).toBeNull()
        expect(hostOf("http://evil.com@127.0.0.1")).toBe("Lista")
    })

    it("safeDecodeURIComponent returns the original value on malformed encoding", () => {
        expect(safeDecodeURIComponent("p%2B")).toBe("p+")
        expect(safeDecodeURIComponent("p%ZZ")).toBe("p%ZZ")
        expect(safeDecodeURIComponent("100%")).toBe("100%")
    })

    it("parseXtreamUrl accepts portal PHP URLs and rejects others", () => {
        expect(
            parseXtreamUrl("http://panel.example:8080/player_api.php?username=u%20s&password=p%2B"),
        ).toEqual({ origin: "http://panel.example:8080", user: "u s", pass: "p+" })
        expect(parseXtreamUrl("http://panel.example/list.m3u")).toBeNull()
        expect(parseXtreamUrl("http://panel.example/get.php?username=u")).toBeNull()
        expect(parseXtreamUrl("")).toBeNull()
    })

    it("parseXtreamUrl handles malformed escapes, fragments and literal plus signs", () => {
        expect(
            parseXtreamUrl("http://panel.example/player_api.php?username=u&password=p%ZZ"),
        ).toEqual({ origin: "http://panel.example", user: "u", pass: "p%ZZ" })
        expect(parseXtreamUrl("http://panel.example/get.php?username=u&password=p+q")).toEqual({
            origin: "http://panel.example",
            user: "u",
            pass: "p+q",
        })
        expect(
            parseXtreamUrl("http://panel.example/get.php?username=u&password=p#frag&password=evil"),
        ).toEqual({ origin: "http://panel.example", user: "u", pass: "p" })
        expect(
            parseXtreamUrl("http://panel.example/get.php?Username=u&Password=p+1%ZZ#section"),
        ).toEqual({ origin: "http://panel.example", user: "u", pass: "p+1%ZZ" })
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

    it("parsePortal lets explicit credentials override inline query credentials", () => {
        expect(
            parsePortal(
                "http://panel.example/get.php?username=inline&password=inlinepass",
                "formuser",
                "formpass",
            ),
        ).toEqual({ origin: "http://panel.example", user: "formuser", pass: "formpass" })
        expect(
            parsePortal(
                "http://panel.example/get.php?username=inline&password=inlinepass",
                " ",
                "",
            ),
        ).toEqual({ origin: "http://panel.example", user: "inline", pass: "inlinepass" })
    })

    it("parseLiveUrl parses live stream URLs", () => {
        expect(parseLiveUrl("http://panel.example/live/u%20s/p%2B/12.m3u8")).toEqual({
            origin: "http://panel.example",
            user: "u s",
            pass: "p+",
            id: "12",
        })
        expect(parseLiveUrl("http://panel.example/live/u/p%ZZ/12.ts")).toEqual({
            origin: "http://panel.example",
            user: "u",
            pass: "p%ZZ",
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

    it("parses Xtream URLs with malformed escapes, fragments and plus signs", () => {
        const text = "http://panel.example/get.php?username=u&password=p+q%ZZ#frag"
        expect(parseAuto(text)).toEqual({
            list: {
                kind: "xtream",
                source: "url",
                url: text,
                name: "panel.example",
                user: "u",
                pass: "p+q%ZZ",
                origin: "http://panel.example",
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

    it("normalizes Xtream drafts and trims username but preserves password whitespace", () => {
        expect(
            normalizeSourceDraft({
                kind: "xtream",
                origin: " HTTP://PANEL.EXAMPLE:8080/ ",
                user: " user ",
                pass: "  p@ss  ",
            }),
        ).toEqual({
            kind: "xtream",
            source: "creds",
            origin: "http://panel.example:8080",
            user: "user",
            pass: "  p@ss  ",
            name: "panel.example:8080",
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
        expect(
            normalizeSourceDraft({
                kind: "xtream",
                origin: "http://panel.example",
                user: "u",
                pass: "%ZZ leading+trailing ",
                endpoint: "https://panel.example/server/load.php",
            }),
        ).toEqual({
            kind: "xtream",
            source: "creds",
            origin: "http://panel.example",
            user: "u",
            pass: "%ZZ leading+trailing ",
            name: "panel.example",
            endpoint: "https://panel.example/server/load.php",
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
        expect(
            normalizeSourceDraft({
                kind: "stalker",
                origin: "http://portal.example",
                mac: "AA:BB:CC:DD:EE:FF",
                endpoint: "/portal.php",
            }).endpoint,
        ).toBe("/portal.php")
    })

    it("rejects dangerous endpoint values", () => {
        expect(() =>
            normalizeSourceDraft({
                kind: "xtream",
                origin: "http://panel.example",
                user: "u",
                pass: "p",
                endpoint: "javascript:alert(1)",
            }),
        ).toThrow("Xtream endpoint must start with http:// or https://")
        expect(() =>
            normalizeSourceDraft({
                kind: "xtream",
                origin: "http://panel.example",
                user: "u",
                pass: "p",
                endpoint: "http://evil.com@127.0.0.1/api",
            }),
        ).toThrow("Xtream endpoint must start with http:// or https://")
        expect(() =>
            normalizeSourceDraft({
                kind: "stalker",
                origin: "http://portal.example",
                mac: "AA:BB:CC:DD:EE:FF",
                endpoint: "file:///etc/passwd",
            }),
        ).toThrow("Stalker endpoint must start with http:// or https://")
        expect(() =>
            normalizeSourceDraft({
                kind: "stalker",
                origin: "http://portal.example",
                mac: "AA:BB:CC:DD:EE:FF",
                endpoint: "//evil.example/portal.php",
            }),
        ).toThrow("Stalker endpoint must start with http:// or https://")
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
