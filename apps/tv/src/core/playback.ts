import { computed, signal } from "@preact/signals"
import { resolveProxyUrl } from "@vexontv/shared"
import type { Channel, PlayerRect, Program } from "../types/domain"
import { api } from "./api"
import { ensureEpgLoaded, getCachedEpg, getNowAndNext } from "./epg"
import { closeModalFocus, openModalFocus } from "./focus"
import { channelKey, effectiveProxyUrl, recordRecent, syncDisplayMethod } from "./library"
import { player } from "./player"
import { activeRoute } from "./routes"
import { channelsBySource, sources } from "./sources"
import { restorePreviewAudio, silencePreviewAudio } from "./tizen"

export type PlayStatus = "idle" | "opening" | "playing" | "error"

export interface PlayableItem {
    sourceId: string
    channel: Channel
}

export const previewItem = signal<PlayableItem | null>(null)
export const previewPrograms = signal<Program[]>([])
export const previewActive = signal<boolean>(false)
export const previewMuted = signal<boolean>(false)
export const previewStatus = signal<PlayStatus>("idle")
export const previewError = signal<string | null>(null)
export const previewStageLeft = signal<number>(0)
export const playingItem = signal<PlayableItem | null>(null)
export const previousItem = signal<PlayableItem | null>(null)
export const playStatus = signal<PlayStatus>("idle")
export const playError = signal<string | null>(null)
export const zapQueue = signal<PlayableItem[]>([])
export const zapOpen = signal<boolean>(false)
export const nowProgram = signal<Program | null>(null)
export const nextProgram = signal<Program | null>(null)
export const activeEngineLabel = signal<string | null>(null)

export const isPlayerOpen = computed<boolean>(() => playingItem.value !== null)

const EPG_REFRESH_MS = 30000

let previewEpgSeq = 0
let streamToken = 0
let epgSeq = 0
let stopDevRef: (() => void) | null = null
let epgTimer: ReturnType<typeof setInterval> | null = null
let reconnectUsed = false
let previewReconnectUsed = false
let activeResolvedUrl: string | null = null
let lastPreviewRect: PlayerRect | null = null
let savedPreviewCss: { left: string; top: string; width: string; height: string } | null = null

export function stopDevPlayback(): void {
    stopDevRef?.()
    activeEngineLabel.value = null
}

function sameItem(a: PlayableItem | null, b: PlayableItem | null): boolean {
    if (!a || !b) return false
    return a.sourceId === b.sourceId && channelKey(a.channel) === channelKey(b.channel)
}

export const zapPosition = computed<{ current: number; total: number } | null>(() => {
    const current = playingItem.value
    const queue = zapQueue.value
    if (!current || queue.length <= 1) return null
    const idx = queue.findIndex((item) => sameItem(item, current))
    if (idx < 0) return null
    return { current: idx + 1, total: queue.length }
})

export function isSameChannel(
    item: PlayableItem | null,
    sourceId: string,
    channel: Channel,
): boolean {
    return sameItem(item, { sourceId, channel })
}

function snapshotPreviewCssRect(): void {
    if (typeof document === "undefined") return
    const rootStyle = document.documentElement.style
    const left = rootStyle.getPropertyValue("--preview-left")
    const top = rootStyle.getPropertyValue("--preview-top")
    const width = rootStyle.getPropertyValue("--preview-width")
    const height = rootStyle.getPropertyValue("--preview-height")
    if (left && top && width && height) {
        savedPreviewCss = { left, top, width, height }
    }
}

function restorePreviewCssRect(): void {
    if (typeof document === "undefined" || !savedPreviewCss) return
    const rootStyle = document.documentElement.style
    rootStyle.setProperty("--preview-left", savedPreviewCss.left)
    rootStyle.setProperty("--preview-top", savedPreviewCss.top)
    rootStyle.setProperty("--preview-width", savedPreviewCss.width)
    rootStyle.setProperty("--preview-height", savedPreviewCss.height)
}

