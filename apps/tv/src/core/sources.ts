import { computed, signal } from "@preact/signals"
import {
    MAX_SYNC_SOURCES,
    normalizeSyncSourceItem,
    originOf,
    parseXtreamUrl,
    type SyncSourceItem,
    type SyncStateV2,
} from "@vexontv/shared"
import type { Channel, LoadProgress, Source, SourceKind } from "../types/domain"
import { api, hostOf } from "./api"
import { ensureEpgLoaded } from "./epg"
import { effectiveProxyUrl } from "./library"
import { hasStorageKey, LEGACY_STORAGE_KEYS, readStorage, writeStorage } from "./tizen"

export const SOURCES_KEY = "vexon.sources"
export const ACTIVE_SOURCE_KEY = "vexon.activeSourceId"

const MAX_INLINE_TEXT_BYTES = 20_000
const CONNECTION_FIELDS = [
    "kind",
    "source",
    "url",
    "text",
    "origin",
    "user",
    "pass",
    "mac",
    "endpoint",
    "token",
    "proxyUrl",
] as const
const OPTIONAL_CONNECTION_FIELDS: ReadonlySet<string> = new Set(["endpoint", "token"])
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"])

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

function inferKind(record: Partial<Source>): SourceKind {
    if (SOURCE_KINDS.includes(record.kind as SourceKind)) return record.kind as SourceKind
    if (record.mac) return "stalker"
    if (record.user) return "xtream"
    return "m3u"
}

function validStoredEntries(value: unknown): Array<Partial<Source>> {
    if (!Array.isArray(value)) return []
    return value.filter(
        (entry: unknown): entry is Partial<Source> =>
            typeof entry === "object" && entry !== null && !Array.isArray(entry),
    )
}

function normalizeLegacy(record: Partial<Source>, index: number): Source {
    const kind = inferKind(record)
    const source =
        record.source ||
        (kind === "stalker"
            ? "mac"
            : kind === "xtream"
              ? record.url && parseXtreamUrl(record.url)
                  ? "url"
                  : "creds"
              : record.text && !originOf(record.url)
                ? "text"
                : "url")

    const next: Source = {
        ...record,
        id: record.id || `legacy-${index}-${Date.now()}`,
        kind,
        source,
        name:
            record.name ||
            (source === "text" ? "Pasted list" : hostOf(record.url || record.origin)),
    }

    // v1 decorate() stored placeholder url="texto" on pasted M3U lists and copied origin into url
    // on Xtream creds and Stalker portals, which breaks v2 validation and QR sync snapshots.
    if (kind === "m3u" && source === "text" && next.url && !originOf(next.url)) {
        delete next.url
    }
    if (kind === "stalker") {
        if (!next.origin && next.url) next.origin = next.url
        delete next.url
    }
    if (kind === "xtream") {
        const inline = !next.origin && next.url ? parseXtreamUrl(next.url) : null
        if (inline) {
            next.origin = inline.origin
            next.user = next.user || inline.user
            next.pass = next.pass || inline.pass
        }
        if (source === "creds" && next.url && next.origin && next.url === next.origin) {
            delete next.url
        }
    }
    delete (next as Partial<Source> & { imported?: unknown }).imported

    return next
}

