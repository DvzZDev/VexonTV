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
import { TV_DURATION, TV_EASE, motionAnimate, useModalMotion } from "../lib/motion"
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
    const statusRef = useRef<HTMLSpanElement | null>(null)
    const modalMotion = useModalMotion(open)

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

    useEffect(() => {
        if (!modalMotion.mounted || !statusRef.current) return
        const handle = motionAnimate(
            statusRef.current,
            { opacity: [0.45, 1], y: [3, 0] },
            { duration: TV_DURATION.fast, ease: TV_EASE },
        )
        return () => handle.stop()
    }, [live.phase, modalMotion.mounted])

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

    if (!modalMotion.mounted) return null

    return (
        <div
            ref={modalMotion.scrimRef}
            aria-hidden={modalMotion.exiting || undefined}
            class={cn(
                "fixed inset-0 z-50 flex items-center justify-center bg-bg/82 backdrop-blur-sm p-8",
                modalMotion.exiting && "pointer-events-none",
            )}
            role="dialog"
            aria-modal="true"
            aria-label="Manage on phone"
            onClick={(event) => {
                if (event.target === event.currentTarget) closeModal()
            }}
        >
            <div
                ref={modalMotion.dialogRef}
                class="w-full max-w-[960px] overflow-hidden rounded-[18px] border border-line-2 bg-modal/96 shadow-[0_24px_64px_rgba(0,0,0,0.68)]"
            >
                <div class="flex flex-col sm:flex-row items-center gap-10 px-10 py-10">
                    <div class="flex flex-col items-center shrink-0">
                        <div class="relative flex h-[256px] w-[256px] items-center justify-center overflow-hidden rounded-xl bg-white p-4">
                            {live.session && live.phase !== "loading" ? (
                                <div
                                    class={cn(
                                        "h-full w-full transition-opacity duration-[240ms] ease-[var(--ease-tv)]",
                                        qrFailed && "opacity-25",
                                    )}
                                >
                                    <QrMatrix url={live.session.url} />
                                </div>
                            ) : live.phase === "loading" ? (
                                <Loader2 size={56} class="animate-spin text-[#0b0e14]" />
                            ) : (
                                <AlertCircle size={62} class="text-[#0b0e14]" />
                            )}
                        </div>
                        <span
                            ref={statusRef}
                            role="status"
                            data-testid="qr-status"
                            class={cn(
                                "mt-5 inline-flex max-w-full items-center gap-2 rounded-full border px-4 py-1.5 text-[15px] font-medium tracking-[-0.015em]",
                                live.phase === "error"
                                    ? "border-danger/40 bg-danger/12 text-danger"
                                    : live.phase === "expired"
                                      ? "border-warn/40 bg-warn/12 text-warn"
                                      : live.phase === "connected"
                                        ? "border-ok/40 bg-ok/12 text-ok"
                                        : "border-line-2 bg-surface text-text-2",
                            )}
                        >
                            {(live.phase === "loading" || live.syncingCount > 0) && (
                                <Loader2 size={15} class="shrink-0 animate-spin" />
                            )}
                            <span class="break-words">{statusText}</span>
                        </span>
                    </div>

                    <div class="flex min-w-0 flex-1 flex-col items-start text-left">
                        <h2 class="font-display text-[34px] font-semibold tracking-[-0.03em] text-text leading-[1.12]">
                            Manage on phone
                        </h2>
                        <p class="mt-2.5 max-w-[480px] text-[18px] leading-[1.45] tracking-[-0.015em] text-text-2">
                            Scan with your phone to add, rename, or remove playlists.
                        </p>

                        {live.session ? (
                            <div class="mt-6 flex min-h-[126px] w-full flex-col justify-center rounded-xl border border-line bg-surface px-6 py-5">
                                <div class="flex flex-wrap items-baseline justify-between gap-4">
                                    <span
                                        data-testid="qr-code"
                                        class="font-mono text-[42px] font-semibold leading-none tracking-[0.16em] text-text tabular-nums"
                                    >
                                        {live.session.formattedCode}
                                    </span>
                                    <span class="text-[16px] tabular-nums text-text-3">
                                        {formatCountdown(live.remainingMs)}
                                    </span>
                                </div>
                                <div class="mt-3.5 border-t border-line pt-3 text-[15px] tracking-[-0.015em] text-text-3">
                                    Manual link:{" "}
                                    <span class="font-mono text-text-2">
                                        {manualSyncUrl(live.session.url)}
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <div class="mt-6 flex min-h-[126px] w-full items-center rounded-xl border border-line bg-surface px-6 py-5 text-[17px] text-text-3">
                                {live.phase === "error"
                                    ? "Couldn't load a code"
                                    : "Preparing a code…"}
                            </div>
                        )}

                        {live.recentChanges.length > 0 && (
                            <ul
                                aria-label="Recent changes"
                                class="mt-5 flex w-full flex-col items-start gap-2 rounded-xl border border-line bg-surface px-5 py-3.5"
                            >
                                {live.recentChanges.map((change, index) => (
                                    <li
                                        key={`${change}-${index}`}
                                        class="flex max-w-full items-center gap-2.5 text-[16px] text-text-2"
                                    >
                                        <Check size={16} class="shrink-0 text-ok" />
                                        <span class="truncate">{change}</span>
                                    </li>
                                ))}
                            </ul>
                        )}

                        <p class="mt-5 text-[15px] tracking-[-0.015em] text-text-3">
                            Changes sync instantly.
                        </p>
                    </div>
                </div>

                <div class="flex flex-wrap items-center justify-end gap-3.5 border-t border-line px-10 py-6">
                    <Button
                        variant="secondary"
                        size="lg"
                        class="h-13 rounded-full border border-line-3 bg-transparent px-7 text-[17px] tracking-[-0.015em] text-text hover:bg-surface-2"
                        focused={footerFocus === "newCode"}
                        onClick={live.retry}
                    >
                        <RefreshCw size={18} />
                        {newCodeLabel}
                    </Button>
                    <Button
                        variant="primary"
                        size="lg"
                        class="h-13 rounded-full px-8 text-[17px] tracking-[-0.015em]"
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
