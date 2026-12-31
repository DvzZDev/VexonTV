import { cleanup, fireEvent, render, within } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { focusZone } from "../core/focus"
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
        resetLibraryState()
        resetSourcesState()
        resetPlaybackState()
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
})
