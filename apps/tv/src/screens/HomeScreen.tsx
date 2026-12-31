import { Clock, Heart, Layers, Play, Star, Tv } from "lucide-preact"
import { useEffect, useMemo, useRef, useState } from "preact/hooks"
import { api } from "../core/api"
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
    favorites,
    isFavorite,
    lastPlayed,
    recents,
    toggleFavorite,
    type ChannelEntry,
} from "../core/library"
import { formatProgramClock, playChannel, programProgress } from "../core/playback"
import {
    activeSourceId,
    channelsBySource,
    selectSource,
    sources,
    sourceStatus,
} from "../core/sources"
import { cn } from "../lib/cn"
import type { Program, SourceKind } from "../types/domain"

type HomeSection = "hero" | "recents" | "favs" | "sources"

const KIND_LABEL: Record<SourceKind, string> = {
    m3u: "M3U",
    xtream: "Xtream",
    stalker: "Stalker",
}

const MAX_RAIL = 16

function formatNowClock(now: Date): { time: string; date: string } {
    const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })
    const date = now.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })
    return { time, date }
}

function TileArt({ src, name }: { src?: string; name: string }) {
    const [broken, setBroken] = useState(false)
    const showImage = Boolean(src) && !broken
    const initials = name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w.charAt(0).toUpperCase())
        .join("")

    return showImage ? (
        <img
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
            class="max-h-[56%] max-w-[68%] object-contain drop-shadow-[0_10px_24px_rgba(0,0,0,0.55)]"
        />
    ) : (
        <span class="font-display text-[30px] font-semibold tracking-[-0.04em] text-white/70">
            {initials || "TV"}
        </span>
    )
}

