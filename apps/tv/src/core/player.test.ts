// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createPlayer } from "./player"

type Listener = {
    onerror?: (error: { name?: string; message?: string }) => void
    onbufferingcomplete?: () => void
    oncurrentplaytime?: () => void
    onstreamcompleted?: () => void
}

function makeAV(initialState: "IDLE" | "READY" | "PLAYING" | "PAUSED" | "NONE" = "IDLE") {
    const av = {
        state: initialState,
        prepareOk: null as (() => void) | null,
        prepareFail: null as ((error: unknown) => void) | null,
        listener: null as Listener | null,
        getState: vi.fn(() => av.state),
        setDisplayRect: vi.fn(),
        setDisplayMethod: vi.fn(),
        open: vi.fn(),
        close: vi.fn(),
        stop: vi.fn(),
        play: vi.fn(),
        pause: vi.fn(),
        prepareAsync: vi.fn((ok: () => void, fail: (error: unknown) => void) => {
            av.prepareOk = ok
            av.prepareFail = fail
        }),
        setListener: vi.fn((listener: Listener) => {
            av.listener = listener
        }),
    }
    return av
}

function makeVideo() {
    const listeners: Array<() => void> = []
    const video = {
        src: "",
        paused: true,
        play: vi.fn(() => Promise.resolve()),
        pause: vi.fn(),
        load: vi.fn(),
        removeAttribute: vi.fn(() => {
            video.src = ""
        }),
        addEventListener: vi.fn(
            (event: string, listener: () => void, options?: { once?: boolean }) => {
                if (event === "error") listeners.push(listener)
                return options
            },
        ),
        emitError: () => {
            for (const listener of listeners) listener()
        },
    }
    return video
}

