import type { ComponentChildren } from "preact"
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks"
import { cn } from "../lib/cn"
import {
    TV_EASE,
    isReducedMotion,
    motionAnimate,
    supportsWebAnimations,
    type MotionHandle,
} from "../lib/motion"

type Snapshot = {
    key: string
    id: number
    node: ComponentChildren
}

export type MotionReplaceProps = {
    /** Stable key identifying the current visual state (changes trigger the replace animation). */
    replaceKey: string
    /** Content to display and cross-slide/replace when `replaceKey` changes. */
    children: ComponentChildren
    /** Vertical travel in pixels during enter/exit (0 for pure crossfade). */
    yOffset?: number
    /** Clip content vertically for a smooth masked line-roll effect (ideal for text & chip labels). */
    clip?: boolean
    /** Exit duration in seconds. */
    exitDuration?: number
    /** Enter duration in seconds. */
    enterDuration?: number
    /** Delay before the entering element starts fading/sliding in (seconds). */
    enterDelay?: number
    /** Render inline (for chip labels) instead of full-width block (for subtitles/headings). */
    inline?: boolean
    /** Extra classes for the outer positioning container. */
    class?: string
    /** Extra classes applied to both active and exiting content wrappers. */
    slotClass?: string
    /** Optional test id on the outer container. */
    testId?: string
}

/**
 * Smoothly replaces changing text or labels using vanilla `motion`:
 * keeps the previous snapshot mounted while it exits, animates the new snapshot in
 * (without flashing during `enterDelay`), and falls back to opacity-only under reduced motion.
 */
export function MotionReplace({
    replaceKey,
    children,
    yOffset = 10,
    clip = false,
    exitDuration = 0.3,
    enterDuration = 0.44,
    enterDelay = 0.04,
    inline = false,
    class: className,
    slotClass,
    testId,
}: MotionReplaceProps) {
    const seqRef = useRef(1)
    const didMountRef = useRef(false)
    const enterRef = useRef<HTMLDivElement>(null)
    const exitRef = useRef<HTMLDivElement>(null)
    const exitTimerRef = useRef<number | null>(null)
    const enterAnimRef = useRef<MotionHandle | null>(null)
    const exitAnimRef = useRef<MotionHandle | null>(null)

    const [current, setCurrent] = useState<Snapshot>(() => ({
        key: replaceKey,
        id: 1,
        node: children,
    }))
    const [exiting, setExiting] = useState<Snapshot | null>(null)

    useLayoutEffect(() => {
        if (!didMountRef.current) {
            didMountRef.current = true
            return
        }

        if (replaceKey === current.key) {
            setCurrent((prev) => (prev.node === children ? prev : { ...prev, node: children }))
            return
        }

        if (exitTimerRef.current !== null) {
            window.clearTimeout(exitTimerRef.current)
            exitTimerRef.current = null
        }

        const nextId = ++seqRef.current
        const outgoing = current
        const canAnimate = supportsWebAnimations()

        setCurrent({ key: replaceKey, id: nextId, node: children })

        if (!canAnimate || exitDuration <= 0) {
            setExiting(null)
            return
        }

        setExiting(outgoing)
        const exitMs = Math.max(0, Math.round(exitDuration * 1000))
        exitTimerRef.current = window.setTimeout(() => {
            exitTimerRef.current = null
            setExiting((prev) => (prev?.id === outgoing.id ? null : prev))
        }, exitMs + 30)
    }, [replaceKey, children])

    useLayoutEffect(() => {
        const el = enterRef.current
        if (!el || !didMountRef.current || current.id <= 1) return

        enterAnimRef.current?.stop()
        if (!supportsWebAnimations()) return

        const reduced = isReducedMotion()
        const keyframes: Record<string, (string | number)[]> = { opacity: [0, 1] }

        el.style.opacity = "0"
        if (!reduced && yOffset !== 0) {
            const startTransform = `translate3d(0, ${yOffset}px, 0)`
            el.style.transform = startTransform
            keyframes.transform = [startTransform, "translate3d(0, 0, 0)"]
        }

        const handle = motionAnimate(el, keyframes, {
            duration: reduced ? Math.min(enterDuration, 0.36) : enterDuration,
            delay: enterDelay,
            ease: TV_EASE,
        })
        enterAnimRef.current = handle

        void handle.finished.then(() => {
            if (enterAnimRef.current !== handle) return
            el.style.opacity = ""
            el.style.transform = ""
        })

        return () => {
            handle.stop()
            if (enterAnimRef.current === handle) enterAnimRef.current = null
        }
    }, [current.id])

    useLayoutEffect(() => {
        const el = exitRef.current
        if (!el || !exiting || !supportsWebAnimations()) return

        exitAnimRef.current?.stop()
        const reduced = isReducedMotion()
        const keyframes: Record<string, (string | number)[]> = { opacity: [1, 0] }
        if (!reduced && yOffset !== 0) {
            keyframes.transform = [
                "translate3d(0, 0, 0)",
                `translate3d(0, ${-Math.round(yOffset * 0.85)}px, 0)`,
            ]
        }

        const handle = motionAnimate(el, keyframes, {
            duration: exitDuration,
            ease: TV_EASE,
        })
        exitAnimRef.current = handle

        return () => {
            handle.stop()
            if (exitAnimRef.current === handle) exitAnimRef.current = null
        }
    }, [exiting?.id])

    useEffect(() => {
        return () => {
            if (exitTimerRef.current !== null) {
                window.clearTimeout(exitTimerRef.current)
                exitTimerRef.current = null
            }
            enterAnimRef.current?.stop()
            exitAnimRef.current?.stop()
        }
    }, [])

    return (
        <div
            data-testid={testId}
            class={cn(
                inline ? "relative inline-flex shrink-0" : "relative w-full",
                clip && "overflow-hidden pb-[0.08em] -mb-[0.08em]",
                className,
            )}
        >
            {exiting && (
                <div
                    key={`exit-${exiting.id}`}
                    ref={exitRef}
                    aria-hidden="true"
                    data-motion-replace-layer="exit"
                    class={cn(
                        "pointer-events-none absolute top-0 left-0",
                        inline ? "inline-flex whitespace-nowrap" : "inset-0",
                        slotClass,
                    )}
                >
                    {exiting.node}
                </div>
            )}
            <div
                key={`enter-${current.id}`}
                ref={enterRef}
                data-motion-replace-layer="enter"
                class={cn(inline ? "inline-flex" : "w-full", slotClass)}
            >
                {current.node}
            </div>
        </div>
    )
}