function ChannelShelfCard({
    entry,
    sourceName,
    focused,
    isFav,
    buttonRef,
    onSelect,
}: {
    entry: ChannelEntry
    sourceName?: string
    focused: boolean
    isFav: boolean
    buttonRef: (el: HTMLButtonElement | null) => void
    onSelect: () => void
}) {
    return (
        <button
            ref={buttonRef}
            type="button"
            onClick={onSelect}
            class="group flex w-[256px] shrink-0 flex-col gap-2.5 text-left outline-none"
        >
            <div
                class={cn(
                    "relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-[18px] bg-gradient-to-br from-[#172030]/90 via-[#0d1420]/92 to-[#070b12]/96 transition-[transform,box-shadow,filter] duration-[220ms] ease-[var(--ease-tv)]",
                    focused
                        ? "scale-[1.045] brightness-110 shadow-[inset_0_0_0_2.5px_rgba(244,247,251,0.94),0_20px_44px_rgba(0,0,0,0.62)]"
                        : "shadow-[0_10px_28px_rgba(0,0,0,0.34)] group-hover:scale-[1.02]",
                )}
            >
                <div
                    aria-hidden="true"
                    class="pointer-events-none absolute inset-0"
                    style={{
                        backgroundImage:
                            "radial-gradient(68% 68% at 50% 50%, rgba(255,255,255,0.1) 0%, transparent 74%)",
                    }}
                />
                <TileArt src={entry.channel.logo} name={entry.channel.name} />
                <span
                    aria-hidden="true"
                    class="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/50 px-2 py-0.5 text-[10px] font-semibold tracking-[0.06em] uppercase text-white/85"
                >
                    <span class="h-1.5 w-1.5 rounded-full bg-live" />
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
                        "absolute right-3 bottom-3 flex h-8 w-8 items-center justify-center rounded-full bg-focus-bg text-focus-text transition-[opacity,transform] duration-[200ms] ease-[var(--ease-tv)]",
                        focused
                            ? "opacity-100 scale-100"
                            : "opacity-0 scale-90 group-hover:opacity-90 group-hover:scale-100",
                    )}
                >
                    <Play size={13} class="fill-current translate-x-[0.5px]" />
                </span>
            </div>
            <div class="px-1">
                <div
                    class={cn(
                        "truncate text-[15px] font-medium transition-colors duration-[160ms]",
                        focused ? "text-white" : "text-white/82",
                    )}
                >
                    {entry.channel.name}
                </div>
                <div class="mt-0.5 truncate text-[12px] text-white/48">
                    {entry.channel.group || "Live TV"}
                    {sourceName ? ` · ${sourceName}` : ""}
                </div>
            </div>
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

    const itemRefs = useRef<Record<string, HTMLElement | null>>({})
    const handlerRef = useRef<(dir: Direction) => boolean>(() => false)

    const inContent = focusZone.value === "content"
    const isModalOpen = modalOpen.value

    // Ambient living-room clock tick every 30s
    useEffect(() => {
        const timer = setInterval(() => setClockNow(new Date()), 30000)
        return () => clearInterval(timer)
    }, [])

    // Dynamic spotlight follows focused rail channel, falling back to last played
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
    useEffect(() => {
        if (!spotlightUrl) {
            setSpotlightEpg([])
            return
        }
        let cancelled = false
        void api
            .loadNowPlaying(spotlightUrl)
            .then((list) => {
                if (!cancelled) setSpotlightEpg(list ?? [])
            })
            .catch(() => {
                if (!cancelled) setSpotlightEpg([])
            })
        return () => {
            cancelled = true
        }
    }, [spotlightUrl])

    function heroButtonCount(): number {
        if (sourceList.length === 0) return 1
        return spotlightEntry ? 3 : 2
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
        scrollFocusedIntoView(itemRefs.current[`${section}:${index}`] ?? null)
    }, [section, index])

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
        const queue =
            recEntries.length > 0
                ? recEntries.map((item) => ({ sourceId: item.sourceId, channel: item.channel }))
                : [{ sourceId: spotlightEntry.sourceId, channel: spotlightEntry.channel }]
        playChannel(spotlightEntry.sourceId, spotlightEntry.channel, queue)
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
                    else toggleFavorite(spotlightEntry.sourceId, spotlightEntry.channel)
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
                <div class="absolute top-10 right-14 text-right select-none">
                    <div class="font-display text-[28px] font-medium tracking-[-0.02em] tabular-nums text-white/90">
                        {clockTime}
                    </div>
                    <div class="text-[13px] text-white/48">{clockDate}</div>
                </div>
                <div class="max-w-[680px]">
                    <h1 class="font-display text-[64px] font-semibold tracking-[-0.035em] leading-[1.02] text-white drop-shadow-[0_12px_36px_rgba(0,0,0,0.55)]">
                        Welcome to VexonTV
                    </h1>
                    <p class="mt-4 max-w-[520px] text-[19px] leading-relaxed text-white/70">
                        Connect your first M3U playlist, Xtream account or Stalker portal to start
                        watching.
                    </p>
                    <div class="mt-9 flex items-center gap-4">
                        <button
                            ref={(el) => {
                                itemRefs.current["hero:0"] = el
                            }}
                            type="button"
                            onClick={() => focusContent("sources")}
                            class={cn(
                                "inline-flex h-14 items-center gap-3 rounded-full pl-7 pr-3 text-[17px] font-semibold transition-[transform,background-color,box-shadow] duration-[180ms] ease-[var(--ease-tv)]",
                                "bg-focus-bg text-focus-text",
                                inContent && section === "hero" && index === 0
                                    ? "scale-[1.04] shadow-[0_14px_40px_rgba(0,0,0,0.58),0_0_0_2px_rgba(255,255,255,0.4)]"
                                    : "opacity-92 hover:scale-[1.02]",
                            )}
                        >
                            <span>Go to Sources</span>
                            <span class="flex h-9 w-9 items-center justify-center rounded-full bg-black/10">
                                <Layers size={17} />
                            </span>
                        </button>
                    </div>
                </div>
            </div>
        )
    }

    const totalLoaded = Object.values(channelsMap).reduce((sum, list) => sum + list.length, 0)
    const spotlightSourceName = spotlightEntry
        ? sourceNames.get(spotlightEntry.sourceId)
        : undefined
    const spotlightSaved = spotlightEntry
        ? isFavorite(spotlightEntry.sourceId, spotlightEntry.channel)
        : false
    const epgNow = spotlightEpg[0] ?? null
    const epgNext = spotlightEpg[1] ?? null
    const epgProgress = programProgress(epgNow)

    return (
        <div class="tv-scroll relative h-full w-full overflow-y-auto overflow-x-hidden">
            <div class="relative flex min-h-full w-full flex-col">
                {/* Ambient Cinema Hero Stage (open canvas, full-bleed backdrop underneath) */}
                <section
                    aria-label={spotlightEntry ? "Continue watching" : "Quick start"}
                    class="relative flex min-h-[340px] lg:min-h-[380px] flex-col justify-end px-12 pt-10 pb-8"
                >
                    <div class="absolute top-8 right-12 flex items-center gap-4 text-right select-none">
                        <div>
                            <div class="font-display text-[28px] font-medium tracking-[-0.02em] tabular-nums leading-none text-white/92">
                                {clockTime}
                            </div>
                            <div class="mt-1 text-[13px] text-white/50">{clockDate}</div>
                        </div>
                    </div>

                    {spotlightEntry ? (
                        <div class="flex items-end justify-between gap-10">
                            <div class="min-w-0 flex-1">
                                <div class="flex items-center gap-3">
                                    <span class="inline-flex items-center gap-1.5 rounded-full bg-live/25 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-white">
                                        <span class="h-1.5 w-1.5 rounded-full bg-live" />
                                        Live
                                    </span>
                                    <span class="text-[14px] font-medium text-white/70">
                                        {section === "recents" || section === "favs"
                                            ? "Spotlight"
                                            : "Continue watching"}
                                        {spotlightSourceName ? ` · ${spotlightSourceName}` : ""}
                                    </span>
                                </div>

                                <h1 class="font-display mt-3.5 line-clamp-2 text-[44px] lg:text-[54px] font-semibold tracking-[-0.03em] leading-[1.06] text-white drop-shadow-[0_12px_36px_rgba(0,0,0,0.6)]">
                                    {spotlightEntry.channel.name}
                                </h1>

                                <p class="mt-2 truncate text-[17px] text-white/68">
                                    {spotlightEntry.channel.group || "Live TV"}
                                </p>

                                {epgNow && (
                                    <div class="mt-4 max-w-[520px]">
                                        <div class="flex items-center gap-3 text-[15px] text-white/90">
                                            <span class="truncate font-medium">{epgNow.title}</span>
                                            {epgNow.start && (
                                                <span class="shrink-0 text-[13px] tabular-nums text-white/52">
                                                    {formatProgramClock(epgNow.start)} –{" "}
                                                    {formatProgramClock(epgNow.end)}
                                                </span>
                                            )}
                                        </div>
                                        {epgProgress !== null && (
                                            <div class="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/18">
                                                <div
                                                    class="h-full rounded-full bg-white"
                                                    style={{ width: `${epgProgress}%` }}
                                                />
                                            </div>
                                        )}
                                        {epgNext && (
                                            <p class="mt-1.5 truncate text-[13px] text-white/52">
                                                Up next: {epgNext.title}
                                            </p>
                                        )}
                                    </div>
                                )}

                                <div class="mt-7 flex flex-wrap items-center gap-3">
                                    <button
                                        ref={(el) => {
                                            itemRefs.current["hero:0"] = el
                                        }}
                                        type="button"
                                        onClick={() => {
                                            setSection("hero")
                                            setIndex(0)
                                            playSpotlight()
                                        }}
                                        class={cn(
                                            "inline-flex h-13 items-center gap-3 rounded-full pl-6 pr-2.5 text-[16px] font-semibold transition-[transform,box-shadow,opacity] duration-[180ms] ease-[var(--ease-tv)]",
                                            "bg-focus-bg text-focus-text",
                                            inContent && section === "hero" && index === 0
                                                ? "scale-[1.045] shadow-[0_14px_40px_rgba(0,0,0,0.6),0_0_0_2px_rgba(255,255,255,0.45)]"
                                                : "opacity-92 hover:scale-[1.02]",
                                        )}
                                    >
                                        <span>
                                            {section === "recents" || section === "favs"
                                                ? "Watch"
                                                : "Resume"}
                                        </span>
                                        <span class="flex h-8 w-8 items-center justify-center rounded-full bg-black/10">
                                            <Play
                                                size={14}
                                                class="fill-current translate-x-[0.5px]"
                                            />
                                        </span>
                                    </button>
                                    <button
                                        ref={(el) => {
                                            itemRefs.current["hero:1"] = el
                                        }}
                                        type="button"
                                        onClick={() => {
                                            setSection("hero")
                                            setIndex(1)
                                            focusContent("tv")
                                        }}
                                        class={cn(
                                            "inline-flex h-13 items-center gap-2.5 rounded-full px-6 text-[16px] font-medium transition-[transform,background-color,color,box-shadow] duration-[180ms] ease-[var(--ease-tv)]",
                                            inContent && section === "hero" && index === 1
                                                ? "bg-focus-bg text-focus-text scale-[1.045] shadow-[0_14px_36px_rgba(0,0,0,0.55)]"
                                                : "bg-white/[0.12] text-white hover:bg-white/[0.18]",
                                        )}
                                    >
                                        <Tv size={17} />
                                        <span>Live TV</span>
                                    </button>
                                    <button
                                        ref={(el) => {
                                            itemRefs.current["hero:2"] = el
                                        }}
                                        type="button"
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
                                            "inline-flex h-13 w-13 items-center justify-center rounded-full transition-[transform,background-color,color,box-shadow] duration-[180ms] ease-[var(--ease-tv)]",
                                            inContent && section === "hero" && index === 2
                                                ? "bg-focus-bg text-focus-text scale-[1.06] shadow-[0_14px_36px_rgba(0,0,0,0.55)]"
                                                : "bg-white/[0.12] text-white/90 hover:bg-white/[0.18]",
                                        )}
                                    >
                                        <Heart
                                            size={18}
                                            class={spotlightSaved ? "fill-current" : ""}
                                        />
                                    </button>
                                </div>
                            </div>

                            <div class="hidden xl:flex shrink-0 pb-1">
                                <div class="relative flex aspect-video w-[272px] items-center justify-center overflow-hidden rounded-[22px] bg-gradient-to-br from-[#172030]/92 via-[#0d1420]/94 to-[#070b12]/96 shadow-[0_24px_60px_rgba(0,0,0,0.58)]">
                                    <div
                                        aria-hidden="true"
                                        class="pointer-events-none absolute inset-0"
                                        style={{
                                            backgroundImage:
                                                "radial-gradient(68% 68% at 50% 50%, rgba(255,255,255,0.11) 0%, transparent 74%)",
                                        }}
                                    />
                                    <TileArt
                                        src={spotlightEntry.channel.logo}
                                        name={spotlightEntry.channel.name}
                                    />
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div class="max-w-[740px]">
                            <h1 class="font-display text-[56px] lg:text-[68px] font-semibold tracking-[-0.035em] leading-[1.02] text-white drop-shadow-[0_12px_36px_rgba(0,0,0,0.55)]">
                                Your TV, live.
                            </h1>
                            <p class="mt-3.5 text-[19px] text-white/68">
                                {sourceList.length} {sourceList.length === 1 ? "source" : "sources"}{" "}
                                ready
                                {totalLoaded > 0
                                    ? ` · ${totalLoaded.toLocaleString()} live channels loaded`
                                    : ""}
                            </p>
                            <div class="mt-8 flex items-center gap-3.5">
                                <button
                                    ref={(el) => {
                                        itemRefs.current["hero:0"] = el
                                    }}
                                    type="button"
                                    onClick={() => {
                                        setSection("hero")
                                        setIndex(0)
                                        focusContent("tv")
                                    }}
                                    class={cn(
                                        "inline-flex h-13 items-center gap-3 rounded-full pl-6 pr-2.5 text-[16px] font-semibold transition-[transform,box-shadow,opacity] duration-[180ms] ease-[var(--ease-tv)]",
                                        "bg-focus-bg text-focus-text",
                                        inContent && section === "hero" && index === 0
                                            ? "scale-[1.045] shadow-[0_14px_40px_rgba(0,0,0,0.6),0_0_0_2px_rgba(255,255,255,0.45)]"
                                            : "opacity-92 hover:scale-[1.02]",
                                    )}
                                >
                                    <span>Open Live TV</span>
                                    <span class="flex h-8 w-8 items-center justify-center rounded-full bg-black/10">
                                        <Play size={14} class="fill-current translate-x-[0.5px]" />
                                    </span>
                                </button>
                                <button
                                    ref={(el) => {
                                        itemRefs.current["hero:1"] = el
                                    }}
                                    type="button"
                                    onClick={() => {
                                        setSection("hero")
                                        setIndex(1)
                                        focusContent("sources")
                                    }}
                                    class={cn(
                                        "inline-flex h-13 items-center gap-2.5 rounded-full px-6 text-[16px] font-medium transition-[transform,background-color,color,box-shadow] duration-[180ms] ease-[var(--ease-tv)]",
                                        inContent && section === "hero" && index === 1
                                            ? "bg-focus-bg text-focus-text scale-[1.045] shadow-[0_14px_36px_rgba(0,0,0,0.55)]"
                                            : "bg-white/[0.12] text-white hover:bg-white/[0.18]",
                                    )}
                                >
                                    <Layers size={17} />
                                    <span>Manage Sources</span>
                                </button>
                            </div>
                        </div>
                    )}
                </section>

                {/* Horizontal Landscape Shelves */}
                <div class="flex flex-col gap-9 pb-16">
                    {visibleRecents.length > 0 && (
                        <section aria-label="Recents" class="flex flex-col gap-3">
                            <div class="flex items-center justify-between px-12">
                                <h2 class="font-display flex items-center gap-2.5 text-[20px] font-semibold tracking-[-0.015em] text-white/94">
                                    <Clock size={17} class="text-white/60" />
                                    Continue watching
                                </h2>
                                <span class="text-[13px] tabular-nums text-white/42">
                                    {recEntries.length}
                                </span>
                            </div>
                            <div class="flex gap-5 overflow-x-auto scroll-px-12 px-12 py-4 -my-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                                {visibleRecents.map((entry, i) => (
                                    <ChannelShelfCard
                                        key={`${entry.sourceId}:${channelKey(entry.channel)}`}
                                        entry={entry}
                                        sourceName={sourceNames.get(entry.sourceId)}
                                        focused={inContent && section === "recents" && index === i}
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
                            </div>
                        </section>
                    )}

                    <section aria-label="Favorites" class="flex flex-col gap-3">
                        <div class="flex items-center justify-between px-12">
                            <h2 class="font-display flex items-center gap-2.5 text-[20px] font-semibold tracking-[-0.015em] text-white/94">
                                <Star
                                    size={17}
                                    class={cn(
                                        visibleFavs.length > 0
                                            ? "fill-current text-warn"
                                            : "text-white/55",
                                    )}
                                />
                                Favorites
                            </h2>
                            {favEntries.length > 0 && (
                                <span class="text-[13px] tabular-nums text-white/42">
                                    {favEntries.length}
                                </span>
                            )}
                        </div>
                        {visibleFavs.length > 0 ? (
                            <div class="flex gap-5 overflow-x-auto scroll-px-12 px-12 py-4 -my-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                                {visibleFavs.map((entry, i) => (
                                    <ChannelShelfCard
                                        key={`${entry.sourceId}:${channelKey(entry.channel)}`}
                                        entry={entry}
                                        sourceName={sourceNames.get(entry.sourceId)}
                                        focused={inContent && section === "favs" && index === i}
                                        isFav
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
                            </div>
                        ) : (
                            <div class="px-12 py-1">
                                <button
                                    ref={(el) => {
                                        itemRefs.current["favs:0"] = el
                                    }}
                                    type="button"
                                    onClick={() => {
                                        setSection("favs")
                                        setIndex(0)
                                        focusContent("tv")
                                    }}
                                    class={cn(
                                        "flex w-full max-w-[520px] items-center gap-4 rounded-[18px] px-5 py-4 text-left transition-[transform,background-color,color,box-shadow] duration-[200ms] ease-[var(--ease-tv)]",
                                        inContent && section === "favs" && index === 0
                                            ? "bg-focus-bg text-focus-text scale-[1.02] shadow-[0_18px_44px_rgba(0,0,0,0.6)]"
                                            : "bg-[#0a0f18]/72 text-white/90 hover:bg-[#101724]/86 shadow-[0_8px_24px_rgba(0,0,0,0.28)]",
                                    )}
                                >
                                    <span
                                        aria-hidden="true"
                                        class={cn(
                                            "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
                                            inContent && section === "favs" && index === 0
                                                ? "bg-black/10 text-focus-text"
                                                : "bg-white/[0.08] text-warn",
                                        )}
                                    >
                                        <Star size={19} />
                                    </span>
                                    <span class="min-w-0 flex-1">
                                        <span class="block text-[16px] font-semibold">
                                            Add favorites for quick access
                                        </span>
                                        <span
                                            class={cn(
                                                "mt-0.5 block text-[13px]",
                                                inContent && section === "favs" && index === 0
                                                    ? "text-focus-text/68"
                                                    : "text-white/52",
                                            )}
                                        >
                                            Open Live TV and star the channels you watch most.
                                        </span>
                                    </span>
                                </button>
                            </div>
                        )}
                    </section>

                    {/* Sources horizontal shelf (no cap) */}
                    <section aria-label="Your sources" class="flex flex-col gap-3">
                        <div class="flex items-center justify-between px-12">
                            <h2 class="font-display flex items-center gap-2.5 text-[20px] font-semibold tracking-[-0.015em] text-white/94">
                                <Layers size={17} class="text-white/60" />
                                Your sources
                            </h2>
                            <span class="text-[13px] tabular-nums text-white/42">
                                {sourceList.length}
                            </span>
                        </div>
                        <div class="flex gap-4 overflow-x-auto scroll-px-12 px-12 py-4 -my-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                            {sourceList.map((src, i) => {
                                const focused = inContent && section === "sources" && index === i
                                const isActive = src.id === currentSourceId
                                const st = statusMap[src.id]
                                const meta =
                                    st?.status === "ready"
                                        ? `${(st.count ?? 0).toLocaleString()} ch`
                                        : st?.status === "loading"
                                          ? (st.progress?.label ?? "Loading")
                                          : st?.status === "error"
                                            ? "Error"
                                            : "Open"
                                return (
                                    <button
                                        key={src.id}
                                        ref={(el) => {
                                            itemRefs.current[`sources:${i}`] = el
                                        }}
                                        type="button"
                                        onClick={() => {
                                            setSection("sources")
                                            setIndex(i)
                                            openSourceInLiveTv(src.id)
                                        }}
                                        class={cn(
                                            "flex w-[256px] shrink-0 items-center justify-between gap-4 rounded-[18px] px-5 py-4 text-left transition-[transform,background-color,color,box-shadow] duration-[200ms] ease-[var(--ease-tv)]",
                                            focused
                                                ? "bg-focus-bg text-focus-text scale-[1.045] shadow-[0_18px_44px_rgba(0,0,0,0.6)]"
                                                : "bg-[#0a0f18]/78 text-white/90 hover:bg-[#101724]/86 shadow-[0_8px_24px_rgba(0,0,0,0.3)]",
                                        )}
                                    >
                                        <span class="min-w-0 flex-1">
                                            <span class="flex items-center gap-2 text-[16px] font-semibold">
                                                {isActive && (
                                                    <span
                                                        aria-hidden="true"
                                                        class="h-1.5 w-1.5 shrink-0 rounded-full bg-ok"
                                                    />
                                                )}
                                                <span class="truncate">
                                                    {src.name || KIND_LABEL[src.kind]}
                                                </span>
                                            </span>
                                            <span
                                                class={cn(
                                                    "mt-0.5 block truncate text-[12px]",
                                                    focused
                                                        ? "text-focus-text/68"
                                                        : "text-white/48",
                                                )}
                                            >
                                                {KIND_LABEL[src.kind]} · {meta}
                                            </span>
                                        </span>
                                        <Tv
                                            size={17}
                                            class={cn(
                                                "shrink-0",
                                                focused ? "text-focus-text/75" : "text-white/38",
                                            )}
                                        />
                                    </button>
                                )
                            })}
                        </div>
                    </section>
                </div>
            </div>
        </div>
    )
}
