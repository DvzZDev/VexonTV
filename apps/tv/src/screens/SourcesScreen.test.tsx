import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AddSourceModal } from "../components/AddSourceModal"
import { PhoneSyncModal } from "../components/PhoneSyncModal"
import { contentFocus, focusZone, handleRemoteKey, modalOpen } from "../core/focus"
import { resetLibraryState, setProxyUrl } from "../core/library"
import {
    addSource,
    refreshSource,
    resetSourcesState,
    sources,
    testAndSaveSource,
} from "../core/sources"
import { closeQrPairSession, createQrPairSession, pollQrPairSession } from "../core/sync"
import type { QrPairSession } from "../core/sync"
import { SourcesScreen } from "./SourcesScreen"

vi.mock("../core/sources", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../core/sources")>()
    return {
        ...actual,
        testAndSaveSource: vi.fn(),
        refreshSource: vi.fn(),
    }
})

vi.mock("../core/sync", () => ({
    createQrPairSession: vi.fn(),
    pollQrPairSession: vi.fn(),
    closeQrPairSession: vi.fn(),
}))

const testAndSaveMock = vi.mocked(testAndSaveSource)
const refreshMock = vi.mocked(refreshSource)
const createQrMock = vi.mocked(createQrPairSession)
const pollQrMock = vi.mocked(pollQrPairSession)
const closeQrMock = vi.mocked(closeQrPairSession)

const QR_SESSION: QrPairSession = {
    code: "ABC234",
    formattedCode: "ABC-234",
    pollToken: "poll-token",
    expiresAt: Date.now() + 90_000,
    url: "https://vexontv.app/sync/ABC234#k=test-key",
    key: new Uint8Array(32),
    apiBaseUrl: "https://vexontv.app",
    rev: 0,
}

function press(key: string): void {
    const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
    })
    handleRemoteKey(event)
}

beforeEach(() => {
    localStorage.clear()
    resetLibraryState()
    resetSourcesState()
    contentFocus.value = {}
    focusZone.value = "content"
    modalOpen.value = false
    testAndSaveMock.mockReset()
    refreshMock.mockReset()
    refreshMock.mockResolvedValue([])
    createQrMock.mockReset()
    createQrMock.mockResolvedValue(QR_SESSION)
    pollQrMock.mockReset()
    pollQrMock.mockResolvedValue({ status: "pending", rev: 0, phoneConnected: false })
    closeQrMock.mockReset()
    closeQrMock.mockResolvedValue(undefined)
})

afterEach(() => {
    cleanup()
    document.body.innerHTML = ""
    modalOpen.value = false
})

