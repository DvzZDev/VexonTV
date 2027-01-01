import type { ComponentChildren, CSSProperties } from "preact"
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks"
import { cn } from "../lib/cn"
import {
    TV_DURATION,
    TV_EASE,
    isReducedMotion,
    motionAnimate,
    supportsWebAnimations,
    type MotionHandle,
} from "../lib/motion"

const DEFAULT_FADE_WIDTH = 88

export type ShelfCarouselProps = {
    children: ComponentChildren
    /** Active item index when this shelf owns D-pad focus, or null otherwise. */
    focusedIndex: number | null
    /** Number of rendered items inside the carousel track. */
    itemCount: number
    /** Horizontal gap utility class between items. */
    gapClass?: string
    /** Vertical padding + negative margin so focus scale and shadow stay unclipped. */
    verticalBleedClass?: string
    /** Width of each transparent edge fade gradient in pixels. */
    fadeWidth?: number
    /** Extra classes for the outer masked viewport. */
    class?: string
    /** Optional test id for the outer viewport. */
    testId?: string
}

function readHorizontalScrollTarget({
    track,
    viewportWidth,
    maxScroll,
    current,
    focusedIndex,
    itemCount,
    fadeWidth,
}: {
    track: HTMLDivElement
    viewportWidth: number
    maxScroll: number
    current: number
    focusedIndex: number
    itemCount: number
    fadeWidth: number
}): number {
    if (maxScroll <= 0 || itemCount <= 0) return 0
    if (focusedIndex <= 0) return 0
    if (focusedIndex >= itemCount - 1) return maxScroll

    const el = track.children.item(focusedIndex) as HTMLElement | null
    if (!el) return Math.max(0, Math.min(maxScroll, current))

    const itemLeft = el.offsetLeft
    const itemRight = itemLeft + el.offsetWidth
    const safeInset = Math.min(fadeWidth, Math.max(0, Math.floor(viewportWidth / 4)))

    if (itemLeft - current < safeInset) {
        return Math.max(0, Math.min(maxScroll, Math.round(itemLeft - safeInset)))
    }
    if (itemRight - current > viewportWidth - safeInset) {
        return Math.max(0, Math.min(maxScroll, Math.round(itemRight - (viewportWidth - safeInset))))
    }
    return Math.max(0, Math.min(maxScroll, Math.round(current)))
}

export function ShelfCarousel({
    children,
    focusedIndex,
    itemCount,
    gapClass = "gap-4",
    verticalBleedClass = "py-4 -my-4",
    fadeWidth = DEFAULT_FADE_WIDTH,
    class: className,
    testId,
}: ShelfCarouselProps) {
    const viewportRef = useRef<HTMLDivElement>(null)
    const trackRef = useRef<HTMLDivElement>(null)
    const offsetRef = useRef(0)
    const maxScrollRef = useRef(0)
    const animRef = useRef<MotionHandle | null>(null)
    const didInitRef = useRef(false)
    const measureRef = useRef<() => void>(() => undefined)
    const [fades, setFades] = useState<{ left: boolean; right: boolean }>({
        left: false,
        right: false,
    })

    function setFadesIfChanged(offset: number, maxScroll: number) {
        const left = offset > 1
        const right = maxScroll - offset > 1
        setFades((prev) => (prev.left === left && prev.right === right ? prev : { left, right }))
    }

    function applyOffset(next: number, shouldAnimate: boolean) {
        const track = trackRef.current
        if (!track) return
        const maxScroll = maxScrollRef.current
        const clamped = Math.max(0, Math.min(maxScroll, Math.round(next)))
        const changed = clamped !== offsetRef.current
        offsetRef.current = clamped
        setFadesIfChanged(clamped, maxScroll)

        if (!shouldAnimate || !changed || isReducedMotion() || !supportsWebAnimations()) {
            animRef.current?.stop()
            animRef.current = null
            track.style.transform = `translate3d(${-clamped}px, 0, 0)`
            return
        }

        // Stop cancels via commitStyles so rapid D-pad repeats retarget from the live x position.
        animRef.current?.stop()
        animRef.current = motionAnimate(
            track,
            { transform: `translate3d(${-clamped}px, 0, 0)` },
            {
                duration: TV_DURATION.base,
                ease: TV_EASE,
            },
        )
    }

    function measureAndSync(shouldAnimate: boolean) {
        const viewport = viewportRef.current
        const track = trackRef.current
        if (!viewport || !track) return

        const viewportWidth = viewport.clientWidth
        const trackWidth = track.scrollWidth
        const maxScroll = Math.max(0, trackWidth - viewportWidth)
        maxScrollRef.current = maxScroll

        const next =
            focusedIndex !== null
                ? readHorizontalScrollTarget({
                      track,
                      viewportWidth,
                      maxScroll,
                      current: offsetRef.current,
                      focusedIndex,
                      itemCount,
                      fadeWidth,
                  })
                : Math.max(0, Math.min(maxScroll, offsetRef.current))

        applyOffset(next, shouldAnimate)
    }

    measureRef.current = () => measureAndSync(false)

    useLayoutEffect(() => {
        const shouldAnimate = didInitRef.current
        didInitRef.current = true
        measureAndSync(shouldAnimate)
    }, [focusedIndex, itemCount, fadeWidth])

    useEffect(() => {
        const viewport = viewportRef.current
        const track = trackRef.current
        if (!viewport || !track) return

        const onResize = () => measureRef.current()
        window.addEventListener("resize", onResize)

        const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null
        observer?.observe(viewport)
        observer?.observe(track)

        return () => {
            window.removeEventListener("resize", onResize)
            observer?.disconnect()
            animRef.current?.stop()
            animRef.current = null
        }
    }, [])

    function handleWheel(event: WheelEvent) {
        const maxScroll = maxScrollRef.current
        if (maxScroll <= 0) return

        const delta =
            Math.abs(event.deltaX) > Math.abs(event.deltaY)
                ? event.deltaX
                : event.shiftKey
                  ? event.deltaY
                  : 0
        if (delta === 0) return

        event.preventDefault()
        applyOffset(offsetRef.current + delta, false)
    }

    const viewportStyle: CSSProperties | undefined =
        fadeWidth !== DEFAULT_FADE_WIDTH
            ? ({ "--carousel-fade": `${fadeWidth}px` } as CSSProperties)
            : undefined

    return (
        <div
            ref={viewportRef}
            data-testid={testId}
            data-fade-left={fades.left ? "true" : "false"}
            data-fade-right={fades.right ? "true" : "false"}
            onWheel={handleWheel}
            style={viewportStyle}
            class={cn(
                "tv-carousel-viewport relative w-full overflow-hidden",
                verticalBleedClass,
                className,
            )}
        >
            <div
                ref={trackRef}
                class={cn("flex w-max items-stretch px-14 will-change-transform", gapClass)}
            >
                {children}
            </div>
        </div>
    )
}
