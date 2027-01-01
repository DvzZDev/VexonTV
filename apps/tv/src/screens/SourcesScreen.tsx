import { parseProxyUrl } from "@vexontv/shared"
import { stagger } from "motion"
import { AlertCircle, Loader2, Plus, QrCode, RefreshCw, Shield } from "lucide-preact"
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks"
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
import { proxyUrl as globalProxyUrl } from "../core/library"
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
import { TV_DURATION, TV_EASE, motionAnimate, usePresence } from "../lib/motion"
import type { Source, SourceKind } from "../types/domain"

function ActiveSourceBadge({ active }: { active: boolean }) {
    const presence = usePresence(active, Math.round(TV_DURATION.base * 1000))
    const ref = useRef<HTMLSpanElement | null>(null)

    useLayoutEffect(() => {
        if (!presence.mounted || !ref.current) return
        const handle =
            presence.phase === "enter"
                ? motionAnimate(
                      ref.current,
                      { opacity: [0, 1] },
                      { duration: TV_DURATION.base, ease: TV_EASE },
                  )
                : motionAnimate(
                      ref.current,
                      { opacity: [1, 0] },
                      { duration: TV_DURATION.fast, ease: TV_EASE },
                  )
        return () => handle.stop()
    }, [presence.mounted, presence.phase])

    if (!presence.mounted) return null

    return (
        <span
            ref={ref}
            aria-hidden={presence.phase === "exit" || undefined}
            class="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-ok/35 bg-gradient-to-r from-ok/20 via-ok/10 to-transparent px-3 py-1 text-[13px] font-semibold leading-tight tracking-[-0.01em] text-ok"
        >
            <span class="h-2 w-2 rounded-full bg-ok" />
            Active
        </span>
    )
}