export function clearPreviewCssRect(): void {
    if (typeof document === "undefined") return
    const rootStyle = document.documentElement.style
    rootStyle.removeProperty("--preview-left")
    rootStyle.removeProperty("--preview-top")
    rootStyle.removeProperty("--preview-width")
    rootStyle.removeProperty("--preview-height")
}

export function loadChannelEpg(
    sourceId: string,
    channel: Channel,
    resolvedUrl?: string,
): Promise<Program[]> {
    const url = resolvedUrl || channel.url
    const source = sources.value.find((s) => s.id === sourceId)
    const epgUrl = source?.epgUrl
    const proxy = effectiveProxyUrl(source)

    if (url) {
        return api
            .loadNowPlaying(url, proxy)
            .then((list) => {
                if (list !== null) return list
                if (!epgUrl) return []
                const cached = getCachedEpg(epgUrl, proxy)
                if (cached) return getNowAndNext(channel, epgUrl, undefined, proxy)
                return ensureEpgLoaded(epgUrl, proxy).then(() =>
                    getNowAndNext(channel, epgUrl, undefined, proxy),
                )
            })
            .catch(() => {
                return epgUrl ? getNowAndNext(channel, epgUrl, undefined, proxy) : []
            })
    }

    if (!epgUrl) return Promise.resolve([])
    if (getCachedEpg(epgUrl, proxy)) {
        return Promise.resolve(getNowAndNext(channel, epgUrl, undefined, proxy))
    }
    return ensureEpgLoaded(epgUrl, proxy).then(() =>
        getNowAndNext(channel, epgUrl, undefined, proxy),
    )
}

export function setPreview(sourceId: string, channel: Channel, queue?: PlayableItem[]): void {
    const next: PlayableItem = { sourceId, channel }
    if (queue && queue.length > 0) zapQueue.value = queue
    if (sameItem(previewItem.value, next)) return
    previewItem.value = next
    previewPrograms.value = []

    const source = sources.value.find((s) => s.id === sourceId)
    if (!channel.url && !source?.epgUrl) return
    const seq = ++previewEpgSeq
    void loadChannelEpg(sourceId, channel)
        .then((list) => {
            if (seq !== previewEpgSeq) return
            previewPrograms.value = list
        })
        .catch(() => {
            if (seq !== previewEpgSeq) return
            previewPrograms.value = []
        })
}

function buildFallbackQueue(sourceId: string, channel: Channel): PlayableItem[] {
    const all = channelsBySource.value[sourceId] ?? []
    const sameGroup = all.filter((c) => c.group === channel.group)
    const list = sameGroup.length > 1 ? sameGroup : all
    if (list.length > 0) return list.map((c) => ({ sourceId, channel: c }))
    return [{ sourceId, channel }]
}

function clearEpgTimer(): void {
    if (epgTimer !== null) {
        clearInterval(epgTimer)
        epgTimer = null
    }
}

function fetchPlayingEpg(item: PlayableItem, resolvedUrl: string, seq: number): void {
    void loadChannelEpg(item.sourceId, item.channel, resolvedUrl)
        .then((items) => {
            if (seq !== epgSeq) return
            nowProgram.value = items[0] ?? null
            nextProgram.value = items[1] ?? null
        })
        .catch(() => {
            if (seq !== epgSeq) return
            nowProgram.value = null
            nextProgram.value = null
        })
}

function startPlayingEpg(item: PlayableItem, resolvedUrl: string): void {
    clearEpgTimer()
    const seq = ++epgSeq
    fetchPlayingEpg(item, resolvedUrl, seq)
    epgTimer = setInterval(() => fetchPlayingEpg(item, resolvedUrl, seq), EPG_REFRESH_MS)
}

function syncPreviewAudio(): void {
    if (previewMuted.value && playingItem.value === null) {
        silencePreviewAudio()
    } else {
        restorePreviewAudio()
    }
}

export function setPreviewMuted(muted: boolean): void {
    previewMuted.value = muted
    if (muted && previewActive.value && playingItem.value === null) {
        silencePreviewAudio()
    } else {
        restorePreviewAudio()
    }
}

