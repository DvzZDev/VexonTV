import {
    AlertCircle,
    Clock,
    Heart,
    Layers,
    Play,
    RotateCcw,
    Search,
    Star,
    Tv,
    X,
} from "lucide-preact"
import { useEffect, useMemo, useRef, useState } from "preact/hooks"
import { ChannelLogo } from "../components/ChannelLogo"
import { Button } from "../components/ui/Button"
import {
    buildCategories,
    CAT_ALL,
    CAT_FAVORITES,
    CAT_RECENTS,
    getCategoryItems,
    type SearchScope,
} from "../core/catalog"
import {
    focusContent,
    focusZone,
    modalOpen,
    registerZoneHandler,
    scrollFocusedIntoView,
    type Direction,
} from "../core/focus"
import { channelKey, favorites, isFavorite, recents, toggleFavorite } from "../core/library"
import {
    formatProgramClock,
    isSameChannel,
    playChannel,
    previewItem,
    previewPrograms,
    programProgress,
    setPreview,
} from "../core/playback"
import {
    activeSource,
    activeSourceId,
    channelsBySource,
    refreshSource,
    selectSource,
    sources,
    sourceStatus,
} from "../core/sources"
import { cn } from "../lib/cn"

type LiveSection = "sources" | "search" | "cats" | "channels" | "preview" | "empty" | "error"

const PAGE_STEP = 80

