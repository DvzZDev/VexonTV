import { Fragment } from "preact"
import { stagger } from "motion"
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks"
import { cn } from "../lib/cn"
import {
    TV_EASE,
    isReducedMotion,
    motionAnimate,
    supportsWebAnimations,
    type MotionHandle,
} from "../lib/motion"

type TextSnapshot = {
    key: string
    id: number
    text: string
}

export type SplitTextRevealProps = {
    /** Stable key identifying the current item (e.g. channel id/key). */
    textKey: string
    /** Headline text to split into words and reveal smoothly from a clipped line. */
    text: string
    /** Heading/text classes applied identically to active and exiting layers. */
    textClass?: string
    /** Outer fixed slot classes. */
    class?: string
    /** Inner alignment classes applied to both active and exiting layers. */
    slotClass?: string
    /** Delay between each word reveal in seconds. */
    staggerStep?: number
    /** Delay before incoming words begin entering in seconds. */
    startDelay?: number
    /** Enter animation duration per word in seconds. */
    enterDuration?: number
    /** Outgoing headline exit duration in seconds. */
    exitDuration?: number
    /** Optional test id for the outer container. */
    testId?: string
}

function ClippedWords({ text }: { text: string }) {
    const words = text.trim().split(/\s+/).filter(Boolean)
    if (words.length === 0) return null
    return (
        <>
            {words.map((word, i) => (
                <Fragment key={`${i}-${word}`}>
                    <span class="inline-block overflow-hidden align-bottom pb-[0.12em] -mb-[0.12em]">
                        <span data-split-word class="inline-block will-change-transform">
                            {word}
                        </span>
                    </span>
                    {i < words.length - 1 ? " " : ""}
                </Fragment>
            ))}
        </>
    )
}

/**
 * Editorial clipped-word reveal inspired by Motion's text-animation pattern:
 * outgoing text glides gently away while incoming words rise sequentially from a soft mask.
 * Keeps real spaces between words so screen readers, line-clamp, and text queries stay intact.
 */
export function SplitTextReveal({
    textKey,
    text,
    textClass,
    class: className,
    slotClass = "flex h-full items-end",
    staggerStep = 0.048,
    startDelay = 0.08,
    enterDuration = 0.56,
    exitDuration = 0.36,
    testId,
}: SplitTextRevealProps) {
    const seqRef = useRef(1)
    const didMountRef = useRef(false)
    const enterRef = useRef<HTMLDivElement>(null)
    const exitRef = useRef<HTMLDivElement>(null)
    const exitTimerRef = useRef<number | null>(null)
    const enterAnimRef = useRef<MotionHandle | null>(null)
    const exitAnimRef = useRef<MotionHandle | null>(null)

    const [current, setCurrent] = useState<TextSnapshot>(() => ({
        key: textKey,
        id: 1,
        text,
    }))
    const [exiting, setExiting] = useState<TextSnapshot | null>(null)

    useLayoutEffect(() => {
        if (!didMountRef.current) {
            didMountRef.current = true
            return
        }

        if (textKey === current.key) {
            setCurrent((prev) => (prev.text === text ? prev : { ...prev, text }))
            return
        }

        if (exitTimerRef.current !== null) {
            window.clearTimeout(exitTimerRef.current)
            exitTimerRef.current = null
        }

        const nextId = ++seqRef.current
        const outgoing = current
        const canAnimate = supportsWebAnimations()

        setCurrent({ key: textKey, id: nextId, text })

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
    }, [textKey, text])

    useLayoutEffect(() => {
        const container = enterRef.current
        if (!container || !didMountRef.current || current.id <= 1) return

        enterAnimRef.current?.stop()
        if (!supportsWebAnimations()) return

        const reduced = isReducedMotion()
        const words = Array.from(container.querySelectorAll<HTMLElement>("[data-split-word]"))
        const targets = words.length > 0 ? words : [container]

        for (const el of targets) {
            el.style.opacity = "0"
            if (!reduced) {
                el.style.transform = "translate3d(0, 108%, 0)"
            }
        }

        const handle = motionAnimate(
            targets,
            reduced
                ? { opacity: [0, 1] }
                : {
                      opacity: [0, 1],
                      transform: ["translate3d(0, 108%, 0)", "translate3d(0, 0%, 0)"],
                  },
            {
                duration: reduced ? 0.36 : enterDuration,
                delay: reduced ? 0.04 : stagger(staggerStep, { startDelay }),
                ease: TV_EASE,
            },
        )
        enterAnimRef.current = handle

        void handle.finished.then(() => {
            if (enterAnimRef.current !== handle) return
            for (const el of targets) {
                el.style.opacity = ""
                el.style.transform = ""
            }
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
        const handle = motionAnimate(
            el,
            reduced
                ? { opacity: [1, 0] }
                : {
                      opacity: [1, 0],
                      transform: ["translate3d(0, 0, 0)", "translate3d(0, -14px, 0)"],
                  },
            {
                duration: exitDuration,
                ease: TV_EASE,
            },
        )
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
        <div data-testid={testId} class={cn("relative w-full", className)}>
            {exiting && (
                <div
                    key={`exit-${exiting.id}`}
                    ref={exitRef}
                    aria-hidden="true"
                    data-split-text-layer="exit"
                    class={cn("pointer-events-none absolute inset-0", slotClass)}
                >
                    <p class={textClass}>{exiting.text}</p>
                </div>
            )}
            <div
                key={`enter-${current.id}`}
                ref={enterRef}
                data-split-text-layer="enter"
                class={cn("w-full", slotClass)}
            >
                <h1 class={textClass}>
                    <ClippedWords text={current.text} />
                </h1>
            </div>
        </div>
    )
}
