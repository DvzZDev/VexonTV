import { describe, expect, it } from "vitest"
import {
    hostOf,
    isProxiedUrl,
    isValidMac,
    normalizeSourceDraft,
    originOf,
    parseAuto,
    parseHttpUrl,
    parseLiveUrl,
    parsePortal,
    parseProxyUrl,
    parseXtreamUrl,
    resolveProxyUrl,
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

describe("proxy URL helpers", () => {
    const target = "https://panel.example/live/u/p/1.ts"

    it("parseProxyUrl accepts base and {url} template proxies", () => {
        expect(parseProxyUrl("https://relay.example")).toBe("https://relay.example")
        expect(parseProxyUrl("  http://relay.example/proxy  ")).toBe("http://relay.example/proxy")
        expect(parseProxyUrl("https://relay.example/proxy?token=abc")).toBe(
            "https://relay.example/proxy?token=abc",
        )
        expect(parseProxyUrl("https://relay.example/proxy/{url}")).toBe(
            "https://relay.example/proxy/{url}",
        )
        expect(parseProxyUrl("https://relay.example/proxy?token=abc&url={url}")).toBe(
            "https://relay.example/proxy?token=abc&url={url}",
        )
    })

    it("parseProxyUrl rejects invalid values", () => {
        expect(parseProxyUrl()).toBeNull()
        expect(parseProxyUrl("   ")).toBeNull()
        expect(parseProxyUrl("ftp://relay.example")).toBeNull()
        expect(parseProxyUrl("https://user:pass@relay.example")).toBeNull()
        expect(parseProxyUrl("https://relay.example/\x00")).toBeNull()
        expect(parseProxyUrl("https://relay.example\n/proxy")).toBeNull()
        expect(parseProxyUrl("https://relay.example\\proxy")).toBeNull()
        expect(parseProxyUrl("javascript:alert(1)")).toBeNull()
    })

    it("isProxiedUrl detects already proxied URLs", () => {
        expect(
            isProxiedUrl(
                "https://relay.example/proxy?url=https%3A%2F%2Ftarget.example%2Fstream.ts",
                "https://relay.example/proxy",
            ),
        ).toBe(true)
        expect(
            isProxiedUrl(
                "https://relay.example/proxy/https%3A%2F%2Ftarget.example%2Flive%2F1.ts",
                "https://relay.example/proxy/{url}",
            ),
        ).toBe(true)
        expect(
            isProxiedUrl(
                "https://relay.example/proxy?token=abc&url=https%3A%2F%2Ftarget.example%2F1.ts",
                "https://relay.example/proxy?token=abc&url={url}",
            ),
        ).toBe(true)
    })

    it("isProxiedUrl rejects non-matching proxies and missing url params", () => {
        expect(
            isProxiedUrl(
                "https://other.example/proxy?url=https%3A%2F%2Ftarget.example%2Fstream.ts",
                "https://relay.example/proxy",
            ),
        ).toBe(false)
        expect(
            isProxiedUrl(
                "https://relay.example/other?url=https%3A%2F%2Ftarget.example%2Fstream.ts",
                "https://relay.example/proxy",
            ),
        ).toBe(false)
        expect(
            isProxiedUrl("https://relay.example/proxy?token=abc", "https://relay.example/proxy"),
        ).toBe(false)
        expect(isProxiedUrl("https://relay.example/proxy", "ftp://relay.example")).toBe(false)
        expect(isProxiedUrl("blob:https://relay.example/1", "https://relay.example/proxy")).toBe(
            false,
        )
    })

    it("resolveProxyUrl leaves target untouched without a usable proxy", () => {
        expect(resolveProxyUrl(undefined, target)).toBe(target)
        expect(resolveProxyUrl(null, target)).toBe(target)
        expect(resolveProxyUrl("", target)).toBe(target)
        expect(resolveProxyUrl("ftp://relay.example", target)).toBe(target)
        expect(resolveProxyUrl("https://relay.example/proxy", "")).toBe("")
        expect(resolveProxyUrl("https://relay.example/proxy", "blob:https://x/1")).toBe(
            "blob:https://x/1",
        )
        expect(resolveProxyUrl("https://relay.example/proxy", "data:video/mp2t;base64,AA")).toBe(
            "data:video/mp2t;base64,AA",
        )
        expect(resolveProxyUrl("https://relay.example/proxy", "/relative/stream.ts")).toBe(
            "/relative/stream.ts",
        )
    })

    it("resolveProxyUrl appends url param to base proxies and preserves query tokens", () => {
        expect(resolveProxyUrl("https://relay.example", target)).toBe(
            "https://relay.example/?url=https%3A%2F%2Fpanel.example%2Flive%2Fu%2Fp%2F1.ts",
        )
        expect(resolveProxyUrl("https://relay.example/proxy?token=abc", target)).toBe(
            "https://relay.example/proxy?token=abc&url=https%3A%2F%2Fpanel.example%2Flive%2Fu%2Fp%2F1.ts",
        )
    })

    it("resolveProxyUrl expands {url} templates and adds raw=1 without clobbering raw", () => {
        const encoded = encodeURIComponent(target)
        expect(resolveProxyUrl("https://mediaflow.example/proxy/{url}", target)).toBe(
            `https://mediaflow.example/proxy/${encoded}`,
        )
        expect(resolveProxyUrl("https://relay.example/proxy", target, { raw: true })).toBe(
            "https://relay.example/proxy?url=https%3A%2F%2Fpanel.example%2Flive%2Fu%2Fp%2F1.ts&raw=1",
        )
        expect(resolveProxyUrl("https://relay.example/proxy?raw=0", target, { raw: true })).toBe(
            "https://relay.example/proxy?raw=0&url=https%3A%2F%2Fpanel.example%2Flive%2Fu%2Fp%2F1.ts",
        )
    })

    it("resolveProxyUrl prevents double proxying", () => {
        const baseProxy = "https://relay.example/proxy"
        const proxied = resolveProxyUrl(baseProxy, target)
        expect(isProxiedUrl(proxied, baseProxy)).toBe(true)
        expect(resolveProxyUrl(baseProxy, proxied)).toBe(proxied)
        expect(resolveProxyUrl(baseProxy, proxied, { raw: true })).toBe(proxied)

        const mediaflow = "https://mediaflow.example/proxy/{url}"
        const proxiedTemplate = resolveProxyUrl(mediaflow, target)
        expect(isProxiedUrl(proxiedTemplate, mediaflow)).toBe(true)
        expect(resolveProxyUrl(mediaflow, proxiedTemplate)).toBe(proxiedTemplate)

        const queryTemplate = "https://mediaflow.example/stream?token=abc&url={url}"
        const proxiedQuery = resolveProxyUrl(queryTemplate, target)
        expect(isProxiedUrl(proxiedQuery, queryTemplate)).toBe(true)
        expect(resolveProxyUrl(queryTemplate, proxiedQuery)).toBe(proxiedQuery)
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

    it("preserves valid proxyUrl across source kinds and omits empty values", () => {
        const proxyUrl = "https://relay.example/proxy?token=abc"
        expect(
            normalizeSourceDraft({
                kind: "m3u",
                url: "https://panel.example/list.m3u",
                proxyUrl: `  ${proxyUrl}  `,
            }),
        ).toEqual({
            kind: "m3u",
            source: "url",
            name: "panel.example",
            url: "https://panel.example/list.m3u",
            proxyUrl,
        })
        expect(
            normalizeSourceDraft({
                kind: "xtream",
                origin: "https://panel.example",
                user: "u",
                pass: "p",
                proxyUrl: "https://relay.example/proxy/{url}",
            }),
        ).toEqual({
            kind: "xtream",
            source: "creds",
            origin: "https://panel.example",
            user: "u",
            pass: "p",
            name: "panel.example",
            proxyUrl: "https://relay.example/proxy/{url}",
        })
        expect(
            normalizeSourceDraft({
                kind: "stalker",
                origin: "https://portal.example",
                mac: "AA:BB:CC:DD:EE:FF",
                proxyUrl,
            }),
        ).toEqual({
            kind: "stalker",
            source: "mac",
            origin: "https://portal.example",
            mac: "AA:BB:CC:DD:EE:FF",
            name: "portal.example",
            proxyUrl,
        })
        expect(
            normalizeSourceDraft({
                kind: "m3u",
                url: "https://panel.example/list.m3u",
                proxyUrl: "   ",
            }),
        ).toEqual({
            kind: "m3u",
            source: "url",
            name: "panel.example",
            url: "https://panel.example/list.m3u",
        })
    })

    it("rejects invalid proxyUrl values", () => {
        for (const proxyUrl of [
            "ftp://relay.example",
            "https://user:pass@relay.example",
            "https://relay.example\n/proxy",
        ]) {
            expect(() =>
                normalizeSourceDraft({
                    kind: "m3u",
                    url: "https://panel.example/list.m3u",
                    proxyUrl,
                }),
            ).toThrow("Proxy URL must start with http:// or https://")
        }
        expect(() =>
            normalizeSourceDraft({
                kind: "m3u",
                url: "https://panel.example/list.m3u",
                proxyUrl: 42,
            }),
        ).toThrow('Source field "proxyUrl" must be a string')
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