function startStream(item: PlayableItem, token: number, previewRect?: PlayerRect | null): void {
    clearEpgTimer()
    stopDevPlayback()
    syncPreviewAudio()
    activeResolvedUrl = null
    const source = sources.value.find((s) => s.id === item.sourceId)
    const resolve =
        !item.channel.url && source?.kind === "stalker"
            ? api.resolveStalkerUrl(source, item.channel)
            : Promise.resolve(item.channel.url)

    resolve
        .then((url) => {
            if (token !== streamToken) return
            if (!url) throw new Error("No stream address available")
            activeResolvedUrl = url
            const proxy = effectiveProxyUrl(source)
            const streamUrl = resolveProxyUrl(proxy, url)
            syncDisplayMethod()
            const isPreview = previewRect !== undefined && playingItem.value === null
            if (import.meta.env.DEV && import.meta.env.MODE !== "test" && !player.hardware()) {
                const videoEl = document.getElementById("videoPlayer") as HTMLVideoElement | null
                if (videoEl) {
                    activeEngineLabel.value = "Web"
                    void import("./devPlayer")
                        .then((mod) => {
                            if (token !== streamToken) return
                            stopDevRef = mod.stopDevEngine
                            mod.playWithDevEngine(
                                streamUrl,
                                videoEl,
                                {
                                    onStart: () => {
                                        if (token !== streamToken) return
                                        handlePlayStarted()
                                    },
                                    onError: (msg) => {
                                        if (token !== streamToken) return
                                        handlePlayError(msg)
                                    },
                                    onEnd: () => {
                                        if (token !== streamToken) return
                                        handlePlayEnded()
                                    },
                                    onEngine: (label) => {
                                        if (token !== streamToken) return
                                        activeEngineLabel.value = label
                                    },
                                },
                                { originalUrl: url, skipDevProxy: Boolean(proxy) },
                            )
                        })
                        .catch((error: unknown) => {
                            if (token !== streamToken) return
                            const message = error instanceof Error ? error.message : String(error)
                            handlePlayError(message)
                        })
                } else {
                    activeEngineLabel.value = null
                    if (isPreview && previewRect) player.play(streamUrl, previewRect)
                    else player.play(streamUrl)
                }
            } else {
                activeEngineLabel.value = null
                if (isPreview && previewRect) player.play(streamUrl, previewRect)
                else player.play(streamUrl)
            }
            if (playingItem.value !== null) {
                startPlayingEpg(item, url)
            }
        })
        .catch((error: unknown) => {
            if (token !== streamToken) return
            const message = error instanceof Error ? error.message : String(error)
            handlePlayError(message)
        })
}

export function startPreview(
    sourceId: string,
    channel: Channel,
    queue?: PlayableItem[],
    rect?: PlayerRect | null,
    muted = false,
): void {
    if (playingItem.value !== null) return
    setPreview(sourceId, channel, queue)
    lastPreviewRect = rect ?? lastPreviewRect
    previewReconnectUsed = false
    previewActive.value = true
    previewMuted.value = muted
    previewStatus.value = "opening"
    previewError.value = null
    document.body.classList.add("previewing")
    syncPreviewAudio()

    const token = ++streamToken
    startStream({ sourceId, channel }, token, lastPreviewRect ?? null)
}

export function updatePreviewRect(rect: PlayerRect | null): void {
    lastPreviewRect = rect
    if (!previewActive.value || playingItem.value !== null || !rect) return
    if (player.hardware()) {
        player.setRect?.(rect)
    }
}

export function stopPreview(clearItem = false): void {
    if (playingItem.value !== null) {
        previewActive.value = false
        previewMuted.value = false
        previewStatus.value = "idle"
        previewError.value = null
        document.body.classList.remove("previewing")
        if (clearItem) {
            previewItem.value = null
            previewPrograms.value = []
        }
        return
    }
    const wasActive = previewActive.value
    streamToken++
    previewReconnectUsed = false
    activeResolvedUrl = null
    lastPreviewRect = null
    savedPreviewCss = null
    previewActive.value = false
    previewMuted.value = false
    previewStatus.value = "idle"
    previewError.value = null
    previewStageLeft.value = 0
    document.body.classList.remove("previewing")
    clearPreviewCssRect()
    restorePreviewAudio()
    if (clearItem) {
        previewItem.value = null
        previewPrograms.value = []
    }
    if (wasActive) {
        stopDevPlayback()
        player.clearRect?.()
        player.stop()
    }
}

