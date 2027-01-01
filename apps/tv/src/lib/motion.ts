import { animate, animateView } from "motion"
import type { AnimationOptions, DOMKeyframesDefinition, ElementOrSelector } from "motion"
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks"

/** Shared TV motion curves — calm strong ease-out, never ease-in. */
export const TV_EASE = [0.23, 1, 0.32, 1] as const
export const TV_EASE_IN_OUT = [0.77, 0, 0.175, 1] as const

export const TV_DURATION = {
    fast: 0.18,
    base: 0.28,
    modal: 0.38,
    morphOpen: 0.42,
    morphClose: 0.36,
    exit: 0.22,
    page: 0.38,
} as const

export type MotionHandle = {
    stop: () => void
    finished: Promise<void>
}

const NOOP_HANDLE: MotionHandle = {
    stop: () => undefined,
    finished: Promise.resolve(),
}

const MOTION_TRANSFORM_KEYS = new Set([
    "x",
    "y",
    "z",
    "scale",
    "scaleX",
    "scaleY",
    "rotate",
    "rotateX",
    "rotateY",
    "skew",
    "skewX",
    "skewY",
    "transform",
])

export function isReducedMotion(): boolean {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false
    try {
        return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    } catch {
        return false
    }
}

export function supportsWebAnimations(): boolean {
    if (typeof document === "undefined") return false
    const probe = document.createElement("div")
    return typeof probe.animate === "function"
}

export function supportsViewTransitions(): boolean {
    if (typeof document === "undefined" || isReducedMotion()) return false
    return typeof document.startViewTransition === "function"
}

/**
 * Runs a state update and waits for Preact to commit the new DOM before
 * `animateView()` captures the `new` snapshot.
 */
export function runWithDomCommit(update: () => void): Promise<void> {
    update()
    return new Promise((resolve) => {
        queueMicrotask(() => {
            queueMicrotask(() => resolve())
        })
    })
}

export function findSourceCard(sourceId: string | null | undefined): HTMLElement | null {
    if (!sourceId || typeof document === "undefined") return null
    try {
        return document.querySelector<HTMLElement>(`[data-source-id="${CSS.escape(sourceId)}"]`)
    } catch {
        return document.querySelector<HTMLElement>(`[data-source-id="${sourceId}"]`)
    }
}

/**
 * Runs a symmetric shared-element View Transition using Motion's `animateView()`
 * between a source card and the Edit Source modal (or back).
 * Falls back to invoking `update()` directly when View Transitions are unavailable.
 */
export function runSourceModalViewTransition({
    direction,
    sourceId,
    update,
}: {
    direction: "open" | "close"
    sourceId: string
    update: () => void
}): void {
    if (!supportsViewTransitions()) {
        update()
        return
    }
    const cardEl = findSourceCard(sourceId)
    const modalSelector = "[data-source-modal]"
    const scrimSelector = "[data-source-modal-scrim]"
    const modalEl = document.querySelector<HTMLElement>(modalSelector)
    const duration = direction === "open" ? TV_DURATION.morphOpen : TV_DURATION.morphClose

    if (direction === "open" && cardEl) {
        void animateView(() => runWithDomCommit(update), {
            duration,
            ease: TV_EASE,
            interrupt: "immediate",
        })
            .add(scrimSelector)
            .class("tv-vt-scrim")
            .group(false)
            .enter({ opacity: 1 }, { duration: 0.28, ease: TV_EASE })
            .add(cardEl, modalSelector)
            .class("tv-vt-modal")
            .group(false)
            .layout({ duration, ease: TV_EASE })
            .old({ opacity: [1, 0] }, { duration: 0.09, ease: TV_EASE })
            .new({ opacity: [0, 1] }, { delay: 0.07, duration: 0.26, ease: TV_EASE })
        return
    }

    if (direction === "close" && modalEl && cardEl) {
        const cardSelector = `[data-source-id="${sourceId}"]`
        let safeCardSelector = cardSelector
        try {
            safeCardSelector = `[data-source-id="${CSS.escape(sourceId)}"]`
        } catch {
            // keep raw selector
        }
        void animateView(() => runWithDomCommit(update), {
            duration,
            ease: TV_EASE,
            interrupt: "immediate",
        })
            .add(scrimSelector)
            .class("tv-vt-scrim")
            .group(false)
            .exit({ opacity: 0 }, { duration: 0.26, ease: TV_EASE })
            .add(modalEl, safeCardSelector)
            .class("tv-vt-modal")
            .group(false)
            .layout({ duration, ease: TV_EASE })
            .old({ opacity: [1, 0] }, { duration: 0.09, ease: TV_EASE })
            .new({ opacity: [0, 1] }, { delay: 0.08, duration: 0.24, ease: TV_EASE })
        return
    }

    update()
}

function stripMovement(keyframes: DOMKeyframesDefinition): DOMKeyframesDefinition {
    const next: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(keyframes)) {
        if (!MOTION_TRANSFORM_KEYS.has(key)) {
            next[key] = value
        }
    }
    return next as DOMKeyframesDefinition
}