describe("SourcesScreen", () => {
    it("renders a real live QR in the empty state and opens manual add", async () => {
        const onOpenAdd = vi.fn()
        const onOpenPhoneSync = vi.fn()
        const { container, findByText, getByRole, getByText, queryByRole, queryByText } = render(
            <SourcesScreen onOpenAdd={onOpenAdd} onOpenPhoneSync={onOpenPhoneSync} />,
        )

        expect(getByText("Set up from your phone")).toBeTruthy()
        expect(
            getByText(
                "Scan the code with your phone camera to add your playlists — no remote typing needed.",
            ),
        ).toBeTruthy()
        expect(await findByText("ABC-234")).toBeTruthy()
        expect(getByText("Waiting for your phone…")).toBeTruthy()
        expect(getByText("M3U · Xtream · Stalker")).toBeTruthy()
        expect(container.querySelector('svg[role="img"]')).not.toBeNull()
        expect(queryByText(/Phone \(QR\)/i)).toBeNull()
        expect(queryByText(/Live · End-to-end encrypted/i)).toBeNull()
        expect(queryByText(/saved ·/)).toBeNull()
        expect(queryByRole("heading", { name: "Sources" })).toBeNull()
        expect(queryByRole("button", { name: /^Manage on phone$/i })).toBeNull()
        expect(queryByRole("button", { name: /^Add playlist$/i })).toBeNull()

        expect(createQrMock).toHaveBeenCalledTimes(1)
        expect(createQrMock.mock.calls[0]?.[0]).toMatchObject({
            snapshot: { version: 2, mode: "replace", rev: 0 },
        })
        expect(pollQrMock).toHaveBeenCalledWith(QR_SESSION, 0, expect.any(AbortSignal))

        fireEvent.click(getByRole("button", { name: /^Add manually$/i }))
        expect(onOpenAdd).toHaveBeenCalledTimes(1)
        expect(onOpenPhoneSync).not.toHaveBeenCalled()
    })

    it("generates a fresh live code when New code is pressed", async () => {
        const { findByText, getByRole } = render(
            <SourcesScreen onOpenAdd={vi.fn()} onOpenPhoneSync={vi.fn()} />,
        )
        expect(await findByText("ABC-234")).toBeTruthy()

        fireEvent.click(getByRole("button", { name: /^New code$/i }))

        await waitFor(() => expect(createQrMock).toHaveBeenCalledTimes(2))
    })

    it("shows Manage on phone and Add playlist on the non-empty header", () => {
        addSource({
            name: "Main",
            kind: "m3u",
            source: "url",
            url: "https://main.example/list.m3u8",
        })
        const onOpenAdd = vi.fn()
        const onOpenPhoneSync = vi.fn()
        const { getByRole, queryByText } = render(
            <SourcesScreen onOpenAdd={onOpenAdd} onOpenPhoneSync={onOpenPhoneSync} />,
        )

        const manage = getByRole("button", { name: /^Manage on phone$/i })
        const add = getByRole("button", { name: /^Add playlist$/i })
        expect(queryByText(/Phone \(QR\)/i)).toBeNull()
        expect(queryByText(/Live · End-to-end encrypted/i)).toBeNull()
        expect(createQrMock).not.toHaveBeenCalled()

        fireEvent.click(manage)
        expect(onOpenPhoneSync).toHaveBeenCalledTimes(1)
        fireEvent.click(add)
        expect(onOpenAdd).toHaveBeenCalledTimes(1)
    })

    it("renders five sources without a three-source cap", () => {
        const created = [1, 2, 3, 4, 5].map((n) =>
            addSource({
                name: `Playlist ${n}`,
                kind: "m3u",
                source: "url",
                url: `https://list${n}.example/tv.m3u8`,
            }),
        )
        const { container, getByText, queryByText } = render(
            <SourcesScreen onOpenAdd={vi.fn()} onOpenPhoneSync={vi.fn()} />,
        )

        expect(container.querySelectorAll("[data-source-id]")).toHaveLength(5)
        for (const item of created) {
            expect(getByText(item.name ?? "")).toBeTruthy()
        }
        expect(queryByText("No TV sources connected yet")).toBeNull()
        expect(getByText("5 saved · 0 live channels")).toBeTruthy()
    })

    it("supports inline confirm delete and cancel", () => {
        const first = addSource({
            name: "Alpha",
            kind: "m3u",
            source: "url",
            url: "https://alpha.example/a.m3u8",
        })
        const second = addSource({
            name: "Beta",
            kind: "m3u",
            source: "url",
            url: "https://beta.example/b.m3u8",
        })
        const { container } = render(
            <SourcesScreen onOpenAdd={vi.fn()} onOpenPhoneSync={vi.fn()} />,
        )
        const alphaRow = () =>
            container.querySelector(`[data-source-id="${first.id}"]`) as HTMLElement

        fireEvent.click(within(alphaRow()).getByRole("button", { name: /^Remove$/i }))
        expect(within(alphaRow()).getByRole("button", { name: /^Confirm Remove$/i })).toBeTruthy()

        fireEvent.click(within(alphaRow()).getByRole("button", { name: /^Cancel$/i }))
        expect(sources.value.some((s) => s.id === first.id)).toBe(true)
        expect(within(alphaRow()).getByRole("button", { name: /^Remove$/i })).toBeTruthy()
        expect(within(alphaRow()).queryByRole("button", { name: /Confirm Remove/i })).toBeNull()

        fireEvent.click(within(alphaRow()).getByRole("button", { name: /^Remove$/i }))
        fireEvent.click(within(alphaRow()).getByRole("button", { name: /^Confirm Remove$/i }))

        expect(sources.value.map((s) => s.id)).toEqual([second.id])
        expect(container.querySelector(`[data-source-id="${first.id}"]`)).toBeNull()
    })

    it("cancels delete confirmation on BACK remote key", () => {
        const only = addSource({
            name: "Only",
            kind: "m3u",
            source: "url",
            url: "https://only.example/list.m3u8",
        })
        const { container, getByRole } = render(
            <SourcesScreen onOpenAdd={vi.fn()} onOpenPhoneSync={vi.fn()} />,
        )
        const row = container.querySelector(`[data-source-id="${only.id}"]`) as HTMLElement

        fireEvent.click(within(row).getByRole("button", { name: /^Remove$/i }))
        expect(getByRole("button", { name: /^Confirm Remove$/i })).toBeTruthy()

        act(() => {
            press("Escape")
        })

        expect(sources.value).toHaveLength(1)
        expect(getByRole("button", { name: /^Remove$/i })).toBeTruthy()
        expect(focusZone.value).toBe("content")
    })

    it("opens source editing from the Edit action", () => {
        const source = addSource({
            name: "Alpha",
            kind: "m3u",
            source: "url",
            url: "https://alpha.example/a.m3u8",
        })
        const onEditSource = vi.fn()
        const { container } = render(
            <SourcesScreen
                onOpenAdd={vi.fn()}
                onOpenPhoneSync={vi.fn()}
                onEditSource={onEditSource}
            />,
        )
        const row = container.querySelector(`[data-source-id="${source.id}"]`) as HTMLElement

        fireEvent.click(within(row).getByRole("button", { name: /^Edit$/i }))

        expect(onEditSource).toHaveBeenCalledTimes(1)
        expect(onEditSource.mock.calls[0]?.[0]).toMatchObject({ id: source.id })
    })

    it("shows a proxy flag when a source or global proxy is enabled", () => {
        const direct = addSource({
            name: "Direct",
            kind: "m3u",
            source: "url",
            url: "https://direct.example/a.m3u8",
        })
        const proxied = addSource({
            name: "Proxied",
            kind: "m3u",
            source: "url",
            url: "https://proxied.example/b.m3u8",
            proxyUrl: "https://relay.example.com/proxy",
        })
        const { container, rerender } = render(
            <SourcesScreen onOpenAdd={vi.fn()} onOpenPhoneSync={vi.fn()} />,
        )

        const directRow = container.querySelector(`[data-source-id="${direct.id}"]`) as HTMLElement
        const proxiedRow = container.querySelector(
            `[data-source-id="${proxied.id}"]`,
        ) as HTMLElement

        expect(within(directRow).queryByTestId("source-proxy-flag")).toBeNull()
        expect(within(proxiedRow).getByTestId("source-proxy-flag").textContent?.trim()).toBe(
            "Proxy",
        )

        act(() => {
            setProxyUrl("https://global-relay.example.com/proxy")
        })
        rerender(<SourcesScreen onOpenAdd={vi.fn()} onOpenPhoneSync={vi.fn()} />)

        expect(within(directRow).getByTestId("source-proxy-flag").textContent?.trim()).toBe(
            "Global proxy",
        )
        expect(within(proxiedRow).getByTestId("source-proxy-flag").textContent?.trim()).toBe(
            "Proxy",
        )
    })
})

