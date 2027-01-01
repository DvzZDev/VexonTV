import { cleanup, fireEvent, render } from "@testing-library/preact"
import { afterEach, describe, expect, it, vi } from "vitest"
import * as motionLib from "../lib/motion"
import { ShelfCarousel } from "./ShelfCarousel"

function mockMetrics(
    viewport: HTMLElement,
    track: HTMLElement,
    {
        viewportWidth,
        trackWidth,
        itemWidth = 280,
        gap = 20,
        padLeft = 56,
    }: {
        viewportWidth: number
        trackWidth: number
        itemWidth?: number
        gap?: number
        padLeft?: number
    },
) {
    Object.defineProperty(viewport, "clientWidth", { configurable: true, value: viewportWidth })
    Object.defineProperty(track, "scrollWidth", { configurable: true, value: trackWidth })
    Array.from(track.children).forEach((child, i) => {
        Object.defineProperty(child, "offsetLeft", {
            configurable: true,
            value: padLeft + i * (itemWidth + gap),
        })
        Object.defineProperty(child, "offsetWidth", { configurable: true, value: itemWidth })
    })
}

function makeItems(count: number) {
    return Array.from({ length: count }, (_, i) => (
        <button key={i} type="button" class="w-[280px] shrink-0">
            Item {i}
        </button>
    ))
}

describe("ShelfCarousel", () => {
    afterEach(() => {
        cleanup()
        vi.restoreAllMocks()
        delete (HTMLElement.prototype as { animate?: unknown }).animate
        delete (window as { matchMedia?: unknown }).matchMedia
    })

    it("keeps edge fades off when all items fit within the viewport", () => {
        const { getByTestId } = render(
            <ShelfCarousel focusedIndex={0} itemCount={2} testId="carousel">
                {makeItems(2)}
            </ShelfCarousel>,
        )

        const viewport = getByTestId("carousel")
        expect(viewport.getAttribute("data-fade-left")).toBe("false")
        expect(viewport.getAttribute("data-fade-right")).toBe("false")
    })

    it("updates left/right fades and translates with motion as focus moves through overflowing items", () => {
        Object.defineProperty(HTMLElement.prototype, "animate", {
            configurable: true,
            value: vi.fn(),
        })
        const motionSpy = vi.spyOn(motionLib, "motionAnimate").mockReturnValue({
            stop: vi.fn(),
            finished: Promise.resolve(),
        })

        // 6 items: 56 + 6*280 + 5*20 + 56 = 1892px in a 1000px viewport (maxScroll = 892)
        const { getByTestId, rerender } = render(
            <ShelfCarousel focusedIndex={0} itemCount={6} fadeWidth={88} testId="carousel">
                {makeItems(6)}
            </ShelfCarousel>,
        )

        const viewport = getByTestId("carousel")
        const track = viewport.firstElementChild as HTMLElement
        mockMetrics(viewport, track, { viewportWidth: 1000, trackWidth: 1892 })

        // Focus item 3 (offsetLeft 956, right 1236 > 1000 - 88 = 912 => targetX = 324)
        rerender(
            <ShelfCarousel focusedIndex={3} itemCount={6} fadeWidth={88} testId="carousel">
                {makeItems(6)}
            </ShelfCarousel>,
        )

        expect(viewport.getAttribute("data-fade-left")).toBe("true")
        expect(viewport.getAttribute("data-fade-right")).toBe("true")
        expect(motionSpy).toHaveBeenCalledWith(
            track,
            { transform: "translate3d(-324px, 0, 0)" },
            expect.objectContaining({ duration: motionLib.TV_DURATION.base }),
        )

        // Focus last item (index 5): clamps to maxScroll (892) and hides right fade.
        rerender(
            <ShelfCarousel focusedIndex={5} itemCount={6} fadeWidth={88} testId="carousel">
                {makeItems(6)}
            </ShelfCarousel>,
        )
        expect(viewport.getAttribute("data-fade-left")).toBe("true")
        expect(viewport.getAttribute("data-fade-right")).toBe("false")

        // Focus first item again: resets to 0 and hides left fade.
        rerender(
            <ShelfCarousel focusedIndex={0} itemCount={6} fadeWidth={88} testId="carousel">
                {makeItems(6)}
            </ShelfCarousel>,
        )
        expect(viewport.getAttribute("data-fade-left")).toBe("false")
        expect(viewport.getAttribute("data-fade-right")).toBe("true")
    })

    it("jumps track transform immediately under prefers-reduced-motion without calling motionAnimate", () => {
        Object.defineProperty(HTMLElement.prototype, "animate", {
            configurable: true,
            value: vi.fn(),
        })
        const motionSpy = vi.spyOn(motionLib, "motionAnimate")
        Object.defineProperty(window, "matchMedia", {
            configurable: true,
            value: vi.fn((query: string) => ({
                matches: query === "(prefers-reduced-motion: reduce)",
                media: query,
                onchange: null,
                addListener: vi.fn(),
                removeListener: vi.fn(),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                dispatchEvent: vi.fn(),
            })),
        })

        const { getByTestId, rerender } = render(
            <ShelfCarousel focusedIndex={0} itemCount={6} fadeWidth={88} testId="carousel">
                {makeItems(6)}
            </ShelfCarousel>,
        )
        const viewport = getByTestId("carousel")
        const track = viewport.firstElementChild as HTMLElement
        mockMetrics(viewport, track, { viewportWidth: 1000, trackWidth: 1892 })

        rerender(
            <ShelfCarousel focusedIndex={5} itemCount={6} fadeWidth={88} testId="carousel">
                {makeItems(6)}
            </ShelfCarousel>,
        )

        expect(motionSpy).not.toHaveBeenCalled()
        expect(track.style.transform).toContain("-892px")
        expect(viewport.getAttribute("data-fade-left")).toBe("true")
        expect(viewport.getAttribute("data-fade-right")).toBe("false")
    })

    it("handles horizontal wheel scrolling within bounds", () => {
        const { getByTestId } = render(
            <ShelfCarousel focusedIndex={null} itemCount={6} fadeWidth={88} testId="carousel">
                {makeItems(6)}
            </ShelfCarousel>,
        )
        const viewport = getByTestId("carousel")
        const track = viewport.firstElementChild as HTMLElement
        mockMetrics(viewport, track, { viewportWidth: 1000, trackWidth: 1892 })

        fireEvent(window, new Event("resize"))
        expect(viewport.getAttribute("data-fade-left")).toBe("false")
        expect(viewport.getAttribute("data-fade-right")).toBe("true")

        fireEvent.wheel(viewport, { deltaX: 250, deltaY: 0 })
        expect(track.style.transform).toContain("-250px")
        expect(viewport.getAttribute("data-fade-left")).toBe("true")
        expect(viewport.getAttribute("data-fade-right")).toBe("true")
    })
})
