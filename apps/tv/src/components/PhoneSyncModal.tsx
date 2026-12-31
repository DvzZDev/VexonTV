import { AlertCircle, Check, Loader2, RefreshCw } from "lucide-preact"
import { useEffect, useRef, useState } from "preact/hooks"
import {
    closeModalFocus,
    modalOpen,
    openModalFocus,
    registerZoneHandler,
    type Direction,
} from "../core/focus"
import { cn } from "../lib/cn"
import { QrMatrix } from "./QrMatrix"
import { Button } from "./ui/Button"
import { useLivePairSession } from "./useLivePairSession"

type FooterKey = "newCode" | "done"

function formatCountdown(remainingMs: number): string {
    const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000))
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = totalSeconds % 60
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
}

function manualSyncUrl(url: string): string {
    try {
        return `${new URL(url).host}/sync`
    } catch {
        return url
    }
}

export function PhoneSyncModal({ open, onClose }: { open: boolean; onClose: () => void }) {
    const live = useLivePairSession({ enabled: open })
    const [footerFocus, setFooterFocus] = useState<FooterKey>("done")
    const handlerRef = useRef<(dir: Direction) => boolean>(() => false)

    useEffect(() => {
        if (!open) return
        openModalFocus()
        setFooterFocus("done")
        return () => {
            if (modalOpen.value) closeModalFocus()
        }
    }, [open])

    useEffect(() => {
        if (!open) return
        return registerZoneHandler("modal", (dir) => handlerRef.current(dir))
    }, [open])

    const qrFailed = live.phase === "expired" || live.phase === "error"
    const newCodeLabel = qrFailed ? "Try again" : "New code"
    const statusText =
        live.phase === "loading"
            ? "Creating code…"
            : live.phase === "waiting"
              ? "Waiting for your phone…"
              : live.phase === "connected"
                ? "Phone connected"
                : live.phase === "expired"
                  ? "Code expired"
                  : "Couldn't load a code. Check your connection and try again."

    function closeModal(): void {
        closeModalFocus()
        onClose()
    }

    handlerRef.current = (dir: Direction): boolean => {
        if (dir === "back") {
            closeModal()
            return true
        }
        if (dir === "left" || dir === "right") {
            setFooterFocus((current) => (current === "done" ? "newCode" : "done"))
            return true
        }
        if (dir === "select") {
            if (footerFocus === "newCode") live.retry()
            else closeModal()
            return true
        }
        return true
    }

    if (!open) return null

    return (
        <div
            class="tv-scrim-in fixed inset-0 z-50 flex items-center justify-center bg-[#020408]/88 p-8"
            role="dialog"
            aria-modal="true"
            aria-label="Manage on phone"
            onClick={(event) => {
                if (event.target === event.currentTarget) closeModal()
            }}
        >
            <div class="tv-modal-in w-full max-w-[920px] rounded-2xl bg-modal px-10 py-9 shadow-[0_32px_90px_rgba(0,0,0,0.82)]">
                <div class="flex flex-col sm:flex-row items-center gap-9">
                    <div class="relative flex h-[240px] w-[240px] shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-4 shadow-[0_16px_40px_rgba(0,0,0,0.35)]">
                        {live.session && live.phase !== "loading" ? (
                            <div
                                class={cn(
                                    "h-full w-full transition-opacity duration-200",
                                    qrFailed && "opacity-25",
                                )}
                            >
                                <QrMatrix url={live.session.url} />
                            </div>
                        ) : live.phase === "loading" ? (
                            <Loader2 size={56} class="animate-spin text-[#0b0e14]" />
                        ) : (
                            <AlertCircle size={64} class="text-[#0b0e14]" />
                        )}
                    </div>
                    <div class="flex min-w-0 flex-1 flex-col items-start text-left">
                        <h2 class="font-display text-[30px] font-semibold tracking-[-0.025em] text-text leading-tight">
                            Manage on phone
                        </h2>
                        <p class="mt-2 max-w-[460px] text-[15px] leading-relaxed text-text-2">
                            Scan with your phone to add, rename, or remove playlists.
                        </p>
                        {live.session ? (
                            <>
                                <div class="mt-5 flex flex-wrap items-baseline gap-4">
                                    <span
                                        data-testid="qr-code"
                                        class="font-mono text-[38px] font-semibold leading-none tracking-[0.16em] text-white"
                                    >
                                        {live.session.formattedCode}
                                    </span>
                                    <span class="text-[14px] tabular-nums text-text-3">
                                        {formatCountdown(live.remainingMs)}
                                    </span>
                                </div>
                                <p class="mt-2.5 text-[14px] text-text-3">
                                    Manual link:{" "}
                                    <span class="font-mono text-text-2">
                                        {manualSyncUrl(live.session.url)}
                                    </span>
                                </p>
                            </>
                        ) : (
                            <p class="mt-5 text-[15px] text-text-3">
                                {live.phase === "error"
                                    ? "Couldn't load a code"
                                    : "Preparing a code…"}
                            </p>
                        )}
                        <span
                            role="status"
                            data-testid="qr-status"
                            class={cn(
                                "mt-4 inline-flex max-w-full items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-medium",
                                live.phase === "error"
                                    ? "bg-danger/12 text-danger"
                                    : live.phase === "expired"
                                      ? "bg-warn/12 text-warn"
                                      : live.phase === "connected"
                                        ? "bg-ok/12 text-ok"
                                        : "bg-white/[0.08] text-text-2",
                            )}
                        >
                            {(live.phase === "loading" || live.syncingCount > 0) && (
                                <Loader2 size={14} class="shrink-0 animate-spin" />
                            )}
                            <span class="break-words">{statusText}</span>
                        </span>
                        {live.recentChanges.length > 0 && (
                            <ul
                                aria-label="Recent changes"
                                class="mt-4 flex flex-col items-start gap-1.5"
                            >
                                {live.recentChanges.map((change, index) => (
                                    <li
                                        key={`${change}-${index}`}
                                        class="flex max-w-full items-center gap-2 text-[14px] text-text-2"
                                    >
                                        <Check size={15} class="shrink-0 text-ok" />
                                        <span class="truncate">{change}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                        <p class="mt-4 text-[13px] text-text-3">Changes sync instantly.</p>
                    </div>
                </div>
                <div class="mt-7 flex flex-wrap items-center justify-end gap-3 border-t border-white/[0.06] pt-5">
                    <Button
                        variant="secondary"
                        size="lg"
                        focused={footerFocus === "newCode"}
                        onClick={live.retry}
                    >
                        <RefreshCw size={18} />
                        {newCodeLabel}
                    </Button>
                    <Button
                        variant="primary"
                        size="lg"
                        focused={footerFocus === "done"}
                        onClick={closeModal}
                    >
                        Done
                    </Button>
                </div>
            </div>
        </div>
    )
}
