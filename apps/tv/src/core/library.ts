import { signal } from "@preact/signals"
import { parseProxyUrl } from "@vexontv/shared"
import type { Channel, DisplayMethod } from "../types/domain"
import { player } from "./player"
import { hasStorageKey, LEGACY_STORAGE_KEYS, readStorage, writeStorage } from "./tizen"

export const FAVORITES_KEY = "vexon.favorites"
export const RECENTS_KEY = "vexon.recents"
export const LAST_PLAYED_KEY = "vexon.lastPlayed"
export const DISPLAY_METHOD_KEY = "vexon.displayMethod"
export const AUTOPLAY_LAST_KEY = "vexon.autoplayLast"
export const PROXY_URL_KEY = "vexon.proxyUrl"

const MAX_RECENTS = 50

export const DISPLAY_METHODS: readonly DisplayMethod[] = [
    "PLAYER_DISPLAY_MODE_LETTER_BOX",
    "PLAYER_DISPLAY_MODE_FULL_SCREEN",
    "PLAYER_DISPLAY_MODE_CROPPED_FULL_SCREEN",
]

export const DISPLAY_METHOD_LABELS: Record<DisplayMethod, string> = {
    PLAYER_DISPLAY_MODE_LETTER_BOX: "Fit",
    PLAYER_DISPLAY_MODE_FULL_SCREEN: "Stretch",
    PLAYER_DISPLAY_MODE_CROPPED_FULL_SCREEN: "Fill",
}

export interface ChannelEntry {
    sourceId: string
    channel: Channel
    key: string
    updatedAt: number
}

export interface LastPlayed {
    sourceId: string
    key: string
    channel: Channel
}

interface LegacyFavorite {
    listId?: string
    url?: string
    name?: string
    group?: string
    logo?: string
    cmd?: string
    streamId?: string
}

export const favorites = signal<ChannelEntry[]>([])
export const recents = signal<ChannelEntry[]>([])
export const lastPlayed = signal<LastPlayed | null>(null)
export const displayMethod = signal<DisplayMethod>("PLAYER_DISPLAY_MODE_LETTER_BOX")
export const autoplayLast = signal<boolean>(false)
export const proxyUrl = signal<string>("")

export function channelKey(channel: Pick<Channel, "url" | "cmd" | "streamId" | "name">): string {
    return channel.url || channel.cmd || channel.streamId || channel.name
}

function validDisplayMethod(value: unknown): DisplayMethod {
    return DISPLAY_METHODS.includes(value as DisplayMethod)
        ? (value as DisplayMethod)
        : "PLAYER_DISPLAY_MODE_LETTER_BOX"
}

function applyDisplayMethod(method: DisplayMethod): void {
    player.setDisplayMethod(method)
    const mode =
        method === "PLAYER_DISPLAY_MODE_FULL_SCREEN"
            ? "stretch"
            : method === "PLAYER_DISPLAY_MODE_CROPPED_FULL_SCREEN"
              ? "crop"
              : "fit"
    document.body.dataset.display = mode
}

function normalizeLegacyEntries(raw: unknown): ChannelEntry[] {
    if (!Array.isArray(raw)) return []
    const out: ChannelEntry[] = []
    for (let i = 0; i < raw.length; i++) {
        const item = raw[i] as LegacyFavorite | null
        if (!item || typeof item !== "object") continue
        const sourceId = item.listId || ""
        const channel: Channel = {
            name: item.name || "Channel",
            group: item.group || "Other",
            logo: item.logo || "",
            url: item.url || "",
            cmd: item.cmd,
            streamId: item.streamId,
        }
        const key = channelKey(channel)
        if (!sourceId || !key) continue
        out.push({ sourceId, channel, key, updatedAt: Date.now() - i })
    }
    return out
}