export function playChannel(sourceId: string, channel: Channel, queue?: PlayableItem[]): void {
    const prev = playingItem.value
    const wasOpen = prev !== null
    const item: PlayableItem = { sourceId, channel }
    const nextQueue =
        queue && queue.length > 0
            ? queue
            : zapQueue.value.length > 1
              ? zapQueue.value
              : buildFallbackQueue(sourceId, channel)

    const canPromotePreview =
        !wasOpen &&
        previewActive.value &&
        sameItem(previewItem.value, item) &&
        (previewStatus.value === "playing" || previewStatus.value === "opening")

    if (prev && !sameItem(prev, item)) previousItem.value = prev
    reconnectUsed = false
    previewReconnectUsed = false
    zapQueue.value = nextQueue
    playingItem.value = item
    previewItem.value = item
    playError.value = null
    recordRecent(sourceId, channel)

    if (canPromotePreview) {
        const promotedStatus = previewStatus.value === "playing" ? "playing" : "opening"
        previewActive.value = false
        previewMuted.value = false
        previewStatus.value = "idle"
        previewError.value = null
        playStatus.value = promotedStatus
        nowProgram.value = previewPrograms.value[0] ?? null
        nextProgram.value = previewPrograms.value[1] ?? null
        document.body.classList.remove("previewing")
        document.body.classList.add("playing")
        snapshotPreviewCssRect()
        clearPreviewCssRect()
        restorePreviewAudio()
        player.clearRect?.()
        if (player.hardware()) {
            player.setRect?.()
        }
        openModalFocus()
        const url = activeResolvedUrl || item.channel.url
        if (url) startPlayingEpg(item, url)
        return
    }

    previewActive.value = false
    previewMuted.value = false
    previewStatus.value = "idle"
    previewError.value = null
    previewStageLeft.value = 0
    restorePreviewAudio()
    if (activeRoute.value === "tv") {
        snapshotPreviewCssRect()
    } else {
        lastPreviewRect = null
        savedPreviewCss = null
    }
    playStatus.value = "opening"
    nowProgram.value = null
    nextProgram.value = null
    document.body.classList.remove("previewing")
    document.body.classList.add("playing")
    clearPreviewCssRect()
    player.clearRect?.()
    if (!wasOpen) openModalFocus()

    const token = ++streamToken
    startStream(item, token)
}

export function zap(step: 1 | -1): boolean {
    const current = playingItem.value
    const queue = zapQueue.value
    if (!current || queue.length < 2) return false
    const idx = queue.findIndex((item) => sameItem(item, current))
    const base = idx >= 0 ? idx : 0
    const nextIdx = (base + step + queue.length) % queue.length
    const target = queue[nextIdx]
    if (!target) return false
    playChannel(target.sourceId, target.channel, queue)
    return true
}

export function retryPlay(): void {
    const current = playingItem.value
    if (!current) return
    reconnectUsed = false
    playStatus.value = "opening"
    playError.value = null
    const token = ++streamToken
    startStream(current, token)
}

export function recallPrevious(): boolean {
    const previous = previousItem.value
    if (!previous) return false
    const queue = zapQueue.value
    playChannel(previous.sourceId, previous.channel, queue.length > 0 ? queue : undefined)
    return true
}

