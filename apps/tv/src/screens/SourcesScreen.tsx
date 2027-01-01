import { AlertCircle, Loader2, Plus, QrCode, RefreshCw } from "lucide-preact"
import { useEffect, useRef, useState } from "preact/hooks"
import { QrMatrix } from "../components/QrMatrix"
import { Button } from "../components/ui/Button"
import { useLivePairSession } from "../components/useLivePairSession"
import { hostOf } from "../core/api"
import {
    focusZone,
    getContentFocus,
    modalOpen,
    registerZoneHandler,
    scrollFocusedIntoView,
    setContentFocus,
    type ContentFocusPos,
    type Direction,
} from "../core/focus"
import {
    activeSourceId,
    refreshSource,
    removeSource,
    selectSource,
    sourceStatus,
    sources,
    totalChannels,
} from "../core/sources"
import { cn } from "../lib/cn"
import type { Source, SourceKind } from "../types/domain"

const KIND_LABEL: Record<SourceKind, string> = {
    m3u: "M3U",
    xtream: "Xtream",
    stalker: "Stalker",
}

const FALLBACK_EMPTY: ContentFocusPos = { section: "empty", index: 0 }
const FALLBACK_ROWS: ContentFocusPos = { section: "rows", index: 0, subIndex: 0 }

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value))
}

function normalizePos(pos: ContentFocusPos, count: number): ContentFocusPos {
    if (count === 0) {
        if (pos.section === "empty") {
            return { section: "empty", index: clamp(pos.index, 0, 1) }
        }
        return { section: "empty", index: 0 }
    }
    if (pos.section === "header") {
        return { section: "header", index: clamp(pos.index, 0, 1) }
    }
    if (pos.section === "rows") {
        return {
            section: "rows",
            index: clamp(pos.index, 0, count - 1),
            subIndex: clamp(pos.subIndex ?? 0, 0, 3),
        }
    }
    return { section: "rows", index: 0, subIndex: 0 }
}

function samePos(a: ContentFocusPos, b: ContentFocusPos): boolean {
    return a.section === b.section && a.index === b.index && (a.subIndex ?? 0) === (b.subIndex ?? 0)
}

function sourceEndpoint(source: Source): string {
    if (source.kind === "stalker") return `MAC · ${source.mac ?? ""}`
    if (source.kind === "m3u" && source.source === "text") return "Pasted M3U text"
    return hostOf(source.url ?? source.origin)
}

