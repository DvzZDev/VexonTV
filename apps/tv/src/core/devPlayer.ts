import type Hls from "hls.js"

export type DevEngineKind = "ts" | "hls" | "native"

export interface DevPlayCallbacks {
    onStart?: () => void
    onError?: (message: string) => void
    onEnd?: () => void
    onEngine?: (label: string) => void
}

type MpegtsPlayer = ReturnType<(typeof import("mpegts.js"))["default"]["createPlayer"]>

interface DevEmitter {
    id: number
    active(): boolean
    start(): void
    end(): void
    engine(label: string): void
}

const START_TIMEOUT_MS = 12000

let sessionToken = 0
let probeController: AbortController | null = null
let activeHls: Hls | null = null
let activeTs: MpegtsPlayer | null = null
let activeVideo: HTMLVideoElement | null = null
let activeCallbacks: DevPlayCallbacks | null = null
let nativeCleanup: (() => void) | null = null
let autoMutedVideo: HTMLVideoElement | null = null
let startTimer: ReturnType<typeof setTimeout> | null = null

function safely(action: () => void): void {
    try {
        action()
    } catch {
        // ignore: teardown must continue even if one step fails
    }
}

export function devProxyUrl(rawUrl: string): string {
    if (!rawUrl) return rawUrl
    if (/^(blob:|data:)/i.test(rawUrl)) return rawUrl
    if (rawUrl.startsWith("/__dev_stream")) return rawUrl
    if (/^https?:\/\//i.test(rawUrl)) {
        try {
            if (new URL(rawUrl).pathname === "/__dev_stream") return rawUrl
        } catch {
            // ignore: malformed URL falls through to proxy wrapper
        }
        return `/__dev_stream?url=${encodeURIComponent(rawUrl)}`
    }
    return rawUrl
}

