import { beforeEach, describe, expect, it, vi } from "vitest"
import { encodeBase64Url, generateSyncKey } from "@vexontv/shared"
import type { SyncSourceItem } from "@vexontv/shared"

const { navigateMock } = vi.hoisted(() => ({ navigateMock: vi.fn() }))

vi.mock("astro:transitions/client", () => ({ navigate: navigateMock }))

interface FakeWindow {
    location: { hash: string; pathname: string; search: string }
    history: { replaceState: ReturnType<typeof vi.fn> }
    sessionStorage: {
        getItem: (key: string) => string | null
        setItem: (key: string, value: string) => void
        removeItem: (key: string) => void
        clear: () => void
    }
}

function createFakeWindow(): FakeWindow {
    const store = new Map<string, string>()
    return {
        location: { hash: "", pathname: "/sync/ABC-234", search: "" },
        history: { replaceState: vi.fn() },
        sessionStorage: {
            getItem: (key) => store.get(key) ?? null,
            setItem: (key, value) => {
                store.set(key, value)
            },
            removeItem: (key) => {
                store.delete(key)
            },
            clear: () => {
                store.clear()
            },
        },
    }
}

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    })
}

function newKey(): string {
    return encodeBase64Url(generateSyncKey())
}

async function waitFor(predicate: () => boolean): Promise<void> {
    for (let i = 0; i < 100; i += 1) {
        if (predicate()) return
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
    throw new Error("Timed out waiting for sync state")
}

const SAMPLE_DRAFT = {
    kind: "m3u" as const,
    source: "url" as const,
    url: "https://example.com/playlist.m3u",
    name: "Example",
}

const STORED_PREFIX = "vexontv.sync.session."

let fakeWindow: FakeWindow
let fetchMock: ReturnType<typeof vi.fn>
let sync: typeof import("./syncSession")

beforeEach(async () => {
    fakeWindow = createFakeWindow()
    Object.defineProperty(globalThis, "window", {
        value: fakeWindow,
        configurable: true,
        writable: true,
    })
    fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    navigateMock.mockReset()
    vi.resetModules()
    sync = await import("./syncSession")
    sync.clearStoredSession()
})

describe("ensureSyncSession hash scrubbing", () => {
    it("scrubs a valid #k= fragment from the address bar", async () => {
        fakeWindow.location.hash = `#k=${newKey()}`
        fetchMock.mockResolvedValueOnce(jsonResponse({ status: "pending", live: true, rev: 0 }))

        expect(await sync.ensureSyncSession("ABC-234")).toBe("live")
        expect(fakeWindow.history.replaceState).toHaveBeenCalledWith(null, "", "/sync/ABC-234")
    })

    it("scrubs an invalid #k= fragment and returns error (never manual)", async () => {
        fakeWindow.location.hash = "#k=not valid!"
        fakeWindow.location.search = "?from=qr"

        expect(await sync.ensureSyncSession("ABC-234")).toBe("error")
        expect(fakeWindow.history.replaceState).toHaveBeenCalledWith(
            null,
            "",
            "/sync/ABC-234?from=qr",
        )
        expect(fetchMock).not.toHaveBeenCalled()
        expect(sync.sessionStatus.value).toBe("error")
        expect(sync.sessionKeyInvalid.value).toBe(true)
    })

    it("returns error when the hash key decodes to the wrong length", async () => {
        fakeWindow.location.hash = "#k=abcd"

        expect(await sync.ensureSyncSession("ABC-234")).toBe("error")
        expect(fetchMock).not.toHaveBeenCalled()
        expect(sync.sessionStatus.value).toBe("error")
    })

    it("clears a previous live session when opening a broken #k= link", async () => {
        fakeWindow.location.hash = `#k=${newKey()}`
        fetchMock
            .mockResolvedValueOnce(jsonResponse({ status: "pending", live: true, rev: 0 }))
            .mockResolvedValueOnce(jsonResponse({ ok: true, rev: 1 }))

        expect(await sync.ensureSyncSession("ABC-234")).toBe("live")
        const item = sync.addSourceLive(SAMPLE_DRAFT)
        await sync.removeSourceLive(item.id)
        expect(sync.sessionLive.value).toBe(true)
        expect(sync.sessionUndo.value).not.toBeNull()

        fakeWindow.location.hash = "#k=bad!"
        fetchMock.mockClear()
        expect(await sync.ensureSyncSession("XYZ-789")).toBe("error")
        expect(sync.sessionLive.value).toBe(false)
        expect(sync.sessionHasKey.value).toBe(false)
        expect(sync.sessionItems.value).toEqual([])
        expect(sync.sessionUndo.value).toBeNull()
        expect(sync.sessionKeyInvalid.value).toBe(true)
        expect(sync.sessionStatus.value).toBe("error")
        expect(fetchMock).not.toHaveBeenCalled()
    })
})

describe("ensureSyncSession error state", () => {
    it("returns error (not expired) when the network fetch fails", async () => {
        fetchMock.mockRejectedValueOnce(new Error("network down"))

        expect(await sync.ensureSyncSession("ABC-234")).toBe("error")
        expect(sync.sessionStatus.value).toBe("error")
        expect(sync.sessionLive.value).toBe(false)
        expect(sync.sessionError.value).toBe("network down")
    })

    it("returns error when a live TV is already connected without a key", async () => {
        fetchMock.mockResolvedValueOnce(jsonResponse({ status: "connected", live: true, rev: 2 }))

        expect(await sync.ensureSyncSession("ABC-234")).toBe("error")
        expect(sync.sessionLive.value).toBe(false)
        expect(sync.sessionError.value).toContain("already managed from another phone")
    })

    it("returns manual when a non-live TV is opened without a key", async () => {
        fetchMock.mockResolvedValueOnce(jsonResponse({ status: "pending", live: false, rev: 0 }))

        expect(await sync.ensureSyncSession("ABC-234")).toBe("manual")
        expect(sync.sessionLive.value).toBe(false)
    })

    it("retries connecting instead of returning manual after a transient error", async () => {
        fetchMock.mockRejectedValueOnce(new Error("network down"))
        expect(await sync.ensureSyncSession("ABC-234")).toBe("error")

        fetchMock.mockResolvedValueOnce(jsonResponse({ status: "pending", live: false, rev: 0 }))
        expect(await sync.ensureSyncSession("ABC-234")).toBe("manual")
        expect(sync.sessionError.value).toBeNull()
    })
})

describe("410 closed handling", () => {
    it("persists terminal closed state, clears key/items, and stays closed", async () => {
        fakeWindow.location.hash = `#k=${newKey()}`
        fetchMock
            .mockResolvedValueOnce(jsonResponse({ status: "pending", live: true, rev: 0 }))
            .mockResolvedValueOnce(jsonResponse({ ok: true, rev: 1 }))
            .mockResolvedValueOnce(jsonResponse({ error: "Session expired" }, 410))

        expect(await sync.ensureSyncSession("ABC-234")).toBe("live")
        const added = sync.addSourceLive(SAMPLE_DRAFT)
        await sync.updateSourceLive(added)

        expect(sync.sessionStatus.value).toBe("closed")
        expect(sync.sessionLive.value).toBe(false)
        expect(sync.sessionItems.value).toEqual([])

        const raw = fakeWindow.sessionStorage.getItem(`${STORED_PREFIX}ABC234`)
        expect(raw).not.toBeNull()
        const stored = JSON.parse(raw ?? "{}") as Record<string, unknown>
        expect(stored.terminalStatus).toBe("closed")
        expect(stored.terminalMessage).toContain("closed the pairing screen")
        expect(stored.keyBase64Url).toBeNull()
        expect(stored.items).toEqual([])

        // A later visit without a hash must stay closed — never manual.
        fakeWindow.location.hash = ""
        expect(await sync.ensureSyncSession("ABC-234")).toBe("closed")
        expect(navigateMock).not.toHaveBeenCalled()
    })

    it("hydrates a stored terminal closed session without falling back to manual", async () => {
        const storedItems: SyncSourceItem[] = [
            {
                id: "src-1",
                kind: "m3u",
                source: "url",
                url: "https://example.com/playlist.m3u",
                name: "Example",
            },
        ]
        fakeWindow.sessionStorage.setItem(
            `${STORED_PREFIX}ABC234`,
            JSON.stringify({
                code: "ABC234",
                keyBase64Url: newKey(),
                live: true,
                rev: 4,
                items: storedItems,
                hasSaved: true,
                terminalStatus: "closed",
                terminalMessage: "Your TV closed the pairing screen. All your changes are saved.",
            }),
        )

        expect(await sync.ensureSyncSession("ABC-234")).toBe("closed")
        expect(fetchMock).not.toHaveBeenCalled()
        expect(sync.sessionLive.value).toBe(false)
        expect(sync.sessionItems.value).toEqual([])
        expect(sync.sessionError.value).toContain("closed the pairing screen")
    })
})

describe("cross-TV undo isolation", () => {
    it("clears a pending undo when switching to a different code", async () => {
        fakeWindow.location.hash = `#k=${newKey()}`
        fetchMock
            .mockResolvedValueOnce(jsonResponse({ status: "pending", live: true, rev: 0 }))
            .mockResolvedValueOnce(jsonResponse({ ok: true, rev: 1 }))

        expect(await sync.ensureSyncSession("ABC-234")).toBe("live")
        const item = sync.addSourceLive(SAMPLE_DRAFT)
        await sync.removeSourceLive(item.id)
        expect(sync.sessionUndo.value?.item.id).toBe(item.id)

        fakeWindow.location.hash = ""
        fetchMock.mockResolvedValueOnce(jsonResponse({ status: "pending", live: false, rev: 0 }))
        expect(await sync.ensureSyncSession("XYZ-789")).toBe("manual")
        expect(sync.sessionUndo.value).toBeNull()
    })

    it("clears a pending undo on clearStoredSession", async () => {
        fakeWindow.location.hash = `#k=${newKey()}`
        fetchMock
            .mockResolvedValueOnce(jsonResponse({ status: "pending", live: true, rev: 0 }))
            .mockResolvedValueOnce(jsonResponse({ ok: true, rev: 1 }))

        expect(await sync.ensureSyncSession("ABC-234")).toBe("live")
        const item = sync.addSourceLive(SAMPLE_DRAFT)
        await sync.removeSourceLive(item.id)
        expect(sync.sessionUndo.value).not.toBeNull()

        sync.clearStoredSession()
        expect(sync.sessionUndo.value).toBeNull()
    })
})

describe("push recovery", () => {
    it("exposes retryLiveSync to recover after a failed push", async () => {
        fakeWindow.location.hash = `#k=${newKey()}`
        fetchMock
            .mockResolvedValueOnce(jsonResponse({ status: "pending", live: true, rev: 0 }))
            .mockResolvedValueOnce(jsonResponse({ error: "Could not update your TV" }, 500))

        expect(await sync.ensureSyncSession("ABC-234")).toBe("live")
        sync.addSourceLive(SAMPLE_DRAFT)
        await waitFor(() => sync.sessionStatus.value === "error")
        expect(sync.sessionLive.value).toBe(true)

        fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, rev: 1 }))
        await sync.retryLiveSync()
        expect(sync.sessionStatus.value).toBe("synced")
        expect(sync.sessionError.value).toBeNull()
    })

    it("re-syncs the revision from server status on a 409 stale revision", async () => {
        fakeWindow.location.hash = `#k=${newKey()}`
        fetchMock
            .mockResolvedValueOnce(jsonResponse({ status: "pending", live: true, rev: 0 }))
            .mockResolvedValueOnce(jsonResponse({ error: "Stale revision", rev: 5 }, 409))
            .mockResolvedValueOnce(jsonResponse({ status: "ready", live: true, rev: 5 }))
            .mockResolvedValueOnce(jsonResponse({ ok: true, rev: 6 }))

        expect(await sync.ensureSyncSession("ABC-234")).toBe("live")
        sync.addSourceLive(SAMPLE_DRAFT)
        await waitFor(() => sync.sessionStatus.value === "synced")

        expect(fetchMock).toHaveBeenCalledTimes(4)
        const retryCall = fetchMock.mock.calls[3]
        const init = retryCall?.[1] as RequestInit | undefined
        const body = JSON.parse(String(init?.body)) as { rev: number }
        expect(body.rev).toBe(6)
    })
})
