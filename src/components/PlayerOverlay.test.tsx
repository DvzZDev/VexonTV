import { act, cleanup, fireEvent, render, within } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { focusZone, handleRemoteKey } from "../core/focus"
import { favorites, resetLibraryState } from "../core/library"
import {
    handlePlayError,
    handlePlayStarted,
    playingItem,
    playChannel,
    resetPlaybackState,
} from "../core/playback"
import { player } from "../core/player"
import { activeSourceId, channelsBySource, resetSourcesState, sources } from "../core/sources"
import { REMOTE_KEYS } from "../core/tizen"
import type { Channel } from "../types/domain"
import { PlayerOverlay } from "./PlayerOverlay"

vi.mock("../core/player", () => ({
    player: {
        play: vi.fn(),
        stop: vi.fn(),
        toggle: vi.fn(),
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
            resolveStalkerUrl: vi.fn(() => Promise.resolve("http://stalker.test/resolved.ts")),
        },
    }
})

const ch1: Channel = {
    name: "Channel One",
    group: "News",
    logo: "",
    url: "http://tv.test/1.ts",
}
const ch2: Channel = {
    name: "Channel Two",
    group: "News",
    logo: "",
    url: "http://tv.test/2.ts",
}
const ch3: Channel = {
    name: "Channel Three",
    group: "Sports",
    logo: "",
    url: "http://tv.test/3.ts",
}

function seedSources() {
    sources.value = [
        { id: "s1", name: "Source One", kind: "m3u", source: "url" },
        { id: "s2", name: "Source Two", kind: "m3u", source: "url" },
    ]
    channelsBySource.value = {
        s1: [ch1, ch2],
        s2: [ch3],
    }
    activeSourceId.value = "s1"
}

function remoteKey(key: string, keyCode?: number) {
    act(() => {
        handleRemoteKey(
            new KeyboardEvent("keydown", {
                key,
                keyCode,
                bubbles: true,
                cancelable: true,
            }),
        )
    })
}

