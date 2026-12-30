import { ChevronRight, Heart, Maximize2, Play, RotateCcw, Star, Tv } from "lucide-preact"
import { useEffect, useMemo, useRef, useState } from "preact/hooks"
import {
    CAT_ALL,
    CAT_FAVORITES,
    CAT_RECENTS,
    buildCategories,
    categoryOfPlaying,
    getCategoryItems,
} from "../core/catalog"
import { registerZoneHandler, scrollFocusedIntoView, type Direction } from "../core/focus"
import {
    DISPLAY_METHOD_LABELS,
    channelKey,
    cycleDisplayMethod,
    displayMethod,
    favorites,
    isFavorite,
    recents,
    toggleFavorite,
} from "../core/library"
import {
    activeEngineLabel,
    exitPlayer,
    formatProgramClock,
    isSameChannel,
    nextProgram,
    nowProgram,
    playChannel,
    playError,
    playStatus,
    playingItem,
    programProgress,
    retryPlay,
    zap,
    zapOpen,
    zapQueue,
} from "../core/playback"
import { player } from "../core/player"
import {
    activeSourceId,
    channelsBySource,
    refreshSource,
    sources,
    sourceStatus,
} from "../core/sources"
import { REMOTE_KEYS } from "../core/tizen"
import { cn } from "../lib/cn"
import { ChannelLogo } from "./ChannelLogo"
import { Button } from "./ui/Button"

const OVERLAY_HIDE_MS = 5000
const PAGE_STEP = 80
const NUM_JUMP_MS = 1200
const MAX_NUM_DIGITS = 4

