// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
    detectStreamKind,
    devProxyUrl,
    engineLabelForKind,
    playWithDevEngine,
    stopDevEngine,
} from "./devPlayer"

const mocks = vi.hoisted(() => {
    class MockHls {
        static Events = { MANIFEST_PARSED: "hlsManifestParsed", ERROR: "hlsError" }
        static ErrorTypes = { NETWORK_ERROR: "networkError", MEDIA_ERROR: "mediaError" }
        static isSupported = vi.fn(() => true)
        static instances: MockHls[] = []
        static configs: unknown[] = []
        handlers = new Map<string, (...args: unknown[]) => void>()
        on = vi.fn((event: string, handler: (...args: unknown[]) => void) => {
            this.handlers.set(event, handler)
        })
        attachMedia = vi.fn()
        loadSource = vi.fn()
        startLoad = vi.fn()
        recoverMediaError = vi.fn()
        destroy = vi.fn()
        constructor(config?: unknown) {
            MockHls.configs.push(config)
            MockHls.instances.push(this)
        }
    }

    class MockMpegtsPlayer {
        static instances: MockMpegtsPlayer[] = []
        handlers = new Map<string, (...args: unknown[]) => void>()
        on = vi.fn((event: string, handler: (...args: unknown[]) => void) => {
            this.handlers.set(event, handler)
        })
        attachMediaElement = vi.fn()
        load = vi.fn()
        play = vi.fn(() => Promise.resolve())
        pause = vi.fn()
        unload = vi.fn()
        detachMediaElement = vi.fn()
        destroy = vi.fn()
        constructor() {
            MockMpegtsPlayer.instances.push(this)
        }
    }

    const createPlayerCalls: Array<{ source: unknown; config: unknown }> = []
    const mpegts = {
        createPlayer: vi.fn((source: unknown, config: unknown) => {
            createPlayerCalls.push({ source, config })
            return new MockMpegtsPlayer()
        }),
        getFeatureList: vi.fn(() => ({ mseLivePlayback: true })),
        Events: { ERROR: "error" },
    }

    return { MockHls, MockMpegtsPlayer, createPlayerCalls, mpegts }
})

vi.mock("hls.js", () => ({ default: mocks.MockHls }))
vi.mock("mpegts.js", () => ({ default: mocks.mpegts }))

function makeVideo(play?: () => Promise<void>): HTMLVideoElement {
    const video = document.createElement("video")
    video.play = vi.fn(play ?? (() => Promise.resolve()))
    video.pause = vi.fn()
    video.load = vi.fn()
    return video
}

function makeCallbacks() {
    return {
        onStart: vi.fn(),
        onError: vi.fn(),
        onEnd: vi.fn(),
        onEngine: vi.fn(),
    }
}

function deferredPlay() {
    let resolvePlay: () => void = () => {}
    let rejectPlay: (reason?: unknown) => void = () => {}
    const promise = new Promise<void>((resolve, reject) => {
        resolvePlay = resolve
        rejectPlay = reject
    })
    return { play: () => promise, resolve: resolvePlay, reject: rejectPlay }
}

function namedError(name: string, message: string): Error {
    const error = new Error(message)
    error.name = name
    return error
}

function makeFetchResponse(contentType: string, ok = true, status = 200) {
    const cancel = vi.fn(() => Promise.resolve())
    const response = {
        ok,
        status,
        body: { cancel },
        headers: {
            get: (name: string) => (name.toLowerCase() === "content-type" ? contentType : null),
        },
    } as unknown as Response
    return { response, cancel }
}

function flush(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.MockHls.instances.length = 0
    mocks.MockHls.configs.length = 0
    mocks.MockHls.isSupported.mockReturnValue(true)
    mocks.MockMpegtsPlayer.instances.length = 0
    mocks.createPlayerCalls.length = 0
    mocks.mpegts.getFeatureList.mockReturnValue({ mseLivePlayback: true })
})