describe("PlayerOverlay", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        localStorage.clear()
        resetLibraryState()
        resetSourcesState()
        resetPlaybackState()
        focusZone.value = "modal"
    })

    afterEach(() => {
        cleanup()
        vi.useRealTimers()
    })

    it("uses the playing channel's source for the zap guide instead of activeSourceId", () => {
        seedSources()
        playChannel("s2", ch3, [{ sourceId: "s2", channel: ch3 }])

        const { getByText } = render(<PlayerOverlay />)
        fireEvent.click(getByText("Guide"))

        const panel = document.getElementById("zapPanel") as HTMLElement
        expect(within(panel).getAllByText("Sports").length).toBeGreaterThan(0)
        expect(within(panel).queryAllByText("News")).toHaveLength(0)
    })

    it("updates the Favorites count in the open zap guide when toggling favorite", () => {
        seedSources()
        playChannel("s1", ch1, [{ sourceId: "s1", channel: ch1 }])

        const { getByText } = render(<PlayerOverlay />)
        fireEvent.click(getByText("Guide"))

        const favoriteButton = () => {
            const panel = document.getElementById("zapPanel") as HTMLElement
            return within(panel).getByText("Favorites").closest("button") as HTMLButtonElement
        }

        expect(favoriteButton().textContent).toContain("0")

        fireEvent.keyDown(window, { key: "ColorF0Red", keyCode: REMOTE_KEYS.RED })

        expect(favorites.value).toHaveLength(1)
        expect(favoriteButton().textContent).toContain("1")
    })

    it("shows Next channel in the error modal, resets focus to Retry, and zaps on select", () => {
        seedSources()
        const queue = [
            { sourceId: "s1", channel: ch1 },
            { sourceId: "s1", channel: ch2 },
        ]
        playChannel("s1", ch1, queue)

        const { getByText } = render(<PlayerOverlay />)
        act(() => {
            handlePlayStarted()
            handlePlayError("Connection failed")
        })

        expect(getByText("Next channel")).not.toBeNull()
        const retry = getByText("Retry").closest("button") as HTMLButtonElement
        const next = getByText("Next channel").closest("button") as HTMLButtonElement
        expect(retry.dataset.focused).toBe("true")
        expect(next.dataset.focused).toBeUndefined()

        remoteKey("ArrowRight", 39)
        expect(next.dataset.focused).toBe("true")

        remoteKey("Enter", 13)
        expect(playingItem.value?.channel.name).toBe("Channel Two")

        act(() => {
            handlePlayError("Still failing")
        })
        expect((getByText("Retry").closest("button") as HTMLButtonElement).dataset.focused).toBe(
            "true",
        )
        expect(
            (getByText("Next channel").closest("button") as HTMLButtonElement).dataset.focused,
        ).toBeUndefined()
    })

    it("hides Next channel when the queue has a single item and clamps focus to Back", () => {
        seedSources()
        playChannel("s1", ch1, [{ sourceId: "s1", channel: ch1 }])

        const { getByText, queryByText } = render(<PlayerOverlay />)
        act(() => {
            handlePlayError("Connection failed")
        })

        expect(queryByText("Next channel")).toBeNull()
        remoteKey("ArrowRight", 39)
        expect((getByText("Back").closest("button") as HTMLButtonElement).dataset.focused).toBe(
            "true",
        )
    })

    it("accumulates numeric keys and jumps to the 1-based channel after 1200ms", () => {
        vi.useFakeTimers()
        const channels = Array.from({ length: 12 }, (_, index) => ({
            name: `Channel ${index + 1}`,
            group: "News",
            logo: "",
            url: `http://tv.test/${index + 1}.ts`,
        }))
        sources.value = [{ id: "s1", name: "Source One", kind: "m3u", source: "url" }]
        channelsBySource.value = { s1: channels }
        activeSourceId.value = "s1"
        const queue = channels.map((channel) => ({ sourceId: "s1", channel }))
        playChannel("s1", channels[0], queue)

        render(<PlayerOverlay />)
        fireEvent.keyDown(window, { key: "1", keyCode: 49 })
        expect(document.querySelector('[role="status"]')?.textContent).toBe("1")

        fireEvent.keyDown(window, { key: "2", keyCode: 50 })
        expect(document.querySelector('[role="status"]')?.textContent).toBe("12")

        act(() => {
            vi.advanceTimersByTime(1199)
        })
        expect(playingItem.value?.channel.name).toBe("Channel 1")

        act(() => {
            vi.advanceTimersByTime(1)
        })
        expect(playingItem.value?.channel.name).toBe("Channel 12")
        expect(document.querySelector('[role="status"]')).toBeNull()
    })

    it("jumps immediately on Enter while a numeric buffer is active", () => {
        vi.useFakeTimers()
        seedSources()
        const queue = [
            { sourceId: "s1", channel: ch1 },
            { sourceId: "s1", channel: ch2 },
        ]
        playChannel("s1", ch1, queue)

        render(<PlayerOverlay />)
        fireEvent.keyDown(window, { key: "2" })
        expect(document.querySelector('[role="status"]')?.textContent).toBe("2")

        fireEvent.keyDown(window, { key: "Enter", keyCode: REMOTE_KEYS.ENTER })
        expect(playingItem.value?.channel.name).toBe("Channel Two")
        expect(document.querySelector('[role="status"]')).toBeNull()
    })

    it("shows queue position and uses line-clamp-2 for long HUD titles", () => {
        seedSources()
        const longChannel: Channel = {
            name: "A very long channel name that should wrap onto two lines instead of clipping",
            group: "News",
            logo: "",
            url: "http://tv.test/long.ts",
        }
        const queue = [
            { sourceId: "s1", channel: longChannel },
            { sourceId: "s1", channel: ch2 },
        ]
        playChannel("s1", longChannel, queue)

        const { getByRole, getByText } = render(<PlayerOverlay />)
        expect(getByText("1 / 2")).not.toBeNull()

        const title = getByRole("heading", { level: 1, name: longChannel.name })
        expect(title.className).toContain("line-clamp-2")
        expect(title.className).not.toContain("truncate")
    })

    it("renders a paused pill while paused and resets it on channel change", () => {
        seedSources()
        const queue = [
            { sourceId: "s1", channel: ch1 },
            { sourceId: "s1", channel: ch2 },
        ]
        playChannel("s1", ch1, queue)
        act(() => {
            handlePlayStarted()
        })

        const { getByText, queryByText } = render(<PlayerOverlay />)
        expect(queryByText("Paused")).toBeNull()

        fireEvent.keyDown(window, {
            key: "MediaPlayPause",
            keyCode: REMOTE_KEYS.PLAY_PAUSE,
        })
        expect(player.toggle).toHaveBeenCalledTimes(1)
        expect(getByText("Paused")).not.toBeNull()

        fireEvent.keyDown(window, {
            key: "MediaPlayPause",
            keyCode: REMOTE_KEYS.PLAY_PAUSE,
        })
        expect(queryByText("Paused")).toBeNull()

        fireEvent.keyDown(window, {
            key: "MediaPlayPause",
            keyCode: REMOTE_KEYS.PLAY_PAUSE,
        })
        expect(queryByText("Paused")).not.toBeNull()

        act(() => {
            playChannel("s1", ch2, queue)
            handlePlayStarted()
        })
        expect(queryByText("Paused")).toBeNull()
    })
})
