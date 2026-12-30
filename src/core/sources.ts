import { computed, signal } from "@preact/signals"
import type { Channel, LoadProgress, Source, SourceKind } from "../types/domain"
import { api, hostOf } from "./api"
import { LEGACY_STORAGE_KEYS, readStorage, writeStorage } from "./tizen"

export const SOURCES_KEY = "vexon.sources"
export const ACTIVE_SOURCE_KEY = "vexon.activeSourceId"

const SOURCE_KINDS: SourceKind[] = ["m3u", "xtream", "stalker"]

export type SourceLoadState = {
    status: "idle" | "loading" | "ready" | "error"
    progress?: LoadProgress
    count?: number
    error?: string
}

export const sources = signal<Source[]>([])
export const activeSourceId = signal<string | null>(null)
export const channelsBySource = signal<Record<string, Channel[]>>({})
export const sourceStatus = signal<Record<string, SourceLoadState>>({})

export const sourceCount = computed(() => sources.value.length)
export const activeSource = computed(
    () => sources.value.find((s) => s.id === activeSourceId.value) ?? null,
)
export const totalChannels = computed(() =>
    Object.values(sourceStatus.value).reduce((sum, st) => sum + (st.count ?? 0), 0),
)

function saveSources(): void {
    writeStorage(SOURCES_KEY, sources.value)
}

function validKind(kind: unknown): SourceKind {
    return SOURCE_KINDS.includes(kind as SourceKind) ? (kind as SourceKind) : "m3u"
}

function normalizeLegacy(record: Partial<Source>, index: number): Source {
    const kind = validKind(record.kind)
    const source = record.source || "url"
    return {
        ...record,
        id: record.id || `legacy-${index}-${Date.now()}`,
        kind,
        source,
        name: record.name || hostOf(record.url || record.origin),
    }
}

export function initSources(): void {
    const legacyRaw = localStorage.getItem(SOURCES_KEY)
    if (legacyRaw === null) {
        const legacy = readStorage<Array<Partial<Source>>>(LEGACY_STORAGE_KEYS.lists, [])
        const migrated = (Array.isArray(legacy) ? legacy : []).map(normalizeLegacy)
        sources.value = migrated
        writeStorage(SOURCES_KEY, migrated)
    } else {
        const stored = readStorage<Source[]>(SOURCES_KEY, [])
        sources.value = Array.isArray(stored)
            ? stored.map((record, index) => normalizeLegacy(record, index))
            : []
    }
    channelsBySource.value = {}
    sourceStatus.value = {}
    const storedActive = readStorage<string | null>(ACTIVE_SOURCE_KEY, null)
    const found = sources.value.find((s) => s.id === storedActive)
    activeSourceId.value = found ? found.id : (sources.value[0]?.id ?? null)
}

export function addSource(draft: Omit<Source, "id">, loadedChannels?: Channel[]): Source {
    const created: Source = {
        ...draft,
        id: `src-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    }
    sources.value = [created, ...sources.value]
    saveSources()
    if (loadedChannels) {
        channelsBySource.value = {
            ...channelsBySource.value,
            [created.id]: loadedChannels,
        }
        sourceStatus.value = {
            ...sourceStatus.value,
            [created.id]: { status: "ready", count: loadedChannels.length },
        }
    } else {
        sourceStatus.value = {
            ...sourceStatus.value,
            [created.id]: { status: "idle" },
        }
    }
    if (!activeSourceId.value) selectSource(created.id)
    return created
}

const refreshSeq = new Map<string, number>()

export function refreshSource(id: string): Promise<Channel[]> {
    const source = sources.value.find((s) => s.id === id)
    if (!source) return Promise.reject(new Error("Unknown source"))
    const seq = (refreshSeq.get(id) ?? 0) + 1
    refreshSeq.set(id, seq)
    const candidate: Source = { ...source }
    const isStale = () =>
        refreshSeq.get(id) !== seq || !sources.value.some((entry) => entry.id === id)
    sourceStatus.value = {
        ...sourceStatus.value,
        [id]: { status: "loading", progress: { label: "Connecting" } },
    }
    return api
        .load(candidate, (progress) => {
            if (isStale()) return
            sourceStatus.value = {
                ...sourceStatus.value,
                [id]: { status: "loading", progress },
            }
        })
        .then(
            (channels) => {
                if (isStale()) return channels
                if (candidate.token !== source.token || candidate.endpoint !== source.endpoint) {
                    sources.value = sources.value.map((entry) => {
                        if (entry.id !== id) return entry
                        const updated: Source = { ...entry }
                        if (candidate.token !== undefined) updated.token = candidate.token
                        if (candidate.endpoint !== undefined) updated.endpoint = candidate.endpoint
                        return updated
                    })
                    saveSources()
                }
                channelsBySource.value = { ...channelsBySource.value, [id]: channels }
                sourceStatus.value = {
                    ...sourceStatus.value,
                    [id]: { status: "ready", count: channels.length },
                }
                return channels
            },
            (error: unknown) => {
                if (isStale()) throw error
                const message = error instanceof Error ? error.message : String(error)
                sourceStatus.value = {
                    ...sourceStatus.value,
                    [id]: { status: "error", error: message },
                }
                throw error
            },
        )
}

export async function testAndSaveSource(
    draft: Omit<Source, "id">,
    onProgress?: (p: LoadProgress) => void,
    isCancelled?: () => boolean,
): Promise<Source | null> {
    const candidate: Source = { ...draft, id: "pending" }
    const channels = await api.load(candidate, (progress) => {
        if (isCancelled?.()) return
        onProgress?.(progress)
    })
    if (isCancelled?.()) return null
    const savedDraft: Omit<Source, "id"> = { ...draft }
    if (candidate.token !== undefined) savedDraft.token = candidate.token
    if (candidate.endpoint !== undefined) savedDraft.endpoint = candidate.endpoint
    return addSource(savedDraft, channels)
}

export function selectSource(id: string): void {
    if (!sources.value.some((s) => s.id === id)) return
    activeSourceId.value = id
    writeStorage(ACTIVE_SOURCE_KEY, id)
}

export function removeSource(id: string): void {
    sources.value = sources.value.filter((s) => s.id !== id)
    saveSources()
    const channels = { ...channelsBySource.value }
    delete channels[id]
    channelsBySource.value = channels
    const status = { ...sourceStatus.value }
    delete status[id]
    sourceStatus.value = status
    if (activeSourceId.value === id) {
        activeSourceId.value = sources.value[0]?.id ?? null
        writeStorage(ACTIVE_SOURCE_KEY, activeSourceId.value)
    }
}

export function resetSourcesState(): void {
    sources.value = []
    activeSourceId.value = null
    channelsBySource.value = {}
    sourceStatus.value = {}
}