function CardActionsBar({
    confirming,
    isActive,
    loading,
    actionFocused,
    onCancelDelete,
    onConfirmDelete,
    onUse,
    onEdit,
    onRefresh,
    onRequestDelete,
}: {
    confirming: boolean
    isActive: boolean
    loading: boolean
    actionFocused: (index: number) => boolean
    onCancelDelete: () => void
    onConfirmDelete: () => void
    onUse: () => void
    onEdit: () => void
    onRefresh: () => void
    onRequestDelete: () => void
}) {
    const ref = useRef<HTMLDivElement | null>(null)

    useLayoutEffect(() => {
        if (!ref.current) return
        const handle = motionAnimate(
            ref.current,
            { opacity: [0, 1] },
            { duration: TV_DURATION.base, ease: TV_EASE },
        )
        return () => handle.stop()
    }, [confirming])

    return (
        <div class="mt-auto border-t border-line pt-4">
            <div ref={ref} class="flex h-[44px] items-center gap-2.5">
                {confirming ? (
                    <>
                        <Button
                            variant="ghost"
                            class="h-11 rounded-full border border-line-2 px-5 text-[16px] tracking-[-0.015em]"
                            focused={actionFocused(0)}
                            onClick={onCancelDelete}
                        >
                            Cancel
                        </Button>
                        <Button
                            variant="danger"
                            class="h-11 rounded-full px-5 text-[16px] tracking-[-0.015em]"
                            focused={actionFocused(1)}
                            onClick={onConfirmDelete}
                        >
                            Confirm Remove
                        </Button>
                    </>
                ) : (
                    <>
                        <Button
                            variant={isActive ? "ghost" : "secondary"}
                            class={cn(
                                "h-11 min-w-[104px] rounded-full px-5 text-[16px] tracking-[-0.015em]",
                                isActive
                                    ? "border border-line-2 text-text-2"
                                    : "bg-accent/18 text-text border border-accent/45",
                            )}
                            focused={actionFocused(0)}
                            onClick={onUse}
                        >
                            {isActive ? "Active" : "Use"}
                        </Button>
                        <Button
                            variant="ghost"
                            class="h-11 rounded-full border border-line-2 px-5 text-[16px] tracking-[-0.015em]"
                            focused={actionFocused(1)}
                            onClick={onEdit}
                        >
                            Edit
                        </Button>
                        <Button
                            variant="ghost"
                            class="h-11 rounded-full border border-line-2 px-5 text-[16px] tracking-[-0.015em]"
                            focused={actionFocused(2)}
                            disabled={loading}
                            onClick={onRefresh}
                        >
                            {loading && <RefreshCw size={16} class="animate-spin" />}
                            Refresh
                        </Button>
                        <Button
                            variant="danger"
                            class="ml-auto h-11 rounded-full px-5 text-[16px] tracking-[-0.015em]"
                            focused={actionFocused(3)}
                            onClick={onRequestDelete}
                        >
                            Remove
                        </Button>
                    </>
                )}
            </div>
        </div>
    )
}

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
    const gridRef = useRef<HTMLDivElement | null>(null)
    const emptyRef = useRef<HTMLDivElement | null>(null)
    const handlerRef = useRef<(dir: Direction) => boolean>(() => false)
    const isModalOpen = modalOpen.value
    const zone = focusZone.value
    const [phoneActive, setPhoneActive] = useState(false)
    const live = useLivePairSession({ enabled: !isModalOpen && (count === 0 || phoneActive) })
    const hasSources = count > 0

    useLayoutEffect(() => {
        if (!hasSources) {
            if (!emptyRef.current) return
            const handle = motionAnimate(
                emptyRef.current,
                { opacity: [0, 1], y: [8, 0] },
                { duration: TV_DURATION.page, ease: TV_EASE },
            )
            return () => handle.stop()
        }
        const grid = gridRef.current
        if (!grid) return
        const cards = Array.from(grid.querySelectorAll<HTMLElement>("[data-source-id]"))
        if (cards.length === 0) return
        const handle = motionAnimate(
            cards,
            { opacity: [0, 1], y: [10, 0] },
            {
                duration: TV_DURATION.modal,
                delay: stagger(0.04, { startDelay: 0.02 }),
                ease: TV_EASE,
            },
        )
        return () => handle.stop()
    }, [hasSources])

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
            <div class="min-h-full w-full flex items-center justify-center px-14 py-12">
                <div
                    ref={emptyRef}
                    class="w-full max-w-[1220px] grid grid-cols-1 lg:grid-cols-[1.18fr_0.82fr] gap-14 items-center"
                >
                    <div>
                        <h1 class="font-display text-[56px] font-semibold tracking-[-0.03em] leading-[1.06] text-text">
                            Set up from your phone
                        </h1>
                        <p class="mt-5 max-w-[560px] text-[21px] leading-[1.5] tracking-[-0.02em] text-text-2">
                            Scan the code with your phone camera to add your playlists — no remote
                            typing needed.
                        </p>
                        <div class="mt-10 flex flex-wrap items-center gap-4">
                            <Button
                                variant="primary"
                                size="lg"
                                class="h-14 rounded-full px-8 text-[18px] tracking-[-0.02em]"
                                focused={isEmptyFocused(0)}
                                onClick={() => handleEmptyClick(0)}
                            >
                                <Plus size={22} />
                                Add manually
                            </Button>
                            <Button
                                variant="secondary"
                                size="lg"
                                class="h-14 rounded-full border border-line-3 bg-transparent px-8 text-[18px] tracking-[-0.02em] text-text"
                                focused={isEmptyFocused(1)}
                                onClick={() => handleEmptyClick(1)}
                            >
                                <RefreshCw size={20} />
                                New code
                            </Button>
                        </div>
                        <p class="mt-9 text-[16px] tracking-[-0.02em] text-text-3">
                            M3U · Xtream · Stalker
                        </p>
                    </div>

                    <div class="tv-card flex flex-col items-center px-10 py-11 text-center">
                        <div class="relative flex h-[272px] w-[272px] items-center justify-center overflow-hidden rounded-xl bg-white p-4">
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
                                <AlertCircle size={60} class="text-[#0b0e14]" />
                            )}
                        </div>
                        {live.session && (
                            <span
                                data-testid="qr-code"
                                class="mt-6 font-mono text-[36px] font-semibold leading-none tracking-[0.16em] text-text tabular-nums"
                            >
                                {live.session.formattedCode}
                            </span>
                        )}
                        <span
                            role="status"
                            data-testid="qr-status"
                            class={cn(
                                "mt-5 inline-flex max-w-full items-center gap-2 rounded-full border px-4 py-2 text-[16px] font-medium tracking-[-0.015em]",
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
                                <Loader2 size={16} class="shrink-0 animate-spin" />
                            )}
                            <span class="break-words">{statusText}</span>
                        </span>
                        {qrFailed && (
                            <Button
                                variant="secondary"
                                class="mt-5 h-12 rounded-full border border-line-3 bg-transparent px-6 text-[17px]"
                                onClick={live.retry}
                            >
                                <RefreshCw size={17} />
                                Try again
                            </Button>
                        )}
                        <p class="mt-5 text-[16px] tracking-[-0.015em] text-text-3">
                            Changes sync instantly.
                        </p>
                    </div>
                </div>
            </div>
        )
    }

    return (
        <div class="h-full w-full overflow-y-auto px-14">
            <div class="mx-auto w-full max-w-[1540px] pb-16">
                <div class="pt-12 pb-9 flex flex-wrap items-end justify-between gap-6">
                    <div>
                        <h1 class="font-display text-[48px] font-semibold tracking-[-0.03em] leading-[1.08] text-text">
                            Sources
                        </h1>
                        <p class="mt-2.5 text-[19px] tracking-[-0.02em] text-text-2 tabular-nums">
                            {count} saved · {totalChannels.value.toLocaleString()} live channels
                        </p>
                    </div>
                    <div class="flex shrink-0 items-center gap-4">
                        <Button
                            variant="primary"
                            size="lg"
                            class="h-14 rounded-full px-8 text-[18px] tracking-[-0.02em]"
                            focused={isHeaderFocused(0)}
                            onClick={() => handleHeaderClick(0)}
                        >
                            {phoneActive ? (
                                <span aria-hidden="true" class="h-2.5 w-2.5 rounded-full bg-ok" />
                            ) : (
                                <QrCode size={21} />
                            )}
                            {phoneActive ? "Phone connected" : "Manage on phone"}
                        </Button>
                        <Button
                            variant="secondary"
                            size="lg"
                            class="h-14 rounded-full border border-line-3 bg-panel/80 px-8 text-[18px] tracking-[-0.02em] text-text backdrop-blur-md"
                            focused={isHeaderFocused(1)}
                            onClick={() => handleHeaderClick(1)}
                        >
                            <Plus size={21} />
                            Add playlist
                        </Button>
                    </div>
                </div>

                <div ref={gridRef} class="grid grid-cols-1 xl:grid-cols-2 gap-5">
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
                        const sourceProxy = parseProxyUrl(source.proxyUrl)
                        const fallbackGlobalProxy = parseProxyUrl(globalProxyUrl.value)
                        const activeProxy = sourceProxy ?? fallbackGlobalProxy
                        const proxyInsecure = Boolean(
                            activeProxy && /^http:\/\//i.test(activeProxy),
                        )
                        return (
                            <div
                                key={source.id}
                                ref={(el) => {
                                    rowRefs.current[source.id] = el
                                }}
                                data-source-id={source.id}
                                class={cn(
                                    "tv-card flex flex-col gap-4 px-6 py-5",
                                    rowFocused
                                        ? "tv-card-focused scale-100"
                                        : isActive && "border-accent/55",
                                )}
                            >
                                <div class="flex h-7 items-center justify-between gap-4">
                                    <div class="flex min-w-0 items-center gap-2 text-[15px] tracking-[-0.01em]">
                                        <span class="shrink-0 font-semibold text-accent">
                                            {KIND_LABEL[source.kind] ?? source.kind}
                                        </span>
                                        <span aria-hidden="true" class="text-text-3">
                                            ·
                                        </span>
                                        <span class="truncate text-text-2">
                                            {sourceEndpoint(source)}
                                        </span>
                                    </div>
                                    <div class="flex shrink-0 items-center gap-2">
                                        {activeProxy && (
                                            <span
                                                title={activeProxy}
                                                data-testid="source-proxy-flag"
                                                class={cn(
                                                    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-semibold leading-tight tracking-[-0.01em]",
                                                    proxyInsecure
                                                        ? "border-warn/35 bg-gradient-to-r from-warn/20 via-warn/10 to-transparent text-warn"
                                                        : "border-accent/30 bg-gradient-to-r from-accent/18 via-accent/8 to-transparent text-text-2",
                                                )}
                                            >
                                                <Shield size={13} aria-hidden="true" />
                                                <span>
                                                    {sourceProxy ? "Proxy" : "Global proxy"}
                                                </span>
                                            </span>
                                        )}
                                        <ActiveSourceBadge active={isActive} />
                                    </div>
                                </div>

                                <div class="flex h-[48px] items-center justify-between gap-6">
                                    <div class="min-w-0 truncate font-display text-[30px] lg:text-[32px] font-semibold tracking-[-0.025em] text-text leading-none">
                                        {source.name || hostOf(source.url ?? source.origin)}
                                    </div>
                                    <div class="shrink-0 text-right">
                                        {status.status === "loading" ? (
                                            <div class="flex w-[200px] flex-col gap-2">
                                                <div class="flex items-center justify-between gap-3 text-[14px] tracking-[-0.01em] text-text-2">
                                                    <span class="truncate">
                                                        {status.progress?.label ?? "Loading"}
                                                    </span>
                                                    {typeof status.progress?.count === "number" && (
                                                        <span class="shrink-0 tabular-nums text-text-3">
                                                            {status.progress.count.toLocaleString()}{" "}
                                                            ch
                                                        </span>
                                                    )}
                                                </div>
                                                <div class="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                                                    <div class="h-full w-1/2 animate-pulse rounded-full bg-accent" />
                                                </div>
                                            </div>
                                        ) : status.status === "ready" ? (
                                            <div class="flex items-baseline justify-end gap-2">
                                                <span class="font-display text-[30px] lg:text-[32px] font-normal tracking-[-0.03em] leading-none text-text tabular-nums">
                                                    {(status.count ?? 0).toLocaleString()}
                                                </span>
                                                <span class="text-[15px] tracking-[-0.01em] text-text-2">
                                                    channels
                                                </span>
                                            </div>
                                        ) : status.status === "error" ? (
                                            <div class="flex max-w-[300px] items-center gap-2 text-[15px] text-danger">
                                                <AlertCircle size={17} class="shrink-0" />
                                                <span class="truncate">
                                                    {status.error || "Failed to load"}
                                                </span>
                                            </div>
                                        ) : (
                                            <span class="text-[15px] tracking-[-0.01em] text-text-3">
                                                Not loaded yet
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <CardActionsBar
                                    confirming={confirming}
                                    isActive={isActive}
                                    loading={loading}
                                    actionFocused={actionFocused}
                                    onCancelDelete={() => cancelDelete(rowIndex)}
                                    onConfirmDelete={() => confirmDelete(source.id, rowIndex)}
                                    onUse={() => handleUse(source, rowIndex)}
                                    onEdit={() => handleEdit(source, rowIndex)}
                                    onRefresh={() => handleRefresh(source, rowIndex)}
                                    onRequestDelete={() => requestDelete(rowIndex)}
                                />
                            </div>
                        )
                    })}
                </div>
            </div>
        </div>
    )
}
