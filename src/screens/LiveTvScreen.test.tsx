import { cleanup, fireEvent, render } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { focusZone } from "../core/focus"
import { resetLibraryState } from "../core/library"
import { playingItem, previewItem, resetPlaybackState } from "../core/playback"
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

        const row = getByText("La 1 HD")
        fireEvent.click(row)
        expect(previewItem.value?.channel.name).toBe("La 1 HD")
        expect(playingItem.value).toBeNull()

        fireEvent.click(row)
        expect(playingItem.value?.channel.name).toBe("La 1 HD")

        const search = getByLabelText("Search channels and categories") as HTMLInputElement
        fireEvent.input(search, { target: { value: "sport" } })
        expect(getByText("Sport HD")).not.toBeNull()
    })
})