export function PlayerOverlay() {
    const current = playingItem.value
    const status = playStatus.value
    const error = playError.value
    const guideOpen = zapOpen.value
    const method = displayMethod.value

    const [overlayVisible, setOverlayVisible] = useState(true)
    const [hudFocus, setHudFocus] = useState(0) // 0: Guide, 1: Favorite, 2: Aspect
    const [errorFocus, setErrorFocus] = useState(0) // 0: Retry, 1: Next channel, 2: Back
    const [paused, setPaused] = useState(false)
    const [numBuffer, setNumBuffer] = useState("")
    const [zapColumn, setZapColumn] = useState<"cats" | "channels">("channels")
    const [zapCatKey, setZapCatKey] = useState<string>(() =>
        categoryOfPlaying(playingItem.value, playingItem.value?.sourceId ?? activeSourceId.value),
    )
    const [catIndex, setCatIndex] = useState(0)
    const [chanIndex, setChanIndex] = useState(0)
    const [chanLimit, setChanLimit] = useState(PAGE_STEP)

    const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const numTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const numBufferRef = useRef("")
    const handlerRef = useRef<(dir: Direction) => boolean>(() => true)
    const catRefs = useRef<Record<string, HTMLButtonElement | null>>({})
    const chanRefs = useRef<Record<string, HTMLButtonElement | null>>({})

    const sourceId = current?.sourceId ?? activeSourceId.value ?? null
    const currentSourceStatus = sourceId ? (sourceStatus.value[sourceId]?.status ?? "idle") : "idle"
    const sourceLoading = currentSourceStatus === "loading"
    const categories = useMemo(
        () => buildCategories(sourceId),
        [sourceId, favorites.value, recents.value, channelsBySource.value],
    )
    const activeCategoryKey = categoryOfPlaying(current, sourceId)
    const orderedCategories = useMemo(() => {
        const pinned = categories.slice(0, 3)
        const rest = categories.slice(3)
        const activeIndex = rest.findIndex((cat) => cat.key === activeCategoryKey)
        if (activeIndex > 0) {
            const [active] = rest.splice(activeIndex, 1)
            rest.unshift(active)
        }
        return [...pinned, ...rest]
    }, [categories, activeCategoryKey])
    const zapItems = useMemo(
        () => getCategoryItems(sourceId, zapCatKey),
        [sourceId, zapCatKey, favorites.value, recents.value, channelsBySource.value],
    )
    const visibleZapItems = zapItems.slice(0, chanLimit)
    const canZapNext = zapQueue.value.length > 1

    // Auto-load the playing channel's source when launched directly from Home/autoplay
    useEffect(() => {
        if (!sourceId) return
        if ((sourceStatus.value[sourceId]?.status ?? "idle") === "idle") {
            void refreshSource(sourceId).catch(() => undefined)
        }
    }, [sourceId])

    function fallbackCategoryKey(): string {
        if (recents.value.length > 0) return CAT_RECENTS
        if (favorites.value.length > 0) return CAT_FAVORITES
        return CAT_ALL
    }

    function resolveGuideCategory(preferred: string): string {
        return orderedCategories.some((c) => c.key === preferred)
            ? preferred
            : fallbackCategoryKey()
    }

    useEffect(() => {
        if (!guideOpen) return
        if (!orderedCategories.some((c) => c.key === zapCatKey)) {
            const fallback = fallbackCategoryKey()
            setZapCatKey(fallback)
            const cIdx = Math.max(
                0,
                orderedCategories.findIndex((c) => c.key === fallback),
            )
            setCatIndex(cIdx)
            setChanIndex(0)
            setChanLimit(PAGE_STEP)
        }
    }, [guideOpen, zapCatKey, orderedCategories])

    function showOverlay() {
        setOverlayVisible(true)
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
        hideTimerRef.current = setTimeout(() => {
            setOverlayVisible(false)
        }, OVERLAY_HIDE_MS)
    }

    function openGuide() {
        const preferred = categoryOfPlaying(playingItem.value, sourceId)
        const targetCat = resolveGuideCategory(preferred)
        setZapCatKey(targetCat)
        const cIdx = Math.max(
            0,
            orderedCategories.findIndex((c) => c.key === targetCat),
        )
        setCatIndex(cIdx)
        const items = getCategoryItems(sourceId, targetCat)
        const chIdx = Math.max(
            0,
            items.findIndex((entry) =>
                isSameChannel(playingItem.value, entry.sourceId, entry.channel),
            ),
        )
        setChanIndex(chIdx)
        setChanLimit(Math.max(PAGE_STEP, chIdx + PAGE_STEP))
        setZapColumn("channels")
        zapOpen.value = true
    }

    const currentKey = current ? `${current.sourceId}:${channelKey(current.channel)}` : ""

    function clearNumTimer() {
        if (numTimerRef.current) {
            clearTimeout(numTimerRef.current)
            numTimerRef.current = null
        }
    }

    function clearNumBuffer() {
        clearNumTimer()
        numBufferRef.current = ""
        setNumBuffer("")
    }

    function commitNumericJump() {
        const raw = numBufferRef.current
        clearNumBuffer()
        if (!raw || playStatus.value === "error") return
        const targetNumber = Number.parseInt(raw, 10)
        const queue = zapQueue.value
        if (!Number.isFinite(targetNumber) || targetNumber < 1 || targetNumber > queue.length) {
            return
        }
        const target = queue[targetNumber - 1]
        if (!target) return
        playChannel(target.sourceId, target.channel, queue)
    }

    useEffect(() => {
        showOverlay()
        setPaused(false)
        clearNumBuffer()
        return () => {
            if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
        }
    }, [currentKey])

    useEffect(() => {
        if (status === "error") setErrorFocus(0)
    }, [status])

    useEffect(() => {
        if (status === "playing") setPaused(false)
    }, [status])

    useEffect(() => {
        return () => clearNumTimer()
    }, [])

    useEffect(() => {
        if (!guideOpen) return
        if (zapColumn === "cats") {
            const cat = orderedCategories[catIndex]
            if (cat) scrollFocusedIntoView(catRefs.current[cat.key] ?? null)
            return
        }
        const activeCat = orderedCategories.find((cat) => cat.key === zapCatKey)
        if (activeCat) scrollFocusedIntoView(catRefs.current[activeCat.key] ?? null)
        const entry = zapItems[chanIndex]
        if (entry) {
            scrollFocusedIntoView(
                chanRefs.current[`${entry.sourceId}:${channelKey(entry.channel)}`] ?? null,
            )
        }
    }, [guideOpen, zapColumn, zapCatKey, catIndex, chanIndex, orderedCategories, zapItems])

    useEffect(() => {
        if (guideOpen && chanIndex >= chanLimit - 12 && chanLimit < zapItems.length) {
            setChanLimit((prev) => Math.min(zapItems.length, prev + PAGE_STEP))
        }
    }, [guideOpen, chanIndex, chanLimit, zapItems.length])

    useEffect(() => {
        return registerZoneHandler("modal", (dir) => handlerRef.current(dir))
    }, [])

    useEffect(() => {
        function onMediaKey(event: KeyboardEvent) {
            const code = event.keyCode
            const key = event.key
            if (numBufferRef.current && (code === REMOTE_KEYS.ENTER || key === "Enter")) {
                event.preventDefault()
                event.stopImmediatePropagation()
                commitNumericJump()
                return
            }
            if (code === REMOTE_KEYS.CH_UP || key === "ChannelUp") {
                event.preventDefault()
                zap(1)
                showOverlay()
                return
            }
            if (code === REMOTE_KEYS.CH_DOWN || key === "ChannelDown") {
                event.preventDefault()
                zap(-1)
                showOverlay()
                return
            }
            if (code === REMOTE_KEYS.RED || key === "ColorF0Red") {
                if (playingItem.value) {
                    event.preventDefault()
                    toggleFavorite(playingItem.value.sourceId, playingItem.value.channel)
                    showOverlay()
                }
                return
            }
            if (
                code === REMOTE_KEYS.PLAY_PAUSE ||
                code === REMOTE_KEYS.PLAY ||
                code === REMOTE_KEYS.PAUSE ||
                key === "MediaPlayPause"
            ) {
                event.preventDefault()
                const nextState = player.toggle()
                setPaused((prev) =>
                    nextState === "PAUSED" ? true : nextState === "PLAYING" ? false : !prev,
                )
                showOverlay()
                return
            }
            if (code === REMOTE_KEYS.STOP || key === "MediaStop") {
                event.preventDefault()
                exitPlayer()
                return
            }
            const isDigit = /^[0-9]$/.test(key)
            const isDigitCode = code >= 48 && code <= 57
            if (isDigit || isDigitCode) {
                if (playStatus.value === "error" || !playingItem.value) return
                event.preventDefault()
                if (numBufferRef.current.length >= MAX_NUM_DIGITS) return
                const digit = isDigit ? key : String.fromCharCode(code)
                const next = numBufferRef.current + digit
                numBufferRef.current = next
                setNumBuffer(next)
                if (numTimerRef.current) clearTimeout(numTimerRef.current)
                numTimerRef.current = setTimeout(() => {
                    numTimerRef.current = null
                    commitNumericJump()
                }, NUM_JUMP_MS)
                return
            }
        }
        window.addEventListener("keydown", onMediaKey)
        return () => window.removeEventListener("keydown", onMediaKey)
    }, [])

    handlerRef.current = (dir: Direction): boolean => {
        if (!playingItem.value) return false

        if (playStatus.value === "error") {
            const canNext = zapQueue.value.length > 1
            const maxErrorIdx = canNext ? 2 : 1
            if (dir === "back") {
                exitPlayer()
                return true
            }
            if (dir === "left") {
                setErrorFocus((prev) => Math.max(0, prev - 1))
                return true
            }
            if (dir === "right") {
                setErrorFocus((prev) => Math.min(maxErrorIdx, prev + 1))
                return true
            }
            if (dir === "select") {
                if (errorFocus === 0) retryPlay()
                else if (canNext && errorFocus === 1) zap(1)
                else exitPlayer()
                return true
            }
            return true
        }

        if (zapOpen.value) {
            if (dir === "back") {
                zapOpen.value = false
                showOverlay()
                return true
            }
            if (zapColumn === "cats") {
                if (dir === "up") {
                    setCatIndex((prev) => Math.max(0, prev - 1))
                    return true
                }
                if (dir === "down") {
                    setCatIndex((prev) => Math.min(orderedCategories.length - 1, prev + 1))
                    return true
                }
                if (dir === "right" || dir === "select") {
                    const chosen = orderedCategories[catIndex]
                    if (chosen) {
                        setZapCatKey(chosen.key)
                        setChanIndex(0)
                        setChanLimit(PAGE_STEP)
                    }
                    setZapColumn("channels")
                    return true
                }
                return true
            }

            if (dir === "left") {
                setZapColumn("cats")
                return true
            }
            if (dir === "right") {
                zapOpen.value = false
                showOverlay()
                return true
            }
            if (dir === "up") {
                setChanIndex((prev) => Math.max(0, prev - 1))
                return true
            }
            if (dir === "down") {
                setChanIndex((prev) => Math.min(Math.max(0, zapItems.length - 1), prev + 1))
                return true
            }
            if (dir === "select") {
                const target = zapItems[chanIndex]
                if (target) {
                    playChannel(target.sourceId, target.channel, zapItems)
                    zapOpen.value = false
                    showOverlay()
                }
                return true
            }
            return true
        }

        showOverlay()
        if (dir === "back") {
            exitPlayer()
            return true
        }
        if (dir === "up") {
            zap(1)
            return true
        }
        if (dir === "down") {
            zap(-1)
            return true
        }
        if (dir === "left") {
            if (hudFocus > 0 && overlayVisible) {
                setHudFocus((prev) => Math.max(0, prev - 1))
            } else {
                openGuide()
            }
            return true
        }
        if (dir === "right") {
            if (overlayVisible) setHudFocus((prev) => Math.min(2, prev + 1))
            return true
        }
        if (dir === "select") {
            if (!overlayVisible) {
                openGuide()
                return true
            }
            if (hudFocus === 0) {
                openGuide()
            } else if (hudFocus === 1) {
                toggleFavorite(playingItem.value.sourceId, playingItem.value.channel)
            } else {
                cycleDisplayMethod()
            }
            return true
        }
        return true
    }

    if (!current) return null

    const saved = isFavorite(current.sourceId, current.channel)
    const sourceName = sources.value.find((s) => s.id === current.sourceId)?.name
    const program = nowProgram.value
    const next = nextProgram.value
    const progress = programProgress(program)
    const engineLabel = player.hardware() ? "AVPlay" : (activeEngineLabel.value ?? "Web")
    const showHud = overlayVisible && status !== "error" && !guideOpen
    const queue = zapQueue.value
    const queueIndex = queue.findIndex(
        (item) =>
            item.sourceId === current.sourceId &&
            channelKey(item.channel) === channelKey(current.channel),
    )
    const queueTotal = queue.length

    const renderCategoryButton = (cat: (typeof orderedCategories)[number], index: number) => {
        const selected = cat.key === zapCatKey
        const focused = zapColumn === "cats" && catIndex === index
        return (
            <button
                key={cat.key}
                ref={(el) => {
                    catRefs.current[cat.key] = el
                }}
                type="button"
                onClick={() => {
                    setZapCatKey(cat.key)
                    setCatIndex(index)
                    setChanIndex(0)
                    setChanLimit(PAGE_STEP)
                    setZapColumn("channels")
                }}
                class={cn(
                    "flex items-center justify-between gap-2 border-l-2 border-transparent px-3.5 py-2.5 text-left text-[15px] transition-[background-color,border-color,color] duration-[150ms] ease-[var(--ease-tv)]",
                    focused
                        ? "border-white bg-gradient-to-r from-white/14 to-transparent text-white font-semibold"
                        : selected
                          ? "bg-white/[0.06] text-white font-medium"
                          : "text-white/65 hover:bg-white/[0.04] hover:text-white",
                )}
            >
                <span class="truncate">{cat.label}</span>
                <span class="text-[12px] tabular-nums opacity-65">{cat.count}</span>
            </button>
        )
    }

    return (
        <div
            id="playerScreen"
            class="fixed inset-0 z-40 bg-transparent text-white select-none pointer-events-auto"
        >
            {status === "opening" && !guideOpen && (
                <div class="fixed inset-0 flex items-center justify-center bg-black/25 pointer-events-none">
                    <div class="flex items-center gap-3.5 rounded-full bg-[#070a10]/85 px-6 py-3.5 shadow-[0_18px_48px_rgba(0,0,0,0.55)]">
                        <span class="h-5 w-5 animate-spin rounded-full border-2 border-white/25 border-t-white" />
                        <span class="text-[16px] font-medium text-white">
                            Opening “{current.channel.name}”…
                        </span>
                    </div>
                </div>
            )}

            {paused && status === "playing" && !guideOpen && (
                <div class="pointer-events-none fixed inset-0 z-50 flex items-center justify-center">
                    <div class="rounded-full bg-[#070a10]/82 px-5 py-2.5 text-[15px] font-medium text-white shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
                        Paused
                    </div>
                </div>
            )}

            {numBuffer && (
                <div
                    role="status"
                    class="pointer-events-none fixed right-12 top-10 z-50 rounded-2xl bg-[#070a10]/88 px-5 py-2.5 font-display text-[28px] font-semibold tracking-[0.06em] text-white shadow-[0_14px_38px_rgba(0,0,0,0.5)]"
                >
                    {numBuffer}
                </div>
            )}

            {status === "error" && (
                <div class="fixed inset-0 flex items-center justify-center bg-black/72 px-8">
                    <div class="w-full max-w-[560px] rounded-2xl bg-[#070a10]/94 p-9 shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
                        <p class="text-[13px] font-semibold uppercase tracking-[0.12em] text-danger">
                            Playback error
                        </p>
                        <h1 class="font-display mt-3 text-[32px] font-semibold tracking-[-0.02em] text-white">
                            {current.channel.name}
                        </h1>
                        <p class="mt-2 text-[16px] text-white/70">
                            {error || "Could not open the channel"}
                        </p>
                        <div class="mt-7 flex items-center gap-3">
                            <Button
                                variant="primary"
                                size="lg"
                                focused={errorFocus === 0}
                                onClick={retryPlay}
                            >
                                <RotateCcw size={18} />
                                Retry
                            </Button>
                            {canZapNext && (
                                <Button
                                    variant="secondary"
                                    size="lg"
                                    focused={errorFocus === 1}
                                    onClick={() => zap(1)}
                                >
                                    <ChevronRight size={18} />
                                    Next channel
                                </Button>
                            )}
                            <Button
                                variant="secondary"
                                size="lg"
                                focused={errorFocus === (canZapNext ? 2 : 1)}
                                onClick={exitPlayer}
                            >
                                Back
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {guideOpen && (
                <div
                    id="zapPanel"
                    class="fixed inset-y-0 left-0 flex w-[840px] max-w-[92vw] gap-0 bg-gradient-to-r from-[#05070c]/96 via-[#05070c]/88 to-transparent px-8 py-8 tv-panel-left"
                >
                    <div class="flex min-h-0 w-[240px] shrink-0 flex-col gap-1.5 pr-5 border-r border-white/10">
                        <div class="pb-3 text-[12px] font-semibold uppercase tracking-[0.12em] text-white/45">
                            Categories
                        </div>
                        <div class="flex shrink-0 flex-col gap-1.5">
                            {orderedCategories.slice(0, 3).map(renderCategoryButton)}
                        </div>
                        <div class="my-0.5 h-px shrink-0 bg-white/10" />
                        <div class="tv-scroll flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-1">
                            {orderedCategories
                                .slice(3)
                                .map((cat, offset) => renderCategoryButton(cat, offset + 3))}
                        </div>
                    </div>

                    <div class="flex min-w-0 flex-1 flex-col pl-5">
                        <div class="flex items-center justify-between gap-3 pb-3">
                            <span class="truncate font-display text-[17px] font-semibold text-white">
                                {categories.find((c) => c.key === zapCatKey)?.label ?? "Channels"}
                            </span>
                            <span class="shrink-0 text-[12px] text-white/45">
                                OK watch · → / BACK close
                            </span>
                        </div>
                        <div class="tv-scroll flex flex-1 flex-col gap-1.5 overflow-y-auto pr-2">
                            {visibleZapItems.length === 0 ? (
                                <p class="flex items-center gap-2.5 py-6 text-[14px] text-white/50">
                                    {sourceLoading && (
                                        <span class="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/25 border-t-white" />
                                    )}
                                    <span>
                                        {sourceLoading
                                            ? "Loading channels…"
                                            : "No channels here yet."}
                                    </span>
                                </p>
                            ) : (
                                visibleZapItems.map((entry, index) => {
                                    const entryKey = `${entry.sourceId}:${channelKey(entry.channel)}`
                                    const isPlaying = isSameChannel(
                                        current,
                                        entry.sourceId,
                                        entry.channel,
                                    )
                                    const focused = zapColumn === "channels" && chanIndex === index
                                    const fav = isFavorite(entry.sourceId, entry.channel)
                                    return (
                                        <button
                                            key={entryKey}
                                            ref={(el) => {
                                                chanRefs.current[entryKey] = el
                                            }}
                                            type="button"
                                            onClick={() => {
                                                playChannel(entry.sourceId, entry.channel, zapItems)
                                                zapOpen.value = false
                                                showOverlay()
                                            }}
                                            class={cn(
                                                "flex items-center gap-3 border-l-2 border-transparent px-3 py-2 text-left transition-[background-color,border-color,color] duration-[150ms] ease-[var(--ease-tv)]",
                                                focused
                                                    ? "border-white bg-gradient-to-r from-white/14 to-transparent text-white"
                                                    : isPlaying
                                                      ? "bg-white/[0.06] text-white"
                                                      : "text-white/80 hover:bg-white/[0.04]",
                                            )}
                                        >
                                            <ChannelLogo
                                                src={entry.channel.logo}
                                                name={entry.channel.name}
                                                size="sm"
                                                plain
                                            />
                                            <span class="min-w-0 flex-1">
                                                <span class="flex items-center gap-1.5 truncate text-[15px] font-medium">
                                                    <span class="truncate">
                                                        {entry.channel.name}
                                                    </span>
                                                    {fav && (
                                                        <Star
                                                            size={13}
                                                            class={cn(
                                                                "shrink-0 fill-current",
                                                                focused
                                                                    ? "text-white"
                                                                    : "text-warn",
                                                            )}
                                                        />
                                                    )}
                                                </span>
                                                <span
                                                    class={cn(
                                                        "block truncate text-[12px]",
                                                        focused ? "text-white/70" : "text-white/45",
                                                    )}
                                                >
                                                    {entry.channel.group || "Other"}
                                                </span>
                                            </span>
                                            {isPlaying && (
                                                <Play
                                                    size={14}
                                                    class={cn(
                                                        "shrink-0 fill-current",
                                                        focused ? "text-white" : "text-accent",
                                                    )}
                                                />
                                            )}
                                        </button>
                                    )
                                })
                            )}
                        </div>
                    </div>
                </div>
            )}

            <div
                id="playerOverlay"
                class={cn(
                    "fixed inset-x-0 bottom-0 px-12 pb-10 pt-24 transition-opacity duration-[220ms] ease-[var(--ease-tv)]",
                    showHud ? "opacity-100" : "opacity-0 pointer-events-none",
                )}
                style={{
                    backgroundImage:
                        "linear-gradient(0deg, rgba(4, 6, 10, 0.94) 0%, rgba(4, 6, 10, 0.72) 55%, transparent 100%)",
                }}
            >
                <div class="mx-auto flex max-w-[1680px] items-end justify-between gap-8">
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2.5 text-[13px] font-medium text-white/80">
                            <span class="inline-flex items-center gap-1.5 rounded-full bg-live/20 px-2.5 py-0.5 text-live">
                                <span class="h-1.5 w-1.5 rounded-full bg-live" />
                                Live
                            </span>
                            <span class="rounded-full bg-white/12 px-2.5 py-0.5 text-white/75">
                                {engineLabel}
                            </span>
                            {sourceName && <span class="text-white/55">{sourceName}</span>}
                            {queueTotal > 1 && queueIndex >= 0 && (
                                <span class="rounded-full bg-white/12 px-2.5 py-0.5 text-[12px] font-medium tabular-nums text-white/75">
                                    {queueIndex + 1} / {queueTotal}
                                </span>
                            )}
                        </div>
                        <h1 class="font-display mt-3 line-clamp-2 text-[40px] font-semibold tracking-[-0.02em] leading-tight text-white">
                            {current.channel.name}
                        </h1>
                        <p class="mt-1 truncate text-[16px] text-white/60">
                            {current.channel.group || "Other"}
                        </p>

                        {program && (
                            <div class="mt-4 max-w-[680px]">
                                <div class="flex items-center gap-3 text-[16px] text-white/90">
                                    <span class="truncate font-medium">{program.title}</span>
                                    {program.start && (
                                        <span class="shrink-0 text-[13px] tabular-nums text-white/55">
                                            {formatProgramClock(program.start)} –{" "}
                                            {formatProgramClock(program.end)}
                                        </span>
                                    )}
                                </div>
                                {progress !== null && (
                                    <div class="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/15">
                                        <div
                                            class="h-full rounded-full bg-accent"
                                            style={{ width: `${progress}%` }}
                                        />
                                    </div>
                                )}
                            </div>
                        )}

                        {next && (
                            <p class="mt-2 truncate text-[14px] text-white/55">
                                <span class="mr-2 font-semibold uppercase tracking-[0.08em] text-[11px] text-white/70">
                                    Next
                                </span>
                                {next.title}
                            </p>
                        )}

                        <p class="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-white/50">
                            <span>
                                <kbd class="mr-1 font-semibold text-white/80">CH+/−</kbd> channel
                            </span>
                            <span>
                                <kbd class="mr-1 font-semibold text-white/80">OK / ←</kbd> guide
                            </span>
                            <span>
                                <kbd class="mr-1 font-semibold text-white/80">RED</kbd> favorite
                            </span>
                            <span>
                                <kbd class="mr-1 font-semibold text-white/80">BACK</kbd> exit
                            </span>
                        </p>
                    </div>

                    <div class="flex shrink-0 items-center gap-2.5">
                        <Button
                            variant="secondary"
                            focused={showHud && hudFocus === 0}
                            onClick={openGuide}
                        >
                            <Tv size={16} />
                            Guide
                        </Button>
                        <Button
                            variant={saved ? "primary" : "secondary"}
                            focused={showHud && hudFocus === 1}
                            onClick={() => {
                                toggleFavorite(current.sourceId, current.channel)
                                showOverlay()
                            }}
                        >
                            <Heart size={16} class={saved ? "fill-current" : ""} />
                            {saved ? "Saved" : "Favorite"}
                        </Button>
                        <Button
                            variant="secondary"
                            focused={showHud && hudFocus === 2}
                            onClick={() => {
                                cycleDisplayMethod()
                                showOverlay()
                            }}
                        >
                            <Maximize2 size={16} />
                            {DISPLAY_METHOD_LABELS[method]}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    )
}
