import { Globe, Image, Maximize2, Play } from "lucide-preact"
import { useEffect, useRef, useState } from "preact/hooks"
import { Button } from "../components/ui/Button"
import {
    focusZone,
    getContentFocus,
    registerZoneHandler,
    setContentFocus,
    type ContentFocusPos,
} from "../core/focus"
import {
    autoplayLast,
    DISPLAY_METHOD_LABELS,
    DISPLAY_METHODS,
    displayMethod,
    proxyUrl,
    setDisplayMethodPref,
    setProxyUrl,
    toggleAutoplayLast,
} from "../core/library"
import { player } from "../core/player"
import { sourceCount } from "../core/sources"
import { APP_VERSION } from "../core/updates"
import { cn } from "../lib/cn"
import {
    backdropEnabled,
    setTheme,
    THEMES,
    themeId,
    toggleBackdrop,
    type ThemeMeta,
} from "../theme/themes"

const DEFAULT_FOCUS: ContentFocusPos = { section: "themes", index: 0 }

function clampThemeIndex(index: number): number {
    return Math.min(Math.max(index, 0), THEMES.length - 1)
}

function clampAspectIndex(index: number): number {
    return Math.min(Math.max(index, 0), DISPLAY_METHODS.length - 1)
}

function activeAspectIndex(): number {
    return clampAspectIndex(DISPLAY_METHODS.indexOf(displayMethod.value))
}

const PROXY_ERROR = "Proxy URL must start with http:// or https://"
const PROXY_MAX_INDEX = 2

function clampProxyIndex(index: number): number {
    return Math.min(Math.max(index, 0), PROXY_MAX_INDEX)
}

function isThemesSection(section: string): boolean {
    return section === "themes"
}

