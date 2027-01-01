import { act, renderHook } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TV_EASE, motionAnimate, usePresence } from "./motion"

describe("motion helpers", () => {
    beforeEach(() => {
        vi.useFakeTimers()
    })

    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
        delete (HTMLElement.prototype as { animate?: unknown }).animate
    })

    it("falls back cleanly to a no-op handle when WAAPI is unavailable", async () => {
        const el = document.createElement("div")
        const handle = motionAnimate(el, { opacity: [0, 1], y: [8, 0] }, { ease: TV_EASE })
        handle.stop()
        await expect(handle.finished).resolves.toBeUndefined()
    })

    it("unmounts immediately in non-WAAPI environments", () => {
        const { result, rerender } = renderHook(({ open }) => usePresence(open, 200), {
            initialProps: { open: true },
        })
        expect(result.current.mounted).toBe(true)
        expect(result.current.phase).toBe("enter")

        rerender({ open: false })
        expect(result.current.mounted).toBe(false)
    })

    it("persists through exitMs when WAAPI is available and cancels if re-opened", () => {
        Object.defineProperty(HTMLElement.prototype, "animate", {
            configurable: true,
            value: vi.fn(),
        })
        const { result, rerender } = renderHook(({ open }) => usePresence(open, 200), {
            initialProps: { open: true },
        })
        expect(result.current.mounted).toBe(true)

        rerender({ open: false })
        expect(result.current.mounted).toBe(true)
        expect(result.current.phase).toBe("exit")

        act(() => {
            vi.advanceTimersByTime(100)
        })
        expect(result.current.mounted).toBe(true)

        rerender({ open: true })
        expect(result.current.mounted).toBe(true)
        expect(result.current.phase).toBe("enter")

        act(() => {
            vi.advanceTimersByTime(250)
        })
        expect(result.current.mounted).toBe(true)

        rerender({ open: false })
        expect(result.current.phase).toBe("exit")

        act(() => {
            vi.advanceTimersByTime(200)
        })
        expect(result.current.mounted).toBe(false)
    })
})