export function initSources(): void {
    if (!hasStorageKey(SOURCES_KEY)) {
        const legacy = readStorage<unknown>(LEGACY_STORAGE_KEYS.lists, [])
        const migrated = validStoredEntries(legacy).map(normalizeLegacy)
        sources.value = migrated
        writeStorage(SOURCES_KEY, migrated)
    } else {
        const stored = readStorage<unknown>(SOURCES_KEY, [])
        sources.value = validStoredEntries(stored).map((record, index) =>
            normalizeLegacy(record, index),
        )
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
                if (
                    candidate.token !== source.token ||
                    candidate.endpoint !== source.endpoint ||
                    candidate.epgUrl !== source.epgUrl
                ) {
                    sources.value = sources.value.map((entry) => {
                        if (entry.id !== id) return entry
                        const updated: Source = { ...entry }
                        if (candidate.token !== undefined) updated.token = candidate.token
                        if (candidate.endpoint !== undefined) updated.endpoint = candidate.endpoint
                        if (candidate.epgUrl !== undefined) updated.epgUrl = candidate.epgUrl
                        return updated
                    })
                    saveSources()
                }
                const epgUrl = candidate.epgUrl ?? source.epgUrl
                if (epgUrl) void ensureEpgLoaded(epgUrl, effectiveProxyUrl(candidate))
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
    if (candidate.epgUrl !== undefined) savedDraft.epgUrl = candidate.epgUrl
    const epgUrl = candidate.epgUrl ?? draft.epgUrl
    if (epgUrl) void ensureEpgLoaded(epgUrl, effectiveProxyUrl(candidate))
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

export function updateSource(id: string, patch: Partial<Omit<Source, "id">>): Source | null {
    const index = sources.value.findIndex((entry) => entry.id === id)
    if (index < 0) return null
    const updated: Source = { ...sources.value[index], ...patch, id }
    sources.value = sources.value.map((entry, entryIndex) =>
        entryIndex === index ? updated : entry,
    )
    saveSources()
    return updated
}

function sourceFromItem(item: SyncSourceItem): Source {
    const source: Source = {
        id: item.id,
        kind: item.kind,
        source: item.source,
    }
    if (item.name !== undefined) source.name = item.name
    if (item.url !== undefined) source.url = item.url
    if (item.text !== undefined) source.text = item.text
    if (item.origin !== undefined) source.origin = item.origin
    if (item.user !== undefined) source.user = item.user
    if (item.pass !== undefined) source.pass = item.pass
    if (item.mac !== undefined) source.mac = item.mac
    if (item.token !== undefined) source.token = item.token
    if (item.endpoint !== undefined) source.endpoint = item.endpoint
    if (item.proxyUrl !== undefined) source.proxyUrl = item.proxyUrl
    return source
}

export function applySyncedSources(
    items: SyncSourceItem[],
    syncedScopeIds?: ReadonlySet<string>,
): {
    changes: string[]
    toLoadIds: string[]
} {
    const existing = new Map<string, Source>()
    const existingOrder: string[] = []
    for (const source of sources.value) {
        existing.set(source.id, source)
        existingOrder.push(source.id)
    }

    const changes: string[] = []
    const toLoadIds: string[] = []
    const nextSources: Source[] = []
    const nextChannels: Record<string, Channel[]> = Object.assign(
        Object.create(null) as Record<string, Channel[]>,
        channelsBySource.value,
    )
    const nextStatus: Record<string, SourceLoadState> = Object.assign(
        Object.create(null) as Record<string, SourceLoadState>,
        sourceStatus.value,
    )
    const seen = new Set<string>()
    const shouldRemove = (id: string): boolean =>
        syncedScopeIds === undefined || syncedScopeIds.has(id)

    for (const item of items) {
        if (FORBIDDEN_KEYS.has(item.id)) continue
        if (seen.has(item.id)) continue
        seen.add(item.id)
        const old = existing.get(item.id)
        if (!old) {
            if (item.textOmitted) continue
            const created = sourceFromItem(item)
            nextSources.push(created)
            nextStatus[created.id] = { status: "idle" }
            toLoadIds.push(created.id)
            changes.push(`Added '${created.name || created.id}'`)
            continue
        }
        if (item.textOmitted && item.kind === "m3u") {
            if (item.name && item.name !== old.name) {
                nextSources.push({ ...old, name: item.name })
                changes.push(`Renamed '${item.name || item.id}'`)
            } else {
                nextSources.push(old)
            }
            continue
        }
        const candidate = sourceFromItem(item)
        if (candidate.name === undefined && old.name !== undefined) candidate.name = old.name
        const connectionChanged = CONNECTION_FIELDS.some((field) => {
            if (OPTIONAL_CONNECTION_FIELDS.has(field) && item[field] === undefined) return false
            return old[field] !== candidate[field]
        })
        if (connectionChanged) {
            nextSources.push(candidate)
            delete nextChannels[old.id]
            nextStatus[old.id] = { status: "idle" }
            refreshSeq.set(old.id, (refreshSeq.get(old.id) ?? 0) + 1)
            toLoadIds.push(candidate.id)
            changes.push(`Updated '${candidate.name || hostOf(candidate.url ?? candidate.origin)}'`)
        } else if (old.name !== candidate.name) {
            nextSources.push({ ...old, name: candidate.name })
            changes.push(`Renamed '${candidate.name || candidate.id}'`)
        } else {
            nextSources.push(old)
        }
    }

    for (const old of sources.value) {
        if (seen.has(old.id)) continue
        if (!shouldRemove(old.id)) {
            nextSources.push(old)
            continue
        }
        delete nextChannels[old.id]
        delete nextStatus[old.id]
        refreshSeq.set(old.id, (refreshSeq.get(old.id) ?? 0) + 1)
        changes.push(`Removed '${old.name || old.id}'`)
    }

    const keptOldOrder = existingOrder.filter((id) => seen.has(id))
    const keptNewOrder = nextSources
        .map((source) => source.id)
        .filter((id) => seen.has(id) && existing.has(id))
    const reordered =
        keptOldOrder.length === keptNewOrder.length &&
        keptOldOrder.some((id, index) => keptNewOrder[index] !== id)
    if (reordered && changes.length === 0) changes.push("Reordered playlists")

    sources.value = nextSources
    channelsBySource.value = nextChannels
    sourceStatus.value = nextStatus
    saveSources()

    const currentActive = activeSourceId.value
    if (currentActive !== null && !nextSources.some((source) => source.id === currentActive)) {
        activeSourceId.value = nextSources[0]?.id ?? null
        writeStorage(ACTIVE_SOURCE_KEY, activeSourceId.value)
    }

    return { changes, toLoadIds }
}

function snapshotItem(source: Source): SyncSourceItem {
    const text = source.text
    const omitText =
        text !== undefined && new TextEncoder().encode(text).length > MAX_INLINE_TEXT_BYTES
    const item: SyncSourceItem = {
        id: source.id,
        kind: source.kind,
        source: source.source,
    }
    if (source.name !== undefined) item.name = source.name
    if (source.url !== undefined) item.url = source.url
    if (text !== undefined && !omitText) item.text = text
    if (source.origin !== undefined) item.origin = source.origin
    if (source.user !== undefined) item.user = source.user
    if (source.pass !== undefined) item.pass = source.pass
    if (source.mac !== undefined) item.mac = source.mac
    if (source.token !== undefined) item.token = source.token
    if (source.endpoint !== undefined) item.endpoint = source.endpoint
    if (source.proxyUrl !== undefined) item.proxyUrl = source.proxyUrl
    if (omitText) item.textOmitted = true
    const count = sourceStatus.value[source.id]?.count ?? channelsBySource.value[source.id]?.length
    if (count !== undefined) item.channelCount = count
    return item
}

export function buildSyncSnapshot(rev = 0): SyncStateV2 {
    const snapshotSources: SyncSourceItem[] = []
    for (const source of sources.value.slice(0, MAX_SYNC_SOURCES)) {
        try {
            snapshotSources.push(normalizeSyncSourceItem(snapshotItem(source)))
        } catch {
            // skip a corrupt/legacy local source so QR creation still succeeds
        }
    }
    return {
        version: 2,
        mode: "replace",
        rev,
        sources: snapshotSources,
    }
}

export function resetSourcesState(): void {
    sources.value = []
    activeSourceId.value = null
    channelsBySource.value = {}
    sourceStatus.value = {}
}
