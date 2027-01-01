import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resolveProxyUrl } from "@vexontv/shared"
import {
    decodeXmlEntities,
    ensureEpgLoaded,
    epgVersion,
    getGuideChannels,
    getGuidePrograms,
    getNowAndNext,
    parseXmltv,
    parseXmltvDate,
    resetEpgCache,
} from "./epg"

function xmlResponse(xml: string, contentType = "application/xml"): Response {
    return {
        ok: true,
        status: 200,
        headers: {
            get: (name: string) => (name.toLowerCase() === "content-type" ? contentType : null),
        },
        text: () => Promise.resolve(xml),
    } as unknown as Response
}

function toXmltvUtc(ms: number): string {
    const d = new Date(ms)
    const pad = (n: number) => String(n).padStart(2, "0")
    return (
        `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
        `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())} +0000`
    )
}

describe("epg (XMLTV)", () => {
    beforeEach(() => {
        resetEpgCache()
        vi.restoreAllMocks()
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it("decodes named and numeric XML entities", () => {
        expect(
            decodeXmlEntities("Tom &amp; Jerry &lt;HD&gt; &quot;1&quot; &#39;ok&#39; &#x21;"),
        ).toBe("Tom & Jerry <HD> \"1\" 'ok' !")
    })

    it("parses XMLTV timestamps with offsets and UTC Z", () => {
        const expected = Date.UTC(2026, 11, 31, 2, 0, 0)
        expect(parseXmltvDate("20261231030000 +0100")).toBe(expected)
        expect(parseXmltvDate("20261231020000Z")).toBe(expected)
        expect(parseXmltvDate("20261230210000 -0500")).toBe(expected)
        expect(parseXmltvDate("invalid")).toBeNull()
    })

    it("parses channels, programs, icons, and filters outside the time window", () => {
        const base = Date.UTC(2026, 11, 31, 10, 0, 0)
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<tv>
    <channel id="la1.es">
        <display-name>La 1 HD</display-name>
        <icon src="https://example.com/la1.png" />
    </channel>
    <programme start="${toXmltvUtc(base - 48 * 3600_000)}" stop="${toXmltvUtc(base - 47 * 3600_000)}" channel="la1.es">
        <title>Old Show</title>
    </programme>
    <programme start="${toXmltvUtc(base - 1800_000)}" stop="${toXmltvUtc(base + 1800_000)}" channel="la1.es">
        <title><![CDATA[Telediario & Noticias]]></title>
        <desc>Edición matinal &amp; resumen</desc>
        <icon src="https://example.com/td.png" />
    </programme>
    <programme start="${toXmltvUtc(base + 1800_000)}" stop="${toXmltvUtc(base + 5400_000)}" channel="la1.es">
        <title>La Hora</title>
    </programme>
</tv>`

        const guide = parseXmltv(xml, "https://example.com/epg.xml", {
            windowStartMs: base - 2 * 3600_000,
            windowEndMs: base + 24 * 3600_000,
        })

        expect(guide.channels).toEqual([
            { id: "la1.es", displayNames: ["La 1 HD"], icon: "https://example.com/la1.png" },
        ])
        const programs = guide.programsByChannel.get("la1.es") ?? []
        expect(programs).toHaveLength(2)
        expect(programs[0].program.title).toBe("Telediario & Noticias")
        expect(programs[0].program.description).toBe("Edición matinal & resumen")
        expect(programs[0].program.icon).toBe("https://example.com/td.png")
    })

    it("loads, caches, deduplicates fetches, and resolves now/next + guide slices by tvgId or name", async () => {
        const now = Date.now()
        const xml = `<tv>
            <channel id="antena3.es"><display-name>Antena 3 HD</display-name></channel>
            <programme start="${toXmltvUtc(now - 30 * 60_000)}" stop="${toXmltvUtc(now + 30 * 60_000)}" channel="antena3.es">
                <title>Espejo Público</title>
            </programme>
            <programme start="${toXmltvUtc(now + 30 * 60_000)}" stop="${toXmltvUtc(now + 90 * 60_000)}" channel="antena3.es">
                <title>Cocina Abierta</title>
            </programme>
            <programme start="${toXmltvUtc(now + 90 * 60_000)}" stop="${toXmltvUtc(now + 150 * 60_000)}" channel="antena3.es">
                <title>Antena 3 Noticias</title>
            </programme>
        </tv>`

        const fetchMock = vi.fn(() => Promise.resolve(xmlResponse(xml)))
        vi.stubGlobal("fetch", fetchMock)

        const epgUrl = "https://example.com/tdt.xml"
        const [g1, g2] = await Promise.all([ensureEpgLoaded(epgUrl), ensureEpgLoaded(epgUrl)])
        expect(g1).toBe(g2)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(epgVersion.value).toBe(1)

        // Match by tvgId
        const byId = getNowAndNext(
            {
                name: "Canal Random",
                group: "TV",
                logo: "",
                url: "http://x/1.m3u8",
                tvgId: "antena3.es",
            },
            epgUrl,
            now,
        )
        expect(byId.map((p) => p.title)).toEqual([
            "Espejo Público",
            "Cocina Abierta",
            "Antena 3 Noticias",
        ])

        // Fallback match by normalized channel name (ignoring HD/accents)
        const byName = getNowAndNext(
            { name: "Antena 3", group: "TV", logo: "", url: "http://x/2.m3u8" },
            epgUrl,
            now,
        )
        expect(byName[0]?.title).toBe("Espejo Público")

        // Guide timeline slice helper
        const slice = getGuidePrograms(
            { name: "Antena 3", group: "TV", logo: "", url: "http://x/2.m3u8" },
            epgUrl,
            now,
            now + 60 * 60_000,
        )
        expect(slice.map((p) => p.title)).toEqual(["Espejo Público", "Cocina Abierta"])
        expect(getGuideChannels(epgUrl)).toHaveLength(1)
    })

    it("isolates cache entries per proxyUrl and requests raw=1 when proxied", async () => {
        const now = Date.now()
        const makeXml = (title: string) => `<tv>
            <channel id="la1.es"><display-name>La 1</display-name></channel>
            <programme start="${toXmltvUtc(now - 10 * 60_000)}" stop="${toXmltvUtc(now + 50 * 60_000)}" channel="la1.es">
                <title>${title}</title>
            </programme>
        </tv>`
        const fetchMock = vi.fn((url: string) =>
            Promise.resolve(
                xmlResponse(
                    url === "https://example.com/epg.xml"
                        ? makeXml("Direct Show")
                        : makeXml("Proxied Show"),
                ),
            ),
        )
        vi.stubGlobal("fetch", fetchMock)
        const epgUrl = "https://example.com/epg.xml"
        const proxy = "https://relay.example/proxy"

        const direct = await ensureEpgLoaded(epgUrl)
        const proxied = await ensureEpgLoaded(epgUrl, proxy)

        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(fetchMock.mock.calls[0][0]).toBe(epgUrl)
        const proxiedUrl = resolveProxyUrl(proxy, epgUrl, { raw: true })
        expect(proxiedUrl).toContain("raw=1")
        expect(fetchMock.mock.calls[1][0]).toBe(proxiedUrl)
        expect(direct).not.toBe(proxied)
        expect(getGuideChannels(epgUrl)).toHaveLength(1)
        expect(getGuideChannels(epgUrl, proxy)).toHaveLength(1)
        const channel = { name: "La 1", group: "TV", logo: "", url: "" }
        expect(getNowAndNext(channel, epgUrl, now)[0]?.title).toBe("Direct Show")
        expect(getNowAndNext(channel, epgUrl, now, proxy)[0]?.title).toBe("Proxied Show")
    })

    it("matches compact TDTChannels IDs and strips @SD/@HD suffixes", async () => {
        const now = Date.now()
        const xml = `<tv>
            <channel id="La1.TV"><display-name>La1.TV</display-name></channel>
            <programme start="${toXmltvUtc(now - 10 * 60_000)}" stop="${toXmltvUtc(now + 50 * 60_000)}" channel="La1.TV">
                <title>Telediario 1</title>
            </programme>
        </tv>`
        vi.stubGlobal(
            "fetch",
            vi.fn(() => Promise.resolve(xmlResponse(xml))),
        )
        const epgUrl = "https://example.com/tdtchannels.xml"
        await ensureEpgLoaded(epgUrl)

        const matched = getNowAndNext(
            {
                name: "La 1",
                group: "General",
                logo: "",
                url: "http://x/la1.m3u8",
                tvgId: "La1.es@SD",
            },
            epgUrl,
            now,
        )
        expect(matched[0]?.title).toBe("Telediario 1")
    })
})
