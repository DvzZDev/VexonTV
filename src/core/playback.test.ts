import { beforeEach, describe, expect, it, vi } from "vitest"
import { api } from "./api"
import { resetLibraryState } from "./library"
import {
    exitPlayer,
    handlePlayEnded,
    handlePlayError,
    handlePlayStarted,
    playChannel,
    playError,
    playingItem,
    playStatus,
    previousItem,
    recallPrevious,
    resetPlaybackState,
    zap,
    zapPosition,
    zapQueue,
} from "./playback"
import { player } from "./player"
import { channelsBySource, resetSourcesState, sources } from "./sources"

vi.mock("./player", () => ({
    player: {
        play: vi.fn(),
        stop: vi.fn(),
        setDisplayMethod: vi.fn(),
        hardware: vi.fn(() => false),
    },
}))

vi.mock("./api", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./api")>()
    return {
        ...actual,
        api: {
            ...actual.api,
            loadNowPlaying: vi.fn(() => Promise.resolve([])),
            resolveStalkerUrl: vi.fn(() => Promise.resolve("http://stalker.test/resolved.ts")),
        },
    }
})

const ch1 = { name: "One", group: "News", logo: "", url: "http://tv.test/1.ts" }
const ch2 = { name: "Two", group: "News", logo: "", url: "http://tv.test/2.ts" }

describe("playback", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        localStorage.clear()
        resetLibraryState()
        resetSourcesState()
        resetPlaybackState()
        sources.value = [{ id: "s1", name: "Main", kind: "m3u", source: "url" }]
        channelsBySource.value = { s1: [ch1, ch2] }
    })

    it("populates fallback zap queue and lets CH+/CH- zap immediately", async () => {
        playChannel("s1", ch1)
        await Promise.resolve()

        expect(playingItem.value?.channel.name).toBe("One")
        expect(playStatus.value).toBe("opening")
        expect(document.body.classList.contains("playing")).toBe(true)
        expect(zapQueue.value).toHaveLength(2)
        expect(player.play).toHaveBeenCalledWith("http://tv.test/1.ts")

        expect(zap(1)).toBe(true)
        await Promise.resolve()
        expect(playingItem.value?.channel.name).toBe("Two")
        expect(player.play).toHaveBeenLastCalledWith("http://tv.test/2.ts")

        expect(zap(1)).toBe(true)
        await Promise.resolve()
        expect(playingItem.value?.channel.name).toBe("One")

        exitPlayer()
        expect(playingItem.value).toBeNull()
        expect(document.body.classList.contains("playing")).toBe(false)
        expect(player.stop).toHaveBeenCalledTimes(1)
    })

    it("resolves stalker streams before starting playback", async () => {
        sources.value = [
            {
                id: "stk",
                name: "Portal",
                kind: "stalker",
                source: "mac",
                origin: "http://portal.test",
                mac: "00:1A:79:00:00:01",
            },
        ]
        const stalkerChannel = {
            name: "Stalker One",
            group: "Movies",
            logo: "",
            url: "",
            cmd: "ffmpeg http://portal.test/live/1",
        }
        playChannel("stk", stalkerChannel, [{ sourceId: "stk", channel: stalkerChannel }])
        await Promise.resolve()
        await Promise.resolve()

        expect(api.resolveStalkerUrl).toHaveBeenCalledTimes(1)
        expect(player.play).toHaveBeenCalledWith("http://stalker.test/resolved.ts")
    })

    it("ignores late start callbacks while errored or idle", async () => {
        playChannel("s1", ch1)
        await Promise.resolve()
        handlePlayError("boom")
        handlePlayStarted()
        expect(playStatus.value).toBe("error")

        playStatus.value = "idle"
        handlePlayStarted()
        expect(playStatus.value).toBe("idle")
    })

    it("reconnects once on stream end then reports Stream ended", async () => {
        playChannel("s1", ch1)
        await Promise.resolve()
        handlePlayStarted()
        expect(playStatus.value).toBe("playing")

        handlePlayEnded()
        expect(playStatus.value).toBe("opening")
        await Promise.resolve()
        expect(player.play).toHaveBeenCalledTimes(2)

        handlePlayEnded()
        expect(playStatus.value).toBe("error")
        expect(playError.value).toBe("Stream ended")
    })

    it("refreshes playing EPG every 30s and stops the timer on exit", async () => {
        vi.useFakeTimers()
        try {
            const loadNowPlaying = vi.mocked(api.loadNowPlaying)
            playChannel("s1", ch1)
            await Promise.resolve()
            expect(loadNowPlaying).toHaveBeenCalledTimes(1)

            vi.advanceTimersByTime(30000)
            expect(loadNowPlaying).toHaveBeenCalledTimes(2)

            exitPlayer()
            vi.advanceTimersByTime(60000)
            expect(loadNowPlaying).toHaveBeenCalledTimes(2)
        } finally {
            resetPlaybackState()
            vi.useRealTimers()
        }
    })

    it("recalls the previous channel with the current queue", async () => {
        expect(recallPrevious()).toBe(false)

        playChannel("s1", ch1)
        await Promise.resolve()
        playChannel("s1", ch2)
        await Promise.resolve()
        expect(previousItem.value?.channel.name).toBe("One")

        expect(recallPrevious()).toBe(true)
        await Promise.resolve()
        expect(playingItem.value?.channel.name).toBe("One")
        expect(previousItem.value?.channel.name).toBe("Two")

        expect(recallPrevious()).toBe(true)
        await Promise.resolve()
        expect(playingItem.value?.channel.name).toBe("Two")
    })

    it("reports 1-based zap position within the queue", async () => {
        playChannel("s1", ch1)
        await Promise.resolve()
        expect(zapPosition.value).toEqual({ current: 1, total: 2 })

        expect(zap(1)).toBe(true)
        await Promise.resolve()
        expect(zapPosition.value).toEqual({ current: 2, total: 2 })

        resetPlaybackState()
        expect(zapPosition.value).toBeNull()
    })
})
