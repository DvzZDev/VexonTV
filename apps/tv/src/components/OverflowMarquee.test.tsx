import { cleanup, render } from "@testing-library/preact"
import { afterEach, describe, expect, it, vi } from "vitest"
import * as motionLib from "../lib/motion"
import { OverflowMarquee } from "./OverflowMarquee"

describe("OverflowMarquee", () => {
    afterEach(() => {
        cleanup()
        vi.restoreAllMocks()
        delete (HTMLElement.prototype as { animate?: unknown }).animate
        delete (window as { matchMedia?: unknown }).matchMedia
    })

    it("renders a single truncated label when inactive or when text fits", () => {
        const motionSpy = vi.spyOn(motionLib, "motionAnimate")
        const { container, getByText } = render(
            <OverflowMarquee text="La 1 HD" active={false} class="text-[16px]" />,
        )

        expect(getByText("La 1 HD")).not.toBeNull()
        expect(container.querySelector('[data-marquee-active="true"]')).toBeNull()
        expect(motionSpy).not.toHaveBeenCalled()
    })

    it("starts a seamless motion carousel loop with side fades when focused and overflowing", () => {
        Object.defineProperty(HTMLElement.prototype, "animate", {
            configurable: true,
            value: vi.fn(),
        })
        const stopSpy = vi.fn()
        const motionSpy = vi.spyOn(motionLib, "motionAnimate").mockReturnValue({
            stop: stopSpy,
            finished: Promise.resolve(),
        })

        const title = "3Cat Exclusiu 1 (1080p) [Geo-blocked]"
        const { container, rerender } = render(<OverflowMarquee text={title} active={false} />)

        const viewport = container.firstElementChild as HTMLElement
        const measure = viewport.querySelector("span") as HTMLElement
        Object.defineProperty(viewport, "clientWidth", { configurable: true, value: 240 })
        Object.defineProperty(measure, "scrollWidth", { configurable: true, value: 360 })

        rerender(<OverflowMarquee text={title} active={true} />)

        const activeViewport = container.querySelector('[data-marquee-active="true"]')
        expect(activeViewport).not.toBeNull()
        expect(activeViewport?.className).toContain("tv-marquee-viewport")
        expect(motionSpy).toHaveBeenCalledWith(
            expect.any(HTMLElement),
            {
                transform: [
                    "translate3d(0px, 0, 0)",
                    "translate3d(0px, 0, 0)",
                    "translate3d(-400px, 0, 0)",
                ],
            },
            expect.objectContaining({ ease: "linear", repeat: Infinity }),
        )

        // Focus leaves: animation stops and collapses back to single truncated label.
        rerender(<OverflowMarquee text={title} active={false} />)
        expect(stopSpy).toHaveBeenCalled()
        expect(container.querySelector('[data-marquee-active="true"]')).toBeNull()
    })

    it("stays static under prefers-reduced-motion", () => {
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

        const { container } = render(
            <OverflowMarquee text="Very Long Channel Name That Overflows" active={true} />,
        )
        expect(container.querySelector('[data-marquee-active="true"]')).toBeNull()
        expect(motionSpy).not.toHaveBeenCalled()
    })
})