afterEach(() => {
    stopDevEngine()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe("devProxyUrl", () => {
    it("proxies http and https URLs", () => {
        const http = "http://panel.example:8080/live/user/pass/1.ts"
        const https = "https://cdn.example/live/channel.m3u8?token=a%20b"
        expect(devProxyUrl(http)).toBe(`/__dev_stream?url=${encodeURIComponent(http)}`)
        expect(devProxyUrl(https)).toBe(`/__dev_stream?url=${encodeURIComponent(https)}`)
    })

    it("leaves blob, data and already proxied URLs unchanged", () => {
        expect(devProxyUrl("blob:http://localhost/abc")).toBe("blob:http://localhost/abc")
        expect(devProxyUrl("data:video/mp4;base64,AAAA")).toBe("data:video/mp4;base64,AAAA")
        const proxied = `/__dev_stream?url=${encodeURIComponent("https://cdn.example/a.m3u8")}`
        expect(devProxyUrl(proxied)).toBe(proxied)
    })
})

describe("detectStreamKind", () => {
    it("detects HLS, TS and native video extensions", () => {
        expect(detectStreamKind("https://cdn.example/live/channel.m3u8?token=abc")).toBe("hls")
        expect(detectStreamKind("http://panel.example/live/user/pass/5.ts?token=abc")).toBe("ts")
        expect(detectStreamKind("https://cdn.example/vod/movie.mp4")).toBe("native")
        expect(detectStreamKind("https://cdn.example/vod/movie.WEBM#start")).toBe("native")
    })

    it("returns unknown for untyped URLs", () => {
        expect(detectStreamKind("https://panel.example/live/user/pass/12345")).toBe("unknown")
        expect(detectStreamKind("")).toBe("unknown")
    })
})

describe("engineLabelForKind", () => {
    it("maps each engine kind to its label", () => {
        expect(engineLabelForKind("ts")).toBe("Web · TS")
        expect(engineLabelForKind("hls")).toBe("Web · HLS")
        expect(engineLabelForKind("native")).toBe("Web")
    })
})

describe("playWithDevEngine", () => {
    it("dispatches HLS URLs to hls.js", async () => {
        const video = makeVideo()
        const callbacks = makeCallbacks()
        const url = "https://cdn.example/live/channel.m3u8?token=abc"
        playWithDevEngine(url, video, callbacks)

        await vi.waitFor(() => expect(mocks.MockHls.instances).toHaveLength(1))
        const proxied = `/__dev_stream?url=${encodeURIComponent(url)}`
        const hls = mocks.MockHls.instances[0]
        expect(callbacks.onEngine).toHaveBeenCalledWith("Web · HLS")
        expect(mocks.MockHls.configs[0]).toEqual({ enableWorker: false, lowLatencyMode: true })
        expect(hls.attachMedia).toHaveBeenCalledWith(video)
        expect(hls.loadSource).toHaveBeenCalledWith(proxied)

        hls.handlers.get(mocks.MockHls.Events.MANIFEST_PARSED)?.()
        await flush()
        expect(video.play).toHaveBeenCalledTimes(1)
        expect(callbacks.onStart).toHaveBeenCalledTimes(1)
    })

    it("retries fatal HLS network and media errors once before tearing down", async () => {
        const video = makeVideo()
        const callbacks = makeCallbacks()
        playWithDevEngine("https://cdn.example/live.m3u8", video, callbacks)
        await vi.waitFor(() => expect(mocks.MockHls.instances).toHaveLength(1))
        const hls = mocks.MockHls.instances[0]
        const errorHandler = hls.handlers.get(mocks.MockHls.Events.ERROR)
        const networkError = {
            fatal: true,
            type: mocks.MockHls.ErrorTypes.NETWORK_ERROR,
            error: new Error("network down"),
        }
        errorHandler?.("hlsError", networkError)
        expect(hls.startLoad).toHaveBeenCalledTimes(1)
        expect(hls.destroy).not.toHaveBeenCalled()
        errorHandler?.("hlsError", networkError)
        expect(hls.startLoad).toHaveBeenCalledTimes(1)
        expect(hls.destroy).toHaveBeenCalledTimes(1)
        expect(callbacks.onError).toHaveBeenCalledWith("network down")

        stopDevEngine()
        playWithDevEngine("https://cdn.example/live.m3u8", video, callbacks)
        await vi.waitFor(() => expect(mocks.MockHls.instances).toHaveLength(2))
        const mediaHls = mocks.MockHls.instances[1]
        const mediaHandler = mediaHls.handlers.get(mocks.MockHls.Events.ERROR)
        const mediaError = {
            fatal: true,
            type: mocks.MockHls.ErrorTypes.MEDIA_ERROR,
            error: new Error("decode failed"),
        }
        mediaHandler?.("hlsError", mediaError)
        expect(mediaHls.recoverMediaError).toHaveBeenCalledTimes(1)
        expect(mediaHls.destroy).not.toHaveBeenCalled()
        mediaHandler?.("hlsError", mediaError)
        expect(mediaHls.destroy).toHaveBeenCalledTimes(1)
        expect(callbacks.onError).toHaveBeenCalledWith("decode failed")
    })

    it("falls back to native when hls.js is unsupported but native HLS exists", async () => {
        mocks.MockHls.isSupported.mockReturnValue(false)
        const video = makeVideo()
        video.canPlayType = vi.fn(() => "maybe" as CanPlayTypeResult)
        const callbacks = makeCallbacks()
        const url = "https://cdn.example/live.m3u8"
        playWithDevEngine(url, video, callbacks)

        await vi.waitFor(() => expect(callbacks.onStart).toHaveBeenCalledTimes(1))
        expect(mocks.MockHls.instances).toHaveLength(0)
        expect(video.getAttribute("src")).toBe(`/__dev_stream?url=${encodeURIComponent(url)}`)
        expect(callbacks.onError).not.toHaveBeenCalled()
    })

    it("uses originalUrl for stream kind and skips the dev proxy when requested", async () => {
        const video = makeVideo()
        const callbacks = makeCallbacks()
        const relayUrl = "https://relay.example/proxy?url=abc&raw=1"
        playWithDevEngine(relayUrl, video, callbacks, {
            originalUrl: "https://cdn.example/live/channel.m3u8",
            skipDevProxy: true,
        })

        await vi.waitFor(() => expect(mocks.MockHls.instances).toHaveLength(1))
        const hls = mocks.MockHls.instances[0]
        expect(callbacks.onEngine).toHaveBeenCalledWith("Web · HLS")
        expect(hls.loadSource).toHaveBeenCalledWith(relayUrl)

        const tsVideo = makeVideo()
        const tsCallbacks = makeCallbacks()
        const tsRelay = "https://relay.example/proxy?url=ts&raw=1"
        playWithDevEngine(tsRelay, tsVideo, tsCallbacks, {
            originalUrl: "http://panel.example/live/user/pass/5.ts",
            skipDevProxy: true,
        })
        await vi.waitFor(() => expect(mocks.MockMpegtsPlayer.instances).toHaveLength(1))
        expect(tsCallbacks.onEngine).toHaveBeenCalledWith("Web · TS")
        expect(mocks.createPlayerCalls[0]).toMatchObject({
            source: { type: "mpegts", isLive: true, url: tsRelay },
        })
    })

    it("dispatches TS URLs to mpegts.js and tears down on error", async () => {
        const video = makeVideo()
        const callbacks = makeCallbacks()
        const url = "http://panel.example:8080/live/user/pass/5.ts?token=xyz"
        playWithDevEngine(url, video, callbacks)

        await vi.waitFor(() => expect(mocks.MockMpegtsPlayer.instances).toHaveLength(1))
        const proxied = `/__dev_stream?url=${encodeURIComponent(url)}`
        expect(callbacks.onEngine).toHaveBeenCalledWith("Web · TS")
        expect(mocks.createPlayerCalls[0]).toEqual({
            source: { type: "mpegts", isLive: true, url: proxied },
            config: {
                enableWorker: false,
                enableStashBuffer: false,
                stashInitialSize: 128,
                liveBufferLatencyChasing: true,
            },
        })
        const player = mocks.MockMpegtsPlayer.instances[0]
        expect(player.attachMediaElement).toHaveBeenCalledWith(video)
        expect(player.load).toHaveBeenCalledTimes(1)
        await flush()
        expect(callbacks.onStart).toHaveBeenCalledTimes(1)

        player.handlers.get(mocks.mpegts.Events.ERROR)?.(
            "NetworkError",
            "NetworkStatusCodeInvalid",
            { code: 403, msg: "Forbidden" },
        )
        expect(player.pause).toHaveBeenCalledTimes(1)
        expect(player.unload).toHaveBeenCalledTimes(1)
        expect(player.detachMediaElement).toHaveBeenCalledTimes(1)
        expect(player.destroy).toHaveBeenCalledTimes(1)
        expect(callbacks.onError).toHaveBeenCalledWith(
            "NetworkError: NetworkStatusCodeInvalid (Forbidden)",
        )
    })

    it("reports an error when mpegts playback is unsupported", async () => {
        mocks.mpegts.getFeatureList.mockReturnValue({ mseLivePlayback: false })
        const video = makeVideo()
        const callbacks = makeCallbacks()
        playWithDevEngine("http://panel.example/live.ts", video, callbacks)

        await vi.waitFor(() =>
            expect(callbacks.onError).toHaveBeenCalledWith(
                "MPEG-TS playback is not supported in this browser",
            ),
        )
        expect(mocks.MockMpegtsPlayer.instances).toHaveLength(0)
    })

    it("plays native video URLs and reports ended and error events", async () => {
        const video = makeVideo()
        const callbacks = makeCallbacks()
        const url = "https://cdn.example/vod/movie.mp4"
        playWithDevEngine(url, video, callbacks)

        await vi.waitFor(() => expect(callbacks.onStart).toHaveBeenCalledTimes(1))
        expect(callbacks.onEngine).toHaveBeenCalledWith("Web")
        expect(video.getAttribute("src")).toBe(`/__dev_stream?url=${encodeURIComponent(url)}`)
        video.dispatchEvent(new Event("ended"))
        expect(callbacks.onEnd).toHaveBeenCalledTimes(1)
        expect(callbacks.onError).not.toHaveBeenCalled()

        const errorVideo = makeVideo()
        playWithDevEngine(url, errorVideo, callbacks)
        await vi.waitFor(() => expect(callbacks.onStart).toHaveBeenCalledTimes(2))
        errorVideo.dispatchEvent(new Event("error"))
        expect(callbacks.onError).toHaveBeenCalledWith("Could not play the channel")
    })

    it("probes unknown URLs and routes by content-type", async () => {
        const { response, cancel } = makeFetchResponse("application/vnd.apple.mpegurl")
        const fetchMock = vi.fn<typeof fetch>()
        fetchMock.mockResolvedValue(response)
        vi.stubGlobal("fetch", fetchMock)
        const video = makeVideo()
        const callbacks = makeCallbacks()
        const url = "https://panel.example/live/user/pass/12345"
        playWithDevEngine(url, video, callbacks)

        await vi.waitFor(() => expect(mocks.MockHls.instances).toHaveLength(1))
        const proxied = `/__dev_stream?url=${encodeURIComponent(url)}`
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(fetchMock.mock.calls[0][0]).toBe(proxied)
        const init = fetchMock.mock.calls[0][1] as RequestInit
        expect(init.method).toBe("GET")
        expect(init.signal?.aborted).toBe(true)
        expect(cancel).toHaveBeenCalledTimes(1)
        expect(callbacks.onEngine).toHaveBeenCalledWith("Web · HLS")
    })

    it("reports HTTP status when the content probe fails", async () => {
        const { response, cancel } = makeFetchResponse("text/plain", false, 403)
        const fetchMock = vi.fn<typeof fetch>()
        fetchMock.mockResolvedValue(response)
        vi.stubGlobal("fetch", fetchMock)
        const video = makeVideo()
        const callbacks = makeCallbacks()
        playWithDevEngine("https://panel.example/live/user/pass/403", video, callbacks)

        await vi.waitFor(() => expect(callbacks.onError).toHaveBeenCalledWith("HTTP 403"))
        expect(cancel).toHaveBeenCalledTimes(1)
        expect(callbacks.onEngine).not.toHaveBeenCalled()
        expect(mocks.MockHls.instances).toHaveLength(0)
        expect(mocks.MockMpegtsPlayer.instances).toHaveLength(0)
    })

    it("falls back to native when the content probe request fails", async () => {
        const fetchMock = vi.fn<typeof fetch>()
        fetchMock.mockRejectedValue(new TypeError("network failed"))
        vi.stubGlobal("fetch", fetchMock)
        const video = makeVideo()
        const callbacks = makeCallbacks()
        const url = "https://panel.example/live/user/pass/12345"
        playWithDevEngine(url, video, callbacks)

        await vi.waitFor(() => expect(callbacks.onStart).toHaveBeenCalledTimes(1))
        expect(callbacks.onEngine).toHaveBeenCalledWith("Web")
        expect(video.getAttribute("src")).toBe(`/__dev_stream?url=${encodeURIComponent(url)}`)
    })

    it("retries muted once when autoplay is blocked", async () => {
        const video = makeVideo()
        const playMock = vi.fn<() => Promise<void>>()
        playMock.mockRejectedValueOnce(namedError("NotAllowedError", "autoplay blocked"))
        playMock.mockResolvedValueOnce(undefined)
        video.play = playMock
        const callbacks = makeCallbacks()
        playWithDevEngine("https://cdn.example/vod/movie.mp4", video, callbacks)

        await vi.waitFor(() => expect(callbacks.onStart).toHaveBeenCalledTimes(1))
        expect(video.muted).toBe(true)
        expect(playMock).toHaveBeenCalledTimes(2)
        expect(callbacks.onError).not.toHaveBeenCalled()
        stopDevEngine()
        expect(video.muted).toBe(false)
    })

    it("restores muted state and tears down when the muted retry fails", async () => {
        const video = makeVideo()
        const playMock = vi.fn<() => Promise<void>>()
        playMock.mockRejectedValueOnce(namedError("NotAllowedError", "blocked"))
        playMock.mockRejectedValueOnce(namedError("NotAllowedError", "still blocked"))
        video.play = playMock
        const callbacks = makeCallbacks()
        playWithDevEngine("https://cdn.example/vod/movie.mp4", video, callbacks)

        await vi.waitFor(() => expect(callbacks.onError).toHaveBeenCalledWith("still blocked"))
        expect(playMock).toHaveBeenCalledTimes(2)
        expect(video.muted).toBe(false)
        expect(video.hasAttribute("src")).toBe(false)
        expect(video.pause).toHaveBeenCalled()
    })

    it("tears down active hls before reporting a play rejection", async () => {
        const deferred = deferredPlay()
        const video = makeVideo(deferred.play)
        const callbacks = makeCallbacks()
        const order: string[] = []
        callbacks.onError.mockImplementation(() => order.push("error"))
        playWithDevEngine("https://cdn.example/live.m3u8", video, callbacks)
        await vi.waitFor(() => expect(mocks.MockHls.instances).toHaveLength(1))
        const hls = mocks.MockHls.instances[0]
        hls.destroy.mockImplementation(() => order.push("destroy"))

        hls.handlers.get(mocks.MockHls.Events.MANIFEST_PARSED)?.()
        deferred.reject(namedError("NotSupportedError", "hls rejected"))
        await vi.waitFor(() => expect(callbacks.onError).toHaveBeenCalledWith("hls rejected"))
        expect(order).toEqual(["destroy", "error"])
        expect(video.hasAttribute("src")).toBe(false)
    })

    it("tears down active mpegts player before reporting a play rejection", async () => {
        const deferred = deferredPlay()
        const video = makeVideo(deferred.play)
        const callbacks = makeCallbacks()
        const order: string[] = []
        callbacks.onError.mockImplementation(() => order.push("error"))
        playWithDevEngine("http://panel.example/live.ts", video, callbacks)
        await vi.waitFor(() => expect(mocks.MockMpegtsPlayer.instances).toHaveLength(1))
        const player = mocks.MockMpegtsPlayer.instances[0]
        player.destroy.mockImplementation(() => order.push("destroy"))

        deferred.reject(namedError("NotSupportedError", "ts rejected"))
        await vi.waitFor(() => expect(callbacks.onError).toHaveBeenCalledWith("ts rejected"))
        expect(order).toEqual(["destroy", "error"])
        expect(player.pause).toHaveBeenCalledTimes(1)
        expect(player.unload).toHaveBeenCalledTimes(1)
        expect(player.detachMediaElement).toHaveBeenCalledTimes(1)
        expect(video.hasAttribute("src")).toBe(false)
    })

    it("tears down native playback before reporting a play rejection", async () => {
        const deferred = deferredPlay()
        const video = makeVideo(deferred.play)
        const callbacks = makeCallbacks()
        let hadSrcAtError: boolean | null = null
        callbacks.onError.mockImplementation(() => {
            hadSrcAtError = video.hasAttribute("src")
        })
        playWithDevEngine("https://cdn.example/vod/movie.mp4", video, callbacks)
        await vi.waitFor(() => expect(video.hasAttribute("src")).toBe(true))

        deferred.reject(namedError("NotSupportedError", "native rejected"))
        await vi.waitFor(() => expect(callbacks.onError).toHaveBeenCalledWith("native rejected"))
        expect(hadSrcAtError).toBe(false)
        expect(video.pause).toHaveBeenCalled()
        expect(video.load).toHaveBeenCalled()
    })

    it("routes unknown video/mp2t URLs to mpegts", async () => {
        const { response } = makeFetchResponse("video/mp2t")
        const fetchMock = vi.fn<typeof fetch>()
        fetchMock.mockResolvedValue(response)
        vi.stubGlobal("fetch", fetchMock)
        const video = makeVideo()
        const callbacks = makeCallbacks()
        playWithDevEngine("https://panel.example/live/stream1", video, callbacks)

        await vi.waitFor(() => expect(mocks.MockMpegtsPlayer.instances).toHaveLength(1))
        expect(callbacks.onEngine).toHaveBeenCalledWith("Web · TS")
    })

    it("routes unknown video/mp4 URLs to native playback", async () => {
        const { response } = makeFetchResponse("video/mp4")
        const fetchMock = vi.fn<typeof fetch>()
        fetchMock.mockResolvedValue(response)
        vi.stubGlobal("fetch", fetchMock)
        const video = makeVideo()
        const callbacks = makeCallbacks()
        const url = "https://panel.example/vod/stream1"
        playWithDevEngine(url, video, callbacks)

        await vi.waitFor(() => expect(callbacks.onStart).toHaveBeenCalledTimes(1))
        expect(callbacks.onEngine).toHaveBeenCalledWith("Web")
        expect(video.getAttribute("src")).toBe(`/__dev_stream?url=${encodeURIComponent(url)}`)
    })

    it("reports playback rejection errors other than NotAllowedError", async () => {
        const video = makeVideo()
        video.play = vi.fn(() => Promise.reject(namedError("NotSupportedError", "bad codec")))
        const callbacks = makeCallbacks()
        playWithDevEngine("https://cdn.example/vod/movie.mp4", video, callbacks)

        await vi.waitFor(() => expect(callbacks.onError).toHaveBeenCalledWith("bad codec"))
        expect(video.muted).toBe(false)
        expect(callbacks.onStart).not.toHaveBeenCalled()
    })

    it("ignores stale probe results after stop", async () => {
        let resolveFetch: ((value: Response) => void) | undefined
        const fetchMock = vi.fn<typeof fetch>()
        fetchMock.mockImplementation(
            () =>
                new Promise<Response>((resolve) => {
                    resolveFetch = resolve
                }),
        )
        vi.stubGlobal("fetch", fetchMock)
        const video = makeVideo()
        const callbacks = makeCallbacks()
        playWithDevEngine("https://panel.example/live/user/pass/123", video, callbacks)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        const signal = (fetchMock.mock.calls[0][1] as RequestInit).signal as AbortSignal
        expect(signal.aborted).toBe(false)

        stopDevEngine()
        expect(signal.aborted).toBe(true)
        resolveFetch?.(makeFetchResponse("application/vnd.apple.mpegurl").response)
        await flush()

        expect(callbacks.onEngine).not.toHaveBeenCalled()
        expect(callbacks.onError).not.toHaveBeenCalled()
        expect(callbacks.onStart).not.toHaveBeenCalled()
        expect(mocks.MockHls.instances).toHaveLength(0)
    })

    it("ignores stale dynamic imports after stop", async () => {
        const video = makeVideo()
        const callbacks = makeCallbacks()
        playWithDevEngine("https://cdn.example/live.m3u8", video, callbacks)
        stopDevEngine()
        await flush()

        expect(callbacks.onEngine).not.toHaveBeenCalled()
        expect(callbacks.onStart).not.toHaveBeenCalled()
        expect(callbacks.onError).not.toHaveBeenCalled()
        expect(mocks.MockHls.instances).toHaveLength(0)
        expect(video.play).not.toHaveBeenCalled()
    })

    it("stops mid-dynamic-import after stream kind resolves without attaching or playing", async () => {
        const video = makeVideo()
        const callbacks = makeCallbacks()
        callbacks.onEngine.mockImplementation(() => {
            stopDevEngine()
        })
        playWithDevEngine("https://cdn.example/live/channel.m3u8", video, callbacks)

        await vi.waitFor(() => expect(callbacks.onEngine).toHaveBeenCalledWith("Web · HLS"))
        await flush()
        expect(callbacks.onStart).not.toHaveBeenCalled()
        expect(mocks.MockHls.instances).toHaveLength(0)
        expect(video.play).not.toHaveBeenCalled()
        expect(video.hasAttribute("src")).toBe(false)
    })

    it("tears down the first active instance when zapping to another channel", async () => {
        const video = makeVideo()
        const callbacks = makeCallbacks()
        playWithDevEngine("https://cdn.example/live/first.m3u8", video, callbacks)
        await vi.waitFor(() => expect(mocks.MockHls.instances).toHaveLength(1))
        const firstHls = mocks.MockHls.instances[0]

        playWithDevEngine("http://panel.example/live/second.ts", video, callbacks)
        expect(firstHls.destroy).toHaveBeenCalledTimes(1)
        expect(video.hasAttribute("src")).toBe(false)

        await vi.waitFor(() => expect(mocks.MockMpegtsPlayer.instances).toHaveLength(1))
        expect(callbacks.onEngine).toHaveBeenNthCalledWith(1, "Web · HLS")
        expect(callbacks.onEngine).toHaveBeenNthCalledWith(2, "Web · TS")
        expect(mocks.MockMpegtsPlayer.instances[0].attachMediaElement).toHaveBeenCalledWith(video)
    })

    it("fires the startup watchdog after 12000ms and tears down", async () => {
        vi.useFakeTimers()
        const pendingPlay = new Promise<void>(() => {})
        const video = makeVideo(() => pendingPlay)
        const callbacks = makeCallbacks()
        playWithDevEngine("https://cdn.example/vod/movie.mp4", video, callbacks)

        await vi.advanceTimersByTimeAsync(0)
        expect(callbacks.onEngine).toHaveBeenCalledWith("Web")
        expect(video.hasAttribute("src")).toBe(true)
        expect(callbacks.onStart).not.toHaveBeenCalled()

        await vi.advanceTimersByTimeAsync(11999)
        expect(callbacks.onError).not.toHaveBeenCalled()
        expect(video.hasAttribute("src")).toBe(true)

        await vi.advanceTimersByTimeAsync(1)
        expect(callbacks.onError).toHaveBeenCalledWith("The channel is not responding")
        expect(video.pause).toHaveBeenCalled()
        expect(video.load).toHaveBeenCalled()
        expect(video.hasAttribute("src")).toBe(false)
    })
})

describe("stopDevEngine", () => {
    it("tears down an active mpegts player and clears the video", async () => {
        const video = makeVideo()
        const callbacks = makeCallbacks()
        playWithDevEngine("http://panel.example/live.ts", video, callbacks)
        await vi.waitFor(() => expect(mocks.MockMpegtsPlayer.instances).toHaveLength(1))
        const player = mocks.MockMpegtsPlayer.instances[0]

        stopDevEngine()
        expect(player.pause).toHaveBeenCalledTimes(1)
        expect(player.unload).toHaveBeenCalledTimes(1)
        expect(player.detachMediaElement).toHaveBeenCalledTimes(1)
        expect(player.destroy).toHaveBeenCalledTimes(1)
        expect(video.pause).toHaveBeenCalled()
        expect(video.load).toHaveBeenCalled()
        expect(video.hasAttribute("src")).toBe(false)
    })

    it("destroys an active hls instance", async () => {
        const video = makeVideo()
        const callbacks = makeCallbacks()
        playWithDevEngine("https://cdn.example/live.m3u8", video, callbacks)
        await vi.waitFor(() => expect(mocks.MockHls.instances).toHaveLength(1))
        const hls = mocks.MockHls.instances[0]

        stopDevEngine()
        expect(hls.destroy).toHaveBeenCalledTimes(1)
        expect(video.hasAttribute("src")).toBe(false)
    })

    it("removes native listeners and clears the video", async () => {
        const video = makeVideo()
        const callbacks = makeCallbacks()
        playWithDevEngine("https://cdn.example/vod/movie.mp4", video, callbacks)
        await vi.waitFor(() => expect(callbacks.onStart).toHaveBeenCalledTimes(1))

        stopDevEngine()
        video.dispatchEvent(new Event("ended"))
        video.dispatchEvent(new Event("error"))
        expect(callbacks.onEnd).not.toHaveBeenCalled()
        expect(callbacks.onError).not.toHaveBeenCalled()
        expect(video.pause).toHaveBeenCalled()
        expect(video.load).toHaveBeenCalled()
        expect(video.hasAttribute("src")).toBe(false)
    })

    it("does nothing for an empty URL but still stops prior playback", async () => {
        const video = makeVideo()
        const callbacks = makeCallbacks()
        playWithDevEngine("https://cdn.example/vod/movie.mp4", video, callbacks)
        await vi.waitFor(() => expect(callbacks.onStart).toHaveBeenCalledTimes(1))
        playWithDevEngine("", video, callbacks)
        expect(callbacks.onEngine).toHaveBeenCalledTimes(1)
        expect(video.hasAttribute("src")).toBe(false)
    })
})
