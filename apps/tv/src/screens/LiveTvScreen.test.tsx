import { act, cleanup, fireEvent, render, within } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ensureEpgLoaded, resetEpgCache } from "../core/epg"
import { focusZone, handleRemoteKey, modalOpen } from "../core/focus"
import { resetLibraryState } from "../core/library"
import { playingItem, previewActive, previewItem, resetPlaybackState } from "../core/playback"
import {
    activeSourceId,
    channelsBySource,
    resetSourcesState,
    sources,
    sourceStatus,
} from "../core/sources"
import { LiveTvScreen } from "./LiveTvScreen"

vi.mock("../core/player", () => ({
    player: {
        play: vi.fn(),
        stop: vi.fn(),
        setRect: vi.fn(),
        clearRect: vi.fn(),
        setDisplayMethod: vi.fn(),
        hardware: vi.fn(() => false),
    },
}))

vi.mock("../core/api", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../core/api")>()
    return {
        ...actual,
        api: {
            ...actual.api,
            load: vi.fn(() => Promise.resolve([])),
            loadNowPlaying: vi.fn(() => Promise.resolve([])),
        },
    }
})

describe("LiveTvScreen", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        localStorage.clear()
        resetEpgCache()
        resetLibraryState()
        resetSourcesState()
        resetPlaybackState()
        modalOpen.value = false
        focusZone.value = "content"
    })

    afterEach(() => {
        cleanup()
    })

    it("prompts to add a source when none exist", () => {
        const { getByText } = render(<LiveTvScreen />)
        expect(getByText("No sources yet")).not.toBeNull()
        expect(getByText("Go to Sources")).not.toBeNull()
    })

    it("renders all sources without a 3-source cap and supports preview then fullscreen on second click", () => {
        sources.value = [
            { id: "s1", name: "Source 1", kind: "m3u", source: "url" },
            { id: "s2", name: "Source 2", kind: "m3u", source: "url" },
            { id: "s3", name: "Source 3", kind: "m3u", source: "url" },
            { id: "s4", name: "Source 4", kind: "m3u", source: "url" },
        ]
        activeSourceId.value = "s1"
        channelsBySource.value = {
            s1: [
                { name: "La 1 HD", group: "General", logo: "", url: "http://tv.test/1.ts" },
                { name: "Sport HD", group: "Sports", logo: "", url: "http://tv.test/2.ts" },
            ],
        }
        sourceStatus.value = { s1: { status: "ready", count: 2 } }

        const { getByText, getAllByText, getByLabelText } = render(<LiveTvScreen />)

        expect(getByText("Source 4")).not.toBeNull()
        expect(getByText("Favorites")).not.toBeNull()
        expect(getByText("Recents")).not.toBeNull()
        expect(getAllByText("All channels").length).toBeGreaterThanOrEqual(1)

        const channels = within(getByLabelText("Channels"))
        const row = channels.getByText("La 1 HD")
        fireEvent.click(row)
        expect(previewItem.value?.channel.name).toBe("La 1 HD")
        expect(previewActive.value).toBe(true)
        expect(document.body.classList.contains("previewing")).toBe(true)
        expect(playingItem.value).toBeNull()

        // Clicking a different channel switches preview instead of going fullscreen
        const secondRow = channels.getByText("Sport HD")
        fireEvent.click(secondRow)
        expect(previewItem.value?.channel.name).toBe("Sport HD")
        expect(previewActive.value).toBe(true)
        expect(playingItem.value).toBeNull()

        // Second click on the same previewing channel enters fullscreen
        fireEvent.click(secondRow)
        expect(playingItem.value?.channel.name).toBe("Sport HD")
        expect(previewActive.value).toBe(false)
        expect(document.body.classList.contains("previewing")).toBe(false)

        const search = getByLabelText("Search channels and categories") as HTMLInputElement
        fireEvent.input(search, { target: { value: "sport" } })
        expect(channels.getByText("Sport HD")).not.toBeNull()
    })

    it("stops live preview when unmounting LiveTvScreen", () => {
        sources.value = [{ id: "s1", name: "Source 1", kind: "m3u", source: "url" }]
        activeSourceId.value = "s1"
        channelsBySource.value = {
            s1: [{ name: "La 1 HD", group: "General", logo: "", url: "http://tv.test/1.ts" }],
        }
        sourceStatus.value = { s1: { status: "ready", count: 1 } }

        const { getByLabelText, unmount } = render(<LiveTvScreen />)
        fireEvent.click(within(getByLabelText("Channels")).getByText("La 1 HD"))
        expect(previewActive.value).toBe(true)
        expect(document.body.classList.contains("previewing")).toBe(true)

        unmount()
        expect(previewActive.value).toBe(false)
        expect(document.body.classList.contains("previewing")).toBe(false)
    })

    it("supports multi-token and cross-source search with scope toggle", () => {
        sources.value = [
            { id: "s1", name: "Source One", kind: "m3u", source: "url" },
            { id: "s2", name: "Source Two", kind: "m3u", source: "url" },
        ]
        activeSourceId.value = "s1"
        channelsBySource.value = {
            s1: [{ name: "La 1 HD", group: "General", logo: "", url: "http://tv.test/1.ts" }],
            s2: [{ name: "DAZN LaLiga HD", group: "Sports", logo: "", url: "http://tv.test/2.ts" }],
        }
        sourceStatus.value = {
            s1: { status: "ready", count: 1 },
            s2: { status: "ready", count: 1 },
        }

        const { getByLabelText, queryByText } = render(<LiveTvScreen />)
        const channels = within(getByLabelText("Channels"))
        const search = getByLabelText("Search channels and categories") as HTMLInputElement

        // Multi-token search in active source only does not return Source Two
        fireEvent.input(search, { target: { value: "hd dazn" } })
        expect(queryByText("DAZN LaLiga HD")).toBeNull()

        // Toggle to All sources finds Source Two and labels its source
        fireEvent.click(getByLabelText("Toggle search scope"))
        expect(channels.getByText("DAZN LaLiga HD")).not.toBeNull()
        expect(channels.getByText(/Sports · Source Two/)).not.toBeNull()

        // Clear button resets query
        fireEvent.click(getByLabelText("Clear search"))
        expect(search.value).toBe("")
    })

    it("renders the program guide under the raised preview when XMLTV data exists", async () => {
        const now = Date.now()
        const toXmltv = (ms: number) => {
            const d = new Date(ms)
            const p = (n: number) => String(n).padStart(2, "0")
            return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())} +0000`
        }
        const epgUrl = "https://epg.test/tdt.xml"
        vi.stubGlobal(
            "fetch",
            vi.fn(() =>
                Promise.resolve({
                    ok: true,
                    status: 200,
                    headers: { get: () => "application/xml" },
                    text: () =>
                        Promise.resolve(`<tv>
                            <channel id="la1.es"><display-name>La 1</display-name></channel>
                            <programme start="${toXmltv(now - 20 * 60_000)}" stop="${toXmltv(now + 40 * 60_000)}" channel="la1.es">
                                <title>Telediario</title>
                                <desc>Resumen informativo</desc>
                            </programme>
                            <programme start="${toXmltv(now + 40 * 60_000)}" stop="${toXmltv(now + 100 * 60_000)}" channel="la1.es">
                                <title>Saber y Ganar</title>
                                <desc>Concurso de cultura general</desc>
                            </programme>
                        </tv>`),
                }),
            ),
        )
        await ensureEpgLoaded(epgUrl)

        sources.value = [{ id: "s1", name: "TDT", kind: "m3u", source: "url", epgUrl }]
        activeSourceId.value = "s1"
        channelsBySource.value = {
            s1: [
                {
                    name: "La 1",
                    group: "General",
                    logo: "",
                    tvgId: "la1.es",
                    url: "http://tv.test/la1.m3u8",
                },
                {
                    name: "No Guide Channel",
                    group: "Series",
                    logo: "",
                    url: "http://tv.test/noguide.m3u8",
                },
            ],
        }
        sourceStatus.value = { s1: { status: "ready", count: 2 } }

        const { getByLabelText, queryByLabelText } = render(<LiveTvScreen />)
        const channels = within(getByLabelText("Channels"))

        // Channel with XMLTV guide shows the Program guide section
        fireEvent.click(channels.getByText("La 1"))
        const guide = within(getByLabelText("Program guide"))
        expect(guide.getByText("Telediario")).not.toBeNull()
        expect(guide.getByText("Resumen informativo")).not.toBeNull()
        expect(guide.getByText("Saber y Ganar")).not.toBeNull()
        expect(guide.queryByText("Concurso de cultura general")).toBeNull()

        // Navigate into preview buttons -> down into guide -> down to second show to reveal description
        const onKey = (key: string) => {
            act(() => {
                handleRemoteKey(new KeyboardEvent("keydown", { key }))
            })
        }
        onKey("ArrowRight") // channels -> preview buttons
        onKey("ArrowDown") // preview -> guide[0]
        onKey("ArrowDown") // guide[0] -> guide[1]
        expect(guide.getByText("Concurso de cultura general")).not.toBeNull()

        // Channel without guide hides the section and returns preview to its default spot
        fireEvent.click(channels.getByText("No Guide Channel"))
        expect(queryByLabelText("Program guide")).toBeNull()

        vi.unstubAllGlobals()
    })
})