export function detectStreamKind(rawUrl: string): DevEngineKind | "unknown" {
    if (!rawUrl) return "unknown"
    const path = rawUrl.split(/[?#]/)[0].toLowerCase()
    if (path.endsWith(".m3u8")) return "hls"
    if (path.endsWith(".ts")) return "ts"
    if (/\.(mp4|webm|ogg|ogv|mov|m4v|mkv)$/.test(path)) return "native"
    return "unknown"
}

export function engineLabelForKind(kind: DevEngineKind): string {
    if (kind === "ts") return "Web · TS"
    if (kind === "hls") return "Web · HLS"
    return "Web"
}

function kindFromContentType(value: string | null): DevEngineKind {
    const type = (value || "").toLowerCase()
    if (type.includes("mpegurl")) return "hls"
    if (type.includes("mp2t") || type.includes("octet-stream")) return "ts"
    if (type.startsWith("video/")) return "native"
    return "ts"
}

function errorName(error: unknown): string {
    if (error && typeof error === "object" && "name" in error) {
        const name = (error as { name?: unknown }).name
        return typeof name === "string" ? name : ""
    }
    return ""
}

function isAbortError(error: unknown): boolean {
    return errorName(error) === "AbortError"
}

function playErrorMessage(error: unknown): string {
    if (error && typeof error === "object" && "message" in error) {
        const message = (error as { message?: unknown }).message
        if (typeof message === "string" && message) return message
    }
    if (typeof error === "string" && error) return error
    return "Could not start playback"
}

function hlsErrorMessage(data: { details?: string; error?: unknown }): string {
    if (data.error && typeof data.error === "object" && "message" in data.error) {
        const message = (data.error as { message?: unknown }).message
        if (typeof message === "string" && message) return message
    }
    if (data.details) return `HLS playback error: ${data.details}`
    return "HLS playback error"
}

function mpegtsErrorMessage(args: unknown[]): string {
    const parts = args
        .slice(0, 2)
        .filter((part): part is string => typeof part === "string" && part.length > 0)
    let message = parts.join(": ")
    const info = args[2]
    if (info && typeof info === "object" && "msg" in info) {
        const detail = (info as { msg?: unknown }).msg
        if (typeof detail === "string" && detail) {
            message = message ? `${message} (${detail})` : detail
        }
    }
    return message || "MPEG-TS playback error"
}

function clearStartTimer(): void {
    if (startTimer === null) return
    clearTimeout(startTimer)
    startTimer = null
}

function failPlayback(message: string, id: number): void {
    if (id !== sessionToken) return
    const callbacks = activeCallbacks
    stopDevEngine()
    callbacks?.onError?.(message)
}

function safePlay(video: HTMLVideoElement, emit: DevEmitter, allowMutedRetry = true): void {
    function onRejected(error: unknown): void {
        if (!emit.active()) return
        const name = errorName(error)
        if (name === "AbortError") return
        if (allowMutedRetry && name === "NotAllowedError" && !video.muted) {
            video.muted = true
            autoMutedVideo = video
            safePlay(video, emit, false)
            return
        }
        failPlayback(playErrorMessage(error), emit.id)
    }

    let result: Promise<void>
    try {
        result = video.play()
    } catch (error) {
        onRejected(error)
        return
    }
    Promise.resolve(result).then(() => {
        if (!emit.active()) return
        emit.start()
    }, onRejected)
}

function unbindNative(): void {
    if (!nativeCleanup) return
    const cleanup = nativeCleanup
    nativeCleanup = null
    cleanup()
}

function bindNativeEvents(video: HTMLVideoElement, emit: DevEmitter): void {
    function unbind(): void {
        video.removeEventListener("error", onError)
        video.removeEventListener("ended", onEnded)
        if (nativeCleanup === unbind) nativeCleanup = null
    }
    function onError(): void {
        failPlayback("Could not play the channel", emit.id)
    }
    function onEnded(): void {
        unbind()
        emit.end()
    }
    video.addEventListener("error", onError, { once: true })
    video.addEventListener("ended", onEnded, { once: true })
    nativeCleanup = unbind
}

function playNative(proxiedUrl: string, video: HTMLVideoElement, emit: DevEmitter): void {
    unbindNative()
    video.src = proxiedUrl
    bindNativeEvents(video, emit)
    safePlay(video, emit)
}

function teardownHls(hls: Hls): void {
    if (activeHls === hls) activeHls = null
    safely(() => hls.destroy())
}

async function startHls(
    proxiedUrl: string,
    video: HTMLVideoElement,
    emit: DevEmitter,
): Promise<void> {
    let mod: typeof import("hls.js")
    try {
        mod = await import("hls.js")
    } catch {
        failPlayback("Could not load the HLS playback engine", emit.id)
        return
    }
    if (!emit.active()) return
    const HlsClass = mod.default
    if (!HlsClass.isSupported()) {
        if (video.canPlayType("application/vnd.apple.mpegurl")) {
            playNative(proxiedUrl, video, emit)
            return
        }
        failPlayback("HLS playback is not supported in this browser", emit.id)
        return
    }

    const hls = new HlsClass({ enableWorker: false, lowLatencyMode: true })
    activeHls = hls
    let networkRetries = 0
    let mediaRetries = 0

    hls.on(HlsClass.Events.MANIFEST_PARSED, () => {
        if (!emit.active()) return
        safePlay(video, emit)
    })
    hls.on(HlsClass.Events.ERROR, (_event, data) => {
        if (!emit.active() || !data.fatal) return
        if (data.type === HlsClass.ErrorTypes.NETWORK_ERROR && networkRetries < 1) {
            networkRetries += 1
            hls.startLoad()
            return
        }
        if (data.type === HlsClass.ErrorTypes.MEDIA_ERROR && mediaRetries < 1) {
            mediaRetries += 1
            hls.recoverMediaError()
            return
        }
        failPlayback(hlsErrorMessage(data), emit.id)
    })

    hls.attachMedia(video)
    hls.loadSource(proxiedUrl)
}

function teardownTs(player: MpegtsPlayer): void {
    if (activeTs === player) activeTs = null
    safely(() => player.pause())
    safely(() => player.unload())
    safely(() => player.detachMediaElement())
    safely(() => player.destroy())
}

async function startTs(
    proxiedUrl: string,
    video: HTMLVideoElement,
    emit: DevEmitter,
): Promise<void> {
    let mod: typeof import("mpegts.js")
    try {
        mod = await import("mpegts.js")
    } catch {
        failPlayback("Could not load the MPEG-TS playback engine", emit.id)
        return
    }
    if (!emit.active()) return
    const mpegts = mod.default
    if (!mpegts.getFeatureList().mseLivePlayback) {
        failPlayback("MPEG-TS playback is not supported in this browser", emit.id)
        return
    }

    const player = mpegts.createPlayer(
        { type: "mpegts", isLive: true, url: proxiedUrl },
        {
            enableWorker: false,
            enableStashBuffer: false,
            stashInitialSize: 128,
            liveBufferLatencyChasing: true,
        },
    )
    activeTs = player
    player.on(mpegts.Events.ERROR, (...args: unknown[]) => {
        if (!emit.active()) return
        failPlayback(mpegtsErrorMessage(args), emit.id)
    })
    player.attachMediaElement(video)
    player.load()
    safePlay(video, emit)
}

async function resolveEngineKind(
    url: string,
    proxiedUrl: string,
    emit: DevEmitter,
): Promise<DevEngineKind | null> {
    const known = detectStreamKind(url)
    if (known !== "unknown") return known
    const controller = new AbortController()
    probeController = controller
    try {
        const res = await fetch(proxiedUrl, { method: "GET", signal: controller.signal })
        if (!emit.active()) return null
        if (!res.ok) {
            void res.body?.cancel().catch(() => {
                // ignore: body cancellation is best-effort
            })
            controller.abort()
            failPlayback(`HTTP ${res.status}`, emit.id)
            return null
        }
        const kind = kindFromContentType(res.headers.get("content-type"))
        void res.body?.cancel().catch(() => {
            // ignore: body cancellation is best-effort
        })
        controller.abort()
        return kind
    } catch (error) {
        if (!emit.active() || isAbortError(error)) return null
        return "native"
    } finally {
        if (probeController === controller) probeController = null
    }
}

function createEmitter(callbacks: DevPlayCallbacks, id: number, active: () => boolean): DevEmitter {
    return {
        id,
        active,
        start: () => {
            if (!active()) return
            clearStartTimer()
            callbacks.onStart?.()
        },
        end: () => {
            if (active()) callbacks.onEnd?.()
        },
        engine: (label) => {
            if (active()) callbacks.onEngine?.(label)
        },
    }
}

export function playWithDevEngine(
    url: string,
    video: HTMLVideoElement,
    callbacks: DevPlayCallbacks,
    options?: { originalUrl?: string; skipDevProxy?: boolean },
): void {
    stopDevEngine()
    if (!url) return
    const token = ++sessionToken
    activeVideo = video
    activeCallbacks = callbacks
    const emit = createEmitter(callbacks, token, () => token === sessionToken)
    const originalUrl = options?.originalUrl || url
    const proxiedUrl = options?.skipDevProxy ? url : devProxyUrl(url)
    startTimer = setTimeout(() => {
        startTimer = null
        failPlayback("The channel is not responding", token)
    }, START_TIMEOUT_MS)

    void (async () => {
        const kind = await resolveEngineKind(originalUrl, proxiedUrl, emit)
        if (kind === null || !emit.active()) return
        emit.engine(engineLabelForKind(kind))
        if (kind === "hls") await startHls(proxiedUrl, video, emit)
        else if (kind === "ts") await startTs(proxiedUrl, video, emit)
        else playNative(proxiedUrl, video, emit)
    })()
}

export function stopDevEngine(): void {
    sessionToken += 1
    clearStartTimer()
    if (autoMutedVideo) {
        autoMutedVideo.muted = false
        autoMutedVideo = null
    }
    if (probeController) {
        const controller = probeController
        probeController = null
        controller.abort()
    }
    if (activeHls) teardownHls(activeHls)
    if (activeTs) teardownTs(activeTs)
    unbindNative()
    if (activeVideo) {
        const video = activeVideo
        activeVideo = null
        safely(() => video.pause())
        video.removeAttribute("src")
        safely(() => video.load())
    }
    activeCallbacks = null
}