describe("player", () => {
    beforeEach(() => {
        vi.spyOn(console, "error").mockImplementation(() => {})
    })

    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
    })

    describe("describe()", () => {
        it("maps PLAYER_ERROR_* names to viewer-facing messages", () => {
            const player = createPlayer()
            expect(player.describe({ name: "PLAYER_ERROR_CONNECTION_FAILED" })).toBe(
                "No connection to the channel",
            )
            expect(player.describe({ name: "PLAYER_ERROR_TIMEOUT" })).toBe(
                "The channel took too long to answer",
            )
            expect(player.describe({ name: "PLAYER_ERROR_NOT_SUPPORTED_FORMAT" })).toBe(
                "This TV cannot play that format",
            )
            expect(player.describe({ name: "PLAYER_ERROR_INVALID_URI" })).toBe(
                "The channel address is not valid",
            )
            expect(player.describe({ name: "PLAYER_ERROR_NOT_AVAILABLE" })).toBe(
                "The channel is not available right now",
            )
            expect(player.describe({ name: "PLAYER_ERROR_STREAMING_FAILED" })).toBe(
                "The channel stopped the stream",
            )
        })

        it("falls back through message, string, and default", () => {
            const player = createPlayer()
            expect(player.describe({ message: "Boom" })).toBe("Boom")
            expect(player.describe({ name: "UNKNOWN", message: "Boom" })).toBe("Boom")
            expect(player.describe("Plain string")).toBe("Plain string")
            expect(player.describe(null)).toBe("Could not open the channel")
            expect(player.describe(undefined)).toBe("Could not open the channel")
            expect(player.describe({ name: "UNKNOWN" })).toBe("Could not open the channel")
        })
    })

    describe("hardware() and init()", () => {
        it("reports hardware based on avplay() availability", () => {
            const player = createPlayer()
            expect(player.hardware()).toBe(false)
            vi.stubGlobal("webapis", { avplay: makeAV() })
            expect(player.hardware()).toBe(true)
        })

        it("treats a throwing webapis probe as unavailable", () => {
            const player = createPlayer()
            const fakeWindow = window as unknown as Record<string, unknown>
            const original = Object.getOwnPropertyDescriptor(globalThis, "webapis")
            Object.defineProperty(globalThis, "webapis", {
                configurable: true,
                get() {
                    throw new Error("privilege denied")
                },
            })
            expect(player.hardware()).toBe(false)
            if (original) Object.defineProperty(globalThis, "webapis", original)
            else delete (globalThis as unknown as Record<string, unknown>).webapis
            void fakeWindow
        })

        it("binds window resize once across repeated init calls", () => {
            const addSpy = vi.spyOn(window, "addEventListener")
            const player = createPlayer()
            const video = makeVideo()
            player.init(video as unknown as HTMLVideoElement, {})
            player.init(video as unknown as HTMLVideoElement, {})
            const resizeCalls = addSpy.mock.calls.filter(([event]) => event === "resize")
            expect(resizeCalls).toHaveLength(1)
        })
    })

    describe("AVPlay playback", () => {
        it("plays happy path: open, setRect rounding, display method, prepareAsync", () => {
            const av = makeAV()
            vi.stubGlobal("webapis", { avplay: av })
            vi.spyOn(document, "getElementById").mockReturnValue(document.createElement("div"))
            vi.useFakeTimers()
            const player = createPlayer()
            const onStart = vi.fn()
            player.init(makeVideo() as unknown as HTMLVideoElement, { onStart })

            player.play("http://stream", { x: 10.4, y: 20.6, w: 100.2, h: 50.8 })

            expect(av.open).toHaveBeenCalledWith("http://stream")
            expect(av.setDisplayRect).toHaveBeenCalledWith(10, 21, 100, 51)
            expect(av.setDisplayMethod).toHaveBeenCalledWith("PLAYER_DISPLAY_MODE_LETTER_BOX")
            expect(av.setListener).toHaveBeenCalledTimes(1)
            expect(av.prepareAsync).toHaveBeenCalledTimes(1)

            av.prepareOk?.()
            expect(av.play).toHaveBeenCalledTimes(1)
            expect(onStart).toHaveBeenCalledTimes(1)
        })

        it("uses the full 1920x1080 grid when no rect is given", () => {
            const av = makeAV()
            vi.stubGlobal("webapis", { avplay: av })
            vi.spyOn(document, "getElementById").mockReturnValue(document.createElement("div"))
            vi.useFakeTimers()
            const player = createPlayer()
            player.init(makeVideo() as unknown as HTMLVideoElement, {})

            player.play("http://stream")

            expect(av.setDisplayRect).toHaveBeenCalledWith(0, 0, 1920, 1080)
        })

        it("translates AVPlay onerror through onError", () => {
            const av = makeAV()
            vi.stubGlobal("webapis", { avplay: av })
            vi.spyOn(document, "getElementById").mockReturnValue(document.createElement("div"))
            vi.useFakeTimers()
            const player = createPlayer()
            const onError = vi.fn()
            player.init(makeVideo() as unknown as HTMLVideoElement, { onError })

            player.play("http://stream")
            av.listener?.onerror?.({ name: "PLAYER_ERROR_CONNECTION_FAILED" })

            expect(onError).toHaveBeenCalledWith("No connection to the channel")
        })

        it("calls onEnd on onstreamcompleted", () => {
            const av = makeAV()
            vi.stubGlobal("webapis", { avplay: av })
            vi.spyOn(document, "getElementById").mockReturnValue(document.createElement("div"))
            vi.useFakeTimers()
            const player = createPlayer()
            const onEnd = vi.fn()
            player.init(makeVideo() as unknown as HTMLVideoElement, { onEnd })

            player.play("http://stream")
            av.listener?.onstreamcompleted?.()

            expect(onEnd).toHaveBeenCalledTimes(1)
        })

        it("calls onStart on buffering complete and current playtime", () => {
            const av = makeAV()
            vi.stubGlobal("webapis", { avplay: av })
            vi.spyOn(document, "getElementById").mockReturnValue(document.createElement("div"))
            vi.useFakeTimers()
            const player = createPlayer()
            const onStart = vi.fn()
            player.init(makeVideo() as unknown as HTMLVideoElement, { onStart })

            player.play("http://stream")
            av.listener?.onbufferingcomplete?.()
            av.listener?.oncurrentplaytime?.()

            expect(onStart).toHaveBeenCalledTimes(2)
        })

        it("calls onStart via the 4000ms fallback when AVPlay never signals start", () => {
            const av = makeAV()
            vi.stubGlobal("webapis", { avplay: av })
            vi.spyOn(document, "getElementById").mockReturnValue(document.createElement("div"))
            vi.useFakeTimers()
            const player = createPlayer()
            const onStart = vi.fn()
            const onError = vi.fn()
            player.init(makeVideo() as unknown as HTMLVideoElement, { onStart, onError })

            player.play("http://stream")
            vi.advanceTimersByTime(3999)
            expect(onStart).not.toHaveBeenCalled()
            vi.advanceTimersByTime(1)

            expect(onStart).toHaveBeenCalledTimes(1)
            expect(onError).not.toHaveBeenCalled()
        })

        it("fails on prepareAsync error with translated message", () => {
            const av = makeAV()
            vi.stubGlobal("webapis", { avplay: av })
            vi.spyOn(document, "getElementById").mockReturnValue(document.createElement("div"))
            vi.useFakeTimers()
            const player = createPlayer()
            const onError = vi.fn()
            player.init(makeVideo() as unknown as HTMLVideoElement, { onError })

            player.play("http://stream")
            av.prepareFail?.({ name: "PLAYER_ERROR_TIMEOUT" })

            expect(onError).toHaveBeenCalledWith("The channel took too long to answer")
        })

        it("toggles PLAYING <-> PAUSED", () => {
            const av = makeAV("PLAYING")
            vi.stubGlobal("webapis", { avplay: av })
            const player = createPlayer()

            expect(player.toggle()).toBe("PAUSED")
            expect(av.pause).toHaveBeenCalledTimes(1)

            av.state = "PAUSED"
            expect(player.toggle()).toBe("PLAYING")
            expect(av.play).toHaveBeenCalledTimes(1)

            av.state = "IDLE"
            expect(player.toggle()).toBe("IDLE")
        })

        it("stops and closes AVPlay", () => {
            const av = makeAV("PLAYING")
            vi.stubGlobal("webapis", { avplay: av })
            const player = createPlayer()
            const video = makeVideo()
            video.src = "http://old"
            player.init(video as unknown as HTMLVideoElement, {})

            player.stop()

            expect(av.stop).toHaveBeenCalledTimes(1)
            expect(av.close).toHaveBeenCalledTimes(1)
            expect(video.removeAttribute).toHaveBeenCalledWith("src")
            expect(video.load).toHaveBeenCalledTimes(1)
        })

        it("reports state from AVPlay getState and falls back to IDLE on throw", () => {
            const av = makeAV("READY")
            vi.stubGlobal("webapis", { avplay: av })
            const player = createPlayer()
            expect(player.state()).toBe("READY")

            av.getState.mockImplementationOnce(() => {
                throw new Error("not ready")
            })
            expect(player.state()).toBe("IDLE")
        })

        it("warns when the avPlayer surface is missing", () => {
            const av = makeAV()
            vi.stubGlobal("webapis", { avplay: av })
            vi.spyOn(document, "getElementById").mockReturnValue(null)
            vi.useFakeTimers()
            const player = createPlayer()
            player.init(makeVideo() as unknown as HTMLVideoElement, {})

            player.play("http://stream")

            expect(console.error).toHaveBeenCalledWith(
                'AVPlay sin <object type="application/avplayer">: se oira pero no se vera',
            )
        })

        it("applies setDisplayMethod immediately when AVPlay is open and stores it for play", () => {
            const av = makeAV("PLAYING")
            vi.stubGlobal("webapis", { avplay: av })
            const player = createPlayer()

            player.setDisplayMethod("PLAYER_DISPLAY_MODE_CROPPED_FULL_SCREEN")
            expect(av.setDisplayMethod).toHaveBeenCalledWith(
                "PLAYER_DISPLAY_MODE_CROPPED_FULL_SCREEN",
            )

            av.setDisplayMethod.mockClear()
            av.state = "IDLE"
            player.setDisplayMethod("PLAYER_DISPLAY_MODE_FULL_SCREEN")
            expect(av.setDisplayMethod).not.toHaveBeenCalled()

            vi.spyOn(document, "getElementById").mockReturnValue(document.createElement("div"))
            vi.useFakeTimers()
            player.init(makeVideo() as unknown as HTMLVideoElement, {})
            player.play("http://stream")
            expect(av.setDisplayMethod).toHaveBeenCalledWith("PLAYER_DISPLAY_MODE_FULL_SCREEN")
        })

        it("resize updates the display rect only when AVPlay exists", () => {
            const player = createPlayer()
            const handler = vi.fn()
            const av = makeAV()
            vi.stubGlobal("webapis", { avplay: av })
            player.init(makeVideo() as unknown as HTMLVideoElement, {})
            player.resize()
            expect(av.setDisplayRect).toHaveBeenCalledWith(0, 0, 1920, 1080)
            void handler
        })
    })

    describe("<video> fallback", () => {
        it("plays via <video> when AVPlay is absent", async () => {
            vi.useFakeTimers()
            const player = createPlayer()
            const video = makeVideo()
            const onStart = vi.fn()
            player.init(video as unknown as HTMLVideoElement, { onStart })

            player.play("http://stream")

            expect(video.src).toBe("http://stream")
            expect(video.addEventListener).toHaveBeenCalledWith("error", expect.any(Function), {
                once: true,
            })
            expect(video.play).toHaveBeenCalledTimes(1)
            await Promise.resolve()
            expect(onStart).toHaveBeenCalledTimes(1)
        })

        it("fails via <video> error event", async () => {
            vi.useFakeTimers()
            const player = createPlayer()
            const video = makeVideo()
            const onError = vi.fn()
            player.init(video as unknown as HTMLVideoElement, { onError })

            player.play("http://stream")
            video.emitError()

            expect(onError).toHaveBeenCalledWith("Could not play the channel")
        })

        it("reports No player available when no video element was initialized", () => {
            const player = createPlayer()
            const onError = vi.fn()
            player.init(null, { onError })

            player.play("http://stream")

            expect(onError).toHaveBeenCalledWith("No player available")
        })

        it("falls back to <video> when AVPlay throws", async () => {
            const av = makeAV()
            av.open.mockImplementation(() => {
                throw new Error("AVPlay unavailable")
            })
            vi.stubGlobal("webapis", { avplay: av })
            vi.useFakeTimers()
            const player = createPlayer()
            const video = makeVideo()
            const onStart = vi.fn()
            player.init(video as unknown as HTMLVideoElement, { onStart })

            player.play("http://stream")

            expect(console.error).toHaveBeenCalledWith(
                "AVPlay no disponible, se usa <video>:",
                expect.any(Error),
            )
            expect(video.src).toBe("http://stream")
            expect(video.play).toHaveBeenCalledTimes(1)
            await Promise.resolve()
            expect(onStart).toHaveBeenCalledTimes(1)
        })

        it("toggles <video> playback", async () => {
            const player = createPlayer()
            const video = makeVideo()
            video.src = "http://stream"
            player.init(video as unknown as HTMLVideoElement, {})

            expect(player.toggle()).toBe("PLAYING")
            expect(video.play).toHaveBeenCalledTimes(1)

            await Promise.resolve()
            video.paused = false
            expect(player.toggle()).toBe("PAUSED")
            expect(video.pause).toHaveBeenCalledTimes(1)
        })

        it("reports <video> state based on src and paused", () => {
            const player = createPlayer()
            const video = makeVideo()
            player.init(video as unknown as HTMLVideoElement, {})

            expect(player.state()).toBe("IDLE")
            video.src = "http://stream"
            video.paused = true
            expect(player.state()).toBe("PAUSED")
            video.paused = false
            expect(player.state()).toBe("PLAYING")
        })
    })
})