export function SourcesScreen({
    onOpenAdd,
    onOpenPhoneSync,
    onEditSource,
}: {
    onOpenAdd: () => void
    onOpenPhoneSync: () => void
    onEditSource?: (source: Source) => void
}) {
    const count = sources.value.length
    const [pos, setPos] = useState<ContentFocusPos>(() =>
        normalizePos(getContentFocus("sources", count > 0 ? FALLBACK_ROWS : FALLBACK_EMPTY), count),
    )
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
    const rowRefs = useRef<Record<string, HTMLDivElement | null>>({})
    const handlerRef = useRef<(dir: Direction) => boolean>(() => false)
    const isModalOpen = modalOpen.value
    const zone = focusZone.value
    const [phoneActive, setPhoneActive] = useState(false)
    const live = useLivePairSession({ enabled: !isModalOpen && (count === 0 || phoneActive) })

    useEffect(() => {
        if (isModalOpen || !live.session) {
            setPhoneActive(false)
            return
        }
        if (live.phase === "connected") setPhoneActive(true)
        else if (live.phase === "expired" || live.phase === "error") {
            setPhoneActive(false)
        }
    }, [live.phase, live.session, isModalOpen])

    useEffect(() => {
        const next = normalizePos(pos, count)
        if (!samePos(next, pos)) {
            setPos(next)
            setContentFocus("sources", next)
        }
        if (confirmDeleteId && !sources.value.some((s) => s.id === confirmDeleteId)) {
            setConfirmDeleteId(null)
        }
    }, [count, pos, confirmDeleteId])

    useEffect(() => {
        if (pos.section !== "rows") return
        const current = sources.value[pos.index]
        if (!current) return
        scrollFocusedIntoView(rowRefs.current[current.id] ?? null)
    }, [pos.section, pos.index, count])

    useEffect(() => {
        if (isModalOpen) return
        return registerZoneHandler("content", (dir) => handlerRef.current(dir) ?? false)
    }, [isModalOpen])

    function setFocus(next: ContentFocusPos): void {
        setPos(next)
        setContentFocus("sources", next)
    }

    function goHeader(index: number): void {
        setFocus({ section: "header", index: clamp(index, 0, 1) })
    }

    function openHeaderAction(index: number): void {
        if (index === 0) onOpenPhoneSync()
        else onOpenAdd()
    }

    function openEmptyAction(index: number): void {
        if (index === 0) onOpenAdd()
        else live.retry()
    }

    function handleHeaderClick(index: number): void {
        goHeader(index)
        openHeaderAction(index)
    }

    function handleEmptyClick(index: number): void {
        setFocus({ section: "empty", index: clamp(index, 0, 1) })
        openEmptyAction(index)
    }

    function handleUse(source: Source, rowIndex: number): void {
        selectSource(source.id)
        setConfirmDeleteId(null)
        setFocus({ section: "rows", index: rowIndex, subIndex: 0 })
    }

    function handleEdit(source: Source, rowIndex: number): void {
        onEditSource?.(source)
        setConfirmDeleteId(null)
        setFocus({ section: "rows", index: rowIndex, subIndex: 1 })
    }

    function handleRefresh(source: Source, rowIndex: number): void {
        void refreshSource(source.id).catch(() => undefined)
        setConfirmDeleteId(null)
        setFocus({ section: "rows", index: rowIndex, subIndex: 2 })
    }

    function requestDelete(rowIndex: number): void {
        const source = sources.value[rowIndex]
        if (!source) return
        setConfirmDeleteId(source.id)
        setFocus({ section: "rows", index: rowIndex, subIndex: 0 })
    }

    function cancelDelete(rowIndex: number): void {
        setConfirmDeleteId(null)
        setFocus({ section: "rows", index: rowIndex, subIndex: 3 })
    }

    function confirmDelete(id: string, rowIndex: number): void {
        removeSource(id)
        setConfirmDeleteId(null)
        const remaining = sources.value.length
        if (remaining === 0) {
            setFocus({ section: "empty", index: 0 })
        } else {
            setFocus({
                section: "rows",
                index: clamp(rowIndex, 0, remaining - 1),
                subIndex: 0,
            })
        }
    }

    handlerRef.current = (dir: Direction): boolean => {
        const currentCount = sources.value.length
        const currentPos = normalizePos(pos, currentCount)

        if (dir === "back") {
            if (confirmDeleteId) {
                const rowIndex = sources.value.findIndex((s) => s.id === confirmDeleteId)
                setConfirmDeleteId(null)
                if (rowIndex >= 0) {
                    setFocus({ section: "rows", index: rowIndex, subIndex: 0 })
                }
                return true
            }
            return false
        }

        if (currentPos.section === "header") {
            if (dir === "left") {
                if (currentPos.index === 0) return false
                goHeader(currentPos.index - 1)
                return true
            }
            if (dir === "right") {
                goHeader(Math.min(1, currentPos.index + 1))
                return true
            }
            if (dir === "up") return true
            if (dir === "down") {
                if (currentCount > 0) {
                    setConfirmDeleteId(null)
                    setFocus({ section: "rows", index: 0, subIndex: 0 })
                } else {
                    setFocus({ section: "empty", index: clamp(currentPos.index, 0, 1) })
                }
                return true
            }
            if (dir === "select") {
                openHeaderAction(currentPos.index)
                return true
            }
            return true
        }

        if (currentPos.section === "empty") {
            if (dir === "left") {
                if (currentPos.index === 0) return false
                setFocus({ section: "empty", index: 0 })
                return true
            }
            if (dir === "right") {
                setFocus({ section: "empty", index: Math.min(1, currentPos.index + 1) })
                return true
            }
            if (dir === "up") return true
            if (dir === "down") return true
            if (dir === "select") {
                openEmptyAction(currentPos.index)
                return true
            }
            return true
        }

        const source = sources.value[currentPos.index]
        if (!source) return false
        const confirming = confirmDeleteId === source.id
        const maxSub = confirming ? 1 : 3

        if (dir === "up" || dir === "down") {
            if (dir === "up" && currentPos.index === 0) {
                setConfirmDeleteId(null)
                goHeader(0)
                return true
            }
            if (dir === "down" && currentPos.index >= currentCount - 1) return true
            const nextIndex = dir === "up" ? currentPos.index - 1 : currentPos.index + 1
            const nextSource = sources.value[nextIndex]
            if (!nextSource) return true
            const keepConfirm = confirmDeleteId === nextSource.id
            if (confirmDeleteId && !keepConfirm) setConfirmDeleteId(null)
            setFocus({
                section: "rows",
                index: nextIndex,
                subIndex: clamp(currentPos.subIndex ?? 0, 0, keepConfirm ? 1 : 3),
            })
            return true
        }

        if (dir === "left") {
            if ((currentPos.subIndex ?? 0) === 0) return false
            setFocus({
                section: "rows",
                index: currentPos.index,
                subIndex: (currentPos.subIndex ?? 0) - 1,
            })
            return true
        }

        if (dir === "right") {
            setFocus({
                section: "rows",
                index: currentPos.index,
                subIndex: Math.min(maxSub, (currentPos.subIndex ?? 0) + 1),
            })
            return true
        }

        if (dir === "select") {
            const sub = currentPos.subIndex ?? 0
            if (confirming) {
                if (sub === 0) {
                    setConfirmDeleteId(null)
                    setFocus({ section: "rows", index: currentPos.index, subIndex: 0 })
                } else {
                    confirmDelete(source.id, currentPos.index)
                }
                return true
            }
            if (sub === 0) handleUse(source, currentPos.index)
            else if (sub === 1) handleEdit(source, currentPos.index)
            else if (sub === 2) handleRefresh(source, currentPos.index)
            else requestDelete(currentPos.index)
            return true
        }

        return true
    }

    const contentFocused = zone === "content"
    const isHeaderFocused = (index: number): boolean =>
        contentFocused && pos.section === "header" && pos.index === index
    const isEmptyFocused = (index: number): boolean =>
        contentFocused && pos.section === "empty" && pos.index === index

    if (count === 0) {
        const qrFailed = live.phase === "expired" || live.phase === "error"
        const statusText =
            live.phase === "loading"
                ? "Creating code…"
                : live.phase === "waiting"
                  ? "Waiting for your phone…"
                  : live.phase === "connected"
                    ? "Phone connected"
                    : live.phase === "expired"
                      ? "Code expired"
                      : "Couldn't load code"
        return (
            <div class="min-h-full w-full flex items-center justify-center px-12 py-12">
                <div class="w-full max-w-[1060px] grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-12 items-center">
                    <div>
                        <p class="text-[13px] font-medium tracking-[0.14em] uppercase text-text-3">
                            Sources
                        </p>
                        <h1 class="font-display mt-5 text-[56px] font-semibold tracking-[-0.03em] leading-[1.04] text-text">
                            Set up from your phone
                        </h1>
                        <p class="mt-5 max-w-[520px] text-[19px] leading-relaxed text-text-2">
                            Scan the code with your phone camera to add your playlists — no remote
                            typing needed.
                        </p>
                        <div class="mt-9 flex flex-wrap items-center gap-4">
                            <Button
                                variant="primary"
                                size="lg"
                                class="h-14 px-7 text-[18px]"
                                focused={isEmptyFocused(0)}
                                onClick={() => handleEmptyClick(0)}
                            >
                                <Plus size={22} />
                                Add manually
                            </Button>
                            <Button
                                variant="secondary"
                                size="lg"
                                class="h-14 px-7 text-[18px]"
                                focused={isEmptyFocused(1)}
                                onClick={() => handleEmptyClick(1)}
                            >
                                <RefreshCw size={22} />
                                New code
                            </Button>
                        </div>
                        <p class="mt-8 text-[14px] text-text-3">M3U · Xtream · Stalker</p>
                    </div>
                    <div class="rounded-2xl bg-modal/95 p-9 shadow-[0_24px_64px_rgba(0,0,0,0.55)] flex flex-col items-center text-center">
                        <div class="relative w-[240px] h-[240px] rounded-xl bg-white p-4 flex items-center justify-center overflow-hidden shadow-[0_16px_40px_rgba(0,0,0,0.35)]">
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
                                <AlertCircle size={60} class="text-[#0b0e14]" />
                            )}
                        </div>
                        {live.session && (
                            <span
                                data-testid="qr-code"
                                class="mt-5 font-mono text-[26px] font-semibold leading-none tracking-[0.16em] text-white"
                            >
                                {live.session.formattedCode}
                            </span>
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
                        {qrFailed && (
                            <Button variant="secondary" class="mt-4" onClick={live.retry}>
                                <RefreshCw size={15} />
                                Try again
                            </Button>
                        )}
                        <p class="mt-4 text-[14px] text-text-3">Changes sync instantly.</p>
                    </div>
                </div>
            </div>
        )
    }

    return (
        <div class="h-full w-full overflow-y-auto px-12">
            <div class="mx-auto w-full max-w-[1600px]">
                <div class="pt-12 pb-8 flex items-end justify-between gap-6">
                    <div>
                        <h1 class="font-display text-4xl font-semibold tracking-[-0.02em] text-text">
                            Sources
                        </h1>
                        <p class="mt-2 text-[15px] text-text-2">
                            {count} saved · {totalChannels.value.toLocaleString()} live channels
                        </p>
                    </div>
                    <div class="flex shrink-0 items-center gap-3">
                        <Button
                            variant="primary"
                            size="lg"
                            class="h-14 px-7 text-[18px]"
                            focused={isHeaderFocused(0)}
                            onClick={() => handleHeaderClick(0)}
                        >
                            {phoneActive ? (
                                <span
                                    aria-hidden="true"
                                    class="h-2.5 w-2.5 rounded-full bg-emerald-500"
                                />
                            ) : (
                                <QrCode size={21} />
                            )}
                            {phoneActive ? "Phone connected" : "Manage on phone"}
                        </Button>
                        <Button
                            variant="secondary"
                            size="lg"
                            class="h-14 px-7 text-[18px]"
                            focused={isHeaderFocused(1)}
                            onClick={() => handleHeaderClick(1)}
                        >
                            <Plus size={21} />
                            Add playlist
                        </Button>
                    </div>
                </div>

                <div class="grid grid-cols-1 xl:grid-cols-2 gap-6 pb-16">
                    {sources.value.map((source, rowIndex) => {
                        const status = sourceStatus.value[source.id] ?? {
                            status: "idle" as const,
                        }
                        const isActive = source.id === activeSourceId.value
                        const rowFocused =
                            contentFocused && pos.section === "rows" && pos.index === rowIndex
                        const confirming = confirmDeleteId === source.id
                        const sub = pos.subIndex ?? 0
                        const actionFocused = (index: number): boolean =>
                            rowFocused && sub === index
                        const loading = status.status === "loading"
                        return (
                            <div
                                key={source.id}
                                ref={(el) => {
                                    rowRefs.current[source.id] = el
                                }}
                                data-source-id={source.id}
                                class={cn(
                                    "flex flex-col gap-6 rounded-2xl p-7 shadow-[0_16px_40px_rgba(0,0,0,0.38)] transition-[transform,background-color] duration-[180ms] ease-[var(--ease-tv)]",
                                    rowFocused
                                        ? "bg-[#070a10]/82 scale-[1.01]"
                                        : "bg-[#070a10]/58 hover:bg-[#070a10]/72",
                                )}
                            >
                                <div class="flex items-start justify-between gap-4">
                                    <div class="min-w-0 flex-1">
                                        <div class="truncate font-display text-[24px] font-semibold tracking-[-0.02em] text-white leading-tight">
                                            {source.name || hostOf(source.url ?? source.origin)}
                                        </div>
                                        <div class="mt-2 truncate text-[15px] text-white/60">
                                            <span class="font-medium uppercase tracking-[0.08em] text-[13px] text-white/80">
                                                {KIND_LABEL[source.kind] ?? source.kind}
                                            </span>
                                            <span class="mx-2 text-white/25">·</span>
                                            <span>{sourceEndpoint(source)}</span>
                                        </div>
                                    </div>
                                    {isActive && (
                                        <span class="inline-flex shrink-0 items-center gap-2 pt-1.5 text-[13px] font-medium text-white/85">
                                            <span class="h-2 w-2 rounded-full bg-ok" />
                                            Active
                                        </span>
                                    )}
                                </div>

                                <div class="min-h-[24px] flex flex-col justify-center">
                                    {status.status === "loading" ? (
                                        <div class="flex flex-col gap-2">
                                            <div class="flex items-center justify-between gap-3 text-[14px] text-white/75">
                                                <span class="truncate">
                                                    {status.progress?.label ?? "Loading"}
                                                </span>
                                                {typeof status.progress?.count === "number" && (
                                                    <span class="tabular-nums text-white/55">
                                                        {status.progress.count.toLocaleString()} ch
                                                    </span>
                                                )}
                                            </div>
                                            <div class="h-1 w-full overflow-hidden rounded-full bg-white/10">
                                                <div class="h-full w-1/2 animate-pulse rounded-full bg-white" />
                                            </div>
                                        </div>
                                    ) : status.status === "ready" ? (
                                        <span class="text-[15px] text-white/70 tabular-nums">
                                            {(status.count ?? 0).toLocaleString()} channels
                                        </span>
                                    ) : status.status === "error" ? (
                                        <div class="flex items-start gap-2 text-[14px] text-danger">
                                            <AlertCircle size={16} class="mt-0.5 shrink-0" />
                                            <span class="line-clamp-2 break-words">
                                                {status.error || "Failed to load"}
                                            </span>
                                        </div>
                                    ) : (
                                        <span class="text-[15px] text-white/45">
                                            Not loaded yet
                                        </span>
                                    )}
                                </div>

                                <div class="mt-auto flex items-center gap-2.5 border-t border-white/[0.08] pt-5">
                                    {confirming ? (
                                        <>
                                            <Button
                                                variant="ghost"
                                                focused={actionFocused(0)}
                                                onClick={() => cancelDelete(rowIndex)}
                                            >
                                                Cancel
                                            </Button>
                                            <Button
                                                variant="danger"
                                                focused={actionFocused(1)}
                                                onClick={() => confirmDelete(source.id, rowIndex)}
                                            >
                                                Confirm Remove
                                            </Button>
                                        </>
                                    ) : (
                                        <>
                                            <Button
                                                variant={isActive ? "ghost" : "secondary"}
                                                focused={actionFocused(0)}
                                                onClick={() => handleUse(source, rowIndex)}
                                            >
                                                {isActive ? "Active" : "Use"}
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                focused={actionFocused(1)}
                                                onClick={() => handleEdit(source, rowIndex)}
                                            >
                                                Edit
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                focused={actionFocused(2)}
                                                disabled={loading}
                                                onClick={() => handleRefresh(source, rowIndex)}
                                            >
                                                {loading && (
                                                    <RefreshCw size={15} class="animate-spin" />
                                                )}
                                                Refresh
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                class="ml-auto"
                                                focused={actionFocused(3)}
                                                onClick={() => requestDelete(rowIndex)}
                                            >
                                                Remove
                                            </Button>
                                        </>
                                    )}
                                </div>
                            </div>
                        )
                    })}
                </div>
            </div>
        </div>
    )
}
