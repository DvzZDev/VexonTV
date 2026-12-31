import { animate, stagger } from "motion"
import {
    AlertTriangle,
    ArrowDown,
    ArrowUp,
    Check,
    ChevronRight,
    Loader2,
    Plus,
} from "lucide-preact"
import { useEffect, useRef, useState } from "preact/hooks"
import { MAX_SYNC_SOURCES, normalizePairCode } from "@vexontv/shared"
import {
    displayName,
    ensureSyncSession,
    itemSubtitle,
    moveSourceLive,
    retryLiveSync,
    safeGo,
    sessionError,
    sessionItems,
    sessionKeyInvalid,
    sessionLive,
    sessionStatus,
    sessionUndo,
    undoRemoveLive,
    vtNameForId,
} from "../lib/syncSession"

function prefersReducedMotion(): boolean {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

export default function SyncListView({ code: rawCode }: { code: string }) {
    const code = normalizePairCode(rawCode)
    const [ready, setReady] = useState(false)
    const [reordering, setReordering] = useState(false)
    const listRef = useRef<HTMLUListElement>(null)
    const undoRef = useRef<HTMLDivElement>(null)
    const animatedRef = useRef(false)

    useEffect(() => {
        let active = true
        void ensureSyncSession(code).then((mode) => {
            if (!active) return
            if (mode === "manual") {
                safeGo(`/sync/${code}/add`, { history: "replace" })
                return
            }
            setReady(true)
        })
        return () => {
            active = false
        }
    }, [code])

    const items = sessionItems.value
    const status = sessionStatus.value
    const error = sessionError.value
    const undo = sessionUndo.value

    useEffect(() => {
        if (!ready || animatedRef.current || items.length === 0) return
        const ul = listRef.current
        if (!ul) return
        animatedRef.current = true
        if (prefersReducedMotion()) return
        const rows = ul.querySelectorAll("li")
        if (rows.length === 0) return
        animate(
            rows,
            {
                opacity: [0, 1],
                transform: ["translate3d(0, 6px, 0)", "translate3d(0, 0px, 0)"],
            },
            {
                duration: 0.24,
                delay: stagger(0.032, { startDelay: 0.03 }),
                ease: [0.23, 1, 0.32, 1],
            },
        )
    }, [ready, items.length])

    useEffect(() => {
        if (!undo) return
        const el = undoRef.current
        if (!el || prefersReducedMotion()) return
        animate(
            el,
            {
                opacity: [0, 1],
                transform: [
                    "translate3d(-50%, 14px, 0) scale(0.97)",
                    "translate3d(-50%, 0px, 0) scale(1)",
                ],
            },
            { duration: 0.22, ease: [0.23, 1, 0.32, 1] },
        )
    }, [undo])

    if (!ready || status === "loading") {
        return (
            <div class="flex flex-1 flex-col items-center justify-center pb-16 text-muted">
                <Loader2 size={22} class="animate-spin" aria-hidden="true" />
                <p class="mt-3 text-[14px]">Connecting to your TV…</p>
            </div>
        )
    }

    if (status === "error") {
        const live = sessionLive.value
        const invalidKey = sessionKeyInvalid.value
        return (
            <div class="flex flex-1 flex-col items-center justify-center pb-16 text-center">
                <div class="flex h-14 w-14 items-center justify-center rounded-full bg-red-400/15 text-red-300">
                    <AlertTriangle size={28} strokeWidth={2.25} aria-hidden="true" />
                </div>
                <h1 class="mt-5 text-[26px] leading-tight font-semibold tracking-[-0.025em] text-text">
                    Can't reach your TV
                </h1>
                <p class="mt-2.5 max-w-[290px] text-[15px] leading-relaxed text-muted">
                    {error || "Something went wrong. Try again."}
                </p>
                {live ? (
                    <button
                        type="button"
                        onClick={() => void retryLiveSync()}
                        class="pressable mt-8 inline-flex h-11 items-center justify-center rounded-xl bg-surface px-5 text-[15px] font-medium text-text hover:bg-surface-hover backdrop-blur-md"
                    >
                        Try again
                    </button>
                ) : (
                    <a
                        href="/sync"
                        class="pressable mt-8 inline-flex h-11 items-center justify-center rounded-xl bg-surface px-5 text-[15px] font-medium text-text hover:bg-surface-hover backdrop-blur-md"
                    >
                        {invalidKey ? "Scan QR again" : "Enter a new code"}
                    </a>
                )}
            </div>
        )
    }

    if (status === "expired" || status === "closed") {
        return (
            <div class="flex flex-1 flex-col items-center justify-center pb-16 text-center">
                <div class="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300">
                    <Check size={28} strokeWidth={2.5} aria-hidden="true" />
                </div>
                <h1 class="mt-5 text-[26px] leading-tight font-semibold tracking-[-0.025em] text-text">
                    {status === "closed" ? "TV updated" : "Code expired"}
                </h1>
                <p class="mt-2.5 max-w-[290px] text-[15px] leading-relaxed text-muted">
                    {error || "Open Manage on phone on your TV to reconnect."}
                </p>
                <a
                    href="/sync"
                    class="pressable mt-8 inline-flex h-11 items-center justify-center rounded-xl bg-surface px-5 text-[15px] font-medium text-text hover:bg-surface-hover backdrop-blur-md"
                >
                    Enter a new code
                </a>
            </div>
        )
    }

    return (
        <div class="flex flex-1 flex-col pb-28">
            <div class="flex items-end justify-between gap-4">
                <div class="min-w-0">
                    <h1 class="text-[30px] leading-[1.12] font-semibold tracking-[-0.03em] text-text">
                        Playlists
                    </h1>
                    <p class="mt-1.5 flex items-center gap-2 text-[14px] text-muted">
                        <span
                            aria-hidden="true"
                            class={`h-1.5 w-1.5 rounded-full ${
                                status === "syncing" ? "bg-amber-300" : "bg-emerald-400"
                            }`}
                        />
                        {status === "syncing"
                            ? "Updating TV…"
                            : items.length === 0
                              ? "Connected to your TV"
                              : `${items.length} on your TV`}
                    </p>
                </div>

                {items.length > 1 && (
                    <button
                        type="button"
                        onClick={() => setReordering((v) => !v)}
                        class="pressable mb-1 shrink-0 rounded-lg px-2.5 py-1.5 text-[14px] font-medium text-text hover:bg-white/[0.06]"
                    >
                        {reordering ? "Done" : "Reorder"}
                    </button>
                )}
            </div>

            {items.length > 0 ? (
                <ul ref={listRef} class="ios-group mt-6">
                    {items.map((item, index) => {
                        const title = displayName(item)
                        return (
                            <li key={item.id}>
                                {reordering ? (
                                    <div class="flex items-center gap-2 px-4 py-3.5">
                                        <div class="min-w-0 flex-1">
                                            <p class="truncate text-[16px] font-medium text-text">
                                                {title}
                                            </p>
                                            <p class="mt-0.5 truncate text-[13px] text-faint">
                                                {itemSubtitle(item)}
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            aria-label={`Move ${title} up`}
                                            disabled={index === 0}
                                            onClick={() => moveSourceLive(index, -1)}
                                            class="pressable flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-white/[0.08] hover:text-text disabled:opacity-25"
                                        >
                                            <ArrowUp size={16} aria-hidden="true" />
                                        </button>
                                        <button
                                            type="button"
                                            aria-label={`Move ${title} down`}
                                            disabled={index === items.length - 1}
                                            onClick={() => moveSourceLive(index, 1)}
                                            class="pressable flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-white/[0.08] hover:text-text disabled:opacity-25"
                                        >
                                            <ArrowDown size={16} aria-hidden="true" />
                                        </button>
                                    </div>
                                ) : (
                                    <a
                                        href={`/sync/${encodeURIComponent(code)}/${encodeURIComponent(item.id)}`}
                                        class="flex w-full items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-surface-hover active:bg-surface-hover"
                                    >
                                        <div class="min-w-0">
                                            <p
                                                class="truncate text-[16px] font-medium text-text"
                                                style={{
                                                    viewTransitionName: vtNameForId(item.id),
                                                }}
                                            >
                                                {title}
                                            </p>
                                            <p class="mt-0.5 truncate text-[13px] text-faint">
                                                {itemSubtitle(item)}
                                            </p>
                                        </div>
                                        <ChevronRight
                                            size={17}
                                            class="shrink-0 text-faint"
                                            aria-hidden="true"
                                        />
                                    </a>
                                )}
                            </li>
                        )
                    })}
                </ul>
            ) : (
                <div class="ios-group mt-6 px-5 py-8 text-center">
                    <p class="text-[16px] font-medium text-text">No playlists yet</p>
                    <p class="mt-1.5 text-[14px] text-muted">
                        Add one below and it appears right on your TV.
                    </p>
                </div>
            )}

            {error && (
                <p role="alert" class="mt-4 text-[14px] leading-snug text-red-300">
                    {error}
                </p>
            )}

            <p class="mt-6 text-center text-[12px] leading-relaxed text-faint">
                Changes update your TV automatically.
            </p>

            <div class="mobile-dock">
                {items.length < MAX_SYNC_SOURCES ? (
                    <a
                        href={`/sync/${encodeURIComponent(code)}/add`}
                        class="pressable flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-[16px] font-semibold text-accent-ink hover:opacity-92"
                    >
                        <Plus size={18} strokeWidth={2.25} aria-hidden="true" />
                        Add playlist
                    </a>
                ) : (
                    <p class="py-2 text-center text-[13px] text-muted">
                        Limit reached ({MAX_SYNC_SOURCES} playlists).
                    </p>
                )}
            </div>

            {undo && (
                <div
                    ref={undoRef}
                    role="status"
                    class="fixed left-1/2 z-30 flex w-[calc(100%-2.5rem)] max-w-[400px] -translate-x-1/2 items-center justify-between gap-3 rounded-2xl bg-[#1f242e]/95 px-4 py-3 text-[14px] text-text shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur-md"
                    style={{ bottom: "calc(5.25rem + env(safe-area-inset-bottom, 0px))" }}
                >
                    <span class="min-w-0 truncate">Removed {undo.name}</span>
                    <button
                        type="button"
                        onClick={undoRemoveLive}
                        class="pressable shrink-0 text-[14px] font-semibold text-text"
                    >
                        Undo
                    </button>
                </div>
            )}
        </div>
    )
}
