import type { DisplayMethod, PlayerCallbacks, PlayerRect, PlayerState } from "../types/domain"

// Reading webapis.avplay can throw when the privilege was not granted: probe defensively.
function avplay(): AVPlay | null {
    try {
        return typeof webapis !== "undefined" && webapis.avplay ? webapis.avplay : null
    } catch {
        return null
    }
}

// A stream that never answers sends no error event; give up after this.
const START_TIMEOUT_MS = 12000

// AVPlay reports PLAYER_ERROR_* codes; the viewer needs words.
const REASONS: Record<string, string> = {
    PLAYER_ERROR_CONNECTION_FAILED: "No connection to the channel",
    PLAYER_ERROR_TIMEOUT: "The channel took too long to answer",
    PLAYER_ERROR_NOT_SUPPORTED_FORMAT: "This TV cannot play that format",
    PLAYER_ERROR_INVALID_URI: "The channel address is not valid",
    PLAYER_ERROR_NOT_AVAILABLE: "The channel is not available right now",
    PLAYER_ERROR_STREAMING_FAILED: "The channel stopped the stream",
}

const DEFAULT_DISPLAY_METHOD: DisplayMethod = "PLAYER_DISPLAY_MODE_LETTER_BOX"

function describe(error: unknown): string {
    if (!error) return "Could not open the channel"
    if (typeof error === "string") return error
    const err = error as { name?: string; message?: string }
    if (err.name && REASONS[err.name]) return REASONS[err.name]
    if (err.message) return err.message
    return "Could not open the channel"
}

interface AVPlayError {
    name?: string
    message?: string
}

interface AVPlay {
    getState(): PlayerState
    setDisplayRect(x: number, y: number, w: number, h: number): void
    setDisplayMethod(method: DisplayMethod): void
    open(url: string): void
    close(): void
    stop(): void
    play(): void
    pause(): void
    prepareAsync(onSuccess: () => void, onError: (error: unknown) => void): void
    setListener(listener: {
        onerror?: (error: AVPlayError) => void
        onbufferingcomplete?: () => void
        oncurrentplaytime?: () => void
        onstreamcompleted?: () => void
    }): void
}

declare const webapis: { avplay?: AVPlay }