export function SettingsScreen() {
    const [focus, setFocusState] = useState<ContentFocusPos>(() =>
        getContentFocus("settings", DEFAULT_FOCUS),
    )

    function commitFocus(next: ContentFocusPos): void {
        setFocusState(next)
        setContentFocus("settings", next)
    }

    const [proxyDraft, setProxyDraft] = useState(() => proxyUrl.value)
    const [proxyError, setProxyError] = useState<string | null>(null)
    const [proxyNotice, setProxyNotice] = useState<string | null>(null)
    const [proxyInputFocused, setProxyInputFocused] = useState(false)
    const proxyInputRef = useRef<HTMLInputElement>(null)

    function saveProxyValue(): void {
        const raw = proxyDraft.trim()
        if (!raw) {
            clearProxyValue()
            return
        }
        if (!setProxyUrl(raw)) {
            setProxyError(PROXY_ERROR)
            setProxyNotice(null)
            return
        }
        setProxyDraft(proxyUrl.value)
        setProxyError(null)
        setProxyNotice("Proxy saved.")
        commitFocus({ section: "proxy", index: 0 })
    }

    function clearProxyValue(): void {
        setProxyUrl("")
        setProxyDraft("")
        setProxyError(null)
        setProxyNotice("Proxy cleared.")
        commitFocus({ section: "proxy", index: 0 })
    }

    function focusProxyInput(): void {
        setProxyInputFocused(true)
        proxyInputRef.current?.focus()
        commitFocus({ section: "proxy", index: 0 })
    }

    useEffect(() => {
        return registerZoneHandler("content", (dir) => {
            if (dir === "back") return false

            if (isThemesSection(focus.section)) {
                const index = clampThemeIndex(focus.index)
                if (dir === "left") {
                    if (index === 0) return false
                    commitFocus({ section: "themes", index: index - 1 })
                    return true
                }
                if (dir === "right") {
                    commitFocus({
                        section: "themes",
                        index: Math.min(THEMES.length - 1, index + 1),
                    })
                    return true
                }
                if (dir === "down") {
                    commitFocus({ section: "backdrop", index: 0 })
                    return true
                }
                if (dir === "select") {
                    setTheme(THEMES[index].id)
                    return true
                }
                if (dir === "up") return true
                return false
            }

            if (focus.section === "backdrop") {
                if (dir === "up") {
                    const activeIndex = THEMES.findIndex((theme) => theme.id === themeId.value)
                    commitFocus({ section: "themes", index: clampThemeIndex(activeIndex) })
                    return true
                }
                if (dir === "down") {
                    commitFocus({ section: "autoplay", index: 0 })
                    return true
                }
                if (dir === "left") return false
                if (dir === "select") {
                    toggleBackdrop()
                    commitFocus({ section: "backdrop", index: 0 })
                    return true
                }
                return true
            }

            if (focus.section === "autoplay") {
                if (dir === "up") {
                    commitFocus({ section: "backdrop", index: 0 })
                    return true
                }
                if (dir === "down") {
                    commitFocus({ section: "aspect", index: activeAspectIndex() })
                    return true
                }
                if (dir === "left") return false
                if (dir === "select") {
                    toggleAutoplayLast()
                    commitFocus({ section: "autoplay", index: 0 })
                    return true
                }
                return true
            }

            if (focus.section === "aspect") {
                const index = clampAspectIndex(focus.index)
                if (dir === "up") {
                    commitFocus({ section: "autoplay", index: 0 })
                    return true
                }
                if (dir === "down") {
                    commitFocus({ section: "proxy", index: 0 })
                    return true
                }
                if (dir === "left") {
                    if (index === 0) return false
                    commitFocus({ section: "aspect", index: index - 1 })
                    return true
                }
                if (dir === "right") {
                    commitFocus({
                        section: "aspect",
                        index: Math.min(DISPLAY_METHODS.length - 1, index + 1),
                    })
                    return true
                }
                if (dir === "select") {
                    setDisplayMethodPref(DISPLAY_METHODS[index])
                    commitFocus({ section: "aspect", index })
                    return true
                }
                return true
            }

            if (focus.section === "proxy") {
                const index = clampProxyIndex(focus.index)
                if (dir === "up") {
                    commitFocus({ section: "aspect", index: activeAspectIndex() })
                    return true
                }
                if (dir === "down") return true
                if (dir === "left") {
                    if (index === 0) return false
                    commitFocus({ section: "proxy", index: index - 1 })
                    return true
                }
                if (dir === "right") {
                    commitFocus({
                        section: "proxy",
                        index: Math.min(PROXY_MAX_INDEX, index + 1),
                    })
                    return true
                }
                if (dir === "select") {
                    if (index === 0) focusProxyInput()
                    else if (index === 1) saveProxyValue()
                    else clearProxyValue()
                    return true
                }
                return true
            }

            return true
        })
    }, [focus, proxyDraft])

    const inContent = focusZone.value === "content"
    const activeIndex = clampThemeIndex(focus.index)
    const themesFocused = inContent && isThemesSection(focus.section)
    const backdropFocused = inContent && focus.section === "backdrop"
    const autoplayFocused = inContent && focus.section === "autoplay"
    const aspectFocused = inContent && focus.section === "aspect"
    const aspectIndex =
        focus.section === "aspect" ? clampAspectIndex(focus.index) : activeAspectIndex()
    const proxyFocused = inContent && focus.section === "proxy"
    const proxyIndex = focus.section === "proxy" ? clampProxyIndex(focus.index) : 0
    const proxyInsecure = /^http:\/\//i.test(proxyDraft.trim())

    function selectTheme(theme: ThemeMeta, index: number): void {
        setTheme(theme.id)
        commitFocus({ section: "themes", index })
    }

    function selectBackdrop(): void {
        toggleBackdrop()
        commitFocus({ section: "backdrop", index: 0 })
    }

    function selectAutoplay(): void {
        toggleAutoplayLast()
        commitFocus({ section: "autoplay", index: 0 })
    }

    function selectAspect(index: number): void {
        const next = clampAspectIndex(index)
        setDisplayMethodPref(DISPLAY_METHODS[next])
        commitFocus({ section: "aspect", index: next })
    }

    return (
        <div class="flex max-w-[1380px] flex-col gap-8 px-12 py-10">
            <header>
                <h1 class="font-display text-4xl font-semibold tracking-[-0.02em] text-text">
                    Settings
                </h1>
                <p class="mt-2 text-text-2">
                    Appearance, atmospheric backdrop, and playback runtime.
                </p>
            </header>

            <section>
                <h2 class="font-display mb-3 text-sm font-medium tracking-[0.12em] text-text-3 uppercase">
                    Theme
                </h2>
                <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    {THEMES.map((theme, index) => {
                        const active = themeId.value === theme.id
                        const focused = themesFocused && activeIndex === index
                        return (
                            <button
                                key={theme.id}
                                type="button"
                                aria-pressed={active}
                                onClick={() => selectTheme(theme, index)}
                                class={cn(
                                    "flex flex-col gap-3 rounded-2xl bg-panel p-4 text-left transition-colors",
                                    active && "bg-white/[0.1]",
                                    focused && "tv-card-focused",
                                )}
                            >
                                <div
                                    class="relative h-24 overflow-hidden rounded-xl"
                                    style={{ background: theme.bgPreview }}
                                >
                                    <div class="absolute inset-y-0 left-0 w-1/4 bg-black/25" />
                                    <div
                                        class="absolute top-1/2 left-3 h-2 w-10 -translate-y-1/2 rounded-full"
                                        style={{ background: theme.swatch }}
                                    />
                                    <div class="absolute right-3 bottom-3 h-2 w-16 rounded-full bg-white/10" />
                                </div>
                                <div class="flex items-center justify-between gap-2">
                                    <span class="text-base font-medium text-text">
                                        {theme.label}
                                    </span>
                                    {active && (
                                        <span
                                            class="size-1.5 rounded-full bg-text"
                                            aria-hidden="true"
                                        />
                                    )}
                                </div>
                                <p class="text-sm text-text-2">{theme.description}</p>
                            </button>
                        )
                    })}
                </div>
            </section>

            <section
                class={cn(
                    "flex items-center justify-between gap-6 rounded-2xl bg-panel px-6 py-5",
                    backdropFocused && "tv-card-focused",
                )}
            >
                <div class="flex items-start gap-4">
                    <div class="rounded-xl bg-white/[0.05] p-2.5 text-text-2">
                        <Image size={20} />
                    </div>
                    <div>
                        <h2 class="font-display text-lg font-medium text-text">
                            Atmospheric Backdrop
                        </h2>
                        <p class="mt-1 max-w-[720px] text-sm text-text-2">
                            Display the dark alpine backdrop (cloudbreaker-evening) behind
                            translucent panels. Automatically hidden during playback.
                        </p>
                    </div>
                </div>
                <Button
                    variant={backdropEnabled.value ? "primary" : "secondary"}
                    size="lg"
                    focused={backdropFocused}
                    aria-pressed={backdropEnabled.value}
                    onClick={selectBackdrop}
                >
                    {backdropEnabled.value ? "On" : "Off"}
                </Button>
            </section>

            <section class="rounded-2xl bg-panel px-6 py-5">
                <h2 class="font-display mb-4 text-sm font-medium tracking-[0.12em] text-text-3 uppercase">
                    Playback
                </h2>
                <div class="grid gap-4">
                    <div
                        class={cn(
                            "flex items-center justify-between gap-6 rounded-xl bg-white/[0.05] px-4 py-3",
                            autoplayFocused && "tv-card-focused",
                        )}
                    >
                        <div class="flex items-start gap-4">
                            <div class="rounded-xl bg-white/[0.05] p-2.5 text-text-2">
                                <Play size={20} />
                            </div>
                            <div>
                                <h3 class="font-display text-lg font-medium text-text">
                                    Autoplay last channel
                                </h3>
                                <p class="mt-1 max-w-[720px] text-sm text-text-2">
                                    Resume the last played channel when the app starts.
                                </p>
                            </div>
                        </div>
                        <Button
                            variant={autoplayLast.value ? "primary" : "secondary"}
                            size="lg"
                            focused={autoplayFocused}
                            aria-pressed={autoplayLast.value}
                            onClick={selectAutoplay}
                        >
                            {autoplayLast.value ? "On" : "Off"}
                        </Button>
                    </div>

                    <div
                        class={cn(
                            "flex items-center justify-between gap-6 rounded-xl bg-white/[0.05] px-4 py-3",
                            aspectFocused && "tv-card-focused",
                        )}
                    >
                        <div class="flex items-start gap-4">
                            <div class="rounded-xl bg-white/[0.05] p-2.5 text-text-2">
                                <Maximize2 size={20} />
                            </div>
                            <div>
                                <h3 class="font-display text-lg font-medium text-text">
                                    Video Aspect Ratio
                                </h3>
                                <p class="mt-1 max-w-[720px] text-sm text-text-2">
                                    Choose how live channels fit the screen.
                                </p>
                            </div>
                        </div>
                        <div class="flex items-center gap-2">
                            {DISPLAY_METHODS.map((method, index) => {
                                const active = displayMethod.value === method
                                const focused = aspectFocused && aspectIndex === index
                                return (
                                    <Button
                                        key={method}
                                        variant={active ? "primary" : "secondary"}
                                        size="md"
                                        focused={focused}
                                        aria-pressed={active}
                                        onClick={() => selectAspect(index)}
                                    >
                                        {DISPLAY_METHOD_LABELS[method]}
                                    </Button>
                                )
                            })}
                        </div>
                    </div>
                </div>
            </section>

            <section class="rounded-2xl bg-panel px-6 py-5">
                <h2 class="font-display mb-4 text-sm font-medium tracking-[0.12em] text-text-3 uppercase">
                    Proxy / Relay
                </h2>
                <div
                    class={cn(
                        "flex items-start justify-between gap-6 rounded-xl bg-white/[0.05] px-4 py-4",
                        proxyFocused && "tv-card-focused",
                    )}
                >
                    <div class="flex min-w-0 flex-1 items-start gap-4">
                        <div class="rounded-xl bg-white/[0.05] p-2.5 text-text-2">
                            <Globe size={20} />
                        </div>
                        <div class="min-w-0 flex-1">
                            <label class="flex flex-col gap-2.5">
                                <span class="text-[14px] font-medium text-text-2">
                                    Proxy / Relay URL
                                </span>
                                <input
                                    ref={proxyInputRef}
                                    type="url"
                                    aria-label="Proxy / Relay URL"
                                    placeholder="https://relay.example.com/?token=..."
                                    value={proxyDraft}
                                    autoComplete="off"
                                    onInput={(event) => {
                                        setProxyDraft(event.currentTarget.value)
                                        setProxyError(null)
                                        setProxyNotice(null)
                                    }}
                                    onFocus={() => {
                                        setProxyInputFocused(true)
                                        commitFocus({ section: "proxy", index: 0 })
                                    }}
                                    onBlur={() => setProxyInputFocused(false)}
                                    onKeyDown={(event) => {
                                        if (event.key === "Escape") {
                                            event.currentTarget.blur()
                                            event.preventDefault()
                                        }
                                    }}
                                    class={cn(
                                        "w-full bg-white/[0.07] focus:bg-white/[0.11] focus:outline-none text-text placeholder:text-text-3 px-4 rounded-[10px] text-[17px] h-[54px] transition-[background-color,box-shadow] duration-[160ms] ease-[var(--ease-tv)]",
                                        proxyFocused &&
                                            proxyIndex === 0 &&
                                            !proxyInputFocused &&
                                            "bg-white/[0.12] shadow-[0_0_0_1.5px_rgba(255,255,255,0.6)]",
                                    )}
                                />
                            </label>
                            {proxyError && (
                                <p role="alert" class="mt-2 text-[13px] text-danger">
                                    {proxyError}
                                </p>
                            )}
                            {proxyNotice && !proxyError && (
                                <p role="status" class="mt-2 text-[13px] text-text-2">
                                    {proxyNotice}
                                </p>
                            )}
                            {proxyInsecure && (
                                <p role="note" class="mt-2 text-[13px] text-warn">
                                    Plain http:// relays send credentials and stream URLs
                                    unencrypted. Use https:// when possible.
                                </p>
                            )}
                            <p class="mt-2 text-[13px] text-text-3">
                                Traffic and source credentials pass through this relay. Per-source
                                settings override this default.
                            </p>
                        </div>
                    </div>
                    <div class="flex shrink-0 items-center gap-2">
                        <Button
                            variant="primary"
                            size="md"
                            focused={proxyFocused && proxyIndex === 1}
                            onClick={saveProxyValue}
                        >
                            Save
                        </Button>
                        <Button
                            variant="secondary"
                            size="md"
                            focused={proxyFocused && proxyIndex === 2}
                            onClick={clearProxyValue}
                        >
                            Clear
                        </Button>
                    </div>
                </div>
            </section>

            <section class="rounded-2xl bg-panel px-6 py-5">
                <h2 class="font-display text-sm font-medium tracking-[0.12em] text-text-3 uppercase">
                    System
                </h2>
                <dl class="mt-4 grid grid-cols-3 gap-6">
                    <div class="rounded-xl bg-white/[0.05] px-4 py-3">
                        <dt class="text-xs tracking-[0.08em] text-text-3 uppercase">Engine</dt>
                        <dd class="mt-1 text-base text-text">
                            {player.hardware() ? "AVPlay hardware" : "<video> fallback"}
                        </dd>
                    </div>
                    <div class="rounded-xl bg-white/[0.05] px-4 py-3">
                        <dt class="text-xs tracking-[0.08em] text-text-3 uppercase">
                            Connected Sources
                        </dt>
                        <dd class="mt-1 text-base text-text">{sourceCount.value}</dd>
                    </div>
                    <div class="rounded-xl bg-white/[0.05] px-4 py-3">
                        <dt class="text-xs tracking-[0.08em] text-text-3 uppercase">App Version</dt>
                        <dd class="mt-1 text-base text-text">VexonTV v{APP_VERSION}</dd>
                    </div>
                </dl>
            </section>
        </div>
    )
}
