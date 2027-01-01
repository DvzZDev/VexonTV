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
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks"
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
import { ensureEpgLoaded, epgVersion, getGuidePrograms } from "../core/epg"
import {
    focusContent,
    focusZone,
    modalOpen,
    registerZoneHandler,
    scrollFocusedIntoView,
    type Direction,
} from "../core/focus"
import {
    channelKey,
    effectiveProxyUrl,
    favorites,
    isFavorite,
    recents,
    toggleFavorite,
} from "../core/library"
import {
    activeEngineLabel,
    formatProgramClock,
    isPlayerOpen,
    isSameChannel,
    playChannel,
    previewActive,
    previewError,
    previewItem,
    previewPrograms,
    previewStageLeft,
    previewStatus,
    programProgress,
    setPreview,
    startPreview,
    stopPreview,
    updatePreviewRect,
} from "../core/playback"
import { player } from "../core/player"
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
import type { PlayerRect } from "../types/domain"

type LiveSection =
    "sources" | "search" | "cats" | "channels" | "preview" | "guide" | "empty" | "error"

const PAGE_STEP = 80

function PreviewStageArt({ src, name }: { src?: string; name: string }) {
    const [broken, setBroken] = useState(false)
    useEffect(() => {
        setBroken(false)
    }, [src])

    const showImage = Boolean(src) && !broken
    const initials = name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w.charAt(0).toUpperCase())
        .join("")

    if (showImage) {
        return (
            <img
                src={src}
                alt=""
                decoding="async"
                onError={() => setBroken(true)}
                class="relative max-h-32 max-w-[260px] object-contain drop-shadow-[0_18px_40px_rgba(0,0,0,0.65)]"
            />
        )
    }

    return (
        <div
            aria-hidden="true"
            class="relative flex h-28 w-28 items-center justify-center rounded-[28px] bg-white/[0.06] ring-1 ring-white/[0.1] shadow-[0_20px_50px_rgba(0,0,0,0.45)]"
        >
            <span class="font-display text-[38px] font-semibold tracking-[-0.03em] text-white/70">
                {initials || "TV"}
            </span>
        </div>
    )
}