export function exitPlayer(): void {
    const current = playingItem.value
    const keepInPreview =
        activeRoute.value === "tv" && current !== null && playStatus.value !== "error"

    epgSeq++
    clearEpgTimer()
    zapOpen.value = false

    if (keepInPreview) {
        const promotedStatus: PlayStatus = playStatus.value === "playing" ? "playing" : "opening"
        const programs = [nowProgram.value, nextProgram.value].filter(
            (program): program is Program => program !== null,
        )
        playingItem.value = null
        previewItem.value = current
        previewPrograms.value = programs
        previewActive.value = true
        previewStatus.value = promotedStatus
        previewError.value = null
        playStatus.value = "idle"
        playError.value = null
        nowProgram.value = null
        nextProgram.value = null
        reconnectUsed = false
        previewReconnectUsed = false
        // Restore preview geometry and add .previewing before removing .playing to prevent a shift/z-index flash.
        restorePreviewCssRect()
        if (player.hardware() && lastPreviewRect) {
            player.setRect?.(lastPreviewRect)
        }
        document.body.classList.add("previewing")
        document.body.classList.remove("playing")
        closeModalFocus()
        return
    }

    streamToken++
    playingItem.value = null
    previewActive.value = false
    previewStatus.value = "idle"
    previewError.value = null
    previewStageLeft.value = 0
    playStatus.value = "idle"
    playError.value = null
    nowProgram.value = null
    nextProgram.value = null
    activeResolvedUrl = null
    lastPreviewRect = null
    savedPreviewCss = null
    reconnectUsed = false
    previewReconnectUsed = false
    stopDevPlayback()
    player.clearRect?.()
    player.stop()
    clearPreviewCssRect()
    document.body.classList.remove("previewing")
    document.body.classList.remove("playing")
    closeModalFocus()
}

export function handlePlayStarted(): void {
    if (playingItem.value) {
        if (playStatus.value === "error" || playStatus.value === "idle") return
        playStatus.value = "playing"
        playError.value = null
        return
    }
    if (previewActive.value) {
        if (previewStatus.value === "error" || previewStatus.value === "idle") return
        previewStatus.value = "playing"
        previewError.value = null
    }
}

export function handlePlayEnded(): void {
    const current = playingItem.value
    if (current) {
        if (playStatus.value === "error") return
        if (!reconnectUsed) {
            reconnectUsed = true
            playStatus.value = "opening"
            playError.value = null
            const token = ++streamToken
            startStream(current, token)
            return
        }
        handlePlayError("Stream ended")
        return
    }
    const preview = previewItem.value
    if (previewActive.value && preview) {
        if (previewStatus.value === "error") return
        if (!previewReconnectUsed) {
            previewReconnectUsed = true
            previewStatus.value = "opening"
            previewError.value = null
            const token = ++streamToken
            startStream(preview, token, lastPreviewRect ?? null)
            return
        }
        handlePlayError("Stream ended")
    }
}

export function handlePlayError(message: string): void {
    if (playingItem.value) {
        playStatus.value = "error"
        playError.value = message || "Could not open the channel"
        return
    }
    if (previewActive.value) {
        previewStatus.value = "error"
        previewError.value = message || "Could not open the channel"
    }
}

export function formatProgramClock(value?: string): string {
    if (!value) return ""
    const match = value.match(/(\d{1,2}:\d{2})/)
    return match ? match[1] : value
}

export function programProgress(program?: Program | null): number | null {
    if (!program?.start || !program.end) return null
    const start = Date.parse(program.start.replace(" ", "T"))
    const end = Date.parse(program.end.replace(" ", "T"))
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null
    const pct = ((Date.now() - start) / (end - start)) * 100
    return Math.max(0, Math.min(100, Math.round(pct)))
}

export function resetPlaybackState(): void {
    streamToken++
    epgSeq++
    previewEpgSeq++
    clearEpgTimer()
    reconnectUsed = false
    previewReconnectUsed = false
    activeResolvedUrl = null
    lastPreviewRect = null
    savedPreviewCss = null
    previewItem.value = null
    previewPrograms.value = []
    previewActive.value = false
    previewMuted.value = false
    previewStatus.value = "idle"
    previewError.value = null
    previewStageLeft.value = 0
    playingItem.value = null
    previousItem.value = null
    playStatus.value = "idle"
    playError.value = null
    zapQueue.value = []
    zapOpen.value = false
    nowProgram.value = null
    nextProgram.value = null
    stopDevPlayback()
    restorePreviewAudio()
    clearPreviewCssRect()
    document.body.classList.remove("previewing")
    document.body.classList.remove("playing")
}
