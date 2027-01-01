import { AlertCircle, Clock, Heart, Layers, Play, Star, Tv, Volume2, VolumeX } from "lucide-preact"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks"
import { ChannelLogo } from "../components/ChannelLogo"
import { MotionReplace } from "../components/MotionReplace"
import { OverflowMarquee } from "../components/OverflowMarquee"
import { ShelfCarousel } from "../components/ShelfCarousel"
import { SplitTextReveal } from "../components/SplitTextReveal"
import { ensureEpgLoaded, epgVersion, getNowAndNext } from "../core/epg"
import {
    focusContent,
    focusZone,
    modalOpen,
    registerZoneHandler,
    scrollFocusedIntoView,
    sidebarPinned,
    type Direction,
} from "../core/focus"
import {
    channelKey,
    effectiveProxyUrl,
    favorites,
    isFavorite,
    lastPlayed,
    proxyUrl,
    recents,
    toggleFavorite,
    type ChannelEntry,
} from "../core/library"
import {
    activeEngineLabel,
    formatProgramClock,
    isPlayerOpen,
    isSameChannel,
    loadChannelEpg,
    playChannel,
    previewActive,
    previewError,
    previewItem,
    previewMuted,
    previewStatus,
    programProgress,
    setPreviewMuted,
    startPreview,
    stopPreview,
    updatePreviewRect,
} from "../core/playback"
import { player } from "../core/player"
import {
    activeSourceId,
    channelsBySource,
    selectSource,
    sources,
    sourceStatus,
} from "../core/sources"
import { TV_EASE, isReducedMotion, motionAnimate, supportsWebAnimations } from "../lib/motion"
import { cn } from "../lib/cn"
import type { PlayerRect, Program, SourceKind } from "../types/domain"

type HomeSection = "hero" | "recents" | "favs" | "sources"

const KIND_LABEL: Record<SourceKind, string> = {
    m3u: "M3U",
    xtream: "Xtream",
    stalker: "Stalker",
}

const MAX_RAIL = 16
const MAX_EPG_PREFETCH = 8
const PREVIEW_SWITCH_DEBOUNCE_MS = 650

function formatNowClock(now: Date): { time: string; date: string } {
    const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })
    const date = now.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })
    return { time, date }
}