export function initLibrary(): void {
    if (!hasStorageKey(FAVORITES_KEY)) {
        const migrated = normalizeLegacyEntries(
            readStorage<LegacyFavorite[]>(LEGACY_STORAGE_KEYS.favorites, []),
        )
        favorites.value = migrated
        writeStorage(FAVORITES_KEY, migrated)
    } else {
        const stored = readStorage<ChannelEntry[]>(FAVORITES_KEY, [])
        favorites.value = Array.isArray(stored) ? stored : []
    }

    if (!hasStorageKey(RECENTS_KEY)) {
        const migrated = normalizeLegacyEntries(
            readStorage<LegacyFavorite[]>(LEGACY_STORAGE_KEYS.recent, []),
        ).slice(0, MAX_RECENTS)
        recents.value = migrated
        writeStorage(RECENTS_KEY, migrated)
    } else {
        const stored = readStorage<ChannelEntry[]>(RECENTS_KEY, [])
        recents.value = Array.isArray(stored) ? stored : []
    }

    lastPlayed.value = readStorage<LastPlayed | null>(LAST_PLAYED_KEY, null)
    autoplayLast.value = Boolean(readStorage<boolean>(AUTOPLAY_LAST_KEY, false))
    const method = validDisplayMethod(readStorage<unknown>(DISPLAY_METHOD_KEY, null))
    displayMethod.value = method
    applyDisplayMethod(method)
    proxyUrl.value = parseProxyUrl(readStorage<string>(PROXY_URL_KEY, "")) ?? ""
}

export function isFavorite(sourceId: string, channel: Channel): boolean {
    const key = channelKey(channel)
    return favorites.value.some((entry) => entry.sourceId === sourceId && entry.key === key)
}

export function toggleFavorite(sourceId: string, channel: Channel): boolean {
    const key = channelKey(channel)
    const exists = favorites.value.some((entry) => entry.sourceId === sourceId && entry.key === key)
    if (exists) {
        favorites.value = favorites.value.filter(
            (entry) => !(entry.sourceId === sourceId && entry.key === key),
        )
        writeStorage(FAVORITES_KEY, favorites.value)
        return false
    }
    const entry: ChannelEntry = { sourceId, channel, key, updatedAt: Date.now() }
    favorites.value = [entry, ...favorites.value]
    writeStorage(FAVORITES_KEY, favorites.value)
    return true
}

export function recordRecent(sourceId: string, channel: Channel): void {
    const key = channelKey(channel)
    const entry: ChannelEntry = { sourceId, channel, key, updatedAt: Date.now() }
    const filtered = recents.value.filter(
        (item) => !(item.sourceId === sourceId && item.key === key),
    )
    recents.value = [entry, ...filtered].slice(0, MAX_RECENTS)
    writeStorage(RECENTS_KEY, recents.value)
    const last: LastPlayed = { sourceId, key, channel }
    lastPlayed.value = last
    writeStorage(LAST_PLAYED_KEY, last)
}

export function setDisplayMethodPref(method: DisplayMethod): void {
    const next = validDisplayMethod(method)
    displayMethod.value = next
    writeStorage(DISPLAY_METHOD_KEY, next)
    applyDisplayMethod(next)
}

export function cycleDisplayMethod(): DisplayMethod {
    const idx = DISPLAY_METHODS.indexOf(displayMethod.value)
    const next = DISPLAY_METHODS[(idx + 1) % DISPLAY_METHODS.length]
    setDisplayMethodPref(next)
    return next
}

export function syncDisplayMethod(): void {
    applyDisplayMethod(displayMethod.value)
}

export function setAutoplayLast(enabled: boolean): void {
    autoplayLast.value = Boolean(enabled)
    writeStorage(AUTOPLAY_LAST_KEY, autoplayLast.value)
}

export function toggleAutoplayLast(): boolean {
    const next = !autoplayLast.value
    setAutoplayLast(next)
    return next
}

export function setProxyUrl(raw: string): boolean {
    const trimmed = raw.trim()
    if (!trimmed) {
        proxyUrl.value = ""
        writeStorage(PROXY_URL_KEY, "")
        return true
    }
    const valid = parseProxyUrl(trimmed)
    if (!valid) return false
    proxyUrl.value = valid
    writeStorage(PROXY_URL_KEY, valid)
    return true
}

export function effectiveProxyUrl(source?: { proxyUrl?: string } | null): string | undefined {
    const fromSource = parseProxyUrl(source?.proxyUrl)
    if (fromSource) return fromSource
    const fromGlobal = parseProxyUrl(proxyUrl.value)
    if (fromGlobal) return fromGlobal
    return undefined
}

export function resetLibraryState(): void {
    favorites.value = []
    recents.value = []
    lastPlayed.value = null
    displayMethod.value = "PLAYER_DISPLAY_MODE_LETTER_BOX"
    autoplayLast.value = false
    proxyUrl.value = ""
    delete document.body.dataset.display
}