describe("AddSourceModal", () => {
    it("shows live parseAuto detection badges in Quick Paste", () => {
        const { getByLabelText, getByText } = render(<AddSourceModal open onClose={vi.fn()} />)
        const textarea = getByLabelText("Paste anything")

        fireEvent.input(textarea, {
            target: { value: "https://panel.example/get.php?username=demo&password=secret" },
        })
        expect(getByText("Detected: Xtream Codes · panel.example")).toBeTruthy()

        fireEvent.input(textarea, {
            target: { value: "https://lists.example/playlist.m3u8" },
        })
        expect(getByText("Detected: M3U URL")).toBeTruthy()

        fireEvent.input(textarea, {
            target: { value: "http://portal.example/c/ 00:1A:79:AA:BB:CC" },
        })
        expect(getByText("Detected: Stalker MAC")).toBeTruthy()

        fireEvent.input(textarea, {
            target: { value: "#EXTM3U\n#EXTINF:-1,One\nhttps://stream.example/one.ts" },
        })
        expect(getByText("Detected: M3U Text")).toBeTruthy()

        fireEvent.input(textarea, { target: { value: "not a source" } })
        expect(getByText("No playlist, portal or MAC found in that text")).toBeTruthy()
    })

    it("does not include a QR tab or Phone (QR) jargon", () => {
        const { getAllByRole, queryByText } = render(<AddSourceModal open onClose={vi.fn()} />)

        expect(queryByText(/Phone \(QR\)/i)).toBeNull()
        expect(getAllByRole("tab").map((tab) => tab.textContent?.trim())).toEqual([
            "Quick Paste",
            "M3U URL",
            "Xtream",
            "Stalker MAC",
        ])
    })

    it("reveals Save Without Testing after a failed test and saves directly", async () => {
        testAndSaveMock.mockRejectedValueOnce(new Error("CORS blocked"))
        const onClose = vi.fn()
        const { getByLabelText, getByRole, findByText } = render(
            <AddSourceModal open initialTab="m3u" onClose={onClose} />,
        )
        const urlInput = getByLabelText("Playlist URL") as HTMLInputElement

        fireEvent.input(urlInput, {
            target: { value: "https://lists.example/playlist.m3u8" },
        })
        fireEvent.click(getByRole("button", { name: /^Test & Save$/i }))

        expect(await findByText("CORS blocked")).toBeTruthy()
        expect(urlInput.value).toBe("https://lists.example/playlist.m3u8")
        expect(testAndSaveMock).toHaveBeenCalledTimes(1)
        expect(testAndSaveMock.mock.calls[0][0]).toMatchObject({
            kind: "m3u",
            source: "url",
            url: "https://lists.example/playlist.m3u8",
        })

        fireEvent.click(getByRole("button", { name: /^Save Without Testing$/i }))

        expect(sources.value).toHaveLength(1)
        expect(sources.value[0]).toMatchObject({
            kind: "m3u",
            source: "url",
            url: "https://lists.example/playlist.m3u8",
            name: "lists.example",
        })
        expect(onClose).toHaveBeenCalledTimes(1)
        expect(modalOpen.value).toBe(false)
    })

    it("saves a valid per-source proxyUrl on create", async () => {
        testAndSaveMock.mockRejectedValueOnce(new Error("blocked"))
        const relay = "https://relay.example.com/proxy?token=abc"
        const { getByLabelText, getByRole, findByText } = render(
            <AddSourceModal open initialTab="m3u" onClose={vi.fn()} />,
        )

        fireEvent.input(getByLabelText("Playlist URL"), {
            target: { value: "https://lists.example/playlist.m3u8" },
        })
        fireEvent.input(getByLabelText("Proxy / Relay URL"), {
            target: { value: relay },
        })
        fireEvent.click(getByRole("button", { name: /^Test & Save$/i }))

        expect(await findByText("blocked")).toBeTruthy()
        expect(testAndSaveMock.mock.calls[0]?.[0]).toMatchObject({ proxyUrl: relay })

        fireEvent.click(getByRole("button", { name: /^Save Without Testing$/i }))

        expect(sources.value[0]?.proxyUrl).toBe(relay)
    })

    it("rejects an invalid per-source proxyUrl on create", () => {
        const { getByLabelText, getByRole } = render(
            <AddSourceModal open initialTab="m3u" onClose={vi.fn()} />,
        )

        fireEvent.input(getByLabelText("Playlist URL"), {
            target: { value: "https://lists.example/playlist.m3u8" },
        })
        fireEvent.input(getByLabelText("Proxy / Relay URL"), {
            target: { value: "ftp://relay.example.com" },
        })
        fireEvent.click(getByRole("button", { name: /^Test & Save$/i }))

        expect(getByRole("alert").textContent).toContain(
            "Proxy URL must start with http:// or https://",
        )
        expect(testAndSaveMock).not.toHaveBeenCalled()
    })

    it("edits an existing source and clears its proxyUrl", () => {
        const source = addSource({
            name: "Alpha",
            kind: "m3u",
            source: "url",
            url: "https://alpha.example/a.m3u8",
            proxyUrl: "https://old-relay.example.com/proxy",
        })
        const onClose = vi.fn()
        const { getByLabelText, getByRole } = render(
            <AddSourceModal open initial={source} onClose={onClose} />,
        )

        expect(getByRole("dialog", { name: "Edit Source" })).toBeTruthy()
        expect((getByLabelText("Name (optional)") as HTMLInputElement).value).toBe("Alpha")
        expect((getByLabelText("Playlist URL") as HTMLInputElement).value).toBe(
            "https://alpha.example/a.m3u8",
        )
        const proxyInput = getByLabelText("Proxy / Relay URL") as HTMLInputElement
        expect(proxyInput.value).toBe("https://old-relay.example.com/proxy")

        fireEvent.input(proxyInput, { target: { value: "" } })
        fireEvent.click(getByRole("button", { name: /^Save Changes$/i }))

        expect(sources.value.find((entry) => entry.id === source.id)?.proxyUrl).toBeUndefined()
        expect(refreshMock).toHaveBeenCalledWith(source.id)
        expect(onClose).toHaveBeenCalledTimes(1)
    })

    it("navigates horizontally between Xtream username and password fields", () => {
        const { getByLabelText } = render(
            <AddSourceModal open initialTab="xtream" onClose={vi.fn()} />,
        )
        const userInput = getByLabelText("Username") as HTMLInputElement
        const passInput = getByLabelText("Password") as HTMLInputElement
        const proxyInput = getByLabelText("Proxy / Relay URL") as HTMLInputElement

        act(() => press("ArrowDown")) // Name (0)
        act(() => press("ArrowDown")) // Server URL (1)
        act(() => press("ArrowDown")) // Username (2)
        act(() => press("ArrowRight")) // Password (3)
        act(() => press("Enter"))
        expect(document.activeElement).toBe(passInput)

        act(() => {
            passInput.blur()
        })
        act(() => press("ArrowLeft")) // Username (2)
        act(() => press("Enter"))
        expect(document.activeElement).toBe(userInput)

        act(() => {
            userInput.blur()
        })
        act(() => press("ArrowDown")) // Proxy (4)
        act(() => press("Enter"))
        expect(document.activeElement).toBe(proxyInput)
    })
})

