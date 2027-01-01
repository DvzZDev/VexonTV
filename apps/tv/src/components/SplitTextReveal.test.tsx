import { act, cleanup, render } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as motionLib from "../lib/motion"
import { SplitTextReveal } from "./SplitTextReveal"

describe("SplitTextReveal", () => {
    beforeEach(() => {
        vi.useFakeTimers()
    })

    afterEach(() => {
        cleanup()
        vi.useRealTimers()
        vi.restoreAllMocks()
        delete (HTMLElement.prototype as { animate?: unknown }).animate
    })

    it("preserves full accessible text content with real spaces and renders no exit layer initially", () => {
        const motionSpy = vi.spyOn(motionLib, "motionAnimate")
        const { container, getByRole } = render(
            <SplitTextReveal textKey="ch-1" text="La 1 Canarias (720p)" />,
        )

        expect(getByRole("heading", { level: 1 }).textContent).toBe("La 1 Canarias (720p)")
        expect(container.querySelectorAll("[data-split-word]").length).toBe(4)
        expect(container.querySelector('[data-split-text-layer="exit"]')).toBeNull()
        expect(motionSpy).not.toHaveBeenCalled()
    })

    it("staggers incoming words and keeps the outgoing headline mounted until exit completes", () => {
        Object.defineProperty(HTMLElement.prototype, "animate", {
            configurable: true,
            value: vi.fn(),
        })
        const motionSpy = vi.spyOn(motionLib, "motionAnimate").mockReturnValue({
            stop: vi.fn(),
            finished: Promise.resolve(),
        })

        const { container, getByRole, rerender } = render(
            <SplitTextReveal textKey="ch-1" text="La 1 HD" exitDuration={0.36} />,
        )

        rerender(<SplitTextReveal textKey="ch-2" text="3Cat Càmeres" exitDuration={0.36} />)

        expect(getByRole("heading", { level: 1 }).textContent).toBe("3Cat Càmeres")
        expect(container.querySelector('[data-split-text-layer="exit"]')?.textContent).toBe(
            "La 1 HD",
        )
        expect(motionSpy).toHaveBeenCalledTimes(2)

        const wordTargets = motionSpy.mock.calls.find((call) => Array.isArray(call[0]))?.[0]
        expect(Array.isArray(wordTargets)).toBe(true)
        expect((wordTargets as HTMLElement[]).length).toBe(2)

        act(() => {
            vi.advanceTimersByTime(450)
        })

        expect(container.querySelector('[data-split-text-layer="exit"]')).toBeNull()
    })

    it("swaps immediately without an exit layer when WAAPI is unavailable", () => {
        const { container, getByRole, rerender } = render(
            <SplitTextReveal textKey="ch-1" text="La 1 HD" />,
        )

        rerender(<SplitTextReveal textKey="ch-2" text="BBC News" />)

        expect(getByRole("heading", { level: 1 }).textContent).toBe("BBC News")
        expect(container.querySelector('[data-split-text-layer="exit"]')).toBeNull()
    })
})
