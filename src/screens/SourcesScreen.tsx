import { AlertCircle, Check, Layers, Plus, QrCode, RefreshCw, Trash2, Wifi } from "lucide-preact"
import { useEffect, useRef, useState } from "preact/hooks"
import type { AddTab } from "../components/AddSourceModal"
import { Badge } from "../components/ui/Badge"
import { Button } from "../components/ui/Button"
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
        if (pos.section === "header") {
            return { section: "header", index: clamp(pos.index, 0, 1) }
        }
        return { section: "empty", index: clamp(pos.index, 0, 1) }
    }
    if (pos.section === "header") {
        return { section: "header", index: clamp(pos.index, 0, 1) }
    }
    if (pos.section === "rows") {
        return {
            section: "rows",
            index: clamp(pos.index, 0, count - 1),
            subIndex: clamp(pos.subIndex ?? 0, 0, 2),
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

export function SourcesScreen({ onOpenAdd }: { onOpenAdd: (tab?: AddTab) => void }) {
    const count = sources.value.length
    const [pos, setPos] = useState<ContentFocusPos>(() =>
        normalizePos(getContentFocus("sources", count > 0 ? FALLBACK_ROWS : FALLBACK_EMPTY), count),
    )
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
    const rowRefs = useRef<Record<string, HTMLDivElement | null>>({})
    const handlerRef = useRef<(dir: Direction) => boolean>(() => false)
    const isModalOpen = modalOpen.value
    const zone = focusZone.value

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

    function handleHeaderClick(index: number): void {
        goHeader(index)
        if (index === 0) onOpenAdd("quick")
        else onOpenAdd("qr")
    }

    function handleEmptyClick(index: number): void {
        setFocus({ section: "empty", index: clamp(index, 0, 1) })
        if (index === 0) onOpenAdd("quick")
        else onOpenAdd("qr")
    }

    function handleUse(source: Source, rowIndex: number): void {
        selectSource(source.id)
        setConfirmDeleteId(null)
        setFocus({ section: "rows", index: rowIndex, subIndex: 0 })
    }

    function handleRefresh(source: Source, rowIndex: number): void {
        void refreshSource(source.id).catch(() => undefined)
        setConfirmDeleteId(null)
        setFocus({ section: "rows", index: rowIndex, subIndex: 1 })
    }

    function requestDelete(rowIndex: number): void {
        const source = sources.value[rowIndex]
        if (!source) return
        setConfirmDeleteId(source.id)
        setFocus({ section: "rows", index: rowIndex, subIndex: 0 })
    }

    function cancelDelete(rowIndex: number): void {
        setConfirmDeleteId(null)
        setFocus({ section: "rows", index: rowIndex, subIndex: 0 })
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
                if (currentPos.index === 0) onOpenAdd("quick")
                else onOpenAdd("qr")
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
            if (dir === "up") {
                goHeader(clamp(currentPos.index, 0, 1))
                return true
            }
            if (dir === "down") return true
            if (dir === "select") {
                if (currentPos.index === 0) onOpenAdd("quick")
                else onOpenAdd("qr")
                return true
            }
            return true
        }

        const source = sources.value[currentPos.index]
        if (!source) return false
        const confirming = confirmDeleteId === source.id
        const maxSub = confirming ? 1 : 2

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
                subIndex: clamp(currentPos.subIndex ?? 0, 0, keepConfirm ? 1 : 2),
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
            else if (sub === 1) handleRefresh(source, currentPos.index)
            else requestDelete(currentPos.index)
            return true
        }

        return true
    }

    const contentFocused = zone === "content"
    const subtitle =
        count > 0
            ? `${count} saved · ${totalChannels.value.toLocaleString()} live channels`
            : "Connect an M3U playlist, Xtream Codes portal, or Stalker MAC"
    const isHeaderFocused = (index: number): boolean =>
        contentFocused && pos.section === "header" && pos.index === index
    const isEmptyFocused = (index: number): boolean =>
        contentFocused && pos.section === "empty" && pos.index === index

    return (
        <div class="h-full w-full overflow-y-auto px-12 py-10">
            <div class="mx-auto w-full max-w-[1380px]">
                <div class="mb-8 flex items-end justify-between gap-6">
                    <div>
                        <h1 class="font-display text-4xl font-semibold tracking-[-0.02em] text-text">
                            Sources
                        </h1>
                        <p class="mt-2 text-[15px] text-text-2">{subtitle}</p>
                    </div>
                    <div class="flex shrink-0 items-center gap-3">
                        <Button
                            variant="primary"
                            size="lg"
                            focused={isHeaderFocused(0)}
                            onClick={() => handleHeaderClick(0)}
                        >
                            <Plus size={20} />
                            Add Source
                        </Button>
                        <Button
                            variant="secondary"
                            size="lg"
                            focused={isHeaderFocused(1)}
                            onClick={() => handleHeaderClick(1)}
                        >
                            <QrCode size={20} />
                            Phone (QR)
                            <Badge tone="neutral">Soon</Badge>
                        </Button>
                    </div>
                </div>

                {count === 0 ? (
                    <div class="flex justify-center">
                        <div class="w-full max-w-[780px] rounded-[var(--radius-xl)] border border-line bg-panel p-10 text-center shadow-panel">
                            <div class="mx-auto flex h-16 w-16 items-center justify-center rounded-[var(--radius-lg)] border border-line-2 bg-surface-2 text-accent">
                                <Layers size={30} />
                            </div>
                            <h2 class="font-display mt-6 text-2xl font-semibold tracking-[-0.01em] text-text">
                                No TV sources connected yet
                            </h2>
                            <p class="mx-auto mt-3 max-w-[520px] text-[15px] leading-relaxed text-text-2">
                                Connect an M3U playlist, Xtream Codes portal, or Stalker MAC to
                                start watching live TV.
                            </p>
                            <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
                                <Badge tone="m3u">M3U / M3U8</Badge>
                                <Badge tone="xtream">Xtream Codes</Badge>
                                <Badge tone="stalker">Stalker MAC</Badge>
                            </div>
                            <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
                                <Button
                                    variant="primary"
                                    size="lg"
                                    focused={isEmptyFocused(0)}
                                    onClick={() => handleEmptyClick(0)}
                                >
                                    <Plus size={20} />
                                    Add Your First Source
                                </Button>
                                <Button
                                    variant="secondary"
                                    size="lg"
                                    focused={isEmptyFocused(1)}
                                    onClick={() => handleEmptyClick(1)}
                                >
                                    <QrCode size={20} />
                                    Add via Phone (QR)
                                </Button>
                            </div>
                        </div>
                    </div>
                ) : (
                    <div class="flex flex-col gap-3.5 pb-16">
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
                                        "flex min-h-[96px] items-center gap-6 rounded-[var(--radius-lg)] border border-line bg-panel px-6 py-4 transition-[transform,opacity,background-color,border-color,color] duration-[170ms] ease-[var(--ease-tv)]",
                                        rowFocused && "tv-card-focused",
                                    )}
                                >
                                    <div class="flex min-w-0 flex-1 items-center gap-4">
                                        <Badge tone={source.kind} class="shrink-0">
                                            {KIND_LABEL[source.kind] ?? source.kind}
                                        </Badge>
                                        <div class="min-w-0">
                                            <div class="truncate text-lg font-semibold text-text">
                                                {source.name || hostOf(source.url ?? source.origin)}
                                            </div>
                                            <div class="mt-1 truncate font-mono text-[13px] text-text-3">
                                                {sourceEndpoint(source)}
                                            </div>
                                        </div>
                                    </div>

                                    <div class="flex w-[300px] shrink-0 flex-col justify-center gap-1.5">
                                        {status.status === "loading" ? (
                                            <>
                                                <div class="flex items-center justify-between gap-3 text-[13px] text-text-2">
                                                    <span class="truncate">
                                                        {status.progress?.label ?? "Loading"}
                                                    </span>
                                                    {typeof status.progress?.count === "number" && (
                                                        <span class="tabular-nums text-text-3">
                                                            {status.progress.count.toLocaleString()}{" "}
                                                            ch
                                                        </span>
                                                    )}
                                                </div>
                                                <div class="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                                                    <div class="h-full w-1/2 animate-pulse rounded-full bg-accent" />
                                                </div>
                                            </>
                                        ) : status.status === "ready" ? (
                                            <div class="flex items-center gap-2 text-[15px] text-text">
                                                <span class="h-2.5 w-2.5 shrink-0 rounded-full bg-ok" />
                                                <span class="tabular-nums">
                                                    {(status.count ?? 0).toLocaleString()} channels
                                                </span>
                                                {isActive && <Badge tone="ok">Active</Badge>}
                                            </div>
                                        ) : status.status === "error" ? (
                                            <div class="flex items-start gap-2 text-[13px] text-danger">
                                                <AlertCircle size={16} class="mt-0.5 shrink-0" />
                                                <span class="line-clamp-2 break-words">
                                                    {status.error || "Failed to load"}
                                                </span>
                                            </div>
                                        ) : (
                                            <div class="flex items-center gap-2 text-[14px] text-text-3">
                                                <span>Ready to load</span>
                                                {isActive && <Badge tone="ok">Active</Badge>}
                                            </div>
                                        )}
                                    </div>

                                    <div class="flex shrink-0 items-center gap-2">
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
                                                    onClick={() =>
                                                        confirmDelete(source.id, rowIndex)
                                                    }
                                                >
                                                    Confirm Remove
                                                </Button>
                                            </>
                                        ) : (
                                            <>
                                                <Button
                                                    variant="secondary"
                                                    focused={actionFocused(0)}
                                                    onClick={() => handleUse(source, rowIndex)}
                                                >
                                                    {isActive ? (
                                                        <Check size={16} />
                                                    ) : (
                                                        <Wifi size={16} />
                                                    )}
                                                    {isActive ? "Active" : "Use"}
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    focused={actionFocused(1)}
                                                    disabled={loading}
                                                    onClick={() => handleRefresh(source, rowIndex)}
                                                >
                                                    <RefreshCw
                                                        size={16}
                                                        class={loading ? "animate-spin" : ""}
                                                    />
                                                    Refresh
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    focused={actionFocused(2)}
                                                    onClick={() => requestDelete(rowIndex)}
                                                >
                                                    <Trash2 size={16} />
                                                    Remove
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                )}
            </div>
        </div>
    )
}
