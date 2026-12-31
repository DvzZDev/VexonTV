import { animate } from "motion"
import { useEffect, useRef } from "preact/hooks"

export type SyncMode = "smart" | "m3u" | "xtream" | "stalker"

export const SYNC_MODES: ReadonlyArray<{ id: SyncMode; label: string }> = [
    { id: "smart", label: "Paste" },
    { id: "m3u", label: "Link" },
    { id: "xtream", label: "Login" },
    { id: "stalker", label: "MAC" },
]

function prefersReducedMotion(): boolean {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

export function SyncModeTabs({
    mode,
    disabled = false,
    onChange,
}: {
    mode: SyncMode
    disabled?: boolean
    onChange: (next: SyncMode) => void
}) {
    const pillRef = useRef<HTMLSpanElement>(null)
    const activeIndex = Math.max(
        0,
        SYNC_MODES.findIndex((item) => item.id === mode),
    )

    useEffect(() => {
        const pill = pillRef.current
        if (!pill) return
        const target = `translate3d(${activeIndex * 100}%, 0, 0)`
        if (prefersReducedMotion()) {
            pill.style.transform = target
            return
        }
        animate(pill, { transform: target }, { type: "spring", duration: 0.32, bounce: 0.14 })
    }, [activeIndex])

    return (
        <div
            role="tablist"
            aria-label="Playlist type"
            class="relative grid grid-cols-4 rounded-xl bg-surface p-1 backdrop-blur-md"
        >
            <span
                ref={pillRef}
                aria-hidden="true"
                class="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-0.5rem)/4)] rounded-[9px] bg-[#2a2f3a] shadow-[0_1px_2px_rgba(0,0,0,0.35)]"
                style={{ transform: `translate3d(${activeIndex * 100}%, 0, 0)` }}
            />
            {SYNC_MODES.map(({ id, label }) => {
                const active = mode === id
                return (
                    <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        disabled={disabled}
                        onClick={() => onChange(id)}
                        class={`relative z-10 h-9 rounded-[9px] text-[14px] font-medium transition-colors duration-150 ${
                            active ? "text-text" : "text-muted hover:text-text"
                        }`}
                    >
                        {label}
                    </button>
                )
            })}
        </div>
    )
}