describe("PhoneSyncModal", () => {
    it("shows live pairing with QR, code, status, and closes cleanly", async () => {
        const onClose = vi.fn()
        const { container, findByText, getByRole, getByText, queryByText, unmount } = render(
            <PhoneSyncModal open onClose={onClose} />,
        )

        expect(await findByText("ABC-234")).toBeTruthy()
        expect(getByText("Manage on phone")).toBeTruthy()
        expect(getByText("Scan with your phone to add, rename, or remove playlists.")).toBeTruthy()
        expect(getByText("Waiting for your phone…")).toBeTruthy()
        expect(getByText(/vexontv\.app\/sync/)).toBeTruthy()
        expect(getByText("Changes sync instantly.")).toBeTruthy()
        expect(container.querySelector('svg[role="img"]')).not.toBeNull()
        expect(queryByText(/Live · End-to-end encrypted/i)).toBeNull()
        expect(queryByText(/Phone \(QR\)/i)).toBeNull()
        expect(getByRole("button", { name: /^New code$/i })).toBeTruthy()
        expect(getByRole("button", { name: /^Done$/i })).toBeTruthy()
        expect(createQrMock).toHaveBeenCalledTimes(1)
        expect(pollQrMock).toHaveBeenCalledWith(QR_SESSION, 0, expect.any(AbortSignal))

        fireEvent.click(getByRole("button", { name: /^Done$/i }))
        expect(onClose).toHaveBeenCalledTimes(1)
        unmount()
        await waitFor(() => expect(closeQrMock).toHaveBeenCalledWith(QR_SESSION))
    })

    it("applies live v2 updates and lists recent changes", async () => {
        pollQrMock.mockResolvedValueOnce({
            status: "ready",
            rev: 1,
            phoneConnected: true,
            payload: {
                version: 2,
                mode: "replace",
                rev: 1,
                sources: [
                    {
                        id: "sports-1",
                        name: "Sports",
                        kind: "m3u",
                        source: "url",
                        url: "https://sports.example/list.m3u8",
                    },
                ],
            },
        })
        const { findByText, getByText } = render(<PhoneSyncModal open onClose={vi.fn()} />)

        expect(await findByText("Added 'Sports'")).toBeTruthy()
        expect(getByText("Phone connected")).toBeTruthy()
        expect(sources.value.some((source) => source.id === "sports-1")).toBe(true)
        expect(refreshMock).toHaveBeenCalledWith("sports-1")
    })
})