export function LiveTvScreen() {
    const sourceList = sources.value
    const currentSourceId = activeSourceId.value
    const currentSource = activeSource.value
    const currentProxy = currentSource ? effectiveProxyUrl(currentSource) : undefined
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
    const [guideIdx, setGuideIdx] = useState(0)
    const [errorBtnIdx, setErrorBtnIdx] = useState(0)

    const searchRef = useRef<HTMLInputElement>(null)
    const previewStageRef = useRef<HTMLDivElement>(null)
    const catRefs = useRef<Record<string, HTMLButtonElement | null>>({})
    const chanRefs = useRef<Record<string, HTMLButtonElement | null>>({})
    const sourceRefs = useRef<Record<string, HTMLButtonElement | null>>({})
    const guideRefs = useRef<Record<number, HTMLButtonElement | null>>({})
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
    const isPreviewing = previewActive.value
    const isFullscreenOpen = isPlayerOpen.value
    const currentPreviewStatus = previewStatus.value
    const currentPreviewError = previewError.value
    const currentEpgVersion = epgVersion.value
    const isLiveVideoVisible = isPreviewing && currentPreviewStatus === "playing"

    // When no live preview is running, mirror the currently focused channel (or last preview).
    const focusedEntry = items[chanIdx] ?? null
    const stageEntry = isPreviewing ? activePreview : (activePreview ?? focusedEntry)
    const isStageLive = isPreviewing && activePreview !== null
    const stageMatchesEpg =
        stageEntry !== null &&
        activePreview !== null &&
        isSameChannel(activePreview, stageEntry.sourceId, stageEntry.channel)
    const stageSource = stageEntry
        ? (sourceList.find((s) => s.id === stageEntry.sourceId) ?? null)
        : null
    const stageProxy = stageSource ? effectiveProxyUrl(stageSource) : undefined
    const stageGuidePrograms = useMemo(() => {
        if (!stageEntry) return []
        const nowMs = Date.now()
        if (stageSource?.epgUrl) {
            const xmltv = getGuidePrograms(
                stageEntry.channel,
                stageSource.epgUrl,
                nowMs - 15 * 60_000,
                nowMs + 12 * 60 * 60_000,
                effectiveProxyUrl(stageSource),
            )
            if (xmltv.length > 0) return xmltv.slice(0, 8)
        }
        if (stageMatchesEpg && previewPrograms.value.length > 0) {
            return previewPrograms.value.slice(0, 8)
        }
        return []
    }, [
        stageEntry?.sourceId,
        stageEntry?.channel.name,
        stageEntry?.channel.tvgId,
        stageEntry?.channel.url,
        stageSource?.epgUrl,
        stageProxy,
        stageMatchesEpg,
        previewPrograms.value,
        currentEpgVersion,
    ])
    const hasGuide = stageGuidePrograms.length > 0
    const epgNow = stageGuidePrograms[0] ?? null
    const epgProgress = programProgress(epgNow)
    const engineLabel = player.hardware() ? "AVPlay" : (activeEngineLabel.value ?? "Web")

    // Keep XMLTV guide warmed for the currently active source when it declares an epgUrl.
    useEffect(() => {
        if (currentSource?.epgUrl) {
            void ensureEpgLoaded(currentSource.epgUrl, effectiveProxyUrl(currentSource))
        }
    }, [currentSource?.epgUrl, currentProxy])

    function measurePreviewRect(): PlayerRect | null {
        const el = previewStageRef.current
        if (!el || typeof el.getBoundingClientRect !== "function") return null
        const box = el.getBoundingClientRect()
        if (box.width < 2 || box.height < 2) return null
        const vw = window.innerWidth || 1920
        const vh = window.innerHeight || 1080
        const rootStyle = document.documentElement.style
        const left = Math.round(box.left)
        const width = Math.max(0, Math.round(vw - left))
        const fullHeight = Math.min(Math.round(box.height), Math.round((width * 9) / 16))
        // When guide data exists, anchor a true 16:9 preview flush to the top-right (never overscaled).
        const height = hasGuide ? Math.min(fullHeight, Math.round(box.height * 0.56)) : fullHeight
        const top = hasGuide
            ? Math.round(box.top)
            : Math.max(0, Math.round(box.top + (box.height - height) * 0.42))
        previewStageLeft.value = left
        rootStyle.setProperty("--preview-left", `${left}px`)
        rootStyle.setProperty("--preview-top", `${top}px`)
        rootStyle.setProperty("--preview-width", `${width}px`)
        rootStyle.setProperty("--preview-height", `${height}px`)
        const scaleX = 1920 / vw
        const scaleY = 1080 / vh
        return {
            x: left * scaleX,
            y: top * scaleY,
            w: width * scaleX,
            h: height * scaleY,
        }
    }

    // Toggle body[data-guide] so CSS switches the preview to edge-to-edge cover fading into the guide.
    useLayoutEffect(() => {
        document.body.dataset.guide = String(hasGuide)
        return () => {
            delete document.body.dataset.guide
        }
    }, [hasGuide])

    // Stop live preview synchronously when leaving Live TV so audio/video and backdrop never flash or leak.
    useLayoutEffect(() => {
        return () => {
            stopPreview()
        }
    }, [])

    // Keep preview video surface aligned with the right cinema stage on resize / layout shift / fullscreen exit / guide toggle.
    useLayoutEffect(() => {
        if (isFullscreenOpen) return
        const sync = () => {
            const rect = measurePreviewRect()
            if (previewActive.value) updatePreviewRect(rect)
        }
        sync()
        window.addEventListener("resize", sync)
        const el = previewStageRef.current
        const observer =
            el && typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null
        if (el && observer) observer.observe(el)
        return () => {
            window.removeEventListener("resize", sync)
            observer?.disconnect()
        }
    }, [isPreviewing, isFullscreenOpen, sourceList.length, status.status, hasGuide])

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

    // Keep right cinema stage metadata synced to focused channel when nothing is actively previewing.
    useEffect(() => {
        if (isPreviewing || !focusedEntry || section !== "channels") return
        setPreview(focusedEntry.sourceId, focusedEntry.channel, items)
    }, [isPreviewing, section, chanIdx, focusedEntry?.sourceId, focusedEntry?.channel.url])

    useEffect(() => {
        if (section === "guide" && !hasGuide) {
            setSection("preview")
            setGuideIdx(0)
            return
        }
        setGuideIdx((prev) => Math.min(Math.max(0, stageGuidePrograms.length - 1), prev))
    }, [section, hasGuide, stageGuidePrograms.length])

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
        } else if (section === "guide") {
            scrollFocusedIntoView(guideRefs.current[guideIdx] ?? null)
        }
    }, [section, catIdx, chanIdx, sourceIdx, guideIdx, categories, items, sourceList])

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
        if (
            previewActive.value &&
            isSameChannel(previewItem.value, entry.sourceId, entry.channel)
        ) {
            playChannel(entry.sourceId, entry.channel, items)
        } else {
            startPreview(entry.sourceId, entry.channel, items, measurePreviewRect())
        }
    }

    const previewBtnCount = isStageLive && currentPreviewStatus === "error" ? 3 : 2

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
                if (sourceIdx < sourceList.length - 1) {
                    setSourceIdx((prev) => prev + 1)
                } else {
                    setSearchSubIdx(0)
                    setSection("search")
                }
                return true
            }
            if (dir === "up") return true
            if (dir === "down") {
                setSection("cats")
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
                setSection("sources")
                return true
            }
            if (dir === "back") {
                setSection("channels")
                return true
            }
            if (dir === "up") return true
            if (dir === "down") {
                if (items.length > 0) setSection("channels")
                else setSection("cats")
                return true
            }
            if (dir === "right") {
                if (hasMultipleSources && searchSubIdx === 0) {
                    setSearchSubIdx(1)
                    return true
                }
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
                if (catIdx === 0) setSection("sources")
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
                if (chanIdx === 0) setSection("sources")
                else setChanIdx((prev) => prev - 1)
                return true
            }
            if (dir === "down") {
                setChanIdx((prev) => Math.min(Math.max(0, items.length - 1), prev + 1))
                return true
            }
            if (dir === "right") {
                if (stageEntry) {
                    setPreviewBtnIdx(0)
                    setSection("preview")
                } else {
                    setSearchSubIdx(0)
                    setSection("search")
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
            if (dir === "left") {
                if (previewBtnIdx > 0) {
                    setPreviewBtnIdx((prev) => prev - 1)
                    return true
                }
                setSection("channels")
                return true
            }
            if (dir === "back") {
                setSection("channels")
                return true
            }
            if (dir === "right") {
                setPreviewBtnIdx((prev) => Math.min(previewBtnCount - 1, prev + 1))
                return true
            }
            if (dir === "up") {
                setSearchSubIdx(0)
                setSection("search")
                return true
            }
            if (dir === "down") {
                if (hasGuide) {
                    setGuideIdx(0)
                    setSection("guide")
                }
                return true
            }
            if (dir === "select") {
                if (!stageEntry) return true
                if (previewBtnIdx === 0) {
                    playChannel(stageEntry.sourceId, stageEntry.channel, items)
                } else if (previewBtnIdx === 1) {
                    toggleFavorite(stageEntry.sourceId, stageEntry.channel)
                } else if (previewBtnIdx === 2) {
                    startPreview(
                        stageEntry.sourceId,
                        stageEntry.channel,
                        items,
                        measurePreviewRect(),
                    )
                }
                return true
            }
            return true
        }

        if (section === "guide") {
            if (dir === "left" || dir === "back") {
                setSection("channels")
                return true
            }
            if (dir === "up") {
                if (guideIdx === 0) {
                    setSection("preview")
                } else {
                    setGuideIdx((prev) => prev - 1)
                }
                return true
            }
            if (dir === "down") {
                setGuideIdx((prev) =>
                    Math.min(Math.max(0, stageGuidePrograms.length - 1), prev + 1),
                )
                return true
            }
            if (dir === "select") {
                if (stageEntry) playChannel(stageEntry.sourceId, stageEntry.channel, items)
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

    const stageFav = stageEntry ? isFavorite(stageEntry.sourceId, stageEntry.channel) : false
    const stageSourceName = stageEntry
        ? sources.value.find((s) => s.id === stageEntry.sourceId)?.name
        : undefined
    const showSourceBadgeInRows =
        selectedCat === CAT_FAVORITES ||
        selectedCat === CAT_RECENTS ||
        (effectiveScope === "all" && hasQuery)
    const sourceCount = currentSourceId ? (channelsBySource.value[currentSourceId]?.length ?? 0) : 0

    return (
        <div class="relative flex h-full w-full overflow-hidden">
            {/* Left browse columns (header, sources, categories, channels) */}
            <div class="relative z-10 flex h-full w-[528px] shrink-0 flex-col pl-5 pr-4 pt-8 pb-6 lg:w-[576px] lg:pl-7 lg:pr-5 xl:w-[640px] xl:pl-8 xl:pr-6 2xl:w-[676px]">
                <header class="flex shrink-0 flex-col gap-3.5 pb-4">
                    <div class="min-w-0">
                        <h1 class="font-display text-[34px] font-semibold leading-none tracking-[-0.025em] text-white">
                            Live TV
                        </h1>
                        <p class="mt-1.5 truncate text-[14px] text-white/55">
                            {currentSource?.name || "Active source"}
                            {sourceCount > 0 && ` · ${sourceCount.toLocaleString()} live channels`}
                        </p>
                    </div>

                    <div class="flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                        {sourceList.map((src, index) => {
                            const isActive = src.id === currentSourceId
                            const focused =
                                inContent && section === "sources" && sourceIdx === index
                            return (
                                <button
                                    key={src.id}
                                    ref={(el) => {
                                        sourceRefs.current[src.id] = el
                                    }}
                                    type="button"
                                    onClick={() => switchSource(src.id, index)}
                                    class={cn(
                                        "flex shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-[transform,background-color,color] duration-[160ms] ease-[var(--ease-tv)]",
                                        focused
                                            ? "bg-focus-bg text-focus-text scale-[1.03]"
                                            : isActive
                                              ? "bg-white/18 text-white"
                                              : "bg-white/[0.06] text-white/62 hover:bg-white/[0.11] hover:text-white",
                                    )}
                                >
                                    {isActive && (
                                        <span
                                            aria-hidden="true"
                                            class="h-1.5 w-1.5 rounded-full bg-ok"
                                        />
                                    )}
                                    <span class="max-w-[180px] truncate">
                                        {src.name || src.kind}
                                    </span>
                                </button>
                            )
                        })}
                    </div>
                </header>

                {status.status === "error" && !hasLoadedChannels ? (
                    <div class="flex flex-1 items-center">
                        <div class="w-full max-w-[460px] rounded-2xl bg-[#070a10]/85 p-8 shadow-[0_20px_56px_rgba(0,0,0,0.45)]">
                            <div class="flex items-center gap-2.5 text-danger">
                                <AlertCircle size={20} />
                                <span class="text-[13px] font-semibold uppercase tracking-[0.08em]">
                                    Failed to load source
                                </span>
                            </div>
                            <p class="mt-3 text-[15px] text-white/75">
                                {status.error || "The playlist did not respond."}
                            </p>
                            <div class="mt-6 flex items-center gap-3">
                                <Button
                                    variant="primary"
                                    focused={inContent && section === "error" && errorBtnIdx === 0}
                                    onClick={() => {
                                        if (currentSourceId) {
                                            void refreshSource(currentSourceId).catch(
                                                () => undefined,
                                            )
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
                    <div class="grid min-h-0 flex-1 grid-cols-[188px_minmax(0,1fr)] gap-3 lg:grid-cols-[204px_minmax(0,1fr)] lg:gap-4 xl:grid-cols-[220px_minmax(0,1fr)]">
                        {/* Column 1: Library shortcuts + Categories */}
                        <section
                            aria-label="Categories"
                            class="flex min-h-0 flex-col overflow-hidden border-r border-white/[0.08] pr-2.5"
                        >
                            <div aria-label="Library" class="flex shrink-0 flex-col gap-0.5 pb-2">
                                {categories.slice(0, 3).map((cat, index) => {
                                    const selected = cat.key === selectedCat
                                    const focused =
                                        inContent && section === "cats" && catIdx === index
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
                                                "flex shrink-0 items-center justify-between gap-2 border-l-2 border-transparent px-3 py-2 text-left text-[14px] transition-[background-color,border-color,color] duration-[150ms] ease-[var(--ease-tv)]",
                                                focused
                                                    ? "border-white bg-gradient-to-r from-white/[0.15] to-transparent font-semibold text-white"
                                                    : selected
                                                      ? "bg-white/[0.06] font-medium text-white"
                                                      : "text-white/65 hover:bg-white/[0.04] hover:text-white",
                                            )}
                                        >
                                            <span class="flex min-w-0 items-center gap-2">
                                                <Icon size={14} class="shrink-0 opacity-75" />
                                                <span class="truncate">{cat.label}</span>
                                            </span>
                                            <span class="shrink-0 text-[11px] tabular-nums opacity-50">
                                                {cat.count.toLocaleString()}
                                            </span>
                                        </button>
                                    )
                                })}
                            </div>

                            <div class="mx-2 my-1 h-px shrink-0 bg-white/[0.08]" />

                            {status.status === "loading" && (
                                <div class="mb-2 flex shrink-0 items-center gap-2 rounded-lg bg-white/[0.06] px-3 py-2 text-[12px] text-white/80">
                                    <span class="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-white/25 border-t-white" />
                                    <span class="truncate">
                                        {status.progress?.label ?? "Loading"}
                                        {typeof status.progress?.count === "number"
                                            ? ` · ${status.progress.count.toLocaleString()}`
                                            : "…"}
                                    </span>
                                </div>
                            )}

                            <div class="tv-scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pr-1">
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
                                                "flex shrink-0 items-center justify-between gap-2 border-l-2 border-transparent px-3 py-2 text-left text-[14px] transition-[background-color,border-color,color] duration-[150ms] ease-[var(--ease-tv)]",
                                                focused
                                                    ? "border-white bg-gradient-to-r from-white/[0.15] to-transparent font-semibold text-white"
                                                    : selected
                                                      ? "bg-white/[0.06] font-medium text-white"
                                                      : "text-white/60 hover:bg-white/[0.04] hover:text-white",
                                            )}
                                        >
                                            <span class="truncate">{cat.label}</span>
                                            <span class="shrink-0 text-[11px] tabular-nums opacity-48">
                                                {cat.count.toLocaleString()}
                                            </span>
                                        </button>
                                    )
                                })}
                            </div>
                        </section>

                        {/* Column 2: Channels */}
                        <section
                            aria-label="Channels"
                            class="flex min-h-0 flex-col overflow-hidden"
                        >
                            <div class="flex shrink-0 items-center justify-between gap-2 px-2 pb-2 text-[12px] text-white/48">
                                <span class="truncate font-semibold uppercase tracking-[0.08em] text-white/70">
                                    {categories.find((c) => c.key === selectedCat)?.label ??
                                        "Channels"}
                                </span>
                                <span class="flex shrink-0 items-center gap-2 tabular-nums">
                                    {effectiveScope === "all" && unloadedSourceIds.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                for (const id of unloadedSourceIds) {
                                                    void refreshSource(id).catch(() => undefined)
                                                }
                                            }}
                                            class="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/80 hover:bg-white/18"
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
                                            : "ch"}
                                    </span>
                                </span>
                            </div>

                            <div class="tv-scroll flex min-h-0 flex-1 flex-col overflow-y-auto pr-1">
                                {visibleItems.length === 0 ? (
                                    <div class="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center text-[14px] text-white/50">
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
                                                size="md"
                                                onClick={() => {
                                                    setSelectedCat(CAT_ALL)
                                                    setCatIdx(2)
                                                    setChanIdx(0)
                                                    setChanLimit(PAGE_STEP)
                                                }}
                                            >
                                                Show {allMatchCount.toLocaleString()} in All
                                            </Button>
                                        )}
                                    </div>
                                ) : (
                                    <div class="flex flex-col gap-0.5">
                                        {visibleItems.map((entry, index) => {
                                            const key = `${entry.sourceId}:${channelKey(entry.channel)}`
                                            const focused =
                                                inContent &&
                                                section === "channels" &&
                                                chanIdx === index
                                            const liveHere =
                                                isPreviewing &&
                                                isSameChannel(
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
                                                        "flex shrink-0 items-center gap-3 border-l-2 border-transparent px-2.5 py-2 text-left transition-[background-color,border-color,color] duration-[150ms] ease-[var(--ease-tv)]",
                                                        focused
                                                            ? "border-white bg-gradient-to-r from-white/[0.16] to-white/[0.02] text-white"
                                                            : liveHere
                                                              ? "border-live/80 bg-white/[0.06] text-white"
                                                              : "text-white/78 hover:bg-white/[0.04] hover:text-white",
                                                    )}
                                                >
                                                    <ChannelLogo
                                                        src={entry.channel.logo}
                                                        name={entry.channel.name}
                                                        size="sm"
                                                    />
                                                    <span class="min-w-0 flex-1">
                                                        <span class="flex items-center gap-1.5 text-[15px] font-medium">
                                                            <span class="truncate">
                                                                {entry.channel.name}
                                                            </span>
                                                            {fav && (
                                                                <Star
                                                                    size={12}
                                                                    class="shrink-0 fill-current text-warn"
                                                                />
                                                            )}
                                                        </span>
                                                        <span class="block truncate text-[12px] text-white/46">
                                                            {entry.channel.group || "Other"}
                                                            {rowSourceName
                                                                ? ` · ${rowSourceName}`
                                                                : ""}
                                                        </span>
                                                    </span>
                                                    {liveHere && (
                                                        <span class="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-white/85">
                                                            <span class="h-1.5 w-1.5 rounded-full bg-live" />
                                                            <span>
                                                                {focused ? "OK full" : "Live"}
                                                            </span>
                                                        </span>
                                                    )}
                                                </button>
                                            )
                                        })}
                                    </div>
                                )}
                            </div>
                        </section>
                    </div>
                )}
            </div>

            {/* Right Cinema Preview Stage — transparent over the seamless #liveTvScrim in App shell */}
            <aside
                id="previewStage"
                ref={previewStageRef}
                aria-label="Channel preview"
                class="relative flex min-w-0 flex-1 flex-col justify-between overflow-hidden"
            >
                {/* Static / loading / error backdrop behind live video */}
                <div
                    aria-hidden={isLiveVideoVisible}
                    class={cn(
                        "pointer-events-none absolute inset-0 z-0 flex flex-col items-center transition-opacity duration-[300ms] ease-[var(--ease-tv)]",
                        hasGuide ? "justify-start pt-[18%]" : "justify-center",
                        isLiveVideoVisible ? "opacity-0" : "opacity-100",
                    )}
                >
                    {stageEntry ? (
                        <div
                            class={cn(
                                "relative flex flex-col items-center justify-center",
                                hasGuide ? "pb-0" : "pb-14",
                            )}
                        >
                            <div
                                aria-hidden="true"
                                class="pointer-events-none absolute h-[320px] w-[320px] rounded-full"
                                style={{
                                    backgroundImage:
                                        "radial-gradient(circle, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.02) 42%, transparent 72%)",
                                }}
                            />
                            <PreviewStageArt
                                src={stageEntry.channel.logo}
                                name={stageEntry.channel.name}
                            />
                            {isStageLive && currentPreviewStatus === "opening" && (
                                <div class="mt-5 flex items-center gap-2.5 rounded-full bg-[#070a10]/75 px-4 py-1.5 text-[13px] font-medium text-white/85">
                                    <span class="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/25 border-t-white" />
                                    <span>Opening live preview…</span>
                                </div>
                            )}
                            {isStageLive && currentPreviewStatus === "error" && (
                                <div class="mt-5 flex items-center gap-2 rounded-full bg-danger/15 px-4 py-1.5 text-[13px] font-medium text-danger">
                                    <AlertCircle size={14} />
                                    <span>{currentPreviewError || "Preview unavailable"}</span>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div class="flex flex-col items-center text-center opacity-55 pb-12">
                            <Tv size={48} strokeWidth={1.3} />
                            <p class="mt-3 text-[15px]">Select a channel to preview</p>
                        </div>
                    )}
                </div>

                {/* Top-right floating search bar */}
                <div class="relative z-10 flex items-center justify-end gap-2.5 px-8 pt-8">
                    <label
                        class={cn(
                            "flex h-11 w-[280px] shrink-0 items-center gap-2.5 rounded-full px-4 lg:w-[320px] xl:w-[360px] transition-[transform,background-color,color] duration-[160ms] ease-[var(--ease-tv)]",
                            inContent && section === "search" && searchSubIdx === 0
                                ? "bg-focus-bg text-focus-text scale-[1.02]"
                                : "bg-[#070a10]/72 text-white/75",
                        )}
                    >
                        <Search size={16} class="shrink-0 opacity-75" />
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
                            class="w-full bg-transparent text-[14px] outline-none placeholder:text-current placeholder:opacity-55"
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
                                <X size={14} />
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
                                "h-11 shrink-0 rounded-full px-3.5 text-[13px] font-medium whitespace-nowrap transition-[transform,background-color,color] duration-[160ms] ease-[var(--ease-tv)]",
                                inContent && section === "search" && searchSubIdx === 1
                                    ? "bg-focus-bg text-focus-text scale-[1.03]"
                                    : searchScope === "all"
                                      ? "bg-white/20 text-white"
                                      : "bg-[#070a10]/72 text-white/70 hover:text-white",
                            )}
                        >
                            {searchScope === "all" ? "All sources" : "This source"}
                        </button>
                    )}
                </div>

                {/* Bottom cinema channel info, action pills & optional program guide */}
                <div
                    class={cn(
                        "relative z-10 px-8 xl:px-10",
                        hasGuide ? "pb-6 xl:pb-7" : "pb-8 xl:pb-10",
                    )}
                >
                    {stageEntry ? (
                        <div class={cn(hasGuide ? "max-w-[760px]" : "max-w-[680px]")}>
                            <div
                                class={cn(
                                    "flex flex-wrap items-end justify-between gap-4",
                                    !hasGuide && "flex-col items-start gap-0",
                                )}
                            >
                                <div class="min-w-0 flex-1">
                                    <div class="flex flex-wrap items-center gap-2 text-[12px] font-medium">
                                        {isStageLive ? (
                                            <span class="inline-flex items-center gap-1.5 rounded-full bg-live/25 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-white">
                                                <span class="h-1.5 w-1.5 rounded-full bg-live" />
                                                {currentPreviewStatus === "playing"
                                                    ? "Live preview"
                                                    : currentPreviewStatus === "error"
                                                      ? "Preview error"
                                                      : "Buffering"}
                                            </span>
                                        ) : (
                                            <span class="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-white/80">
                                                Preview
                                            </span>
                                        )}
                                        {isStageLive && (
                                            <span class="rounded-full bg-white/12 px-2.5 py-0.5 text-white/78">
                                                {engineLabel}
                                            </span>
                                        )}
                                        {stageSourceName && (
                                            <span class="text-white/58">{stageSourceName}</span>
                                        )}
                                    </div>

                                    <h2
                                        class={cn(
                                            "font-display line-clamp-2 font-semibold leading-[1.08] tracking-[-0.025em] text-white drop-shadow-[0_10px_28px_rgba(0,0,0,0.65)]",
                                            hasGuide
                                                ? "mt-2 text-[26px] xl:text-[32px]"
                                                : "mt-3 text-[32px] xl:text-[40px]",
                                        )}
                                    >
                                        {stageEntry.channel.name}
                                    </h2>
                                    <p class="mt-1 truncate text-[14px] text-white/65">
                                        {stageEntry.channel.group || "Other"}
                                        {stageSourceName ? ` · ${stageSourceName}` : ""}
                                    </p>
                                </div>

                                <div
                                    class={cn(
                                        "flex flex-wrap items-center gap-2.5",
                                        hasGuide ? "shrink-0 pb-0.5" : "mt-5",
                                    )}
                                >
                                    <Button
                                        variant="primary"
                                        size="md"
                                        focused={
                                            inContent &&
                                            section === "preview" &&
                                            previewBtnIdx === 0
                                        }
                                        onClick={() =>
                                            playChannel(
                                                stageEntry.sourceId,
                                                stageEntry.channel,
                                                items,
                                            )
                                        }
                                    >
                                        <Play size={16} class="fill-current" />
                                        Watch fullscreen
                                    </Button>
                                    <Button
                                        variant="secondary"
                                        size="md"
                                        focused={
                                            inContent &&
                                            section === "preview" &&
                                            previewBtnIdx === 1
                                        }
                                        onClick={() =>
                                            toggleFavorite(stageEntry.sourceId, stageEntry.channel)
                                        }
                                    >
                                        <Heart size={15} class={stageFav ? "fill-current" : ""} />
                                        {stageFav ? "Saved" : "Favorite"}
                                    </Button>
                                    {isStageLive && currentPreviewStatus === "error" && (
                                        <Button
                                            variant="secondary"
                                            size="md"
                                            focused={
                                                inContent &&
                                                section === "preview" &&
                                                previewBtnIdx === 2
                                            }
                                            onClick={() =>
                                                startPreview(
                                                    stageEntry.sourceId,
                                                    stageEntry.channel,
                                                    items,
                                                    measurePreviewRect(),
                                                )
                                            }
                                        >
                                            <RotateCcw size={15} />
                                            Retry preview
                                        </Button>
                                    )}
                                </div>
                            </div>

                            {hasGuide ? (
                                <section
                                    aria-label="Program guide"
                                    class="tv-scroll mt-5 flex max-h-[36vh] flex-col overflow-y-auto border-t border-white/[0.09] pr-1"
                                >
                                    {stageGuidePrograms.map((prog, i) => {
                                        const isNow = i === 0
                                        const focused =
                                            inContent && section === "guide" && guideIdx === i
                                        const showDesc =
                                            Boolean(prog.description) && (isNow || focused)
                                        return (
                                            <button
                                                key={`${prog.start}:${prog.title}:${i}`}
                                                ref={(el) => {
                                                    guideRefs.current[i] = el
                                                }}
                                                type="button"
                                                onClick={() => {
                                                    setSection("guide")
                                                    setGuideIdx(i)
                                                    if (stageEntry && isNow) {
                                                        playChannel(
                                                            stageEntry.sourceId,
                                                            stageEntry.channel,
                                                            items,
                                                        )
                                                    }
                                                }}
                                                class={cn(
                                                    "flex w-full flex-col border-b border-l-2 border-b-white/[0.07] py-2.5 pl-3.5 pr-3 text-left outline-none transition-[background-color,border-color,color] duration-[150ms] ease-[var(--ease-tv)]",
                                                    focused
                                                        ? "border-l-white bg-gradient-to-r from-white/[0.14] to-transparent"
                                                        : isNow
                                                          ? "border-l-live bg-gradient-to-r from-white/[0.06] to-transparent hover:from-white/[0.1]"
                                                          : "border-l-transparent hover:bg-white/[0.04]",
                                                )}
                                            >
                                                <div class="flex items-baseline gap-4">
                                                    <span
                                                        class={cn(
                                                            "w-[98px] shrink-0 text-[12px] font-medium tabular-nums",
                                                            focused
                                                                ? "text-white/85"
                                                                : isNow
                                                                  ? "text-white/75"
                                                                  : "text-white/46",
                                                        )}
                                                    >
                                                        {prog.start
                                                            ? `${formatProgramClock(prog.start)} – ${formatProgramClock(prog.end)}`
                                                            : isNow
                                                              ? "Now"
                                                              : "Next"}
                                                    </span>
                                                    <span
                                                        class={cn(
                                                            "min-w-0 flex-1 truncate",
                                                            isNow
                                                                ? "text-[15px] font-semibold text-white"
                                                                : focused
                                                                  ? "text-[14px] font-semibold text-white"
                                                                  : "text-[14px] font-medium text-white/80",
                                                        )}
                                                    >
                                                        {prog.title}
                                                    </span>
                                                    {isNow && (
                                                        <span class="flex shrink-0 items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-white/85">
                                                            <span class="h-1.5 w-1.5 rounded-full bg-live" />
                                                            Live
                                                        </span>
                                                    )}
                                                </div>
                                                {showDesc && (
                                                    <p class="mt-1 pl-[114px] line-clamp-2 text-[12px] leading-snug text-white/55">
                                                        {prog.description}
                                                    </p>
                                                )}
                                                {isNow && epgProgress !== null && (
                                                    <div class="mt-2 ml-[114px] h-[2px] overflow-hidden bg-white/18">
                                                        <div
                                                            class="h-full bg-white transition-[width] duration-300"
                                                            style={{ width: `${epgProgress}%` }}
                                                        />
                                                    </div>
                                                )}
                                            </button>
                                        )
                                    })}
                                </section>
                            ) : (
                                <p class="mt-3.5 text-[12px] text-white/48">
                                    {isStageLive
                                        ? "Press OK again on this channel for fullscreen"
                                        : "Press OK once to preview · press OK again for fullscreen"}
                                </p>
                            )}
                        </div>
                    ) : (
                        <p class="text-[14px] text-white/50">
                            Press OK once to preview · press OK again for fullscreen
                        </p>
                    )}
                </div>
            </aside>
        </div>
    )
}
