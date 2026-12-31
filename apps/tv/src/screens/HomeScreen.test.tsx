import { cleanup, fireEvent, render } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { focusZone } from "../core/focus"
import { recordRecent, resetLibraryState, toggleFavorite } from "../core/library"
import { playingItem, resetPlaybackState } from "../core/playback"
import { activeRoute } from "../core/routes"
import { activeSourceId, resetSourcesState, sources, sourceStatus } from "../core/sources"
import { HomeScreen } from "./HomeScreen"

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
            loadNowPlaying: vi.fn(() => Promise.resolve([])),
        },
    }
})

describe("HomeScreen", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        localStorage.clear()
        resetLibraryState()
        resetSourcesState()
        resetPlaybackState()
        focusZone.value = "content"
        activeRoute.value = "home"
    })

    afterEach(() => {
        cleanup()
    })

    it("guides users to Sources when no sources are configured", () => {
        const { getByText } = render(<HomeScreen />)
        expect(getByText("Welcome to VexonTV")).not.toBeNull()
        fireEvent.click(getByText("Go to Sources"))
        expect(activeRoute.value).toBe("sources")
    })

    it("renders continue watching, cross-source favorites, recents, and all sources", () => {
        sources.value = [
            { id: "s1", name: "Main IPTV", kind: "m3u", source: "url" },
            { id: "s2", name: "Backup Portal", kind: "xtream", source: "portal" },
        ]
        activeSourceId.value = "s1"
        sourceStatus.value = {
            s1: { status: "ready", count: 120 },
            s2: { status: "idle" },
        }

        const fav = { name: "DAZN 1", group: "Sports", logo: "", url: "http://b/dazn.ts" }
        const last = { name: "La 1 HD", group: "General", logo: "", url: "http://a/la1.ts" }
        const older = { name: "BBC News", group: "News", logo: "", url: "http://a/bbc.ts" }
        toggleFavorite("s2", fav)
        recordRecent("s1", older)
        recordRecent("s1", last)

        const { getByText, getAllByText } = render(<HomeScreen />)

        expect(getByText("Continue watching · Main IPTV")).not.toBeNull()
        expect(getAllByText("La 1 HD").length).toBeGreaterThanOrEqual(1)
        expect(getByText("DAZN 1")).not.toBeNull()
        expect(getByText("BBC News")).not.toBeNull()
        expect(getByText("Backup Portal")).not.toBeNull()

        fireEvent.click(getByText("DAZN 1"))
        expect(playingItem.value?.sourceId).toBe("s2")
        expect(playingItem.value?.channel.name).toBe("DAZN 1")
    })

    it("shows an empty Favorites row with a shortcut to Live TV when no favorites exist", () => {
        sources.value = [{ id: "s1", name: "Main IPTV", kind: "m3u", source: "url" }]
        activeSourceId.value = "s1"

        const { getByText } = render(<HomeScreen />)
        expect(getByText("Favorites")).not.toBeNull()
        fireEvent.click(getByText("Add favorites for quick access"))
        expect(activeRoute.value).toBe("tv")
    })

    it("selects a source and navigates to Live TV when clicking a source card", () => {
        sources.value = [
            { id: "s1", name: "Source A", kind: "m3u", source: "url" },
            { id: "s2", name: "Source B", kind: "m3u", source: "url" },
        ]
        activeSourceId.value = "s1"

        const { getByText } = render(<HomeScreen />)
        fireEvent.click(getByText("Source B"))

        expect(activeSourceId.value).toBe("s2")
        expect(activeRoute.value).toBe("tv")
    })
})
