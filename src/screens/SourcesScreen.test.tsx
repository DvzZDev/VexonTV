import { act, cleanup, fireEvent, render, within } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AddSourceModal } from "../components/AddSourceModal"
import { contentFocus, focusZone, handleRemoteKey, modalOpen } from "../core/focus"
import {
    addSource,
    refreshSource,
    resetSourcesState,
    sources,
    testAndSaveSource,
} from "../core/sources"
import { SourcesScreen } from "./SourcesScreen"

vi.mock("../core/sources", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../core/sources")>()
    return {
        ...actual,
        testAndSaveSource: vi.fn(),
        refreshSource: vi.fn(),
    }
})

const testAndSaveMock = vi.mocked(testAndSaveSource)
const refreshMock = vi.mocked(refreshSource)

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
    resetSourcesState()
    contentFocus.value = {}
    focusZone.value = "content"
    modalOpen.value = false
    testAndSaveMock.mockReset()
    refreshMock.mockReset()
    refreshMock.mockResolvedValue([])
})

afterEach(() => {
    cleanup()
    document.body.innerHTML = ""
    modalOpen.value = false
})

describe("SourcesScreen", () => {
    it("renders the QR-first empty state without duplicate header actions", () => {
        const onOpenAdd = vi.fn()
        const { getByText, getByRole, queryByText, queryByRole } = render(
            <SourcesScreen onOpenAdd={onOpenAdd} />,
        )

        expect(getByText("Connect your TV")).toBeTruthy()
        expect(
            getByText("Scan a QR code from your phone, or paste a playlist manually."),
        ).toBeTruthy()
        expect(getByText("Scan from your phone")).toBeTruthy()
        expect(getByText("Coming in v2.1")).toBeTruthy()
        expect(getByText("M3U · Xtream · Stalker")).toBeTruthy()
        expect(queryByText(/saved ·/)).toBeNull()
        expect(queryByRole("heading", { name: "Sources" })).toBeNull()
        expect(queryByRole("button", { name: /^Phone \(QR\)$/i })).toBeNull()
        expect(queryByRole("button", { name: /^Add manually$/i })).toBeNull()

        fireEvent.click(getByRole("button", { name: /Add from Phone \(QR\)/i }))
        expect(onOpenAdd).toHaveBeenLastCalledWith("qr")

        fireEvent.click(getByRole("button", { name: /Enter manually/i }))
        expect(onOpenAdd).toHaveBeenLastCalledWith("quick")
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
        const { container, getByText, queryByText } = render(<SourcesScreen onOpenAdd={vi.fn()} />)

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
        const { container } = render(<SourcesScreen onOpenAdd={vi.fn()} />)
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
        const { container, getByRole } = render(<SourcesScreen onOpenAdd={vi.fn()} />)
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

    it("renders the Coming Soon QR pairing state", () => {
        const { getByText, queryByRole, container } = render(
            <AddSourceModal open initialTab="qr" onClose={vi.fn()} />,
        )

        expect(getByText("Coming soon")).toBeTruthy()
        expect(getByText("v2.1")).toBeTruthy()
        expect(getByText("Send playlists from your phone without typing on the TV.")).toBeTruthy()
        expect(getByText("Scan with your camera")).toBeTruthy()
        expect(getByText("Paste playlist or credentials")).toBeTruthy()
        expect(getByText("Sent encrypted to your TV")).toBeTruthy()
        expect(container.querySelector("svg")).not.toBeNull()
        expect(queryByRole("button", { name: /Test & Save/i })).toBeNull()
    })
})
