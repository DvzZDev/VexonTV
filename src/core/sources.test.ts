import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Channel, LoadProgress, Source } from "../types/domain"
import { api } from "./api"
import {
    ACTIVE_SOURCE_KEY,
    SOURCES_KEY,
    activeSource,
    activeSourceId,
    addSource,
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