function formatMediaTime(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds))
    const hrs = Math.floor(total / 3600)
    const mins = Math.floor((total % 3600) / 60)
    const secs = total % 60
    const pad = (n: number) => String(n).padStart(2, "0")
    return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`
}

function TileArt({ src, name, large = false }: { src?: string; name: string; large?: boolean }) {
    const [broken, setBroken] = useState(false)
    useEffect(() => {
        setBroken(false)
    }, [src])

    const showImage = Boolean(src) && !broken
    const initials = name
        .trim()
        .split(/\s+/)
        .filter((w) => /[a-z0-9]/i.test(w))
        .slice(0, 2)
        .map((w) => w.charAt(0).toUpperCase())
        .join("")

    return showImage ? (
        <img
            src={src}
            alt=""
            loading={large ? "eager" : "lazy"}
            decoding="async"
            onError={() => setBroken(true)}
            class={cn(
                "object-contain drop-shadow-[0_14px_32px_rgba(0,0,0,0.6)]",
                large ? "max-h-[140px] max-w-[280px]" : "max-h-[56%] max-w-[68%]",
            )}
        />
    ) : large ? (
        <div
            aria-hidden="true"
            class="flex h-28 w-28 items-center justify-center rounded-[24px] border border-line-2 bg-panel shadow-[0_20px_50px_rgba(0,0,0,0.45)] backdrop-blur-md"
        >
            <span class="font-display text-[38px] font-semibold tracking-[-0.03em] text-text/80">
                {initials || "TV"}
            </span>
        </div>
    ) : (
        <span class="font-display text-[30px] font-semibold tracking-[-0.04em] text-text/75">
            {initials || "TV"}
        </span>
    )
}

function ContinueWatchingCard({
    entry,
    sourceName,
    program,
    focused,
    isPlayingNow,
    isFav,
    buttonRef,
    onSelect,
}: {
    entry: ChannelEntry
    sourceName?: string
    program?: Program | null
    focused: boolean
    isPlayingNow: boolean
    isFav: boolean
    buttonRef: (el: HTMLButtonElement | null) => void
    onSelect: () => void
}) {
    const progress = programProgress(program)
    const subtitle = [entry.channel.group || "Live TV", sourceName].filter(Boolean).join(" · ")

    return (
        <button
            ref={buttonRef}
            type="button"
            onClick={onSelect}
            data-focused={focused ? "true" : undefined}
            class="group flex w-[264px] xl:w-[280px] shrink-0 flex-col gap-3 text-left outline-none cursor-pointer"
        >
            <div
                class={cn(
                    "tv-card relative flex aspect-video w-full items-center justify-center overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.34)]",
                    focused
                        ? "tv-card-focused"
                        : isPlayingNow
                          ? "border-accent/55 shadow-[0_12px_30px_rgba(0,0,0,0.42)]"
                          : "",
                )}
            >
                <div
                    aria-hidden="true"
                    class="pointer-events-none absolute inset-0"
                    style={{
                        backgroundImage:
                            "radial-gradient(72% 72% at 50% 46%, rgba(255,255,255,0.09) 0%, transparent 74%)",
                    }}
                />
                <TileArt src={entry.channel.logo} name={entry.channel.name} />
                <span
                    aria-hidden="true"
                    class={cn(
                        "absolute top-3 left-3 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-tight tracking-[0.04em] uppercase",
                        isPlayingNow
                            ? "border-live/60 bg-live text-white"
                            : "border-live/35 bg-gradient-to-r from-live/25 via-live/12 to-transparent text-text",
                    )}
                >
                    <span
                        class={cn(
                            "h-1.5 w-1.5 rounded-full",
                            isPlayingNow ? "bg-white" : "bg-live",
                        )}
                    />
                    Live
                </span>
                {isFav && (
                    <Star
                        size={14}
                        aria-hidden="true"
                        class="absolute top-3 right-3 fill-current text-warn drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]"
                    />
                )}
                <span
                    aria-hidden="true"
                    class={cn(
                        "absolute right-3 bottom-4 flex h-8 w-8 items-center justify-center rounded-full bg-focus-bg text-focus-text shadow-[0_6px_16px_rgba(0,0,0,0.5)] transition-[opacity,transform] duration-[200ms] ease-[var(--ease-tv)]",
                        focused ? "opacity-100 scale-100" : "opacity-0 scale-90",
                    )}
                >
                    <Play size={13} class="fill-current translate-x-[0.5px]" />
                </span>
                {progress !== null && (
                    <div
                        aria-hidden="true"
                        class="absolute right-3 bottom-2.5 left-3 h-[3px] overflow-hidden rounded-full bg-surface-3"
                    >
                        <div
                            class="h-full rounded-full bg-accent"
                            style={{ width: `${progress}%` }}
                        />
                    </div>
                )}
            </div>
            <div class="h-[44px] w-full min-w-0 px-1">
                <OverflowMarquee
                    text={entry.channel.name}
                    active={focused}
                    class={cn(
                        "text-[16px] font-semibold tracking-[-0.015em] transition-colors duration-[160ms]",
                        focused ? "text-text" : "text-text/90",
                    )}
                />
                <div class="mt-0.5 truncate text-[13px] text-text-2">{subtitle}</div>
            </div>
        </button>
    )
}

function FavoriteCompactCard({
    entry,
    sourceName,
    program,
    focused,
    buttonRef,
    onSelect,
}: {
    entry: ChannelEntry
    sourceName?: string
    program?: Program | null
    focused: boolean
    buttonRef: (el: HTMLButtonElement | null) => void
    onSelect: () => void
}) {
    const progress = programProgress(program)
    const primaryLine = program?.title || entry.channel.name
    const kicker = program?.title ? entry.channel.name : sourceName || "Favorite"
    const detail = program?.start
        ? `${formatProgramClock(program.start)} – ${formatProgramClock(program.end)}`
        : entry.channel.group && entry.channel.group !== kicker
          ? entry.channel.group
          : null

    return (
        <button
            ref={buttonRef}
            type="button"
            onClick={onSelect}
            data-focused={focused ? "true" : undefined}
            class={cn(
                "tv-card relative flex h-[78px] w-[304px] xl:w-[328px] shrink-0 items-center gap-3.5 overflow-hidden px-4 py-3 text-left outline-none cursor-pointer shadow-[0_10px_26px_rgba(0,0,0,0.34)]",
                focused && "tv-card-focused",
            )}
        >
            <ChannelLogo
                src={entry.channel.logo}
                name={entry.channel.name}
                size="md"
                plain
                class="h-10 w-10"
            />
            <div class="min-w-0 flex-1">
                <OverflowMarquee
                    text={primaryLine}
                    active={focused}
                    class={cn(
                        "text-[16px] leading-[22px] font-semibold tracking-[-0.015em] transition-colors",
                        focused ? "text-text" : "text-text/92",
                    )}
                />
                <div class="mt-0.5 truncate text-[13px] leading-[18px] tabular-nums text-text-2">
                    <span class="font-medium text-accent">{kicker}</span>
                    {detail ? ` · ${detail}` : ""}
                </div>
            </div>
            {progress !== null && (
                <div
                    aria-hidden="true"
                    class="absolute inset-x-0 bottom-0 h-[3px] overflow-hidden bg-surface-3"
                >
                    <div
                        class="h-full bg-accent transition-[width] duration-300"
                        style={{ width: `${progress}%` }}
                    />
                </div>
            )}
        </button>
    )
}

export function HomeScreen() {
    const sourceList = sources.value
    const currentSourceId = activeSourceId.value
    const statusMap = sourceStatus.value
    const channelsMap = channelsBySource.value
    const favEntries = favorites.value
    const recEntries = recents.value
    const resumeEntry = lastPlayed.value ?? recEntries[0] ?? null
    const isFullscreenOpen = isPlayerOpen.value
    const isPreviewing = previewActive.value
    const isPreviewMuted = previewMuted.value
    const activePreview = previewItem.value
    const currentPreviewStatus = previewStatus.value
    const currentPreviewError = previewError.value
    const pinnedSidebar = sidebarPinned.value
    const hardware = player.hardware()
    const currentEpgVersion = epgVersion.value

    const visibleRecents = useMemo(() => recEntries.slice(0, MAX_RAIL), [recEntries])
    const visibleFavs = useMemo(() => favEntries.slice(0, MAX_RAIL), [favEntries])

    const sourceNames = useMemo(() => {
        const map = new Map<string, string>()
        for (const src of sourceList) {
            map.set(src.id, src.name || KIND_LABEL[src.kind])
        }
        return map
    }, [sourceList])

    const sections = useMemo<HomeSection[]>(() => {
        const list: HomeSection[] = ["hero"]
        if (visibleRecents.length > 0) list.push("recents")
        if (sourceList.length > 0) {
            list.push("favs")
            list.push("sources")
        }
        return list
    }, [visibleRecents.length, sourceList.length])

    const [section, setSection] = useState<HomeSection>("hero")
    const [index, setIndex] = useState(0)
    const [clockNow, setClockNow] = useState(() => new Date())
    const [spotlightEpg, setSpotlightEpg] = useState<Program[]>([])
    const [railEpg, setRailEpg] = useState<Record<string, Program | null>>({})
    const [scrollDim, setScrollDim] = useState(0)
    const [homeMuted, setHomeMuted] = useState(true)
    const [mediaProgress, setMediaProgress] = useState<{
        pct: number
        current: string
        total: string
    } | null>(null)

    const heroStageRef = useRef<HTMLDivElement>(null)
    const sectionRefs = useRef<Partial<Record<HomeSection, HTMLElement | null>>>({})
    const itemRefs = useRef<Record<string, HTMLElement | null>>({})
    const chipRefs = useRef<Partial<Record<"live" | "source" | "status", HTMLSpanElement | null>>>(
        {},
    )
    const prevChipLeftRef = useRef<Partial<Record<"live" | "source" | "status", number>>>({})
    const handlerRef = useRef<(dir: Direction) => boolean>(() => false)
    const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const hasStartedPreviewRef = useRef(false)

    const inContent = focusZone.value === "content"
    const isModalOpen = modalOpen.value

    // Ambient living-room clock tick every 30s
    useEffect(() => {
        const timer = setInterval(() => setClockNow(new Date()), 30000)
        return () => clearInterval(timer)
    }, [])

    // Dynamic spotlight follows focused rail channel, falling back to last played or first favorite
    const spotlightEntry = useMemo<ChannelEntry | null>(() => {
        if (section === "recents" && visibleRecents[index]) return visibleRecents[index]
        if (section === "favs" && visibleFavs[index]) return visibleFavs[index]
        if (resumeEntry) {
            return {
                sourceId: resumeEntry.sourceId,
                channel: resumeEntry.channel,
                key: resumeEntry.key,
                updatedAt: 0,
            }
        }
        return visibleFavs[0] ?? null
    }, [section, index, visibleRecents, visibleFavs, resumeEntry])

    const spotlightUrl = spotlightEntry?.channel.url ?? ""
    const spotlightSourceId = spotlightEntry?.sourceId ?? ""
    const spotlightKey = spotlightEntry ? channelKey(spotlightEntry.channel) : ""

    // Track real playback progress for finite preview streams (e.g. VOD/HLS test streams without EPG).
    useEffect(() => {
        if (hardware || !isPreviewing || currentPreviewStatus !== "playing") {
            setMediaProgress(null)
            return
        }
        const videoEl = document.getElementById("videoPlayer") as HTMLVideoElement | null
        if (!videoEl) return
        const sync = () => {
            const dur = videoEl.duration
            const cur = videoEl.currentTime
            if (!Number.isFinite(dur) || dur <= 0 || !Number.isFinite(cur)) {
                setMediaProgress(null)
                return
            }
            const pct = Math.max(0, Math.min(100, (cur / dur) * 100))
            setMediaProgress({
                pct,
                current: formatMediaTime(cur),
                total: formatMediaTime(dur),
            })
        }
        sync()
        const timer = setInterval(sync, 500)
        videoEl.addEventListener("timeupdate", sync)
        return () => {
            clearInterval(timer)
            videoEl.removeEventListener("timeupdate", sync)
        }
    }, [hardware, isPreviewing, currentPreviewStatus, spotlightUrl])

    function measureHeroRect(): PlayerRect | null {
        const el = heroStageRef.current
        if (!el || typeof el.getBoundingClientRect !== "function") return null
        const box = el.getBoundingClientRect()
        if (box.width < 2 || box.height < 2) return null
        const vw = window.innerWidth || 1920
        const vh = window.innerHeight || 1080
        const left = Math.max(0, Math.round(box.left))
        const top = Math.max(0, Math.round(box.top))
        const width = Math.round(box.width)
        const height = Math.round(box.height)
        const rootStyle = document.documentElement.style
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

    function queueForSpotlight() {
        if (recEntries.length > 0) {
            return recEntries.map((item) => ({ sourceId: item.sourceId, channel: item.channel }))
        }
        if (favEntries.length > 0) {
            return favEntries.map((item) => ({ sourceId: item.sourceId, channel: item.channel }))
        }
        if (!spotlightEntry) return []
        return [{ sourceId: spotlightEntry.sourceId, channel: spotlightEntry.channel }]
    }

    // Stop live preview synchronously when leaving Home so audio/video never leaks.
    useLayoutEffect(() => {
        return () => {
            if (previewTimerRef.current !== null) {
                clearTimeout(previewTimerRef.current)
                previewTimerRef.current = null
            }
            hasStartedPreviewRef.current = false
            stopPreview()
        }
    }, [])

    // Keep hero live video rect aligned on resize, sidebar pin changes, and fullscreen exit.
    useLayoutEffect(() => {
        if (isFullscreenOpen || sourceList.length === 0) return
        const sync = () => {
            const rect = measureHeroRect()
            if (previewActive.value) updatePreviewRect(rect)
        }
        sync()
        window.addEventListener("resize", sync)
        const el = heroStageRef.current
        const observer =
            el && typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null
        if (el && observer) observer.observe(el)
        return () => {
            window.removeEventListener("resize", sync)
            observer?.disconnect()
        }
    }, [isFullscreenOpen, isPreviewing, pinnedSidebar, sourceList.length])

    // Start live preview immediately on mount / fullscreen return, debounce switches while browsing.
    useEffect(() => {
        if (previewTimerRef.current !== null) {
            clearTimeout(previewTimerRef.current)
            previewTimerRef.current = null
        }
        if (sourceList.length === 0 || isFullscreenOpen || !spotlightEntry) {
            if (isFullscreenOpen) hasStartedPreviewRef.current = false
            return
        }
        if (
            previewActive.value &&
            isSameChannel(previewItem.value, spotlightEntry.sourceId, spotlightEntry.channel)
        ) {
            return
        }

        const run = () => {
            previewTimerRef.current = null
            hasStartedPreviewRef.current = true
            startPreview(
                spotlightEntry.sourceId,
                spotlightEntry.channel,
                queueForSpotlight(),
                measureHeroRect(),
                homeMuted,
            )
        }

        if (!hasStartedPreviewRef.current) {
            run()
            return
        }

        previewTimerRef.current = setTimeout(run, PREVIEW_SWITCH_DEBOUNCE_MS)
        return () => {
            if (previewTimerRef.current !== null) {
                clearTimeout(previewTimerRef.current)
                previewTimerRef.current = null
            }
        }
    }, [spotlightSourceId, spotlightKey, spotlightUrl, sourceList.length, isFullscreenOpen])

    // Ensure XMLTV guides declared by loaded sources are fetched when landing on Home.
    useEffect(() => {
        for (const src of sourceList) {
            if (src.epgUrl) void ensureEpgLoaded(src.epgUrl, effectiveProxyUrl(src))
        }
    }, [sourceList, proxyUrl.value])

    // Load EPG for the active hero channel (supports Xtream get_short_epg and M3U XMLTV).
    useEffect(() => {
        if (!spotlightEntry) {
            setSpotlightEpg([])
            return
        }
        const source = sourceList.find((src) => src.id === spotlightEntry.sourceId)
        if (source?.epgUrl) {
            const xmltvPrograms = getNowAndNext(
                spotlightEntry.channel,
                source.epgUrl,
                undefined,
                effectiveProxyUrl(source),
            )
            if (xmltvPrograms.length > 0) {
                setSpotlightEpg(xmltvPrograms)
                return
            }
        }
        let cancelled = false
        void loadChannelEpg(spotlightEntry.sourceId, spotlightEntry.channel)
            .then((list) => {
                if (!cancelled) setSpotlightEpg(list)
            })
            .catch(() => {
                if (!cancelled) setSpotlightEpg([])
            })
        return () => {
            cancelled = true
        }
    }, [
        spotlightSourceId,
        spotlightKey,
        spotlightUrl,
        currentEpgVersion,
        sourceList,
        proxyUrl.value,
    ])

    // Lazily fetch current EPG entry for top visible recents and favorites cards.
    const railEpgEntries = useMemo(() => {
        const seen = new Set<string>()
        const list: ChannelEntry[] = []
        for (const item of [
            ...visibleRecents.slice(0, MAX_EPG_PREFETCH),
            ...visibleFavs.slice(0, MAX_EPG_PREFETCH),
        ]) {
            const key = item.channel.url || `${item.sourceId}:${channelKey(item.channel)}`
            if (!key || seen.has(key)) continue
            seen.add(key)
            list.push(item)
        }
        return list
    }, [visibleRecents, visibleFavs])

    useEffect(() => {
        let cancelled = false
        const updates: Record<string, Program | null> = {}
        const pending: ChannelEntry[] = []

        for (const entry of railEpgEntries) {
            const cacheKey = entry.channel.url
            if (!cacheKey) continue
            const source = sourceList.find((src) => src.id === entry.sourceId)
            if (source?.epgUrl) {
                const xmltv = getNowAndNext(
                    entry.channel,
                    source.epgUrl,
                    undefined,
                    effectiveProxyUrl(source),
                )
                if (xmltv.length > 0) {
                    updates[cacheKey] = xmltv[0]
                    continue
                }
            }
            if (!(cacheKey in railEpg)) pending.push(entry)
        }

        if (Object.keys(updates).length > 0) {
            setRailEpg((prev) => ({ ...prev, ...updates }))
        }
        if (pending.length === 0) return

        for (const entry of pending) {
            const cacheKey = entry.channel.url
            void loadChannelEpg(entry.sourceId, entry.channel)
                .then((list) => {
                    if (cancelled) return
                    setRailEpg((prev) => ({ ...prev, [cacheKey]: list[0] ?? null }))
                })
                .catch(() => {
                    if (cancelled) return
                    setRailEpg((prev) => ({ ...prev, [cacheKey]: null }))
                })
        }
        return () => {
            cancelled = true
        }
    }, [railEpgEntries, currentEpgVersion, sourceList, proxyUrl.value])

    function toggleHomeMute(): void {
        const next = !homeMuted
        setHomeMuted(next)
        setPreviewMuted(next)
    }

    function heroButtonCount(): number {
        if (sourceList.length === 0) return 1
        return spotlightEntry ? 4 : 2
    }

    function lengthOf(sec: HomeSection): number {
        if (sec === "hero") return heroButtonCount()
        if (sec === "recents") return visibleRecents.length
        if (sec === "favs") return Math.max(1, visibleFavs.length)
        return sourceList.length
    }

    useEffect(() => {
        if (!sections.includes(section)) {
            setSection("hero")
            setIndex(0)
            return
        }
        const max = Math.max(0, lengthOf(section) - 1)
        if (index > max) setIndex(max)
    }, [
        sections,
        section,
        index,
        visibleRecents.length,
        visibleFavs.length,
        sourceList.length,
        spotlightEntry,
    ])

    useEffect(() => {
        const isCarouselSection =
            section === "recents" ||
            section === "sources" ||
            (section === "favs" && visibleFavs.length > 0)
        if (isCarouselSection) {
            sectionRefs.current[section]?.scrollIntoView?.({ block: "nearest" })
            return
        }
        scrollFocusedIntoView(itemRefs.current[`${section}:${index}`] ?? null)
    }, [section, index, visibleFavs.length])

    useEffect(() => {
        if (isModalOpen) return
        return registerZoneHandler("content", (dir) => handlerRef.current(dir))
    }, [isModalOpen])

    function playFromRecents(i: number) {
        const entry = visibleRecents[i]
        if (!entry) return
        const queue = recEntries.map((item) => ({
            sourceId: item.sourceId,
            channel: item.channel,
        }))
        playChannel(entry.sourceId, entry.channel, queue)
    }

    function playFromFavorites(i: number) {
        const entry = visibleFavs[i]
        if (!entry) return
        const queue = favEntries.map((item) => ({
            sourceId: item.sourceId,
            channel: item.channel,
        }))
        playChannel(entry.sourceId, entry.channel, queue)
    }

    function playSpotlight() {
        if (!spotlightEntry) return
        playChannel(spotlightEntry.sourceId, spotlightEntry.channel, queueForSpotlight())
    }

    function openSourceInLiveTv(id: string) {
        selectSource(id)
        focusContent("tv")
    }

    handlerRef.current = (dir: Direction): boolean => {
        if (dir === "back") return false

        const len = lengthOf(section)
        if (dir === "left") {
            if (index === 0) return false
            setIndex((prev) => Math.max(0, prev - 1))
            return true
        }
        if (dir === "right") {
            setIndex((prev) => Math.min(Math.max(0, len - 1), prev + 1))
            return true
        }
        if (dir === "up") {
            const secIdx = sections.indexOf(section)
            if (secIdx <= 0) return true
            const prevSec = sections[secIdx - 1]
            setSection(prevSec)
            setIndex((prev) => Math.min(prev, Math.max(0, lengthOf(prevSec) - 1)))
            return true
        }
        if (dir === "down") {
            const secIdx = sections.indexOf(section)
            if (secIdx < 0 || secIdx >= sections.length - 1) return true
            const nextSec = sections[secIdx + 1]
            setSection(nextSec)
            setIndex((prev) => Math.min(prev, Math.max(0, lengthOf(nextSec) - 1)))
            return true
        }
        if (dir === "select") {
            if (section === "hero") {
                if (sourceList.length === 0) {
                    focusContent("sources")
                } else if (spotlightEntry) {
                    if (index === 0) playSpotlight()
                    else if (index === 1) focusContent("tv")
                    else if (index === 2)
                        toggleFavorite(spotlightEntry.sourceId, spotlightEntry.channel)
                    else toggleHomeMute()
                } else {
                    if (index === 0) focusContent("tv")
                    else focusContent("sources")
                }
                return true
            }
            if (section === "recents") {
                playFromRecents(index)
                return true
            }
            if (section === "favs") {
                if (visibleFavs.length > 0) playFromFavorites(index)
                else focusContent("tv")
                return true
            }
            if (section === "sources") {
                const target = sourceList[index]
                if (target) openSourceInLiveTv(target.id)
                return true
            }
        }
        return true
    }

    const { time: clockTime, date: clockDate } = formatNowClock(clockNow)

    if (sourceList.length === 0) {
        return (
            <div class="relative flex h-full w-full flex-col justify-end px-14 pb-20">
                <div class="absolute top-12 right-14 text-right select-none">
                    <div class="font-display text-[28px] font-medium tracking-[-0.02em] tabular-nums text-text/92">
                        {clockTime}
                    </div>
                    <div class="text-[13px] text-text-2">{clockDate}</div>
                </div>
                <div class="max-w-[680px]">
                    <h1 class="font-display text-[56px] font-semibold tracking-[-0.03em] leading-[1.06] text-text drop-shadow-[0_12px_36px_rgba(0,0,0,0.55)]">
                        Welcome to VexonTV
                    </h1>
                    <p class="mt-4 max-w-[540px] text-[21px] leading-[1.5] tracking-[-0.02em] text-text-2">
                        Connect your first M3U playlist, Xtream account or Stalker portal to start
                        watching.
                    </p>
                    <div class="mt-9 flex items-center gap-4">
                        <button
                            ref={(el) => {
                                itemRefs.current["hero:0"] = el
                            }}
                            type="button"
                            data-focused={
                                inContent && section === "hero" && index === 0 ? "true" : undefined
                            }
                            onClick={() => focusContent("sources")}
                            class={cn(
                                "tv-pill-primary inline-flex h-14 items-center gap-3 rounded-full border pl-8 pr-3.5 text-[18px] font-medium tracking-[-0.02em] cursor-pointer transition-[transform,background-color,color,border-color,box-shadow] duration-[180ms] ease-[var(--ease-tv)]",
                                inContent && section === "hero" && index === 0 && "tv-pill-focused",
                            )}
                        >
                            <span>Go to Sources</span>
                            <span class="flex h-9 w-9 items-center justify-center rounded-full bg-current/12">
                                <Layers size={17} />
                            </span>
                        </button>
                    </div>
                </div>
            </div>
        )
    }

    const activeSourceObj =
        sourceList.find((src) => src.id === currentSourceId) ?? sourceList[0] ?? null
    const activeSourceName = activeSourceObj
        ? activeSourceObj.name || KIND_LABEL[activeSourceObj.kind]
        : null
    const activeSourceStatus = activeSourceObj ? statusMap[activeSourceObj.id] : undefined
    const activeSourceCount =
        activeSourceObj && activeSourceStatus?.status === "ready"
            ? (activeSourceStatus.count ?? channelsMap[activeSourceObj.id]?.length ?? 0)
            : activeSourceObj
              ? (channelsMap[activeSourceObj.id]?.length ?? 0)
              : 0

    const totalLoaded = Object.values(channelsMap).reduce((sum, list) => sum + list.length, 0)
    const spotlightSourceName = spotlightEntry
        ? sourceNames.get(spotlightEntry.sourceId)
        : undefined
    const spotlightSaved = spotlightEntry
        ? isFavorite(spotlightEntry.sourceId, spotlightEntry.channel)
        : false
    const spotlightIsCurrentPreview =
        spotlightEntry !== null &&
        isPreviewing &&
        isSameChannel(activePreview, spotlightEntry.sourceId, spotlightEntry.channel)
    const isLiveVideoVisible = spotlightIsCurrentPreview && currentPreviewStatus === "playing"
    const engineLabel = hardware ? "AVPlay" : (activeEngineLabel.value ?? "Web")

    const epgNow = spotlightEpg[0] ?? null
    const epgNext = spotlightEpg[1] ?? null
    const epgProgress = programProgress(epgNow)
    const spotlightSectionLabel =
        section === "recents" || section === "favs" ? "Spotlight" : "Continue watching"
    const heroMetaParts = [
        spotlightEntry?.channel.group || "Live TV",
        spotlightSectionLabel,
        spotlightSourceName,
        epgNow?.start
            ? `${formatProgramClock(epgNow.start)} – ${formatProgramClock(epgNow.end)}`
            : null,
    ].filter((part): part is string => Boolean(part))
    const heroChannelKey = `${spotlightSourceId}:${spotlightKey}`
    const heroSubtitleText = `${epgNow?.title ? `${epgNow.title} · ` : ""}${heroMetaParts.join(" · ")}`
    const liveChipState =
        spotlightIsCurrentPreview && currentPreviewStatus === "error"
            ? "error"
            : isLiveVideoVisible
              ? "playing"
              : "idle"
    const statusChipKey =
        spotlightIsCurrentPreview && currentPreviewStatus === "opening"
            ? "opening"
            : isLiveVideoVisible
              ? `engine:${engineLabel}`
              : spotlightIsCurrentPreview && currentPreviewStatus === "error"
                ? `error:${currentPreviewError || "Preview failed"}`
                : "none"

    // Persistent chip layout FLIP: when source/live/status chip widths change, glide siblings smoothly.
    useLayoutEffect(() => {
        const ids: Array<"live" | "source" | "status"> = ["live", "source", "status"]
        const canFlip = supportsWebAnimations() && !isReducedMotion()
        const handles: Array<{ stop: () => void }> = []

        for (const id of ids) {
            const el = chipRefs.current[id]
            if (!el) {
                delete prevChipLeftRef.current[id]
                continue
            }
            const rect = el.getBoundingClientRect()
            const prevLeft = prevChipLeftRef.current[id]
            prevChipLeftRef.current[id] = rect.left
            if (!canFlip || prevLeft === undefined) continue
            const dx = prevLeft - rect.left
            if (Math.abs(dx) < 1) continue
            handles.push(
                motionAnimate(
                    el,
                    { transform: [`translate3d(${dx}px, 0, 0)`, "translate3d(0, 0, 0)"] },
                    { duration: 0.44, ease: TV_EASE },
                ),
            )
        }

        return () => {
            for (const handle of handles) handle.stop()
        }
    }, [liveChipState, spotlightSourceName, statusChipKey])

    return (
        <div class="relative h-full w-full overflow-hidden">
            {/* Fixed upper-right live preview stage anchor (AVPlay & web/dev video align to this rect) */}
            <div
                id="homePreviewStage"
                ref={heroStageRef}
                aria-hidden="true"
                class="pointer-events-none absolute top-0 right-0 left-[30%] z-0 h-[56%] max-h-[600px] min-h-[340px]"
            >
                {/* Fallback logo artwork visible until the live video paints */}
                <div
                    class={cn(
                        "flex h-full w-full items-center justify-end pr-[10%] pb-[8%] transition-opacity duration-[350ms] ease-[var(--ease-tv)]",
                        isLiveVideoVisible ? "opacity-0" : "opacity-100",
                    )}
                >
                    {spotlightEntry && (
                        <div class="relative flex flex-col items-center justify-center">
                            <div
                                aria-hidden="true"
                                class="pointer-events-none absolute h-[340px] w-[340px] rounded-full"
                                style={{
                                    backgroundImage:
                                        "radial-gradient(circle, rgba(255, 255, 255, 0.1) 0%, rgba(255, 255, 255, 0.02) 44%, transparent 74%)",
                                }}
                            />
                            <TileArt
                                src={spotlightEntry.channel.logo}
                                name={spotlightEntry.channel.name}
                                large
                            />
                        </div>
                    )}
                </div>
            </div>

            {/* Progressive darken overlay when scrolling down into Favorites & Sources */}
            {scrollDim > 0 && (
                <div
                    aria-hidden="true"
                    class="pointer-events-none absolute inset-0 z-[2] transition-opacity duration-[160ms]"
                    style={{
                        backgroundColor: "var(--t-bg, #07090d)",
                        opacity: scrollDim,
                    }}
                />
            )}

            <div
                class="tv-scroll relative z-10 h-full w-full overflow-y-auto overflow-x-hidden"
                onScroll={(e) => {
                    const top = (e.currentTarget as HTMLDivElement).scrollTop
                    const next = Math.min(0.92, Math.max(0, top / 260))
                    setScrollDim(next)
                }}
            >
                <div class="relative flex min-h-full w-full flex-col">
                    {/* Hero Stage */}
                    <section
                        aria-label={spotlightEntry ? "Continue watching" : "Quick start"}
                        class="relative flex min-h-[420px] lg:min-h-[456px] flex-col justify-between px-14 pt-8 pb-10"
                    >
                        {/* Top Status Bar: active source pill + clock */}
                        <header class="flex items-start justify-end gap-6 select-none">
                            <div class="flex items-center gap-4">
                                {activeSourceName && (
                                    <div class="inline-flex h-10 items-center gap-2 rounded-full border border-line-2 bg-panel px-4 text-[13px] font-medium text-text backdrop-blur-md">
                                        <span
                                            aria-hidden="true"
                                            class={cn(
                                                "h-2 w-2 rounded-full",
                                                activeSourceStatus?.status === "error"
                                                    ? "bg-danger"
                                                    : "bg-ok",
                                            )}
                                        />
                                        <span class="max-w-[180px] truncate">
                                            {activeSourceName}
                                        </span>
                                        {activeSourceCount > 0 && (
                                            <span class="tabular-nums text-text-2">
                                                · {activeSourceCount.toLocaleString()} ch
                                            </span>
                                        )}
                                    </div>
                                )}
                                <div class="text-right drop-shadow-[0_2px_10px_rgba(0,0,0,0.55)]">
                                    <div class="font-display text-[26px] font-semibold tracking-[-0.02em] tabular-nums leading-none text-text">
                                        {clockTime}
                                    </div>
                                    <div class="mt-1 text-[12px] text-text-2">{clockDate}</div>
                                </div>
                            </div>
                        </header>

                        {spotlightEntry ? (
                            <div class="mt-8 w-full max-w-[680px]">
                                {/* Fixed-height [chips + title] group: slack stays above the chips so 1-line titles never leave a gap below the chips */}
                                <div
                                    data-testid="home-hero-header-slot"
                                    class="flex h-[136px] lg:h-[152px] w-full flex-col justify-end"
                                >
                                    {/* Fixed-height persistent status chips (FLIP position + clipped text replace) */}
                                    <div class="flex h-7 shrink-0 flex-nowrap items-center gap-2 overflow-hidden">
                                        <span
                                            ref={(el) => {
                                                chipRefs.current.live = el
                                            }}
                                            data-testid="home-hero-live-chip"
                                            class={cn(
                                                "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[12px] font-semibold leading-tight tracking-[-0.01em] whitespace-nowrap will-change-transform transition-[background-color,border-color,color] duration-[420ms] ease-[var(--ease-tv)]",
                                                liveChipState === "error"
                                                    ? "border-danger/35 bg-gradient-to-r from-danger/20 via-danger/10 to-transparent text-danger"
                                                    : liveChipState === "playing"
                                                      ? "border-live/60 bg-live text-white"
                                                      : "border-live/35 bg-gradient-to-r from-live/25 via-live/12 to-transparent text-text",
                                            )}
                                        >
                                            <span
                                                class={cn(
                                                    "h-1.5 w-1.5 shrink-0 rounded-full transition-colors duration-[420ms] ease-[var(--ease-tv)]",
                                                    liveChipState === "error"
                                                        ? "bg-danger"
                                                        : liveChipState === "playing"
                                                          ? "bg-white"
                                                          : "bg-live",
                                                )}
                                            />
                                            <MotionReplace
                                                replaceKey={
                                                    liveChipState === "error" ? "error" : "live"
                                                }
                                                inline
                                                clip
                                                yOffset={8}
                                                exitDuration={0.3}
                                                enterDuration={0.42}
                                                enterDelay={0.04}
                                                slotClass="items-center"
                                            >
                                                <span>
                                                    {liveChipState === "error"
                                                        ? "Unavailable"
                                                        : "Live"}
                                                </span>
                                            </MotionReplace>
                                        </span>

                                        {spotlightSourceName && (
                                            <span
                                                ref={(el) => {
                                                    chipRefs.current.source = el
                                                }}
                                                data-testid="home-hero-source-chip"
                                                class="inline-flex max-w-[200px] shrink-0 items-center rounded-full border border-accent/30 bg-gradient-to-r from-accent/18 via-accent/8 to-transparent px-2.5 py-0.5 text-[12px] font-semibold leading-tight tracking-[-0.01em] text-text whitespace-nowrap will-change-transform"
                                            >
                                                <MotionReplace
                                                    replaceKey={spotlightSourceName}
                                                    inline
                                                    clip
                                                    yOffset={8}
                                                    exitDuration={0.3}
                                                    enterDuration={0.44}
                                                    enterDelay={0.05}
                                                    class="min-w-0 max-w-full"
                                                    slotClass="min-w-0 max-w-full items-center"
                                                >
                                                    <span class="truncate">
                                                        {spotlightSourceName}
                                                    </span>
                                                </MotionReplace>
                                            </span>
                                        )}

                                        <span
                                            ref={(el) => {
                                                chipRefs.current.status = el
                                            }}
                                            class={cn(
                                                "inline-flex min-w-0 shrink-0 items-center will-change-transform transition-opacity duration-[380ms] ease-[var(--ease-tv)]",
                                                statusChipKey === "none"
                                                    ? "pointer-events-none opacity-0"
                                                    : "opacity-100",
                                            )}
                                        >
                                            <MotionReplace
                                                replaceKey={statusChipKey}
                                                inline
                                                clip
                                                yOffset={8}
                                                exitDuration={0.3}
                                                enterDuration={0.44}
                                                enterDelay={0.06}
                                                slotClass="items-center"
                                            >
                                                {spotlightIsCurrentPreview &&
                                                currentPreviewStatus === "opening" ? (
                                                    <span class="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line-2 bg-panel/80 px-2.5 py-0.5 text-[12px] font-medium leading-tight text-text-2 backdrop-blur-md whitespace-nowrap">
                                                        <span class="h-2.5 w-2.5 animate-spin rounded-full border-[1.5px] border-text-3 border-t-accent" />
                                                        Buffering…
                                                    </span>
                                                ) : isLiveVideoVisible ? (
                                                    <span class="inline-flex shrink-0 items-center rounded-full border border-line-2 bg-panel/80 px-2.5 py-0.5 text-[12px] font-medium leading-tight text-text-2 backdrop-blur-md whitespace-nowrap">
                                                        {engineLabel}
                                                    </span>
                                                ) : spotlightIsCurrentPreview &&
                                                  currentPreviewStatus === "error" ? (
                                                    <span class="inline-flex max-w-[260px] shrink-0 items-center gap-1 rounded-full border border-danger/35 bg-gradient-to-r from-danger/18 via-danger/8 to-transparent px-2.5 py-0.5 text-[12px] font-medium leading-tight text-danger">
                                                        <AlertCircle size={12} class="shrink-0" />
                                                        <span class="truncate">
                                                            {currentPreviewError ||
                                                                "Preview failed"}
                                                        </span>
                                                    </span>
                                                ) : (
                                                    <span class="sr-only" />
                                                )}
                                            </MotionReplace>
                                        </span>
                                    </div>

                                    {/* Natural 1–2 line title anchored at bottom of the fixed header slot */}
                                    <SplitTextReveal
                                        textKey={heroChannelKey}
                                        text={spotlightEntry.channel.name}
                                        testId="home-hero-title-slot"
                                        class="mt-3 max-h-[96px] lg:max-h-[112px] shrink-0"
                                        slotClass="flex h-full items-end"
                                        textClass="font-display line-clamp-2 w-full text-[42px] lg:text-[52px] font-semibold tracking-[-0.03em] leading-[1.06] text-text drop-shadow-[0_12px_36px_rgba(0,0,0,0.65)]"
                                        staggerStep={0.048}
                                        startDelay={0.08}
                                        enterDuration={0.56}
                                        exitDuration={0.36}
                                    />
                                </div>

                                <MotionReplace
                                    replaceKey={`${heroChannelKey}:${epgNow?.title ?? ""}`}
                                    clip
                                    yOffset={14}
                                    exitDuration={0.32}
                                    enterDuration={0.5}
                                    enterDelay={0.12}
                                    class="mt-2 h-6"
                                    slotClass="flex h-full items-center"
                                >
                                    <p class="truncate text-[16px] text-text-2 drop-shadow-[0_2px_10px_rgba(0,0,0,0.5)]">
                                        {heroSubtitleText}
                                    </p>
                                </MotionReplace>

                                {/* Reserved progress / up-next slot so EPG updates never shift hero CTAs or shelves */}
                                <div
                                    data-testid="home-hero-progress-slot"
                                    class="mt-3 flex h-[44px] max-w-[440px] flex-col justify-center"
                                >
                                    {(epgProgress !== null || mediaProgress !== null) && (
                                        <div class="flex items-center gap-3">
                                            <div class="h-[4px] flex-1 overflow-hidden rounded-full bg-surface-3">
                                                <div
                                                    class="h-full rounded-full bg-accent transition-[width] duration-300"
                                                    style={{
                                                        width: `${epgProgress ?? mediaProgress?.pct ?? 0}%`,
                                                    }}
                                                />
                                            </div>
                                            {epgProgress === null && mediaProgress && (
                                                <span class="shrink-0 text-[12px] font-medium tabular-nums text-text-2">
                                                    {mediaProgress.current} / {mediaProgress.total}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                    {epgNext && (
                                        <p class="mt-1.5 truncate text-[13px] text-text-2">
                                            Up next: {epgNext.title}
                                        </p>
                                    )}
                                </div>

                                <div class="mt-6 flex h-12 items-center gap-3">
                                    <button
                                        ref={(el) => {
                                            itemRefs.current["hero:0"] = el
                                        }}
                                        type="button"
                                        data-focused={
                                            inContent && section === "hero" && index === 0
                                                ? "true"
                                                : undefined
                                        }
                                        onClick={() => {
                                            setSection("hero")
                                            setIndex(0)
                                            playSpotlight()
                                        }}
                                        class={cn(
                                            "tv-pill-primary inline-flex h-12 items-center gap-2.5 rounded-full border px-6 text-[16px] font-medium tracking-[-0.015em] whitespace-nowrap cursor-pointer transition-[transform,background-color,color,border-color,box-shadow] duration-[180ms] ease-[var(--ease-tv)]",
                                            inContent &&
                                                section === "hero" &&
                                                index === 0 &&
                                                "tv-pill-focused",
                                        )}
                                    >
                                        <span>
                                            {section === "recents" || section === "favs"
                                                ? "Watch"
                                                : "Resume"}
                                        </span>
                                        <Play size={14} class="fill-current translate-x-[0.5px]" />
                                    </button>
                                    <button
                                        ref={(el) => {
                                            itemRefs.current["hero:1"] = el
                                        }}
                                        type="button"
                                        data-focused={
                                            inContent && section === "hero" && index === 1
                                                ? "true"
                                                : undefined
                                        }
                                        onClick={() => {
                                            setSection("hero")
                                            setIndex(1)
                                            focusContent("tv")
                                        }}
                                        class={cn(
                                            "inline-flex h-12 items-center gap-2 rounded-full border border-line-2 bg-panel/80 px-5 text-[16px] font-medium tracking-[-0.015em] text-text whitespace-nowrap backdrop-blur-md cursor-pointer transition-[transform,background-color,color,border-color,box-shadow] duration-[180ms] ease-[var(--ease-tv)]",
                                            inContent &&
                                                section === "hero" &&
                                                index === 1 &&
                                                "tv-pill-focused",
                                        )}
                                    >
                                        <Tv size={16} />
                                        <span>Live TV</span>
                                    </button>
                                    <button
                                        ref={(el) => {
                                            itemRefs.current["hero:2"] = el
                                        }}
                                        type="button"
                                        data-focused={
                                            inContent && section === "hero" && index === 2
                                                ? "true"
                                                : undefined
                                        }
                                        aria-label={
                                            spotlightSaved
                                                ? "Remove from favorites"
                                                : "Add to favorites"
                                        }
                                        onClick={() => {
                                            setSection("hero")
                                            setIndex(2)
                                            toggleFavorite(
                                                spotlightEntry.sourceId,
                                                spotlightEntry.channel,
                                            )
                                        }}
                                        class={cn(
                                            "inline-flex h-12 w-12 items-center justify-center rounded-full border border-line-2 bg-panel/80 backdrop-blur-md cursor-pointer transition-[transform,background-color,color,border-color,box-shadow] duration-[180ms] ease-[var(--ease-tv)]",
                                            spotlightSaved ? "text-accent" : "text-text/90",
                                            inContent &&
                                                section === "hero" &&
                                                index === 2 &&
                                                "tv-pill-focused",
                                        )}
                                    >
                                        <Heart
                                            size={17}
                                            class={spotlightSaved ? "fill-current" : ""}
                                        />
                                    </button>
                                    <button
                                        ref={(el) => {
                                            itemRefs.current["hero:3"] = el
                                        }}
                                        type="button"
                                        data-focused={
                                            inContent && section === "hero" && index === 3
                                                ? "true"
                                                : undefined
                                        }
                                        aria-label={
                                            isPreviewMuted ? "Unmute preview" : "Mute preview"
                                        }
                                        aria-pressed={isPreviewMuted}
                                        onClick={() => {
                                            setSection("hero")
                                            setIndex(3)
                                            toggleHomeMute()
                                        }}
                                        class={cn(
                                            "inline-flex h-12 w-12 items-center justify-center rounded-full border border-line-2 bg-panel/80 backdrop-blur-md cursor-pointer transition-[transform,background-color,color,border-color,box-shadow] duration-[180ms] ease-[var(--ease-tv)]",
                                            isPreviewMuted ? "text-text-2" : "text-text",
                                            inContent &&
                                                section === "hero" &&
                                                index === 3 &&
                                                "tv-pill-focused",
                                        )}
                                    >
                                        {isPreviewMuted ? (
                                            <VolumeX size={17} />
                                        ) : (
                                            <Volume2 size={17} />
                                        )}
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div class="mt-8 max-w-[740px]">
                                <h1 class="font-display text-[56px] lg:text-[64px] font-semibold tracking-[-0.03em] leading-[1.04] text-text drop-shadow-[0_12px_36px_rgba(0,0,0,0.55)]">
                                    Your TV, live.
                                </h1>
                                <p class="mt-3.5 text-[21px] leading-[1.45] tracking-[-0.02em] text-text-2">
                                    {sourceList.length}{" "}
                                    {sourceList.length === 1 ? "source" : "sources"} ready
                                    {totalLoaded > 0
                                        ? ` · ${totalLoaded.toLocaleString()} live channels loaded`
                                        : ""}
                                </p>
                                <div class="mt-7 flex items-center gap-3.5">
                                    <button
                                        ref={(el) => {
                                            itemRefs.current["hero:0"] = el
                                        }}
                                        type="button"
                                        data-focused={
                                            inContent && section === "hero" && index === 0
                                                ? "true"
                                                : undefined
                                        }
                                        onClick={() => {
                                            setSection("hero")
                                            setIndex(0)
                                            focusContent("tv")
                                        }}
                                        class={cn(
                                            "tv-pill-primary inline-flex h-12 items-center gap-2.5 rounded-full border px-6 text-[16px] font-medium tracking-[-0.015em] whitespace-nowrap cursor-pointer transition-[transform,background-color,color,border-color,box-shadow] duration-[180ms] ease-[var(--ease-tv)]",
                                            inContent &&
                                                section === "hero" &&
                                                index === 0 &&
                                                "tv-pill-focused",
                                        )}
                                    >
                                        <span>Open Live TV</span>
                                        <Play size={14} class="fill-current translate-x-[0.5px]" />
                                    </button>
                                    <button
                                        ref={(el) => {
                                            itemRefs.current["hero:1"] = el
                                        }}
                                        type="button"
                                        data-focused={
                                            inContent && section === "hero" && index === 1
                                                ? "true"
                                                : undefined
                                        }
                                        onClick={() => {
                                            setSection("hero")
                                            setIndex(1)
                                            focusContent("sources")
                                        }}
                                        class={cn(
                                            "inline-flex h-12 items-center gap-2 rounded-full border border-line-2 bg-panel/80 px-5 text-[16px] font-medium tracking-[-0.015em] text-text whitespace-nowrap backdrop-blur-md cursor-pointer transition-[transform,background-color,color,border-color,box-shadow] duration-[180ms] ease-[var(--ease-tv)]",
                                            inContent &&
                                                section === "hero" &&
                                                index === 1 &&
                                                "tv-pill-focused",
                                        )}
                                    >
                                        <Layers size={16} />
                                        <span>Manage Sources</span>
                                    </button>
                                </div>
                            </div>
                        )}
                    </section>

                    {/* Shelves */}
                    <div class="flex flex-col gap-7 pb-14">
                        {visibleRecents.length > 0 && (
                            <section
                                ref={(el) => {
                                    sectionRefs.current.recents = el
                                }}
                                aria-label="Recents"
                                class="flex flex-col gap-3"
                            >
                                <div class="flex items-center justify-between px-14">
                                    <h2 class="font-display flex items-center gap-2 text-[20px] font-semibold tracking-[-0.02em] text-text drop-shadow-[0_2px_8px_rgba(0,0,0,0.5)]">
                                        <Clock size={17} class="text-text-2" />
                                        Continue watching
                                    </h2>
                                    <span class="text-[13px] tabular-nums text-text-3">
                                        {recEntries.length}
                                    </span>
                                </div>
                                <ShelfCarousel
                                    focusedIndex={inContent && section === "recents" ? index : null}
                                    itemCount={visibleRecents.length}
                                    gapClass="gap-5"
                                    verticalBleedClass="py-4 -my-4"
                                    testId="home-recents-carousel"
                                >
                                    {visibleRecents.map((entry, i) => (
                                        <ContinueWatchingCard
                                            key={`${entry.sourceId}:${channelKey(entry.channel)}`}
                                            entry={entry}
                                            sourceName={sourceNames.get(entry.sourceId)}
                                            program={railEpg[entry.channel.url]}
                                            focused={
                                                inContent && section === "recents" && index === i
                                            }
                                            isPlayingNow={
                                                isPreviewing &&
                                                isSameChannel(
                                                    activePreview,
                                                    entry.sourceId,
                                                    entry.channel,
                                                )
                                            }
                                            isFav={isFavorite(entry.sourceId, entry.channel)}
                                            buttonRef={(el) => {
                                                itemRefs.current[`recents:${i}`] = el
                                            }}
                                            onSelect={() => {
                                                setSection("recents")
                                                setIndex(i)
                                                playFromRecents(i)
                                            }}
                                        />
                                    ))}
                                </ShelfCarousel>
                            </section>
                        )}

                        <section
                            ref={(el) => {
                                sectionRefs.current.favs = el
                            }}
                            aria-label="Favorites"
                            class="flex flex-col gap-3"
                        >
                            <div class="flex items-center justify-between px-14">
                                <h2 class="font-display flex items-center gap-2 text-[20px] font-semibold tracking-[-0.02em] text-text">
                                    <Star
                                        size={17}
                                        class={cn(
                                            visibleFavs.length > 0
                                                ? "fill-current text-warn"
                                                : "text-text-2",
                                        )}
                                    />
                                    {visibleFavs.length > 0 ? "Favorites · Live now" : "Favorites"}
                                </h2>
                                {favEntries.length > 0 && (
                                    <span class="text-[13px] tabular-nums text-text-3">
                                        {favEntries.length}
                                    </span>
                                )}
                            </div>
                            {visibleFavs.length > 0 ? (
                                <ShelfCarousel
                                    focusedIndex={inContent && section === "favs" ? index : null}
                                    itemCount={visibleFavs.length}
                                    gapClass="gap-4"
                                    verticalBleedClass="py-3.5 -my-3.5"
                                    testId="home-favs-carousel"
                                >
                                    {visibleFavs.map((entry, i) => (
                                        <FavoriteCompactCard
                                            key={`${entry.sourceId}:${channelKey(entry.channel)}`}
                                            entry={entry}
                                            sourceName={sourceNames.get(entry.sourceId)}
                                            program={railEpg[entry.channel.url]}
                                            focused={inContent && section === "favs" && index === i}
                                            buttonRef={(el) => {
                                                itemRefs.current[`favs:${i}`] = el
                                            }}
                                            onSelect={() => {
                                                setSection("favs")
                                                setIndex(i)
                                                playFromFavorites(i)
                                            }}
                                        />
                                    ))}
                                </ShelfCarousel>
                            ) : (
                                <div class="px-14 py-1">
                                    <button
                                        ref={(el) => {
                                            itemRefs.current["favs:0"] = el
                                        }}
                                        type="button"
                                        data-focused={
                                            inContent && section === "favs" && index === 0
                                                ? "true"
                                                : undefined
                                        }
                                        onClick={() => {
                                            setSection("favs")
                                            setIndex(0)
                                            focusContent("tv")
                                        }}
                                        class={cn(
                                            "tv-card flex w-full max-w-[520px] items-center gap-4 p-5 text-left text-text cursor-pointer shadow-[0_8px_24px_rgba(0,0,0,0.28)]",
                                            inContent &&
                                                section === "favs" &&
                                                index === 0 &&
                                                "tv-card-focused scale-[1.02]",
                                        )}
                                    >
                                        <span
                                            aria-hidden="true"
                                            class={cn(
                                                "flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-line bg-surface-2 text-warn",
                                                inContent &&
                                                    section === "favs" &&
                                                    index === 0 &&
                                                    "border-accent/40 bg-accent-soft text-accent",
                                            )}
                                        >
                                            <Star size={19} />
                                        </span>
                                        <span class="min-w-0 flex-1">
                                            <span class="block text-[16px] font-semibold tracking-[-0.015em]">
                                                Add favorites for quick access
                                            </span>
                                            <span class="mt-0.5 block text-[13px] text-text-2">
                                                Open Live TV and star the channels you watch most.
                                            </span>
                                        </span>
                                    </button>
                                </div>
                            )}
                        </section>

                        {/* Sources compact shelf */}
                        <section
                            ref={(el) => {
                                sectionRefs.current.sources = el
                            }}
                            aria-label="Your sources"
                            class="flex flex-col gap-3"
                        >
                            <div class="flex items-center justify-between px-14">
                                <h2 class="font-display flex items-center gap-2 text-[20px] font-semibold tracking-[-0.02em] text-text">
                                    <Layers size={17} class="text-text-2" />
                                    Your sources
                                </h2>
                                <span class="text-[13px] tabular-nums text-text-3">
                                    {sourceList.length}
                                </span>
                            </div>
                            <ShelfCarousel
                                focusedIndex={inContent && section === "sources" ? index : null}
                                itemCount={sourceList.length}
                                gapClass="gap-4"
                                verticalBleedClass="py-3.5 -my-3.5"
                                testId="home-sources-carousel"
                            >
                                {sourceList.map((src, i) => {
                                    const focused =
                                        inContent && section === "sources" && index === i
                                    const isActive = src.id === currentSourceId
                                    const st = statusMap[src.id]
                                    const detailText =
                                        st?.status === "ready"
                                            ? `${(st.count ?? 0).toLocaleString()} ch`
                                            : st?.status === "loading"
                                              ? (st.progress?.label ?? "Loading")
                                              : st?.status === "error"
                                                ? "Error · Retry"
                                                : isActive
                                                  ? "Ready"
                                                  : "Open"
                                    return (
                                        <button
                                            key={src.id}
                                            ref={(el) => {
                                                itemRefs.current[`sources:${i}`] = el
                                            }}
                                            type="button"
                                            data-focused={focused ? "true" : undefined}
                                            onClick={() => {
                                                setSection("sources")
                                                setIndex(i)
                                                openSourceInLiveTv(src.id)
                                            }}
                                            class={cn(
                                                "tv-card flex h-[78px] w-[304px] xl:w-[328px] shrink-0 items-center justify-between gap-3.5 px-4 py-3 text-left outline-none cursor-pointer shadow-[0_10px_26px_rgba(0,0,0,0.34)]",
                                                isActive && !focused && "border-accent/55",
                                                focused && "tv-card-focused",
                                            )}
                                        >
                                            <span class="min-w-0 flex-1">
                                                <span
                                                    class={cn(
                                                        "block truncate text-[16px] leading-[22px] font-semibold tracking-[-0.015em]",
                                                        focused ? "text-text" : "text-text/92",
                                                    )}
                                                >
                                                    {src.name || KIND_LABEL[src.kind]}
                                                </span>
                                                <span class="mt-0.5 block truncate text-[13px] leading-[18px] tabular-nums text-text-2">
                                                    <span class="font-medium text-accent">
                                                        {KIND_LABEL[src.kind]}
                                                    </span>
                                                    {` · ${detailText}`}
                                                </span>
                                            </span>
                                            {isActive && (
                                                <span class="inline-flex shrink-0 items-center gap-1 rounded-full border border-ok/35 bg-gradient-to-r from-ok/20 via-ok/10 to-transparent px-2.5 py-0.5 text-[12px] font-semibold leading-tight tracking-[-0.01em] text-ok">
                                                    <span class="h-1.5 w-1.5 rounded-full bg-ok" />
                                                    Active
                                                </span>
                                            )}
                                        </button>
                                    )
                                })}
                            </ShelfCarousel>
                        </section>
                    </div>
                </div>
            </div>
        </div>
    )
}
