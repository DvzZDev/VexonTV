import { useEffect, useRef } from "preact/hooks"
import {
    closeModalFocus,
    modalOpen,
    openModalFocus,
    registerZoneHandler,
    type Direction,
} from "../core/focus"
import { APP_VERSION, type UpdateInfo } from "../core/updates"
import { QrMatrix } from "./QrMatrix"
import { Button } from "./ui/Button"

function manualReleaseUrl(url: string): string {
    try {
        const parsed = new URL(url)
        return `${parsed.host}${parsed.pathname}`.replace(/\/$/, "")
    } catch {
        return url
    }
}

export type UpdateModalProps = {
    open: boolean
    update: UpdateInfo | null
    onClose: () => void
}

export function UpdateModal({ open, update, onClose }: UpdateModalProps) {
    const handlerRef = useRef<(dir: Direction) => boolean>(() => false)

    const isVisible = open && update !== null

    useEffect(() => {
        if (!isVisible) return
        openModalFocus()
        return () => {
            if (modalOpen.value) closeModalFocus()
        }
    }, [isVisible])

    useEffect(() => {
        if (!isVisible) return
        return registerZoneHandler("modal", (dir) => handlerRef.current(dir))
    }, [isVisible])

    function closeModal(): void {
        closeModalFocus()
        onClose()
    }

    handlerRef.current = (dir: Direction): boolean => {
        if (dir === "back" || dir === "select") closeModal()
        return true
    }

    if (!isVisible) return null

    const notes = update.notes.trim()

    return (
        <div
            class="tv-scrim-in fixed inset-0 z-50 flex items-center justify-center bg-[#020408]/88 p-8"
            role="dialog"
            aria-modal="true"
            aria-label="Update available"
            onClick={(event) => {
                if (event.target === event.currentTarget) closeModal()
            }}
        >
            <div class="tv-modal-in w-full max-w-[880px] rounded-2xl bg-modal px-9 py-8 shadow-[0_32px_90px_rgba(0,0,0,0.82)]">
                <div class="flex flex-col sm:flex-row items-center gap-8">
                    <div class="relative flex h-[220px] w-[220px] shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-3.5 shadow-[0_16px_40px_rgba(0,0,0,0.35)]">
                        <QrMatrix url={update.url} />
                    </div>
                    <div class="flex min-w-0 flex-1 flex-col items-start text-left">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="inline-flex items-center rounded-full bg-warn/15 px-3 py-1 text-[12px] font-semibold text-warn">
                                Update available
                            </span>
                            {update.prerelease && (
                                <span class="inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-[12px] font-semibold text-text-2">
                                    Prerelease
                                </span>
                            )}
                        </div>
                        <h2 class="mt-3 font-display text-[30px] font-semibold tracking-[-0.025em] text-text leading-tight">
                            Update to v{update.version}
                        </h2>
                        <p class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] tabular-nums text-text-2">
                            <span>Installed: v{APP_VERSION}</span>
                            <span aria-hidden="true">→</span>
                            <span>Latest: v{update.version}</span>
                        </p>
                        {notes.length > 0 && (
                            <p
                                data-testid="update-notes"
                                class="mt-3 max-h-[110px] w-full overflow-hidden whitespace-pre-line text-[14px] leading-relaxed text-text-2"
                            >
                                {notes}
                            </p>
                        )}
                        <p class="mt-4 text-[14px] leading-relaxed text-text-2">
                            Tizen apps can't auto-install updates inside the TV. Scan the QR code on
                            your phone to download the new VexonTV.wgt (or update via Apps2Samsung /
                            PC). Your playlists and settings will be preserved.
                        </p>
                        <p class="mt-2.5 text-[13px] text-text-3">
                            Manual link:{" "}
                            <span class="font-mono text-text-2">
                                {manualReleaseUrl(update.url)}
                            </span>
                        </p>
                    </div>
                </div>
                <div class="mt-7 flex items-center justify-end gap-3 border-t border-white/[0.06] pt-5">
                    <Button variant="primary" size="lg" focused onClick={closeModal}>
                        Close
                    </Button>
                </div>
            </div>
        </div>
    )
}
