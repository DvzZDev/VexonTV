import { computed, signal } from "@preact/signals"
import type { Channel, Program } from "../types/domain"
import { api } from "./api"
import { closeModalFocus, openModalFocus } from "./focus"
import { channelKey, recordRecent, syncDisplayMethod } from "./library"
import { player } from "./player"
import { channelsBySource, sources } from "./sources"

export type PlayStatus = "idle" | "opening" | "playing" | "error"

export interface PlayableItem {
    sourceId: string
    channel: Channel
}

export const previewItem = signal<PlayableItem | null>(null)
export const previewPrograms = signal<Program[]>([])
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
let playSeq = 0
let stopDevRef: (() => void) | null = null
let epgTimer: ReturnType<typeof setInterval> | null = null
let reconnectUsed = false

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

export function setPreview(sourceId: string, channel: Channel, queue?: PlayableItem[]): void {
    const next: PlayableItem = { sourceId, channel }
    if (queue && queue.length > 0) zapQueue.value = queue
    if (sameItem(previewItem.value, next)) return
    previewItem.value = next
    previewPrograms.value = []

    const url = channel.url
    if (!url) return
    const seq = ++previewEpgSeq
    void api
        .loadNowPlaying(url)
        .then((list) => {
            if (seq !== previewEpgSeq) return
            previewPrograms.value = list ?? []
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

function fetchPlayingEpg(url: string, seq: number): void {
    void api
        .loadNowPlaying(url)
        .then((list) => {
            if (seq !== playSeq) return
            const items = list ?? []
            nowProgram.value = items[0] ?? null
            nextProgram.value = items[1] ?? null
        })
        .catch(() => {
            if (seq !== playSeq) return
            nowProgram.value = null
            nextProgram.value = null
        })
}

function startStream(item: PlayableItem, seq: number): void {
    clearEpgTimer()
    stopDevPlayback()
    const source = sources.value.find((s) => s.id === item.sourceId)
    const resolve =
        !item.channel.url && source?.kind === "stalker"
            ? api.resolveStalkerUrl(source, item.channel)
            : Promise.resolve(item.channel.url)

    resolve
        .then((url) => {
            if (seq !== playSeq) return
            if (!url) throw new Error("No stream address available")
            syncDisplayMethod()
            if (import.meta.env.DEV && import.meta.env.MODE !== "test" && !player.hardware()) {
                const videoEl = document.getElementById("videoPlayer") as HTMLVideoElement | null
                if (videoEl) {
                    activeEngineLabel.value = "Web"
                    void import("./devPlayer")
                        .then((mod) => {
                            if (seq !== playSeq) return
                            stopDevRef = mod.stopDevEngine
                            mod.playWithDevEngine(url, videoEl, {
                                onStart: () => {
                                    if (seq !== playSeq) return
                                    handlePlayStarted()
                                },
                                onError: (msg) => {
                                    if (seq !== playSeq) return
                                    handlePlayError(msg)
                                },
                                onEngine: (label) => {
                                    if (seq !== playSeq) return
                                    activeEngineLabel.value = label
                                },
                            })
                        })
                        .catch((error: unknown) => {
                            if (seq !== playSeq) return
                            const message = error instanceof Error ? error.message : String(error)
                            handlePlayError(message)
                        })
                } else {
                    activeEngineLabel.value = null
                    player.play(url)
                }
            } else {
                activeEngineLabel.value = null
                player.play(url)
            }
            fetchPlayingEpg(url, seq)
            epgTimer = setInterval(() => fetchPlayingEpg(url, seq), EPG_REFRESH_MS)
        })
        .catch((error: unknown) => {
            if (seq !== playSeq) return
            const message = error instanceof Error ? error.message : String(error)
            handlePlayError(message)
        })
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

    if (prev && !sameItem(prev, item)) previousItem.value = prev
    reconnectUsed = false
    zapQueue.value = nextQueue
    playingItem.value = item
    previewItem.value = item
    playStatus.value = "opening"
    playError.value = null
    nowProgram.value = null
    nextProgram.value = null
    recordRecent(sourceId, channel)

    document.body.classList.add("playing")
    if (!wasOpen) openModalFocus()

    const seq = ++playSeq
    startStream(item, seq)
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
    const seq = ++playSeq
    startStream(current, seq)
}

export function recallPrevious(): boolean {
    const previous = previousItem.value
    if (!previous) return false
    const queue = zapQueue.value
    playChannel(previous.sourceId, previous.channel, queue.length > 0 ? queue : undefined)
    return true
}

export function exitPlayer(): void {
    playSeq++
    clearEpgTimer()
    zapOpen.value = false
    playingItem.value = null
    playStatus.value = "idle"
    playError.value = null
    nowProgram.value = null
    nextProgram.value = null
    reconnectUsed = false
    stopDevPlayback()
    player.stop()
    document.body.classList.remove("playing")
    closeModalFocus()
}

export function handlePlayStarted(): void {
    if (!playingItem.value || playStatus.value === "error" || playStatus.value === "idle") return
    playStatus.value = "playing"
    playError.value = null
}

export function handlePlayEnded(): void {
    const current = playingItem.value
    if (!current || playStatus.value === "error") return
    if (!reconnectUsed) {
        reconnectUsed = true
        playStatus.value = "opening"
        playError.value = null
        const seq = ++playSeq
        startStream(current, seq)
        return
    }
    handlePlayError("Stream ended")
}

export function handlePlayError(message: string): void {
    if (!playingItem.value) return
    playStatus.value = "error"
    playError.value = message || "Could not open the channel"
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
    playSeq++
    previewEpgSeq++
    clearEpgTimer()
    reconnectUsed = false
    previewItem.value = null
    previewPrograms.value = []
    playingItem.value = null
    previousItem.value = null
    playStatus.value = "idle"
    playError.value = null
    zapQueue.value = []
    zapOpen.value = false
    nowProgram.value = null
    nextProgram.value = null
    stopDevPlayback()
    document.body.classList.remove("playing")
}