export function LiveTvScreen() {
    const sourceList = sources.value
    const currentSourceId = activeSourceId.value
    const currentSource = activeSource.value
    const status = currentSourceId
        ? (sourceStatus.value[currentSourceId] ?? { status: "idle" as const })
        : { status: "idle" as const }
    const hasLoadedChannels = currentSourceId
        ? (channelsBySource.value[currentSourceId]?.length ?? 0) > 0
        : false

    const [query, setQuery] = useState("")
    const [searchScope, setSearchScope] = useState<SearchScope>("active")
    const [selectedCat, setSelectedCat] = useState<string>(CAT_ALL)
    const [section, setSection] = useState<LiveSection>(() =>
        sourceList.length === 0 ? "empty" : "cats",
    )
    const [sourceIdx, setSourceIdx] = useState(0)
    const [searchSubIdx, setSearchSubIdx] = useState(0) // 0: input, 1: scope toggle
    const [catIdx, setCatIdx] = useState(2) // Default "All channels"
    const [chanIdx, setChanIdx] = useState(0)
    const [chanLimit, setChanLimit] = useState(PAGE_STEP)
    const [previewBtnIdx, setPreviewBtnIdx] = useState(0)
    const [errorBtnIdx, setErrorBtnIdx] = useState(0)

    const searchRef = useRef<HTMLInputElement>(null)
    const catRefs = useRef<Record<string, HTMLButtonElement | null>>({})
    const chanRefs = useRef<Record<string, HTMLButtonElement | null>>({})
    const sourceRefs = useRef<Record<string, HTMLButtonElement | null>>({})
    const handlerRef = useRef<(dir: Direction) => boolean>(() => false)

    const isModalOpen = modalOpen.value
    const inContent = focusZone.value === "content"

    const allChannelsMap = channelsBySource.value
    const statusMap = sourceStatus.value
    const favEntries = favorites.value
    const recEntries = recents.value
    const hasMultipleSources = sourceList.length > 1
    const effectiveScope: SearchScope = hasMultipleSources ? searchScope : "active"
    const hasQuery = query.trim().length > 0
    const unloadedSourceIds = useMemo(
        () =>
            sourceList
                .filter((src) => (statusMap[src.id]?.status ?? "idle") === "idle")
                .map((src) => src.id),
        [sourceList, statusMap],
    )

    const categories = useMemo(
        () => buildCategories(currentSourceId, query, effectiveScope),
        [
            currentSourceId,
            query,
            effectiveScope,
            allChannelsMap,
            sourceList,
            favEntries,
            recEntries,
        ],
    )
    const items = useMemo(
        () => getCategoryItems(currentSourceId, selectedCat, query, effectiveScope),
        [
            currentSourceId,
            selectedCat,
            query,
            effectiveScope,
            allChannelsMap,
            sourceList,
            favEntries,
            recEntries,
        ],
    )
    const allMatchCount = useMemo(
        () =>
            hasQuery && selectedCat !== CAT_ALL
                ? (categories.find((c) => c.key === CAT_ALL)?.count ?? 0)
                : 0,
        [hasQuery, selectedCat, categories],
    )
    const visibleItems = items.slice(0, chanLimit)
    const activePreview = previewItem.value
    const epgNow = previewPrograms.value[0] ?? null
    const epgNext = previewPrograms.value[1] ?? null
    const epgProgress = programProgress(epgNow)

    // Auto-load the active source on first visit when it is saved but not loaded in memory yet.
    useEffect(() => {
        if (!currentSourceId) return
        const currentStatus = sourceStatus.value[currentSourceId]?.status ?? "idle"
        if (currentStatus === "idle") {
            void refreshSource(currentSourceId).catch(() => undefined)
        }
    }, [currentSourceId])

    useEffect(() => {
        if (sourceList.length === 0) {
            setSection("empty")
            return
        }
        const idx = sourceList.findIndex((s) => s.id === currentSourceId)
        if (idx >= 0) setSourceIdx(idx)
    }, [sourceList, currentSourceId])

    useEffect(() => {
        if (status.status === "error" && !hasLoadedChannels) {
            setSection("error")
        } else if (section === "error" && (status.status === "loading" || hasLoadedChannels)) {
            setSection("cats")
        }
    }, [status.status, hasLoadedChannels, section])

    useEffect(() => {
        if (!categories.some((c) => c.key === selectedCat)) {
            setSelectedCat(CAT_ALL)
            setCatIdx(2)
        }
    }, [categories, selectedCat])

    useEffect(() => {
        setChanIdx((prev) => Math.min(Math.max(0, items.length - 1), prev))
    }, [items.length])

    useEffect(() => {
        if (chanIdx >= chanLimit - 12 && chanLimit < items.length) {
            setChanLimit((prev) => Math.min(items.length, prev + PAGE_STEP))
        }
    }, [chanIdx, chanLimit, items.length])

    useEffect(() => {
        if (section === "cats") {
            const cat = categories[catIdx]
            if (cat) scrollFocusedIntoView(catRefs.current[cat.key] ?? null)
        } else if (section === "channels") {
            const entry = items[chanIdx]
            if (entry) {
                scrollFocusedIntoView(
                    chanRefs.current[`${entry.sourceId}:${channelKey(entry.channel)}`] ?? null,
                )
            }
        } else if (section === "sources") {
            const src = sourceList[sourceIdx]
            if (src) scrollFocusedIntoView(sourceRefs.current[src.id] ?? null)
        }
    }, [section, catIdx, chanIdx, sourceIdx, categories, items, sourceList])

    useEffect(() => {
        if (isModalOpen) return
        return registerZoneHandler("content", (dir) => handlerRef.current(dir))
    }, [isModalOpen])

    function switchSource(id: string, index: number) {
        selectSource(id)
        setSourceIdx(index)
        setSelectedCat(CAT_ALL)
        setCatIdx(2)
        setChanIdx(0)
        setChanLimit(PAGE_STEP)
    }

    function openChannel(entryIndex: number) {
        const entry = items[entryIndex]
        if (!entry) return
        setChanIdx(entryIndex)
        if (isSameChannel(previewItem.value, entry.sourceId, entry.channel)) {
            playChannel(entry.sourceId, entry.channel, items)
        } else {
            setPreview(entry.sourceId, entry.channel, items)
        }
    }

    handlerRef.current = (dir: Direction): boolean => {
        if (sourceList.length === 0) {
            if (dir === "left" || dir === "back") return false
            if (dir === "select") {
                focusContent("sources")
                return true
            }
            return true
        }

        if (status.status === "error" && !hasLoadedChannels && section === "error") {
            if (dir === "back") return false
            if (dir === "left") {
                if (errorBtnIdx === 0) return false
                setErrorBtnIdx(0)
                return true
            }
            if (dir === "right") {
                setErrorBtnIdx(1)
                return true
            }
            if (dir === "up") {
                setSection("sources")
                return true
            }
            if (dir === "select") {
                if (errorBtnIdx === 0 && currentSourceId) {
                    void refreshSource(currentSourceId).catch(() => undefined)
                } else {
                    focusContent("sources")
                }
                return true
            }
            return true
        }

        if (section === "sources") {
            if (dir === "left") {
                if (sourceIdx === 0) return false
                setSourceIdx((prev) => prev - 1)
                return true
            }
            if (dir === "right") {
                setSourceIdx((prev) => Math.min(sourceList.length - 1, prev + 1))
                return true
            }
            if (dir === "up") return true
            if (dir === "down") {
                setSection("search")
                return true
            }
            if (dir === "select") {
                const target = sourceList[sourceIdx]
                if (target) switchSource(target.id, sourceIdx)
                return true
            }
            return false
        }

        if (section === "search") {
            if (dir === "left") {
                if (searchSubIdx > 0) {
                    setSearchSubIdx(0)
                    return true
                }
                return false
            }
            if (dir === "back") return false
            if (dir === "up") {
                setSection("sources")
                return true
            }
            if (dir === "down") {
                if (hasQuery && items.length > 0) setSection("channels")
                else setSection("cats")
                return true
            }
            if (dir === "right") {
                if (hasMultipleSources && searchSubIdx === 0) {
                    setSearchSubIdx(1)
                    return true
                }
                if (items.length > 0) setSection("channels")
                return true
            }
            if (dir === "select") {
                if (hasMultipleSources && searchSubIdx === 1) {
                    setSearchScope((prev) => (prev === "active" ? "all" : "active"))
                    setChanIdx(0)
                    setChanLimit(PAGE_STEP)
                } else {
                    searchRef.current?.focus()
                }
                return true
            }
            return true
        }

        if (section === "cats") {
            if (dir === "left" || dir === "back") return false
            if (dir === "up") {
                if (catIdx === 0) setSection("search")
                else setCatIdx((prev) => prev - 1)
                return true
            }
            if (dir === "down") {
                setCatIdx((prev) => Math.min(categories.length - 1, prev + 1))
                return true
            }
            if (dir === "right" || dir === "select") {
                const cat = categories[catIdx]
                if (cat) {
                    setSelectedCat(cat.key)
                    setChanIdx(0)
                    setChanLimit(PAGE_STEP)
                }
                if (items.length > 0 || dir === "right") setSection("channels")
                return true
            }
            return true
        }

        if (section === "channels") {
            if (dir === "back") return false
            if (dir === "left") {
                setSection("cats")
                return true
            }
            if (dir === "up") {
                if (chanIdx === 0) setSection("search")
                else setChanIdx((prev) => prev - 1)
                return true
            }
            if (dir === "down") {
                setChanIdx((prev) => Math.min(Math.max(0, items.length - 1), prev + 1))
                return true
            }
            if (dir === "right") {
                if (previewItem.value) {
                    setPreviewBtnIdx(0)
                    setSection("preview")
                }
                return true
            }
            if (dir === "select") {
                openChannel(chanIdx)
                return true
            }
            return true
        }

        if (section === "preview") {
            if (dir === "left" || dir === "back") {
                setSection("channels")
                return true
            }
            if (dir === "right") {
                setPreviewBtnIdx(1)
                return true
            }
            if (dir === "up" || dir === "down") {
                setPreviewBtnIdx((prev) => (prev === 0 ? 1 : 0))
                return true
            }
            if (dir === "select") {
                const preview = previewItem.value
                if (!preview) return true
                if (previewBtnIdx === 0) {
                    playChannel(preview.sourceId, preview.channel, items)
                } else {
                    toggleFavorite(preview.sourceId, preview.channel)
                }
                return true
            }
            return true
        }

        return false
    }

    if (sourceList.length === 0) {
        return (
            <div class="flex h-full w-full items-center justify-center px-12">
                <div class="w-full max-w-[620px] rounded-2xl bg-[#070a10]/75 p-10 text-center shadow-[0_24px_64px_rgba(0,0,0,0.45)]">
                    <div class="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white/[0.08] text-accent">
                        <Tv size={32} />
                    </div>
                    <h1 class="font-display mt-5 text-[34px] font-semibold tracking-[-0.02em] text-text">
                        No sources yet
                    </h1>
                    <p class="mt-2.5 text-[17px] text-text-2">
                        Add an M3U playlist, Xtream account or Stalker portal to start watching Live
                        TV.
                    </p>
                    <div class="mt-7 flex justify-center">
                        <Button
                            variant="primary"
                            size="lg"
                            focused={inContent}
                            onClick={() => focusContent("sources")}
                        >
                            Go to Sources
                        </Button>
                    </div>
                </div>
            </div>
        )
    }

    const previewFav = activePreview
        ? isFavorite(activePreview.sourceId, activePreview.channel)
        : false
    const previewSourceName = activePreview
        ? sources.value.find((s) => s.id === activePreview.sourceId)?.name
        : undefined
    const showSourceBadgeInRows =
        selectedCat === CAT_FAVORITES ||
        selectedCat === CAT_RECENTS ||
        (effectiveScope === "all" && hasQuery)
    const sourceCount = currentSourceId ? (channelsBySource.value[currentSourceId]?.length ?? 0) : 0

    return (
        <div class="flex h-full w-full flex-col overflow-hidden px-10 pt-8 pb-6">
            <header class="flex flex-col gap-4 pb-5 shrink-0">
                <div class="flex items-end justify-between gap-6">
                    <div class="min-w-0">
                        <h1 class="font-display text-4xl font-semibold tracking-[-0.02em] text-text">
                            Live TV
                        </h1>
                        <p class="mt-1 truncate text-[15px] text-text-2">
                            {currentSource?.name || "Active source"}
                            {sourceCount > 0 && ` · ${sourceCount.toLocaleString()} live channels`}
                        </p>
                    </div>
                    <div class="flex shrink-0 items-center gap-2.5">
                        <label
                            class={cn(
                                "flex h-12 w-[360px] shrink-0 items-center gap-3 rounded-full px-5 transition-[transform,background-color] duration-[160ms] ease-[var(--ease-tv)]",
                                inContent && section === "search" && searchSubIdx === 0
                                    ? "bg-focus-bg text-focus-text scale-[1.02]"
                                    : "bg-[#070a10]/68 text-white/75",
                            )}
                        >
                            <Search size={18} class="shrink-0 opacity-75" />
                            <input
                                ref={searchRef}
                                type="text"
                                value={query}
                                onInput={(e) => {
                                    setQuery((e.target as HTMLInputElement).value)
                                    setChanIdx(0)
                                    setChanLimit(PAGE_STEP)
                                }}
                                onFocus={() => {
                                    setSection("search")
                                    setSearchSubIdx(0)
                                }}
                                placeholder="Search channels & categories"
                                aria-label="Search channels and categories"
                                class="w-full bg-transparent text-[15px] outline-none placeholder:text-current placeholder:opacity-55"
                            />
                            {hasQuery && (
                                <button
                                    type="button"
                                    aria-label="Clear search"
                                    onClick={(e) => {
                                        e.preventDefault()
                                        setQuery("")
                                        setChanIdx(0)
                                        setChanLimit(PAGE_STEP)
                                        searchRef.current?.focus()
                                    }}
                                    class="shrink-0 rounded-full p-1 opacity-70 hover:opacity-100"
                                >
                                    <X size={15} />
                                </button>
                            )}
                        </label>
                        {hasMultipleSources && (
                            <button
                                type="button"
                                aria-label="Toggle search scope"
                                aria-pressed={searchScope === "all"}
                                onClick={() => {
                                    setSection("search")
                                    setSearchSubIdx(1)
                                    setSearchScope((prev) => (prev === "active" ? "all" : "active"))
                                    setChanIdx(0)
                                    setChanLimit(PAGE_STEP)
                                }}
                                class={cn(
                                    "h-12 shrink-0 rounded-full px-4 text-[14px] font-medium whitespace-nowrap transition-[transform,background-color,color] duration-[160ms] ease-[var(--ease-tv)]",
                                    inContent && section === "search" && searchSubIdx === 1
                                        ? "bg-focus-bg text-focus-text scale-[1.03]"
                                        : searchScope === "all"
                                          ? "bg-white/18 text-white"
                                          : "bg-[#070a10]/68 text-white/65 hover:text-white",
                                )}
                            >
                                {searchScope === "all" ? "All sources" : "This source"}
                            </button>
                        )}
                    </div>
                </div>

                <div class="flex items-center gap-2 overflow-x-auto pb-0.5">
                    {sourceList.map((src, index) => {
                        const isActive = src.id === currentSourceId
                        const focused = inContent && section === "sources" && sourceIdx === index
                        return (
                            <button
                                key={src.id}
                                ref={(el) => {
                                    sourceRefs.current[src.id] = el
                                }}
                                type="button"
                                onClick={() => switchSource(src.id, index)}
                                class={cn(
                                    "flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-[14px] font-medium transition-[transform,background-color,color] duration-[160ms] ease-[var(--ease-tv)]",
                                    focused
                                        ? "bg-focus-bg text-focus-text scale-[1.03]"
                                        : isActive
                                          ? "bg-white/18 text-white"
                                          : "bg-[#070a10]/55 text-white/65 hover:bg-[#070a10]/75 hover:text-white",
                                )}
                            >
                                {isActive && (
                                    <span
                                        class={cn(
                                            "h-1.5 w-1.5 rounded-full",
                                            focused ? "bg-ok" : "bg-ok",
                                        )}
                                    />
                                )}
                                <span class="truncate max-w-[220px]">{src.name || src.kind}</span>
                            </button>
                        )
                    })}
                </div>
            </header>

            {status.status === "error" && !hasLoadedChannels ? (
                <div class="flex flex-1 items-center justify-center">
                    <div class="w-full max-w-[540px] rounded-2xl bg-[#070a10]/78 p-9 shadow-[0_20px_56px_rgba(0,0,0,0.45)]">
                        <div class="flex items-center gap-2.5 text-danger">
                            <AlertCircle size={20} />
                            <span class="text-[14px] font-semibold uppercase tracking-[0.08em]">
                                Failed to load source
                            </span>
                        </div>
                        <p class="mt-3 text-[16px] text-white/75">
                            {status.error || "The playlist did not respond."}
                        </p>
                        <div class="mt-7 flex items-center gap-3">
                            <Button
                                variant="primary"
                                focused={inContent && section === "error" && errorBtnIdx === 0}
                                onClick={() => {
                                    if (currentSourceId) {
                                        void refreshSource(currentSourceId).catch(() => undefined)
                                    }
                                }}
                            >
                                <RotateCcw size={16} />
                                Retry
                            </Button>
                            <Button
                                variant="secondary"
                                focused={inContent && section === "error" && errorBtnIdx === 1}
                                onClick={() => focusContent("sources")}
                            >
                                Manage Sources
                            </Button>
                        </div>
                    </div>
                </div>
            ) : (
                <div class="grid min-h-0 flex-1 grid-cols-[260px_minmax(0,1fr)_360px] gap-5">
                    {/* Column 1: Shortcuts island + Categories island */}
                    <div class="flex min-h-0 flex-col gap-4">
                        <section
                            aria-label="Library"
                            class="flex shrink-0 flex-col gap-1 rounded-2xl bg-[#070a10]/58 p-2.5"
                        >
                            {categories.slice(0, 3).map((cat, index) => {
                                const selected = cat.key === selectedCat
                                const focused = inContent && section === "cats" && catIdx === index
                                const Icon =
                                    cat.key === CAT_FAVORITES
                                        ? Star
                                        : cat.key === CAT_RECENTS
                                          ? Clock
                                          : Layers
                                return (
                                    <button
                                        key={cat.key}
                                        ref={(el) => {
                                            catRefs.current[cat.key] = el
                                        }}
                                        type="button"
                                        onClick={() => {
                                            setSelectedCat(cat.key)
                                            setCatIdx(index)
                                            setChanIdx(0)
                                            setChanLimit(PAGE_STEP)
                                            setSection("channels")
                                        }}
                                        class={cn(
                                            "flex shrink-0 items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-[15px] transition-[background-color,color] duration-[150ms] ease-[var(--ease-tv)]",
                                            focused
                                                ? "bg-white/[0.14] text-white font-semibold"
                                                : selected
                                                  ? "bg-white/[0.08] text-white font-medium"
                                                  : "text-white/70 hover:bg-white/[0.05] hover:text-white",
                                        )}
                                    >
                                        <span class="flex min-w-0 items-center gap-2.5">
                                            <Icon size={15} class="shrink-0 opacity-75" />
                                            <span class="truncate">{cat.label}</span>
                                        </span>
                                        <span class="shrink-0 text-[12px] tabular-nums opacity-55">
                                            {cat.count.toLocaleString()}
                                        </span>
                                    </button>
                                )
                            })}
                        </section>

                        <section
                            aria-label="Categories"
                            class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-[#070a10]/58"
                        >
                            {status.status === "loading" && (
                                <div class="mx-2.5 mt-2.5 flex items-center gap-2.5 rounded-xl bg-white/[0.06] px-3.5 py-2.5 text-[13px] text-white/80 shrink-0">
                                    <span class="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/25 border-t-white shrink-0" />
                                    <span class="truncate">
                                        {status.progress?.label ?? "Loading"}
                                        {typeof status.progress?.count === "number"
                                            ? ` · ${status.progress.count.toLocaleString()}`
                                            : "…"}
                                    </span>
                                </div>
                            )}
                            <div class="tv-scroll flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2.5">
                                {categories.slice(3).map((cat, offset) => {
                                    const index = offset + 3
                                    const selected = cat.key === selectedCat
                                    const focused =
                                        inContent && section === "cats" && catIdx === index
                                    return (
                                        <button
                                            key={cat.key}
                                            ref={(el) => {
                                                catRefs.current[cat.key] = el
                                            }}
                                            type="button"
                                            onClick={() => {
                                                setSelectedCat(cat.key)
                                                setCatIdx(index)
                                                setChanIdx(0)
                                                setChanLimit(PAGE_STEP)
                                                setSection("channels")
                                            }}
                                            class={cn(
                                                "flex shrink-0 items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-[15px] transition-[background-color,color] duration-[150ms] ease-[var(--ease-tv)]",
                                                focused
                                                    ? "bg-white/[0.14] text-white font-semibold"
                                                    : selected
                                                      ? "bg-white/[0.08] text-white font-medium"
                                                      : "text-white/65 hover:bg-white/[0.05] hover:text-white",
                                            )}
                                        >
                                            <span class="truncate">{cat.label}</span>
                                            <span class="shrink-0 text-[12px] tabular-nums opacity-55">
                                                {cat.count.toLocaleString()}
                                            </span>
                                        </button>
                                    )
                                })}
                            </div>
                        </section>
                    </div>

                    {/* Column 2: Channels */}
                    <section
                        aria-label="Channels"
                        class="flex min-h-0 flex-col overflow-hidden rounded-2xl bg-[#070a10]/58"
                    >
                        <div class="flex shrink-0 items-center justify-between gap-3 px-5 pt-4 pb-2.5 text-[13px] text-white/50">
                            <span class="truncate font-medium text-white/75">
                                {categories.find((c) => c.key === selectedCat)?.label ?? "Channels"}
                            </span>
                            <span class="flex shrink-0 items-center gap-2.5 tabular-nums">
                                {effectiveScope === "all" && unloadedSourceIds.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            for (const id of unloadedSourceIds) {
                                                void refreshSource(id).catch(() => undefined)
                                            }
                                        }}
                                        class="rounded-full bg-white/10 px-2.5 py-0.5 text-[12px] font-medium text-white/80 hover:bg-white/18"
                                    >
                                        Load {unloadedSourceIds.length} more
                                    </button>
                                )}
                                <span>
                                    {items.length.toLocaleString()}{" "}
                                    {hasQuery
                                        ? items.length === 1
                                            ? "result"
                                            : "results"
                                        : "channels"}
                                </span>
                            </span>
                        </div>
                        <div class="tv-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3">
                            {visibleItems.length === 0 ? (
                                <div class="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-[15px] text-white/50">
                                    <span>
                                        {status.status === "loading"
                                            ? "Loading channels…"
                                            : hasQuery
                                              ? "No channels match your search."
                                              : selectedCat === CAT_FAVORITES
                                                ? "No favorites saved yet."
                                                : selectedCat === CAT_RECENTS
                                                  ? "Channels you watch appear here."
                                                  : "No channels in this category."}
                                    </span>
                                    {allMatchCount > 0 && (
                                        <Button
                                            variant="secondary"
                                            onClick={() => {
                                                setSelectedCat(CAT_ALL)
                                                setCatIdx(2)
                                                setChanIdx(0)
                                                setChanLimit(PAGE_STEP)
                                            }}
                                        >
                                            Show {allMatchCount.toLocaleString()} in All channels
                                        </Button>
                                    )}
                                </div>
                            ) : (
                                <div class="flex flex-col gap-1">
                                    {visibleItems.map((entry, index) => {
                                        const key = `${entry.sourceId}:${channelKey(entry.channel)}`
                                        const focused =
                                            inContent && section === "channels" && chanIdx === index
                                        const previewed = isSameChannel(
                                            activePreview,
                                            entry.sourceId,
                                            entry.channel,
                                        )
                                        const fav = isFavorite(entry.sourceId, entry.channel)
                                        const rowSourceName = showSourceBadgeInRows
                                            ? sources.value.find((s) => s.id === entry.sourceId)
                                                  ?.name
                                            : undefined
                                        return (
                                            <button
                                                key={key}
                                                ref={(el) => {
                                                    chanRefs.current[key] = el
                                                }}
                                                type="button"
                                                onClick={() => {
                                                    setSection("channels")
                                                    openChannel(index)
                                                }}
                                                class={cn(
                                                    "flex shrink-0 items-center gap-3.5 rounded-xl px-3.5 py-2.5 text-left transition-[background-color,color] duration-[150ms] ease-[var(--ease-tv)]",
                                                    focused
                                                        ? "bg-white/[0.13] text-white"
                                                        : previewed
                                                          ? "bg-white/[0.08] text-white"
                                                          : "text-white/80 hover:bg-white/[0.05] hover:text-white",
                                                )}
                                            >
                                                <ChannelLogo
                                                    src={entry.channel.logo}
                                                    name={entry.channel.name}
                                                />
                                                <span class="min-w-0 flex-1">
                                                    <span class="flex items-center gap-2 text-[16px] font-medium">
                                                        <span class="truncate">
                                                            {entry.channel.name}
                                                        </span>
                                                        {fav && (
                                                            <Star
                                                                size={14}
                                                                class="shrink-0 fill-current text-warn"
                                                            />
                                                        )}
                                                    </span>
                                                    <span class="block truncate text-[13px] text-white/48">
                                                        {entry.channel.group || "Other"}
                                                        {rowSourceName ? ` · ${rowSourceName}` : ""}
                                                    </span>
                                                </span>
                                                {previewed && (
                                                    <span class="shrink-0 text-[12px] font-medium text-accent">
                                                        {focused ? "OK watch" : "Selected"}
                                                    </span>
                                                )}
                                            </button>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    </section>

                    {/* Column 3: Preview */}
                    <aside
                        aria-label="Channel preview"
                        class="flex min-h-0 flex-col justify-between rounded-2xl bg-[#070a10]/68 p-6 shadow-[0_18px_48px_rgba(0,0,0,0.38)]"
                    >
                        {!activePreview ? (
                            <div class="flex flex-1 flex-col items-center justify-center text-center">
                                <div class="flex h-20 w-20 items-center justify-center rounded-2xl bg-white/[0.06] text-white/35">
                                    <Tv size={40} />
                                </div>
                                <p class="mt-4 text-[16px] text-white/55">
                                    Select a channel to preview details and press OK again to watch.
                                </p>
                            </div>
                        ) : (
                            <>
                                <div>
                                    <div
                                        id="previewStage"
                                        class="flex aspect-video w-full items-center justify-center rounded-xl bg-black/50"
                                    >
                                        <ChannelLogo
                                            src={activePreview.channel.logo}
                                            name={activePreview.channel.name}
                                            size="lg"
                                        />
                                    </div>
                                    <h2 class="font-display mt-5 text-[24px] font-semibold tracking-[-0.02em] leading-tight text-white">
                                        {activePreview.channel.name}
                                    </h2>
                                    <p class="mt-1.5 text-[14px] text-white/55">
                                        {activePreview.channel.group || "Other"}
                                        {previewSourceName ? ` · ${previewSourceName}` : ""}
                                    </p>

                                    {epgNow && (
                                        <div class="mt-5 rounded-xl bg-white/[0.06] p-4">
                                            <p class="text-[12px] font-semibold uppercase tracking-[0.08em] text-accent">
                                                On now
                                            </p>
                                            <p class="mt-1 text-[15px] font-medium text-white">
                                                {epgNow.title}
                                            </p>
                                            {epgNow.start && (
                                                <p class="mt-0.5 text-[12px] tabular-nums text-white/50">
                                                    {formatProgramClock(epgNow.start)} –{" "}
                                                    {formatProgramClock(epgNow.end)}
                                                </p>
                                            )}
                                            {epgProgress !== null && (
                                                <div class="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-white/15">
                                                    <div
                                                        class="h-full rounded-full bg-accent"
                                                        style={{ width: `${epgProgress}%` }}
                                                    />
                                                </div>
                                            )}
                                            {epgNext && (
                                                <p class="mt-3 text-[13px] text-white/60">
                                                    <span class="mr-1.5 font-medium text-white/80">
                                                        Next:
                                                    </span>
                                                    {epgNext.title}
                                                </p>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div class="mt-6 flex flex-col gap-2.5">
                                    <Button
                                        variant="primary"
                                        size="lg"
                                        class="w-full"
                                        focused={
                                            inContent &&
                                            section === "preview" &&
                                            previewBtnIdx === 0
                                        }
                                        onClick={() =>
                                            playChannel(
                                                activePreview.sourceId,
                                                activePreview.channel,
                                                items,
                                            )
                                        }
                                    >
                                        <Play size={18} class="fill-current" />
                                        Watch fullscreen
                                    </Button>
                                    <Button
                                        variant="secondary"
                                        size="md"
                                        class="w-full"
                                        focused={
                                            inContent &&
                                            section === "preview" &&
                                            previewBtnIdx === 1
                                        }
                                        onClick={() =>
                                            toggleFavorite(
                                                activePreview.sourceId,
                                                activePreview.channel,
                                            )
                                        }
                                    >
                                        <Heart size={16} class={previewFav ? "fill-current" : ""} />
                                        {previewFav ? "Remove favorite" : "Add to favorites"}
                                    </Button>
                                </div>
                            </>
                        )}
                    </aside>
                </div>
            )}
        </div>
    )
}