function toHandle(controls: { stop: () => void; finished: Promise<unknown> }): MotionHandle {
    return {
        stop: () => {
            try {
                controls.stop()
            } catch {
                // ignore cancellation race
            }
        },
        finished: controls.finished.then(
            () => undefined,
            () => undefined,
        ),
    }
}

/**
 * Default animation helper wrapping vanilla `motion` (`animate`).
 * - Respects `prefers-reduced-motion` by stripping movement keys and keeping opacity fades.
 * - Falls back to a no-op handle in non-WAAPI environments (such as jsdom unit tests).
 */
export function motionAnimate(
    target: ElementOrSelector,
    keyframes: DOMKeyframesDefinition,
    options?: AnimationOptions,
): MotionHandle {
    if (!supportsWebAnimations()) return NOOP_HANDLE
    const reduced = isReducedMotion()
    const resolvedKeyframes = reduced ? stripMovement(keyframes) : keyframes
    if (Object.keys(resolvedKeyframes).length === 0) return NOOP_HANDLE
    const controls = animate(target, resolvedKeyframes, {
        ease: TV_EASE,
        duration: TV_DURATION.base,
        ...options,
    })
    return toHandle(controls)
}

export type PresenceState = {
    mounted: boolean
    phase: "enter" | "exit"
}

/**
 * Keeps an element mounted while its exit animation plays, and cancels the exit
 * immediately if `present` flips back to `true`.
 * In reduced-motion or non-WAAPI environments (e.g. jsdom), unmounts synchronously.
 */
export function usePresence(present: boolean, exitMs: number = 200): PresenceState {
    const [mounted, setMounted] = useState(present)
    const [phase, setPhase] = useState<"enter" | "exit">("enter")
    const timerRef = useRef<number | null>(null)

    useLayoutEffect(() => {
        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current)
            timerRef.current = null
        }
        if (present) {
            setMounted(true)
            setPhase("enter")
            return
        }
        if (!mounted) return
        if (isReducedMotion() || !supportsWebAnimations() || exitMs <= 0) {
            setMounted(false)
            setPhase("enter")
            return
        }
        setPhase("exit")
        timerRef.current = window.setTimeout(() => {
            timerRef.current = null
            setMounted(false)
            setPhase("enter")
        }, exitMs)
    }, [present, exitMs, mounted])

    useEffect(() => {
        return () => {
            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current)
                timerRef.current = null
            }
        }
    }, [])

    return {
        mounted: present || mounted,
        phase: present ? "enter" : phase,
    }
}

export type ModalMotionOptions = {
    /** When true, the caller drives open/close with `animateView()` instead of JS enter/exit. */
    managedByViewTransition?: boolean
}

/**
 * Standard modal entrance + persistent exit controller backed by vanilla `motion`.
 * When `managedByViewTransition` is true, stays mounted synchronously on open/close
 * so `animateView()` owns the shared-element morph cleanly with zero double animation.
 */
export function useModalMotion(open: boolean, options?: ModalMotionOptions) {
    const viewTransition = Boolean(options?.managedByViewTransition)
    const exitMs = viewTransition ? 0 : Math.round(TV_DURATION.exit * 1000)
    const presence = usePresence(open, exitMs)
    const scrimRef = useRef<HTMLDivElement | null>(null)
    const dialogRef = useRef<HTMLDivElement | null>(null)
    const contentRef = useRef<HTMLDivElement | null>(null)

    useLayoutEffect(() => {
        if (!presence.mounted || viewTransition) return
        const scrim = scrimRef.current
        const dialog = dialogRef.current
        const content = contentRef.current
        const handles: MotionHandle[] = []

        if (presence.phase === "enter") {
            if (scrim) {
                handles.push(
                    motionAnimate(
                        scrim,
                        { opacity: [0, 1] },
                        { duration: TV_DURATION.base, ease: TV_EASE },
                    ),
                )
            }
            if (dialog) {
                handles.push(
                    motionAnimate(
                        dialog,
                        { opacity: [0, 1], y: [10, 0], scale: [0.985, 1] },
                        { duration: TV_DURATION.modal, ease: TV_EASE },
                    ),
                )
            }
            if (content) {
                handles.push(
                    motionAnimate(
                        content,
                        { opacity: [0, 1] },
                        { delay: 0.06, duration: 0.28, ease: TV_EASE },
                    ),
                )
            }
        } else {
            if (scrim) {
                handles.push(
                    motionAnimate(
                        scrim,
                        { opacity: [1, 0] },
                        { duration: TV_DURATION.exit, ease: TV_EASE },
                    ),
                )
            }
            if (dialog) {
                handles.push(
                    motionAnimate(
                        dialog,
                        { opacity: [1, 0], y: [0, 8], scale: [1, 0.99] },
                        { duration: TV_DURATION.exit, ease: TV_EASE },
                    ),
                )
            }
        }

        return () => {
            for (const handle of handles) handle.stop()
        }
    }, [presence.mounted, presence.phase, viewTransition])

    return {
        mounted: viewTransition ? open : presence.mounted,
        exiting: !viewTransition && presence.phase === "exit",
        scrimRef,
        dialogRef,
        contentRef,
    }
}