export function createPlayer() {
    let video: HTMLVideoElement | null = null
    let surface: HTMLElement | null = null
    let handlers: PlayerCallbacks = {}
    let startTimer: ReturnType<typeof setTimeout> | null = null
    let resizeBound = false
    let lastRect: PlayerRect | null = null
    let displayMethod: DisplayMethod = DEFAULT_DISPLAY_METHOD

    function init(videoEl: HTMLVideoElement | null, callbacks?: PlayerCallbacks): void {
        video = videoEl
        handlers = callbacks || {}
        if (!resizeBound) {
            window.addEventListener("resize", resize)
            resizeBound = true
        }
    }

    function hardware(): boolean {
        return !!avplay()
    }

    function resize(): void {
        if (avplay()) setRect()
    }

    function clearRect(): void {
        lastRect = null
    }

    // AVPlay measures the display rect in the TV's 1920x1080 grid, whatever the viewport.
    function setRect(rect?: PlayerRect): void {
        if (rect) lastRect = rect
        if (!surface) surface = document.getElementById("avPlayer")
        const area =
            lastRect && lastRect.w > 2 && lastRect.h > 2
                ? lastRect
                : { x: 0, y: 0, w: 1920, h: 1080 }
        avplay()!.setDisplayRect(
            Math.round(area.x),
            Math.round(area.y),
            Math.round(area.w),
            Math.round(area.h),
        )
    }

    function state(): PlayerState {
        const AV = avplay()
        if (AV) {
            try {
                return AV.getState()
            } catch {
                return "IDLE"
            }
        }
        if (!video || !video.src) return "IDLE"
        return video.paused ? "PAUSED" : "PLAYING"
    }

    function clearStart(): void {
        if (startTimer) {
            clearTimeout(startTimer)
            startTimer = null
        }
    }

    // Without the <object type="application/avplayer"> surface it plays audio and paints nothing.
    function checkSurface(): boolean {
        if (!avplay()) return true
        if (!surface) surface = document.getElementById("avPlayer")
        if (!surface)
            console.error(
                'AVPlay sin <object type="application/avplayer">: se oira pero no se vera',
            )
        return !!surface
    }

    function fail(error: unknown): void {
        clearStart()
        console.error("playback error:", error)
        if (handlers.onError) handlers.onError(describe(error))
    }

    function started(): void {
        clearStart()
        if (handlers.onStart) handlers.onStart()
    }

    function waitForStart(): void {
        clearStart()
        startTimer = setTimeout(() => {
            startTimer = null
            fail({ message: "The channel is not responding" })
        }, START_TIMEOUT_MS)
    }

    function clearVideo(): void {
        if (!video) return
        video.removeAttribute("src")
        try {
            video.load()
        } catch {
            // Ignore: load() may be unavailable on minimal video shims.
        }
    }

    function stop(): void {
        clearStart()
        const AV = avplay()
        if (AV) {
            try {
                if (state() === "PLAYING" || state() === "PAUSED") AV.stop()
            } catch {
                // Ignore stop errors when AVPlay is already tearing down.
            }
            try {
                AV.close()
            } catch {
                // Ignore close errors when AVPlay was never opened.
            }
        }
        clearVideo()
    }

    // Fallback for environments without AVPlay: emulator, browser, Public install.
    function playWithVideo(url: string): void {
        if (!video) {
            fail(new Error("No player available"))
            return
        }
        video.src = url
        video.addEventListener(
            "error",
            () => {
                fail(new Error("Could not play the channel"))
            },
            { once: true },
        )
        waitForStart()
        video.play().then(started).catch(fail)
    }

    function play(url: string, rect?: PlayerRect): void {
        stop()
        if (!url) return
        lastRect = rect || null
        if (!rect) clearRect()

        setTimeout(started, 4000)

        const AV = avplay()
        if (AV) {
            checkSurface()
            try {
                AV.open(url)
                setRect()
                AV.setDisplayMethod(displayMethod)
                AV.setListener({
                    onerror: function (error) {
                        fail(error)
                    },
                    onbufferingcomplete: function () {
                        started()
                    },
                    oncurrentplaytime: function () {
                        started()
                    },
                    onstreamcompleted: function () {
                        if (handlers.onEnd) handlers.onEnd()
                    },
                })
                waitForStart()
                AV.prepareAsync(
                    () => {
                        AV.play()
                        started()
                    },
                    (error) => {
                        fail(error)
                    },
                )
                return
            } catch (error) {
                console.error("AVPlay no disponible, se usa <video>:", error)
            }
        }

        playWithVideo(url)
    }

    function setDisplayMethod(method: DisplayMethod): void {
        displayMethod = method || DEFAULT_DISPLAY_METHOD
        const AV = avplay()
        if (!AV) return
        try {
            const current = state()
            if (current !== "IDLE" && current !== "NONE") AV.setDisplayMethod(displayMethod)
        } catch {
            // Ignore when AVPlay does not have an open session yet.
        }
    }

    function toggle(): PlayerState {
        const AV = avplay()
        if (AV) {
            const current = state()
            if (current === "PLAYING") {
                AV.pause()
                return "PAUSED"
            }
            if (current === "PAUSED") {
                AV.play()
                return "PLAYING"
            }
            return current
        }
        if (!video || !video.src) return "IDLE"
        if (video.paused) {
            video.play().catch(fail)
            return "PLAYING"
        }
        video.pause()
        return "PAUSED"
    }

    return {
        init,
        play,
        stop,
        toggle,
        state,
        clearRect,
        setRect,
        setDisplayMethod,
        resize,
        describe,
        hardware,
    }
}

export const player = createPlayer()
