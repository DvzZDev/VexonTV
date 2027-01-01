import { act, cleanup, render } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as motionLib from "../lib/motion"
import { MotionReplace } from "./MotionReplace"

describe("MotionReplace", () => {
    beforeEach(() => {
        vi.useFakeTimers()
    })

    afterEach(() => {
        cleanup()
        vi.useRealTimers()
        vi.restoreAllMocks()
        delete (HTMLElement.prototype as { animate?: unknown }).animate
    })

    it("renders initial content without an exiting layer or mount animation", () => {
        const motionSpy = vi.spyOn(motionLib, "motionAnimate")
        const { container, getByText } = render(
            <MotionReplace replaceKey="ch-1">
                <h1>La 1 HD</h1>
            </MotionReplace>,
        )

        expect(getByText("La 1 HD")).not.toBeNull()
        expect(container.querySelector('[data-motion-replace-layer="exit"]')).toBeNull()
        expect(motionSpy).not.toHaveBeenCalled()
    })

    it("keeps the outgoing content mounted during exit and animates both layers with motion", () => {
        Object.defineProperty(HTMLElement.prototype, "animate", {
            configurable: true,
            value: vi.fn(),
        })
        const motionSpy = vi.spyOn(motionLib, "motionAnimate").mockReturnValue({
            stop: vi.fn(),
            finished: Promise.resolve(),
        })

        const { container, getByText, rerender } = render(
            <MotionReplace replaceKey="ch-1" yOffset={12} exitDuration={0.18}>
                <h1>La 1 HD</h1>
            </MotionReplace>,
        )

        rerender(
            <MotionReplace replaceKey="ch-2" yOffset={12} exitDuration={0.18}>
                <h1>3Cat Càmeres</h1>
            </MotionReplace>,
        )

        expect(getByText("La 1 HD")).not.toBeNull()
        expect(getByText("3Cat Càmeres")).not.toBeNull()
        expect(container.querySelector('[data-motion-replace-layer="exit"]')).not.toBeNull()
        expect(motionSpy).toHaveBeenCalledTimes(2)

        act(() => {
            vi.advanceTimersByTime(250)
        })

        expect(container.querySelector('[data-motion-replace-layer="exit"]')).toBeNull()
        expect(getByText("3Cat Càmeres")).not.toBeNull()
    })

    it("swaps immediately without leaving an exiting layer when WAAPI is unavailable", () => {
        const { container, queryByText, getByText, rerender } = render(
            <MotionReplace replaceKey="s1" inline>
                <span>TDT</span>
            </MotionReplace>,
        )

        rerender(
            <MotionReplace replaceKey="s2" inline>
                <span>Backup Portal</span>
            </MotionReplace>,
        )

        expect(queryByText("TDT")).toBeNull()
        expect(getByText("Backup Portal")).not.toBeNull()
        expect(container.querySelector('[data-motion-replace-layer="exit"]')).toBeNull()
    })
})
