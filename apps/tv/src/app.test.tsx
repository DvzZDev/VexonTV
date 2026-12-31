import { render } from "@testing-library/preact"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { App } from "./app"
import { resetLibraryState } from "./core/library"
import { playChannel } from "./core/playback"
import { player } from "./core/player"
import { resetSourcesState } from "./core/sources"

vi.mock("./core/player", () => ({
    player: {
        init: vi.fn(),
        stop: vi.fn(),
        setDisplayMethod: vi.fn(),
        hardware: vi.fn(() => false),
    },
}))

vi.mock("./core/playback", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./core/playback")>()
    return {
        ...actual,
        playChannel: vi.fn(),
    }
})

vi.mock("./core/sync", () => ({
    createQrPairSession: vi.fn(() => new Promise(() => undefined)),
    pollQrPairSession: vi.fn(),
    closeQrPairSession: vi.fn(() => Promise.resolve()),
}))

describe("App", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        localStorage.clear()
        delete document.body.dataset.theme
        resetLibraryState()
        resetSourcesState()
    })

    it("mounts cleanly, preserves player surfaces, and renders shell with backdrop", () => {
        const { container } = render(<App />)

        const surface = container.querySelector("#avPlayer")
        expect(surface).not.toBeNull()
        expect(surface?.tagName).toBe("OBJECT")
        expect(surface?.getAttribute("type")).toBe("application/avplayer")
        expect(surface?.hasAttribute("hidden")).toBe(true)

        const video = container.querySelector("#videoPlayer")
        expect(video).not.toBeNull()
        expect(video?.tagName).toBe("VIDEO")
        expect(video?.hasAttribute("hidden")).toBe(false)

        expect(container.querySelector("#backdrop")).not.toBeNull()
        expect(container.querySelector("#shell")).not.toBeNull()
        expect(document.body.dataset.theme).toBe("midnight")

        const navButtons = container.querySelectorAll(
            "aside button[aria-current], aside nav button",
        )
        expect(navButtons.length).toBe(4)

        expect(player.init).toHaveBeenCalledTimes(1)
        expect(player.init).toHaveBeenCalledWith(
            expect.any(HTMLVideoElement),
            expect.objectContaining({
                onStart: expect.any(Function),
                onError: expect.any(Function),
                onEnd: expect.any(Function),
            }),
        )
    })

    it("autoplays the last played channel when enabled and the source exists", () => {
        localStorage.setItem(
            "vexon.sources",
            JSON.stringify([{ id: "s1", name: "Main", kind: "m3u", source: "url" }]),
        )
        localStorage.setItem(
            "vexon.lastPlayed",
            JSON.stringify({
                sourceId: "s1",
                key: "http://tv.test/1.ts",
                channel: {
                    name: "One",
                    group: "News",
                    logo: "",
                    url: "http://tv.test/1.ts",
                },
            }),
        )
        localStorage.setItem("vexon.autoplayLast", "true")

        render(<App />)

        expect(playChannel).toHaveBeenCalledWith("s1", expect.objectContaining({ name: "One" }))
    })
})
