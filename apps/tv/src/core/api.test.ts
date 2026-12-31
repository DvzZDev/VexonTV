/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from "vitest"
import sampleM3u from "../../test/sample.m3u?raw"
import type { Channel, Source } from "../types/domain"
import api, {
    hostOf,
    load,
    loadNowPlaying,
    loadStalker,
    loadXtream,
    match,
    originOf,
    parseAuto,
    parseLiveUrl,
    parseM3u,
    parseM3uEpgUrl,
    parsePortal,
    parseXtreamUrl,
    resolveStalkerUrl,
} from "./api"

function jsonResponse(data: unknown, ok = true, status = 200): Response {
    return {
        ok,
        status,
        json: () => Promise.resolve(data),
        text: () => Promise.resolve(JSON.stringify(data)),
    } as unknown as Response
}

function textResponse(text: string): Response {
    return {
        ok: true,
        status: 200,
        body: null,
        text: () => Promise.resolve(text),
    } as unknown as Response
}

afterEach(() => {
    vi.unstubAllGlobals()
})

describe("parseM3u", () => {
    it("parses live channels and filters movie/series", () => {
        const channels = parseM3u(sampleM3u)
        expect(channels).toHaveLength(9)
        expect(channels.some((c) => /\/movie\/|\/series\//.test(c.url))).toBe(false)
        expect(channels[0]).toEqual({
            name: "Mux test stream",
            group: "Pruebas",
            logo: "",
            url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8",
        })
        expect(channels[7]).toEqual({
            name: "Movistar Deportes",
            group: "Deportes",
            logo: "https://example.com/dazn.png",
            url: "https://panel.example/live/user/pass/5.ts",
        })
    })

    it("defaults missing fields", () => {
        const [channel] = parseM3u("#EXTINF:-1\nhttp://x/y")
        expect(channel).toEqual({
            name: "Canal",
            group: "Otros",
            logo: "",
            url: "http://x/y",
        })
    })

    it("parses url-tvg/x-tvg-url from #EXTM3U header and tvg-id on channels", () => {
        expect(
            parseM3uEpgUrl(
                '#EXTM3U url-tvg="https://epg.example/guide.xml.gz,https://backup.example/epg.xml"',
            ),
        ).toBe("https://epg.example/guide.xml.gz")
        expect(parseM3uEpgUrl('#EXTM3U x-tvg-url="http://epg.example/alt.xml"')).toBe(
            "http://epg.example/alt.xml",
        )
        expect(parseM3uEpgUrl("#EXTM3U")).toBeNull()

        const [channel] = parseM3u(
            '#EXTM3U url-tvg="https://epg.example/guide.xml"\n#EXTINF:-1 tvg-id="la1.es" tvg-logo="https://img/la1.png" group-title="TDT",La 1\nhttps://stream.example/la1.m3u8',
        )
        expect(channel).toEqual({
            name: "La 1",
            group: "TDT",
            logo: "https://img/la1.png",
            tvgId: "la1.es",
            url: "https://stream.example/la1.m3u8",
        })

        // TDTChannels emits a comment #EXTM3U line before the #EXTM3U url-tvg line.
        const source: Source = {
            id: "tdt",
            kind: "m3u",
            source: "text",
            text: '#EXTM3U @LaQuay https://github.com/LaQuay/TDTChannels\n#EXTM3U url-tvg="https://www.tdtchannels.com/epg/TV.xml.gz"\n#EXTINF:-1 tvg-id="La1.TV",La 1\nhttps://example.com/la1.m3u8',
        }
        return load(source).then(() => {
            expect(source.epgUrl).toBe("https://www.tdtchannels.com/epg/TV.xml.gz")
        })
    })
})

describe("url parsers", () => {
    it("parseXtreamUrl parses valid URL and rejects others", () => {
        expect(
            parseXtreamUrl("http://panel.example:8080/player_api.php?username=u%20s&password=p%2B"),
        ).toEqual({ origin: "http://panel.example:8080", user: "u s", pass: "p+" })
        expect(parseXtreamUrl("http://panel.example/list.m3u")).toBeNull()
        expect(parseXtreamUrl("http://panel.example/get.php?username=u")).toBeNull()
        expect(parseXtreamUrl("")).toBeNull()
    })

    it("parsePortal falls back to origin with credentials", () => {
        expect(parsePortal("http://panel.example/get.php?username=u&password=p", "u", "p")).toEqual(
            {
                origin: "http://panel.example",
                user: "u",
                pass: "p",
            },
        )
        expect(parsePortal("http://panel.example/x", "u", "p")).toEqual({
            origin: "http://panel.example",
            user: "u",
            pass: "p",
        })
        expect(parsePortal("http://panel.example/x", "", "p")).toBeNull()
        expect(parsePortal("not a url", "u", "p")).toBeNull()
    })

    it("parseLiveUrl parses live URLs", () => {
        expect(parseLiveUrl("http://panel.example/live/u%20s/p%2B/12.m3u8")).toEqual({
            origin: "http://panel.example",
            user: "u s",
            pass: "p+",
            id: "12",
        })
        expect(parseLiveUrl("http://panel.example/movie/u/p/1.mp4")).toBeNull()
    })

    it("hostOf and originOf", () => {
        expect(hostOf("https://example.com:8080/a/b")).toBe("example.com:8080")
        expect(hostOf("")).toBe("Lista")
        expect(originOf("https://example.com:8080/a/b")).toBe("https://example.com:8080")
        expect(originOf("bad")).toBeNull()
    })
})

describe("parseAuto", () => {
    it("detects M3U text", () => {
        expect(parseAuto("  #EXTM3U\n#EXTINF:-1,A\nhttp://x/a  ", "Mi lista")).toEqual({
            list: {
                kind: "m3u",
                source: "text",
                text: "#EXTM3U\n#EXTINF:-1,A\nhttp://x/a",
                name: "Mi lista",
            },
        })
    })

    it("detects M3U URL", () => {
        expect(parseAuto("http://panel.example/list.m3u")).toEqual({
            list: {
                kind: "m3u",
                source: "url",
                url: "http://panel.example/list.m3u",
                name: "panel.example",
            },
        })
    })

    it("detects Xtream URL", () => {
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
    })

    it("detects Xtream credentials", () => {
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
    })

    it("detects Stalker MAC + URL", () => {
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

    it("rejects empty and invalid text", () => {
        expect(parseAuto("   ")).toEqual({
            error: "Paste the address, the credentials or the playlist text",
        })
        expect(parseAuto("hola")).toEqual({
            error: "No playlist, portal or MAC found in that text",
        })
    })
})

describe("match", () => {
    it("matches case-insensitively and caches searchKey", () => {
        const channels: Channel[] = [
            { name: "La 1 HD", group: "España", logo: "", url: "http://x/1" },
            { name: "DAZN", group: "Deportes", logo: "", url: "http://x/2" },
        ]
        expect(match(channels, "  la ")).toEqual([channels[0]])
        expect(channels[0].searchKey).toBe("la 1 hd")
        expect(match(channels, "")).toBe(channels)
    })
})

describe("loaders", () => {
    it("loadXtream loads categories and live streams", async () => {
        const fetchMock = vi.fn((url: string) => {
            if (url.includes("get_live_categories")) {
                return Promise.resolve(
                    jsonResponse([{ category_id: "1", category_name: "Deportes" }]),
                )
            }
            return Promise.resolve(
                jsonResponse([
                    { stream_id: 7, name: "DAZN", category_id: "1", stream_icon: "http://i" },
                ]),
            )
        })
        vi.stubGlobal("fetch", fetchMock)

        const progress: string[] = []
        const channels = await loadXtream(
            { origin: "http://panel.example", user: "u s", pass: "p" },
            (p) => progress.push(p.label),
        )
        expect(channels).toEqual([
            {
                name: "DAZN",
                group: "Deportes",
                logo: "http://i",
                streamId: "7",
                url: "http://panel.example/live/u%20s/p/7.ts",
            },
        ])
        expect(progress).toEqual(["Fetching categories", "Downloading", "Preparing"])
    })

    it("loadStalker handshakes and maps channels", async () => {
        const fetchMock = vi.fn((url: string) => {
            if (url.includes("action=handshake"))
                return Promise.resolve(jsonResponse({ js: { token: "tok" } }))
            if (url.includes("action=get_profile")) return Promise.resolve(jsonResponse({ js: {} }))
            if (url.includes("action=get_all_channels")) {
                return Promise.resolve(
                    jsonResponse({
                        js: { data: [{ id: 5, name: "Canal", tv_genre_id: 2, cmd: "ffmpeg x" }] },
                    }),
                )
            }
            if (url.includes("action=get_genres")) {
                return Promise.resolve(jsonResponse({ js: [{ id: 2, title: "Deportes" }] }))
            }
            return Promise.reject(new Error(`unexpected ${url}`))
        })
        vi.stubGlobal("fetch", fetchMock)

        const list: Source = {
            id: "1",
            kind: "stalker",
            source: "mac",
            origin: "http://portal.example",
            mac: "AA:BB:CC:DD:EE:FF",
        }
        const channels = await loadStalker(list)
        expect(channels).toEqual([
            {
                name: "Canal",
                group: "Deportes",
                logo: "",
                cmd: "ffmpeg x",
                streamId: "5",
                url: "",
            },
        ])
        expect(list.token).toBe("tok")
        expect(list.endpoint).toBe("http://portal.example/portal.php")
    })

    it("resolveStalkerUrl calls create_link and strips prefixes", async () => {
        const fetchMock = vi.fn((url: string) => {
            expect(url).toContain("action=create_link&cmd=ffmpeg%20x")
            expect(url).toContain("token=tok")
            return Promise.resolve(jsonResponse({ js: { cmd: "ffmpeg auto http://stream" } }))
        })
        vi.stubGlobal("fetch", fetchMock)

        const url = await resolveStalkerUrl(
            {
                id: "1",
                kind: "stalker",
                source: "mac",
                origin: "http://portal.example",
                endpoint: "http://portal.example/portal.php",
                mac: "AA:BB:CC:DD:EE:FF",
                token: "tok",
            },
            { name: "Canal", group: "Otros", logo: "", url: "", cmd: "ffmpeg x" },
        )
        expect(url).toBe("http://stream")
    })

    it("loadNowPlaying fetches and decodes EPG", async () => {
        const fetchMock = vi.fn(() => {
            return Promise.resolve(
                jsonResponse({
                    epg_listings: [
                        {
                            title: btoa("Noticias"),
                            description: btoa("Resumen"),
                            start: btoa("10:00"),
                            end: btoa("11:00"),
                        },
                        {
                            title: btoa("Cine"),
                            description: btoa("Accion"),
                            start: "2026-12-31 03:00:00",
                            end: "2026-12-31 04:30:00",
                        },
                    ],
                }),
            )
        })
        vi.stubGlobal("fetch", fetchMock)

        expect(await loadNowPlaying("http://panel.example/live/u/p/1.ts")).toEqual([
            { title: "Noticias", description: "Resumen", start: "10:00", end: "11:00" },
            {
                title: "Cine",
                description: "Accion",
                start: "2026-12-31 03:00:00",
                end: "2026-12-31 04:30:00",
            },
        ])
        expect(fetchMock).toHaveBeenCalledWith(
            "http://panel.example/player_api.php?username=u&password=p&action=get_short_epg&stream_id=1&limit=3",
            undefined,
        )
        expect(await loadNowPlaying("bad")).toBeNull()
    })

    it("load dispatches M3U text and rejects unknown sources", async () => {
        const channels = await load({
            id: "1",
            kind: "m3u",
            source: "text",
            text: "#EXTINF:-1,A\nhttp://x/a",
        })
        expect(channels).toHaveLength(1)
        await expect(load({ id: "1", kind: "m3u", source: "other" } as Source)).rejects.toThrow(
            "I do not know how to load that source",
        )

        const fetchMock = vi.fn(() => Promise.resolve(textResponse("#EXTINF:-1,B\nhttp://x/b")))
        vi.stubGlobal("fetch", fetchMock)
        const fromUrl = await load({
            id: "2",
            kind: "m3u",
            source: "url",
            url: "http://x/list.m3u",
        })
        expect(fromUrl.map((c) => c.name)).toEqual(["B"])
    })

    it("times out a stalled M3U stream body read", async () => {
        vi.useFakeTimers()
        try {
            const stalledReader = {
                read: () => new Promise(() => {}),
                cancel: () => Promise.resolve(),
            }
            let capturedSignal: AbortSignal | null | undefined
            const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
                capturedSignal = init?.signal
                return Promise.resolve({
                    ok: true,
                    status: 200,
                    body: { getReader: () => stalledReader },
                } as unknown as Response)
            })
            vi.stubGlobal("fetch", fetchMock)

            const pending = load({
                id: "stalled",
                kind: "m3u",
                source: "url",
                url: "http://x/stalled.m3u",
            })
            const assertion = expect(pending).rejects.toThrow("The playlist is not responding")
            await vi.advanceTimersByTimeAsync(60_001)
            await assertion
            expect(capturedSignal?.aborted).toBe(true)
        } finally {
            vi.useRealTimers()
        }
    })

    it("exposes default api object", () => {
        expect(api.parseM3u).toBe(parseM3u)
        expect(api.load).toBe(load)
        expect(api.match).toBe(match)
    })
})
