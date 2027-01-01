import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks"
import { cn } from "../lib/cn"
import { isReducedMotion, motionAnimate, supportsWebAnimations } from "../lib/motion"

const MARQUEE_GAP_PX = 40
const MARQUEE_SPEED_PX_PER_SEC = 40
const MARQUEE_PAUSE_SEC = 0.75
const MARQUEE_LEFT_FADE_PX = 10

export type OverflowMarqueeProps = {
    /** Full text to display (truncated at rest, auto-scrolled when active and overflowing). */
    text: string
    /** Enable carousel scrolling when focused (D-pad focus on TV). */
    active: boolean
    /** Typography / color classes for the title text. */
    class?: string
}

/**
 * Truncates long titles cleanly at rest and smoothly loops them horizontally like a
 * carousel with transparent side fades when focused on a 10-foot TV UI.
 */
export function OverflowMarquee({ text, active, class: className }: OverflowMarqueeProps) {
    const viewportRef = useRef<HTMLDivElement>(null)
    const measureRef = useRef<HTMLSpanElement>(null)
    const trackRef = useRef<HTMLDivElement>(null)
    const [distance, setDistance] = useState<number>(0)
    const scrollingRef = useRef(false)

    const shouldMeasure = active && supportsWebAnimations() && !isReducedMotion()
    const scrolling = shouldMeasure && distance > 0
    scrollingRef.current = scrolling

    useLayoutEffect(() => {
        if (!shouldMeasure) {
            setDistance(0)
            return
        }
        const viewport = viewportRef.current
        const measure = measureRef.current
        if (!viewport || !measure) {
            setDistance(0)
            return
        }

        const measureOverflow = () => {
            const rawWidth = viewport.clientWidth
            const containerWidth = scrollingRef.current ? rawWidth - MARQUEE_LEFT_FADE_PX : rawWidth
            const textWidth = Math.ceil(measure.scrollWidth)
            if (textWidth > containerWidth + 1) {
                setDistance(textWidth + MARQUEE_GAP_PX)
            } else {
                setDistance(0)
            }
        }

        measureOverflow()

        const observer =
            typeof ResizeObserver !== "undefined" ? new ResizeObserver(measureOverflow) : null
        observer?.observe(viewport)
        return () => observer?.disconnect()
    }, [shouldMeasure, text])

    useEffect(() => {
        const track = trackRef.current
        if (!scrolling || !track || distance <= 0) return

        const travelSec = Math.max(1.8, distance / MARQUEE_SPEED_PX_PER_SEC)
        const totalSec = MARQUEE_PAUSE_SEC + travelSec
        const pauseFraction = MARQUEE_PAUSE_SEC / totalSec

        const handle = motionAnimate(
            track,
            {
                transform: [
                    "translate3d(0px, 0, 0)",
                    "translate3d(0px, 0, 0)",
                    `translate3d(${-distance}px, 0, 0)`,
                ],
            },
            {
                duration: totalSec,
                times: [0, pauseFraction, 1],
                ease: "linear",
                repeat: Infinity,
            },
        )

        return () => {
            handle.stop()
            track.style.transform = "translate3d(0px, 0, 0)"
        }
    }, [scrolling, distance, text])

    if (!scrolling) {
        return (
            <div ref={viewportRef} class={cn("relative w-full min-w-0 truncate", className)}>
                <span ref={measureRef} class="whitespace-nowrap">
                    {text}
                </span>
            </div>
        )
    }

    return (
        <div
            ref={viewportRef}
            data-marquee-active="true"
            class={cn(
                "tv-marquee-viewport relative min-w-0 overflow-hidden whitespace-nowrap",
                className,
            )}
            style={{
                width: `calc(100% + ${MARQUEE_LEFT_FADE_PX}px)`,
                marginLeft: `-${MARQUEE_LEFT_FADE_PX}px`,
            }}
        >
            {/* Hidden live span keeps overflow measurements accurate across resizes */}
            <span
                ref={measureRef}
                aria-hidden="true"
                class="pointer-events-none invisible absolute top-0 left-0 whitespace-nowrap"
            >
                {text}
            </span>
            <div
                ref={trackRef}
                class="flex w-max items-center will-change-transform"
                style={{
                    paddingLeft: `${MARQUEE_LEFT_FADE_PX}px`,
                    gap: `${MARQUEE_GAP_PX}px`,
                }}
            >
                <span class="shrink-0 whitespace-nowrap">{text}</span>
                <span aria-hidden="true" class="shrink-0 whitespace-nowrap">
                    {text}
                </span>
            </div>
        </div>
    )
}
