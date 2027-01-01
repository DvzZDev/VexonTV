import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Channel, LoadProgress, Source } from "../types/domain"
import { api } from "./api"
import {
    ACTIVE_SOURCE_KEY,
    SOURCES_KEY,
    activeSource,
    activeSourceId,
    addSource,
    applySyncedSources,
    buildSyncSnapshot,
    channelsBySource,
    initSources,
    refreshSource,
    removeSource,
    resetSourcesState,
    selectSource,
    sourceCount,
    sourceStatus,
    sources,
    testAndSaveSource,
    totalChannels,
    updateSource,
} from "./sources"
import { LEGACY_STORAGE_KEYS } from "./tizen"

function channel(name: string): Channel {
    return { name, group: "Test", logo: "", url: `https://example.com/${name}.ts` }
}

function draft(name: string, overrides: Partial<Omit<Source, "id">> = {}): Omit<Source, "id"> {
    return {
        name,
        kind: "m3u",
        source: "url",
        url: `https://example.com/${name}.m3u`,
        ...overrides,
    }
}

beforeEach(() => {
    localStorage.clear()
    resetSourcesState()
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe("initSources", () => {
    it("starts empty when there are no stored or legacy sources", () => {
        initSources()
        expect(sources.value).toEqual([])
        expect(activeSourceId.value).toBeNull()
        expect(activeSource.value).toBeNull()
        expect(sourceCount.value).toBe(0)
        expect(JSON.parse(localStorage.getItem(SOURCES_KEY) ?? "null")).toEqual([])
    })

    it("migrates legacy ts.lists without touching the legacy key", () => {
        const legacy = [
            {
                name: "Legacy Xtream",
                kind: "xtream",
                source: "creds",
                origin: "https://panel.example",
                user: "u",
                pass: "p",
            },
            { url: "https://example.com/list.m3u" },
            {
                id: "keep-me",
                name: "Keep",
                kind: "stalker",
                source: "mac",
                mac: "AA:BB:CC:DD:EE:FF",
            },
        ]
        const legacyRaw = JSON.stringify(legacy)
        localStorage.setItem(LEGACY_STORAGE_KEYS.lists, legacyRaw)

        initSources()

        expect(localStorage.getItem(LEGACY_STORAGE_KEYS.lists)).toBe(legacyRaw)
        expect(sources.value).toHaveLength(3)
        expect(sources.value[0]).toMatchObject(legacy[0])
        expect(sources.value[0].id).toMatch(/^legacy-0-/)
        expect(sources.value[1].id).toMatch(/^legacy-1-/)
        expect(sources.value[1].kind).toBe("m3u")
        expect(sources.value[1].source).toBe("url")
        expect(sources.value[1].name).toBe("example.com")
        expect(sources.value[2].id).toBe("keep-me")
        expect(sources.value[2].kind).toBe("stalker")
        expect(JSON.parse(localStorage.getItem(SOURCES_KEY) ?? "null")).toEqual(sources.value)
        expect(activeSourceId.value).toBe(sources.value[0].id)
    })

    it("normalizes an invalid legacy kind", () => {
        localStorage.setItem(
            LEGACY_STORAGE_KEYS.lists,
            JSON.stringify([{ name: "Bad", kind: "ftp", url: "https://example.com/a.m3u" }]),
        )
        initSources()
        expect(sources.value[0].kind).toBe("m3u")
    })

    it("cleans v1 decorate() artifacts so all migrated sources survive QR sync snapshots", () => {
        const v1Lists = [
            {
                id: "l1001",
                kind: "m3u",
                source: "text",
                text: "#EXTM3U\n#EXTINF:-1,News\nhttps://stream.example/news.m3u8",
                url: "texto",
                name: "Pasted list",
                imported: true,
            },
            {
                id: "l1002",
                kind: "xtream",
                source: "creds",
                origin: "http://panel.example:8080",
                url: "http://panel.example:8080",
                user: "alice",
                pass: "secret",
                name: "panel.example:8080",
                imported: true,
            },
            {
                id: "l1003",
                kind: "stalker",
                source: "mac",
                origin: "http://stb.example:8080",
                url: "http://stb.example:8080",
                mac: "00:1A:79:12:34:56",
                name: "stb.example:8080",
                imported: true,
            },
            {
                id: "l1004",
                url: "http://legacy-xtream.example/get.php?username=bob&password=pw",
                user: "bob",
                pass: "pw",
            },
        ]
        localStorage.setItem(LEGACY_STORAGE_KEYS.lists, JSON.stringify(v1Lists))

        initSources()

        expect(sources.value).toEqual([
            {
                id: "l1001",
                kind: "m3u",
                source: "text",
                text: "#EXTM3U\n#EXTINF:-1,News\nhttps://stream.example/news.m3u8",
                name: "Pasted list",
            },
            {
                id: "l1002",
                kind: "xtream",
                source: "creds",
                origin: "http://panel.example:8080",
                user: "alice",
                pass: "secret",
                name: "panel.example:8080",
            },
            {
                id: "l1003",
                kind: "stalker",
                source: "mac",
                origin: "http://stb.example:8080",
                mac: "00:1A:79:12:34:56",
                name: "stb.example:8080",
            },
            {
                id: "l1004",
                kind: "xtream",
                source: "url",
                origin: "http://legacy-xtream.example",
                url: "http://legacy-xtream.example/get.php?username=bob&password=pw",
                user: "bob",
                pass: "pw",
                name: "legacy-xtream.example",
            },
        ])

        const snapshot = buildSyncSnapshot()
        expect(snapshot.sources.map((s) => s.id)).toEqual(["l1001", "l1002", "l1003", "l1004"])
    })

    it("skips null and non-object entries when loading legacy and stored sources", () => {
        localStorage.setItem(
            LEGACY_STORAGE_KEYS.lists,
            JSON.stringify([
                null,
                "bad",
                [1, 2],
                { name: "Legacy", url: "https://example.com/legacy.m3u" },
            ]),
        )
        initSources()
        expect(sources.value).toHaveLength(1)
        expect(sources.value[0].name).toBe("Legacy")

        localStorage.setItem(
            SOURCES_KEY,
            JSON.stringify([
                null,
                42,
                {
                    id: "stored-1",
                    name: "Stored",
                    kind: "m3u",
                    source: "url",
                    url: "https://a.example/a.m3u",
                },
            ]),
        )
        initSources()
        expect(sources.value.map((source) => source.id)).toEqual(["stored-1"])
    })

    it("restores a stored active source id", () => {
        const stored: Source[] = [
            { id: "a", name: "A", kind: "m3u", source: "url", url: "https://a.example/a.m3u" },
            { id: "b", name: "B", kind: "m3u", source: "url", url: "https://b.example/b.m3u" },
        ]
        localStorage.setItem(SOURCES_KEY, JSON.stringify(stored))
        localStorage.setItem(ACTIVE_SOURCE_KEY, JSON.stringify("b"))

        initSources()

        expect(sources.value.map((s) => s.id)).toEqual(["a", "b"])
        expect(activeSourceId.value).toBe("b")
        expect(activeSource.value?.name).toBe("B")
    })

    it("falls back to the first source when the stored active id is missing or unknown", () => {
        const stored: Source[] = [
            { id: "a", name: "A", kind: "m3u", source: "url", url: "https://a.example/a.m3u" },
        ]
        localStorage.setItem(SOURCES_KEY, JSON.stringify(stored))
        localStorage.setItem(ACTIVE_SOURCE_KEY, JSON.stringify("ghost"))

        initSources()

        expect(activeSourceId.value).toBe("a")
    })
})

describe("addSource", () => {
    it("prepends sources, persists them, and allows more than three", () => {
        initSources()
        const created = [1, 2, 3, 4, 5].map((n) => addSource(draft(`S${n}`)))

        expect(sources.value).toHaveLength(5)
        expect(sourceCount.value).toBe(5)
        expect(sources.value[0].id).toBe(created[4].id)
        expect(sources.value[4].id).toBe(created[0].id)
        expect(created.every((s) => /^src-\d+-/.test(s.id))).toBe(true)
        expect(JSON.parse(localStorage.getItem(SOURCES_KEY) ?? "null")).toEqual(sources.value)
        expect(activeSourceId.value).toBe(created[0].id)
        expect(sourceStatus.value[created[0].id]).toEqual({ status: "idle" })
    })

    it("stores loaded channels and ready status", () => {
        const channels = [channel("one"), channel("two")]
        const created = addSource(draft("Loaded"), channels)
        expect(channelsBySource.value[created.id]).toEqual(channels)
        expect(sourceStatus.value[created.id]).toEqual({ status: "ready", count: 2 })
        expect(totalChannels.value).toBe(2)
    })
})

describe("selectSource", () => {
    it("updates the active source and persists it", () => {
        initSources()
        const a = addSource(draft("A"))
        const b = addSource(draft("B"))

        selectSource(b.id)
        expect(activeSourceId.value).toBe(b.id)
        expect(activeSource.value?.id).toBe(b.id)
        expect(JSON.parse(localStorage.getItem(ACTIVE_SOURCE_KEY) ?? "null")).toBe(b.id)

        selectSource("missing")
        expect(activeSourceId.value).toBe(b.id)
        expect(a.id).not.toBe(b.id)
    })
})

describe("removeSource", () => {
    it("removes the source and falls back to the next active source", () => {
        initSources()
        const a = addSource(draft("A"))
        const b = addSource(draft("B"))
        selectSource(b.id)
        vi.spyOn(api, "load").mockResolvedValue([channel("one")])

        return refreshSource(b.id).then(() => {
            expect(channelsBySource.value[b.id]).toHaveLength(1)
            expect(sourceStatus.value[a.id]).toEqual({ status: "idle" })

            removeSource(b.id)

            expect(sources.value.map((s) => s.id)).toEqual([a.id])
            expect(activeSourceId.value).toBe(a.id)
            expect(JSON.parse(localStorage.getItem(ACTIVE_SOURCE_KEY) ?? "null")).toBe(a.id)
            expect(JSON.parse(localStorage.getItem(SOURCES_KEY) ?? "null")).toEqual(sources.value)
            expect(channelsBySource.value[b.id]).toBeUndefined()
            expect(sourceStatus.value[b.id]).toBeUndefined()
        })
    })

    it("clears the active source when the last source is removed", () => {
        const only = addSource(draft("Only"))
        removeSource(only.id)
        expect(sources.value).toEqual([])
        expect(activeSourceId.value).toBeNull()
        expect(JSON.parse(localStorage.getItem(ACTIVE_SOURCE_KEY) ?? "null")).toBeNull()
    })
})

describe("refreshSource", () => {
    it("tracks progress and stores channels on success", async () => {
        const source = addSource(draft("Refresh"))
        const channels = [channel("one"), channel("two"), channel("three")]
        const progress: LoadProgress[] = [
            { label: "Connecting" },
            { label: "Downloading", count: 1 },
        ]
        let statusDuringLoad: string | undefined
        const loadSpy = vi.spyOn(api, "load").mockImplementation((_list, onProgress) => {
            statusDuringLoad = sourceStatus.value[source.id]?.status
            onProgress?.(progress[1])
            expect(sourceStatus.value[source.id]).toEqual({
                status: "loading",
                progress: { label: "Downloading", count: 1 },
            })
            return Promise.resolve(channels)
        })

        const result = await refreshSource(source.id)

        expect(loadSpy).toHaveBeenCalledTimes(1)
        expect(statusDuringLoad).toBe("loading")
        expect(result).toEqual(channels)
        expect(channelsBySource.value[source.id]).toEqual(channels)
        expect(sourceStatus.value[source.id]).toEqual({ status: "ready", count: 3 })
        expect(totalChannels.value).toBe(3)
    })

    it("sets error status and rethrows on failure", async () => {
        const source = addSource(draft("Broken"))
        vi.spyOn(api, "load").mockRejectedValue(new Error("The playlist is not responding"))

        await expect(refreshSource(source.id)).rejects.toThrow("The playlist is not responding")
        expect(sourceStatus.value[source.id]).toEqual({
            status: "error",
            error: "The playlist is not responding",
        })
        expect(channelsBySource.value[source.id]).toBeUndefined()
    })

    it("rejects for an unknown source", async () => {
        await expect(refreshSource("nope")).rejects.toThrow("Unknown source")
    })
})

describe("testAndSaveSource", () => {
    it("carries Stalker token and endpoint onto the saved source", async () => {
        initSources()
        const seenProgress: LoadProgress[] = []
        const loadSpy = vi.spyOn(api, "load").mockImplementation((list) => {
            list.token = "tok-123"
            list.endpoint = "https://portal.example/portal.php"
            return Promise.resolve([channel("stalker-1")])
        })

        const saved = await testAndSaveSource(
            draft("Stalker", {
                kind: "stalker",
                source: "mac",
                origin: "https://portal.example",
                mac: "AA:BB:CC:DD:EE:FF",
            }),
            (p) => seenProgress.push(p),
        )

        expect(loadSpy).toHaveBeenCalledTimes(1)
        expect(loadSpy.mock.calls[0][0].id).toBe("pending")
        expect(loadSpy.mock.calls[0][1]).toBeTypeOf("function")
        expect(seenProgress).toEqual([])
        expect(saved).toMatchObject({
            name: "Stalker",
            kind: "stalker",
            source: "mac",
            origin: "https://portal.example",
            mac: "AA:BB:CC:DD:EE:FF",
            token: "tok-123",
            endpoint: "https://portal.example/portal.php",
        })
        expect(saved).not.toBeNull()
        if (!saved) throw new Error("expected saved source")
        expect(saved.id).not.toBe("pending")
        expect(sources.value[0]).toEqual(saved)
        expect(channelsBySource.value[saved.id]).toEqual([channel("stalker-1")])
        expect(sourceStatus.value[saved.id]).toEqual({ status: "ready", count: 1 })
        expect(JSON.parse(localStorage.getItem(SOURCES_KEY) ?? "null")).toEqual([saved])
    })

    it("does not save a source when testAndSaveSource is cancelled mid-flight", async () => {
        let cancelled = false
        vi.spyOn(api, "load").mockImplementation(async () => {
            cancelled = true
            return [channel("late-1")]
        })

        const saved = await testAndSaveSource(
            { name: "Late", kind: "m3u", source: "url", url: "https://example.com/late.m3u" },
            undefined,
            () => cancelled,
        )

        expect(saved).toBeNull()
        expect(sources.value).toHaveLength(0)
        expect(localStorage.getItem(SOURCES_KEY)).toBeNull()
    })
})

describe("updateSource", () => {
    it("updates a source in place and persists it", () => {
        initSources()
        const source = addSource(draft("Original"))

        const updated = updateSource(source.id, { name: "Renamed", token: "tok-1" })

        expect(updated).toEqual({ ...source, name: "Renamed", token: "tok-1" })
        expect(sources.value).toEqual([updated])
        expect(JSON.parse(localStorage.getItem(SOURCES_KEY) ?? "null")).toEqual([updated])
        expect(updateSource("missing", { name: "Nope" })).toBeNull()
    })
})

describe("applySyncedSources", () => {
    it("adds new sources in sync order and requests a reload", () => {
        const result = applySyncedSources([
            {
                id: "new-1",
                name: "Sports",
                kind: "m3u",
                source: "url",
                url: "https://sports.example/list.m3u8",
            },
        ])

        expect(result.changes).toEqual(["Added 'Sports'"])
        expect(result.toLoadIds).toEqual(["new-1"])
        expect(sources.value).toEqual([
            {
                id: "new-1",
                name: "Sports",
                kind: "m3u",
                source: "url",
                url: "https://sports.example/list.m3u8",
            },
        ])
        expect(sourceStatus.value["new-1"]).toEqual({ status: "idle" })
        expect(JSON.parse(localStorage.getItem(SOURCES_KEY) ?? "null")).toEqual(sources.value)
    })

    it("renames without reloading and preserves token, endpoint, channels, and status", () => {
        const source = addSource({
            name: "Old",
            kind: "xtream",
            source: "creds",
            origin: "https://panel.example",
            user: "u",
            pass: "p",
        })
        updateSource(source.id, { token: "tok", endpoint: "https://panel.example/api" })
        channelsBySource.value = { [source.id]: [channel("one")] }
        sourceStatus.value = { [source.id]: { status: "ready", count: 1 } }

        const result = applySyncedSources([
            {
                id: source.id,
                name: "Living room",
                kind: "xtream",
                source: "creds",
                origin: "https://panel.example",
                user: "u",
                pass: "p",
            },
        ])

        expect(result).toEqual({ changes: ["Renamed 'Living room'"], toLoadIds: [] })
        expect(sources.value[0]).toMatchObject({
            id: source.id,
            name: "Living room",
            token: "tok",
            endpoint: "https://panel.example/api",
        })
        expect(channelsBySource.value[source.id]).toEqual([channel("one")])
        expect(sourceStatus.value[source.id]).toEqual({ status: "ready", count: 1 })
    })

    it("reloads and clears cache when connection fields change", () => {
        const source = addSource(draft("List"))
        updateSource(source.id, { token: "tok", endpoint: "https://old.example" })
        channelsBySource.value = { [source.id]: [channel("one")] }
        sourceStatus.value = { [source.id]: { status: "ready", count: 1 } }

        const result = applySyncedSources([
            {
                id: source.id,
                name: "List",
                kind: "m3u",
                source: "url",
                url: "https://new.example/list.m3u8",
            },
        ])

        expect(result).toEqual({ changes: ["Updated 'List'"], toLoadIds: [source.id] })
        expect(sources.value[0]).toMatchObject({
            id: source.id,
            url: "https://new.example/list.m3u8",
        })
        expect(sources.value[0].token).toBeUndefined()
        expect(sources.value[0].endpoint).toBeUndefined()
        expect(channelsBySource.value[source.id]).toBeUndefined()
        expect(sourceStatus.value[source.id]).toEqual({ status: "idle" })
    })

    it("keeps inline text for textOmitted items and skips creating new ones", () => {
        const source = addSource({
            name: "Pasted",
            kind: "m3u",
            source: "text",
            text: "#EXTM3U\n#EXTINF:-1,One\nhttps://stream.example/one.ts",
        })

        const result = applySyncedSources([
            { id: source.id, name: "Pasted list", kind: "m3u", source: "text", textOmitted: true },
            { id: "missing-text", name: "Huge", kind: "m3u", source: "text", textOmitted: true },
        ])

        expect(result).toEqual({ changes: ["Renamed 'Pasted list'"], toLoadIds: [] })
        expect(sources.value).toHaveLength(1)
        expect(sources.value[0].name).toBe("Pasted list")
        expect(sources.value[0].text).toBe("#EXTM3U\n#EXTINF:-1,One\nhttps://stream.example/one.ts")
        expect(sources.value[0].source).toBe("text")
    })

    it("detects reorder when nothing else changed", () => {
        const a = addSource(draft("A"))
        const b = addSource(draft("B"))
        const c = addSource(draft("C"))
        // addSource prepends, so current order is [c, b, a]
        const toItem = (source: Source) => ({
            id: source.id,
            name: source.name,
            kind: source.kind,
            source: source.source,
            url: source.url,
        })

        const result = applySyncedSources([toItem(a), toItem(c), toItem(b)])

        expect(result).toEqual({ changes: ["Reordered playlists"], toLoadIds: [] })
        expect(sources.value.map((source) => source.name)).toEqual(["A", "C", "B"])
    })

    it("reloads when proxyUrl changes or is cleared by sync", () => {
        const source = addSource(draft("Proxied", { proxyUrl: "https://relay.example/proxy" }))
        channelsBySource.value = { [source.id]: [channel("one")] }
        sourceStatus.value = { [source.id]: { status: "ready", count: 1 } }

        const changed = applySyncedSources([
            {
                id: source.id,
                name: "Proxied",
                kind: "m3u",
                source: "url",
                url: source.url,
                proxyUrl: "https://new-relay.example/proxy",
            },
        ])
        expect(changed.toLoadIds).toEqual([source.id])
        expect(changed.changes).toEqual(["Updated 'Proxied'"])
        expect(sources.value[0].proxyUrl).toBe("https://new-relay.example/proxy")
        expect(channelsBySource.value[source.id]).toBeUndefined()

        channelsBySource.value = { [source.id]: [channel("one")] }
        sourceStatus.value = { [source.id]: { status: "ready", count: 1 } }
        const cleared = applySyncedSources([
            {
                id: source.id,
                name: "Proxied",
                kind: "m3u",
                source: "url",
                url: source.url,
            },
        ])
        expect(cleared.toLoadIds).toEqual([source.id])
        expect(cleared.changes).toEqual(["Updated 'Proxied'"])
        expect(sources.value[0].proxyUrl).toBeUndefined()
        expect(channelsBySource.value[source.id]).toBeUndefined()
    })

    it("reloads when a synced endpoint changes", () => {
        const source = addSource({
            name: "Stalker",
            kind: "stalker",
            source: "mac",
            origin: "https://portal.example",
            mac: "AA:BB:CC:DD:EE:FF",
            endpoint: "https://portal.example/portal.php",
        })
        channelsBySource.value = { [source.id]: [channel("one")] }
        sourceStatus.value = { [source.id]: { status: "ready", count: 1 } }

        const result = applySyncedSources([
            {
                id: source.id,
                name: "Stalker",
                kind: "stalker",
                source: "mac",
                origin: "https://portal.example",
                mac: "AA:BB:CC:DD:EE:FF",
                endpoint: "https://portal.example/server/load.php",
            },
        ])

        expect(result.toLoadIds).toEqual([source.id])
        expect(result.changes).toEqual(["Updated 'Stalker'"])
        expect(sources.value[0].endpoint).toBe("https://portal.example/server/load.php")
    })

    it("preserves local sources beyond the 20-item sync scope", () => {
        const created = Array.from({ length: 22 }, (_, index) =>
            addSource(draft(`Source ${index + 1}`)),
        )
        const snapshot = buildSyncSnapshot(0)
        expect(snapshot.sources).toHaveLength(20)
        const syncedScopeIds = new Set(snapshot.sources.map((item) => item.id))
        const unsynced = created.filter((source) => !syncedScopeIds.has(source.id))
        expect(unsynced).toHaveLength(2)

        const syncedItems = snapshot.sources.map((item, index) =>
            index === 0 ? { ...item, name: "Renamed" } : item,
        )
        const result = applySyncedSources(syncedItems, syncedScopeIds)

        expect(result.changes).toEqual(["Renamed 'Renamed'"])
        expect(sources.value).toHaveLength(22)
        for (const source of unsynced) {
            expect(sources.value.some((entry) => entry.id === source.id)).toBe(true)
        }
        expect(sources.value.slice(-2).map((source) => source.id)).toEqual(
            unsynced.map((source) => source.id).reverse(),
        )
    })

    it("still removes scoped sources that are missing from the payload", () => {
        const a = addSource(draft("A"))
        const b = addSource(draft("B"))
        const scope = new Set([a.id, b.id])

        applySyncedSources(
            [{ id: a.id, name: a.name, kind: a.kind, source: a.source, url: a.url }],
            scope,
        )

        expect(sources.value.map((source) => source.id)).toEqual([a.id])
    })

    it("ignores prototype pollution keys", () => {
        const result = applySyncedSources([
            {
                id: "__proto__",
                name: "Bad",
                kind: "m3u",
                source: "url",
                url: "https://evil.example/list.m3u",
            },
            {
                id: "constructor",
                name: "Bad2",
                kind: "m3u",
                source: "url",
                url: "https://evil.example/list2.m3u",
            },
        ])

        expect(result.changes).toEqual([])
        expect(sources.value).toEqual([])
        expect(({} as Record<string, unknown>).Bad).toBeUndefined()
        expect(Object.prototype.hasOwnProperty.call(Object.prototype, "Bad")).toBe(false)
    })

    it("removes deleted sources and moves activeSourceId to the first remaining source", () => {
        const a = addSource(draft("A"))
        const b = addSource(draft("B"))
        selectSource(b.id)
        channelsBySource.value = { [b.id]: [channel("one")] }
        sourceStatus.value = { [b.id]: { status: "ready", count: 1 } }

        const result = applySyncedSources([
            {
                id: a.id,
                name: a.name,
                kind: a.kind,
                source: a.source,
                url: a.url,
            },
        ])

        expect(result).toEqual({ changes: ["Removed 'B'"], toLoadIds: [] })
        expect(sources.value.map((source) => source.id)).toEqual([a.id])
        expect(activeSourceId.value).toBe(a.id)
        expect(JSON.parse(localStorage.getItem(ACTIVE_SOURCE_KEY) ?? "null")).toBe(a.id)
        expect(channelsBySource.value[b.id]).toBeUndefined()
        expect(sourceStatus.value[b.id]).toBeUndefined()
    })
})

describe("buildSyncSnapshot", () => {
    it("builds a v2 replace snapshot with channel counts and omits inline text over 20KB", () => {
        const bigText = `#EXTM3U\n${"x".repeat(20_500)}`
        const big = addSource({
            name: "Big",
            kind: "m3u",
            source: "text",
            text: bigText,
        })
        const small = addSource(draft("Small"))
        sourceStatus.value = { [big.id]: { status: "ready", count: 4 } }
        channelsBySource.value = { [small.id]: [channel("one"), channel("two")] }

        const snapshot = buildSyncSnapshot(7)

        expect(snapshot.version).toBe(2)
        expect(snapshot.mode).toBe("replace")
        expect(snapshot.rev).toBe(7)
        const bigItem = snapshot.sources.find((item) => item.id === big.id)
        const smallItem = snapshot.sources.find((item) => item.id === small.id)
        expect(bigItem).toMatchObject({
            id: big.id,
            name: "Big",
            textOmitted: true,
            channelCount: 4,
        })
        expect(bigItem?.text).toBeUndefined()
        expect(smallItem).toMatchObject({
            id: small.id,
            name: "Small",
            channelCount: 2,
        })
        expect(smallItem?.textOmitted).toBeUndefined()
    })

    it("preserves proxyUrl through sync snapshots and applied sources", () => {
        const proxied = addSource(draft("Proxied", { proxyUrl: "https://relay.example/proxy" }))

        const snapshot = buildSyncSnapshot(3)
        const item = snapshot.sources.find((s) => s.id === proxied.id)
        expect(item?.proxyUrl).toBe("https://relay.example/proxy")

        const source = { ...(item as NonNullable<typeof item>), id: proxied.id }
        const result = applySyncedSources([source])
        expect(result.changes).toEqual([])
        expect(sources.value[0].proxyUrl).toBe("https://relay.example/proxy")

        const added = applySyncedSources([
            {
                id: "synced-proxy",
                name: "Synced",
                kind: "m3u",
                source: "url",
                url: "https://example.com/synced.m3u",
                proxyUrl: "https://synced-relay.example/proxy",
            },
        ])
        expect(added.toLoadIds).toEqual(["synced-proxy"])
        const created = sources.value.find((s) => s.id === "synced-proxy")
        expect(created?.proxyUrl).toBe("https://synced-relay.example/proxy")
    })

    it("skips corrupt local sources instead of throwing", () => {
        const valid = addSource(draft("Valid"))
        addSource({
            name: "Broken",
            kind: "m3u",
            source: "url",
            url: "not-a-url",
        })

        const snapshot = buildSyncSnapshot(1)

        expect(snapshot.sources).toHaveLength(1)
        expect(snapshot.sources[0].id).toBe(valid.id)
    })
})
