import type { LucideIcon } from "lucide-preact"
import { AlertCircle, ClipboardPaste, Cpu, Link2, Loader2, QrCode, Server } from "lucide-preact"
import { useEffect, useRef, useState } from "preact/hooks"
import { hostOf, originOf, parseAuto, parsePortal } from "../core/api"
import {
    closeModalFocus,
    modalOpen,
    openModalFocus,
    registerZoneHandler,
    type Direction,
} from "../core/focus"
import { addSource, testAndSaveSource } from "../core/sources"
import { cn } from "../lib/cn"
import type { LoadProgress, Source } from "../types/domain"
import { Button } from "./ui/Button"

export type AddTab = "quick" | "m3u" | "xtream" | "stalker" | "qr"

type FocusArea = "tabs" | "inputs" | "footer"
type FooterKey = "cancel" | "saveUntested" | "submit"

const TABS: ReadonlyArray<{ id: AddTab; label: string; Icon: LucideIcon }> = [
    { id: "quick", label: "Quick Paste", Icon: ClipboardPaste },
    { id: "m3u", label: "M3U URL", Icon: Link2 },
    { id: "xtream", label: "Xtream", Icon: Server },
    { id: "stalker", label: "Stalker MAC", Icon: Cpu },
    { id: "qr", label: "Phone (QR)", Icon: QrCode },
]

const MAC_PATTERN = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value))
}

function inputCountFor(tab: AddTab): number {
    if (tab === "quick") return 2
    if (tab === "m3u") return 2
    if (tab === "xtream") return 4
    if (tab === "stalker") return 3
    return 0
}

function detectionLabel(list: Omit<Source, "id">): string {
    if (list.kind === "xtream") {
        return `Detected: Xtream Codes · ${hostOf(list.origin ?? list.url)}`
    }
    if (list.kind === "stalker") return "Detected: Stalker MAC"
    return list.source === "text" ? "Detected: M3U Text" : "Detected: M3U URL"
}

interface FieldProps {
    label: string
    value: string
    onInput: (value: string) => void
    placeholder?: string
    type?: "text" | "url" | "password"
    multiline?: boolean
    disabled?: boolean
    focused?: boolean
    inputRef?: (el: HTMLInputElement | HTMLTextAreaElement | null) => void
    onFocus?: () => void
}

function Field({
    label,
    value,
    onInput,
    placeholder,
    type = "text",
    multiline = false,
    disabled = false,
    focused = false,
    inputRef,
    onFocus,
}: FieldProps) {
    const inputClass = cn(
        "w-full bg-white/[0.07] focus:bg-white/[0.11] focus:outline-none text-text placeholder:text-text-3 px-4 rounded-[10px] text-[17px] disabled:opacity-50 transition-[background-color,box-shadow] duration-[160ms] ease-[var(--ease-tv)]",
        multiline ? "min-h-[172px] resize-none py-4 leading-relaxed" : "h-[54px]",
        focused && "bg-white/[0.12] shadow-[0_0_0_1.5px_rgba(255,255,255,0.6)]",
    )
    return (
        <label class="flex flex-col gap-2.5">
            <span class="text-[14px] font-medium text-text-2">{label}</span>
            {multiline ? (
                <textarea
                    ref={inputRef}
                    aria-label={label}
                    class={inputClass}
                    placeholder={placeholder}
                    value={value}
                    disabled={disabled}
                    onInput={(event) => onInput(event.currentTarget.value)}
                    onFocus={() => onFocus?.()}
                />
            ) : type === "password" ? (
                <input
                    ref={inputRef}
                    aria-label={label}
                    class={inputClass}
                    type="password"
                    placeholder={placeholder}
                    value={value}
                    disabled={disabled}
                    autoComplete="off"
                    onInput={(event) => onInput(event.currentTarget.value)}
                    onFocus={() => onFocus?.()}
                />
            ) : type === "url" ? (
                <input
                    ref={inputRef}
                    aria-label={label}
                    class={inputClass}
                    type="url"
                    placeholder={placeholder}
                    value={value}
                    disabled={disabled}
                    autoComplete="off"
                    onInput={(event) => onInput(event.currentTarget.value)}
                    onFocus={() => onFocus?.()}
                />
            ) : (
                <input
                    ref={inputRef}
                    aria-label={label}
                    class={inputClass}
                    type="text"
                    placeholder={placeholder}
                    value={value}
                    disabled={disabled}
                    autoComplete="off"
                    onInput={(event) => onInput(event.currentTarget.value)}
                    onFocus={() => onFocus?.()}
                />
            )}
        </label>
    )
}

export function AddSourceModal({
    open,
    initialTab,
    onClose,
}: {
    open: boolean
    initialTab?: AddTab
    onClose: () => void
}) {
    const [tab, setTab] = useState<AddTab>(initialTab ?? "quick")
    const [tabDir, setTabDir] = useState<"left" | "right">("right")
    const [name, setName] = useState("")
    const [quickText, setQuickText] = useState("")
    const [m3uUrl, setM3uUrl] = useState("")
    const [xtreamUrl, setXtreamUrl] = useState("")
    const [xtreamUser, setXtreamUser] = useState("")
    const [xtreamPass, setXtreamPass] = useState("")
    const [stalkerUrl, setStalkerUrl] = useState("")
    const [stalkerMac, setStalkerMac] = useState("")
    const [loading, setLoading] = useState(false)
    const [progress, setProgress] = useState<LoadProgress | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [canSaveUntested, setCanSaveUntested] = useState(false)
    const [focusArea, setFocusArea] = useState<FocusArea>("tabs")
    const [focusInput, setFocusInput] = useState(0)
    const [footerFocus, setFooterFocus] = useState<FooterKey>("cancel")
    const inputRefs = useRef<Array<HTMLInputElement | HTMLTextAreaElement | null>>([])
    const tabRefs = useRef<Partial<Record<AddTab, HTMLButtonElement | null>>>({})
    const [tabBar, setTabBar] = useState<{ left: number; width: number } | null>(null)
    const handlerRef = useRef<(dir: Direction) => boolean>(() => false)
    const attemptRef = useRef(0)

    useEffect(() => {
        if (!open) return
        openModalFocus()
        setTab(initialTab ?? "quick")
        setError(null)
        setCanSaveUntested(false)
        setProgress(null)
        setLoading(false)
        setFocusArea("tabs")
        setFocusInput(0)
        setFooterFocus("cancel")
        return () => {
            if (modalOpen.value) closeModalFocus()
        }
        // Reset modal state only when open transitions to true.
    }, [open])

    useEffect(() => {
        if (!open) return
        const el = tabRefs.current[tab]
        if (!el) return
        setTabBar({ left: el.offsetLeft, width: el.offsetWidth })
    }, [open, tab])

    useEffect(() => {
        if (!open) return
        return registerZoneHandler("modal", (dir) => handlerRef.current(dir))
    }, [open])

    const inputCount = inputCountFor(tab)
    const quickResult = parseAuto(quickText, name.trim() || undefined)
    const quickHasText = quickText.trim().length > 0

    function footerKeys(): FooterKey[] {
        const keys: FooterKey[] = ["cancel"]
        if (canSaveUntested) keys.push("saveUntested")
        if (tab !== "qr") keys.push("submit")
        return keys
    }

    function switchTab(next: AddTab): void {
        const fromIdx = TABS.findIndex((item) => item.id === tab)
        const toIdx = TABS.findIndex((item) => item.id === next)
        if (toIdx !== fromIdx) setTabDir(toIdx > fromIdx ? "right" : "left")
        setTab(next)
        setError(null)
        setCanSaveUntested(false)
        setProgress(null)
        setFocusArea("tabs")
        setFocusInput(0)
        setFooterFocus("cancel")
    }

    function closeModal(): void {
        attemptRef.current += 1
        closeModalFocus()
        onClose()
    }

    function buildDraft(): Omit<Source, "id"> | { error: string } {
        const trimmedName = name.trim()

        if (tab === "quick") {
            const result = parseAuto(quickText, trimmedName || undefined)
            if ("error" in result) return { error: result.error }
            return result.list
        }

        if (tab === "m3u") {
            const url = m3uUrl.trim()
            if (!originOf(url)) return { error: "Enter a valid playlist URL (https://...)" }
            return {
                kind: "m3u",
                source: "url",
                url,
                name: trimmedName || hostOf(url),
            }
        }

        if (tab === "xtream") {
            const portal = parsePortal(xtreamUrl.trim(), xtreamUser.trim(), xtreamPass)
            if (!portal) {
                return { error: "Enter a valid server URL, username and password" }
            }
            return {
                kind: "xtream",
                source: "creds",
                origin: portal.origin,
                user: portal.user,
                pass: portal.pass,
                name: trimmedName || hostOf(portal.origin),
            }
        }

        if (tab === "stalker") {
            const url = stalkerUrl.trim()
            const mac = stalkerMac.trim().toUpperCase()
            const origin = originOf(url)
            if (!origin) return { error: "Enter a valid portal URL (https://...)" }
            if (!MAC_PATTERN.test(mac)) return { error: "MAC must look like 00:1A:79:XX:XX:XX" }
            return {
                kind: "stalker",
                source: "mac",
                origin,
                mac,
                name: trimmedName || hostOf(origin),
            }
        }

        return { error: "Phone pairing is coming soon" }
    }

    async function handleSubmit(): Promise<void> {
        if (loading) return
        const result = buildDraft()
        if ("error" in result) {
            setError(result.error)
            setCanSaveUntested(false)
            return
        }
        const attempt = attemptRef.current + 1
        attemptRef.current = attempt
        setError(null)
        setCanSaveUntested(false)
        setProgress(null)
        setLoading(true)
        try {
            const saved = await testAndSaveSource(
                result,
                (next) => {
                    if (attempt !== attemptRef.current) return
                    setProgress(next)
                },
                () => attempt !== attemptRef.current,
            )
            if (attempt !== attemptRef.current || !saved) return
            setLoading(false)
            closeModal()
        } catch (caught) {
            if (attempt !== attemptRef.current) return
            setLoading(false)
            setError(caught instanceof Error ? caught.message : String(caught))
            setCanSaveUntested(true)
        }
    }

    function handleSaveUntested(): void {
        if (loading) return
        const result = buildDraft()
        if ("error" in result) {
            setError(result.error)
            return
        }
        addSource(result)
        setLoading(false)
        closeModal()
    }

    const refFor = (index: number) => (el: HTMLInputElement | HTMLTextAreaElement | null) => {
        inputRefs.current[index] = el
    }

    const focusFor = (index: number) => () => {
        setFocusArea("inputs")
        setFocusInput(index)
    }

    handlerRef.current = (dir: Direction): boolean => {
        if (dir === "back") {
            closeModal()
            return true
        }
        if (loading) return true

        const buttons = footerKeys()

        if (dir === "up" || dir === "down") {
            if (focusArea === "tabs") {
                if (dir === "down") {
                    if (inputCount > 0) {
                        setFocusArea("inputs")
                        setFocusInput(0)
                    } else {
                        setFocusArea("footer")
                        setFooterFocus(buttons[0] ?? "cancel")
                    }
                }
                return true
            }
            if (focusArea === "inputs") {
                if (dir === "up") {
                    if (focusInput <= 0) setFocusArea("tabs")
                    else setFocusInput(focusInput - 1)
                } else if (focusInput >= inputCount - 1) {
                    setFocusArea("footer")
                    setFooterFocus(buttons[0] ?? "cancel")
                } else {
                    setFocusInput(focusInput + 1)
                }
                return true
            }
            if (dir === "up") {
                if (inputCount > 0) {
                    setFocusArea("inputs")
                    setFocusInput(inputCount - 1)
                } else {
                    setFocusArea("tabs")
                }
            }
            return true
        }

        if (dir === "left" || dir === "right") {
            if (focusArea === "tabs") {
                const currentIndex = TABS.findIndex((item) => item.id === tab)
                const step = dir === "left" ? -1 : 1
                const nextIndex = clamp(currentIndex + step, 0, TABS.length - 1)
                if (nextIndex !== currentIndex) switchTab(TABS[nextIndex].id)
                return true
            }
            if (focusArea === "footer") {
                const currentIndex = Math.max(0, buttons.indexOf(footerFocus))
                const step = dir === "left" ? -1 : 1
                const nextIndex = clamp(currentIndex + step, 0, buttons.length - 1)
                const next = buttons[nextIndex]
                if (next) setFooterFocus(next)
                return true
            }
            return true
        }

        if (dir === "select") {
            if (focusArea === "tabs") return true
            if (focusArea === "inputs") {
                inputRefs.current[focusInput]?.focus()
                return true
            }
            if (footerFocus === "cancel") closeModal()
            else if (footerFocus === "saveUntested") handleSaveUntested()
            else if (footerFocus === "submit") void handleSubmit()
            return true
        }

        return true
    }

    if (!open) return null

    return (
        <div
            class="tv-scrim-in fixed inset-0 z-50 flex items-center justify-center bg-[#020408]/88 p-8"
            role="dialog"
            aria-modal="true"
            aria-label="Add Source"
            onClick={(event) => {
                if (event.target === event.currentTarget) closeModal()
            }}
        >
            <div class="tv-modal-in w-full max-w-[860px] rounded-2xl bg-modal px-10 py-9 shadow-[0_32px_90px_rgba(0,0,0,0.82)]">
                <div>
                    <h2 class="font-display text-[32px] font-semibold tracking-[-0.025em] text-text leading-tight">
                        Add Source
                    </h2>
                    <p class="mt-2 text-[16px] text-text-2">
                        Paste a playlist or credentials to auto-detect, or pick a connection mode.
                    </p>
                </div>

                <div
                    class="relative mt-7 flex flex-wrap items-center gap-7 border-b border-white/[0.08]"
                    role="tablist"
                    aria-label="Source type"
                >
                    {TABS.map(({ id, label, Icon }) => {
                        const active = tab === id
                        const focused = focusArea === "tabs" && active
                        return (
                            <button
                                key={id}
                                ref={(el) => {
                                    tabRefs.current[id] = el
                                }}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                data-focused={focused ? "true" : undefined}
                                disabled={loading}
                                onClick={() => switchTab(id)}
                                class={cn(
                                    "-mb-px flex cursor-pointer items-center gap-2 pb-3.5 text-[15px] font-medium transition-[transform,color] duration-[200ms] ease-[var(--ease-tv)] select-none disabled:opacity-50",
                                    active ? "text-white" : "text-text-3 hover:text-text-2",
                                    focused && "scale-[1.03] text-white",
                                )}
                            >
                                <Icon size={17} />
                                <span>{label}</span>
                            </button>
                        )
                    })}
                    {tabBar && tabBar.width > 0 && (
                        <span
                            aria-hidden="true"
                            class="pointer-events-none absolute -bottom-px left-0 h-[2px] w-full origin-left bg-white transition-[transform,opacity] duration-[240ms] ease-[var(--ease-tv)] will-change-transform"
                            style={{
                                transform: `translate3d(${tabBar.left}px, 0, 0) scaleX(${tabBar.width / 100})`,
                                width: "100px",
                            }}
                        />
                    )}
                </div>

                <div
                    key={tab}
                    class={cn(
                        "mt-7 h-[348px] flex flex-col justify-center overflow-y-auto overflow-x-hidden",
                        tabDir === "right" ? "tv-panel-right" : "tv-panel-left",
                    )}
                >
                    {tab === "quick" && (
                        <div class="flex flex-col gap-4">
                            <Field
                                label="Name (optional)"
                                value={name}
                                onInput={setName}
                                placeholder="My playlist"
                                disabled={loading}
                                focused={focusArea === "inputs" && focusInput === 0}
                                inputRef={refFor(0)}
                                onFocus={focusFor(0)}
                            />
                            <Field
                                label="Paste anything"
                                value={quickText}
                                onInput={setQuickText}
                                placeholder="Paste an M3U URL, #EXTM3U playlist, Xtream credentials or Stalker MAC"
                                multiline
                                disabled={loading}
                                focused={focusArea === "inputs" && focusInput === 1}
                                inputRef={refFor(1)}
                                onFocus={focusFor(1)}
                            />
                            <div role="status" data-testid="quick-detection" class="min-h-[28px]">
                                {"error" in quickResult ? (
                                    <span
                                        class={cn(
                                            "text-[13px]",
                                            quickHasText ? "text-warn" : "text-text-3",
                                        )}
                                    >
                                        {quickResult.error}
                                    </span>
                                ) : (
                                    <span class="text-[13px] text-text-2">
                                        {detectionLabel(quickResult.list)}
                                    </span>
                                )}
                            </div>
                        </div>
                    )}

                    {tab === "m3u" && (
                        <div class="flex flex-col gap-4">
                            <Field
                                label="Name (optional)"
                                value={name}
                                onInput={setName}
                                placeholder="My playlist"
                                disabled={loading}
                                focused={focusArea === "inputs" && focusInput === 0}
                                inputRef={refFor(0)}
                                onFocus={focusFor(0)}
                            />
                            <Field
                                label="Playlist URL"
                                type="url"
                                value={m3uUrl}
                                onInput={setM3uUrl}
                                placeholder="https://example.com/playlist.m3u8"
                                disabled={loading}
                                focused={focusArea === "inputs" && focusInput === 1}
                                inputRef={refFor(1)}
                                onFocus={focusFor(1)}
                            />
                            <p class="text-[13px] text-text-3">
                                Works with M3U, M3U8 and Xtream-compatible playlist links.
                            </p>
                        </div>
                    )}

                    {tab === "xtream" && (
                        <div class="flex flex-col gap-4">
                            <Field
                                label="Name (optional)"
                                value={name}
                                onInput={setName}
                                placeholder="My Xtream portal"
                                disabled={loading}
                                focused={focusArea === "inputs" && focusInput === 0}
                                inputRef={refFor(0)}
                                onFocus={focusFor(0)}
                            />
                            <Field
                                label="Server URL"
                                type="url"
                                value={xtreamUrl}
                                onInput={setXtreamUrl}
                                placeholder="https://panel.example.com"
                                disabled={loading}
                                focused={focusArea === "inputs" && focusInput === 1}
                                inputRef={refFor(1)}
                                onFocus={focusFor(1)}
                            />
                            <div class="grid grid-cols-2 gap-4">
                                <Field
                                    label="Username"
                                    value={xtreamUser}
                                    onInput={setXtreamUser}
                                    placeholder="username"
                                    disabled={loading}
                                    focused={focusArea === "inputs" && focusInput === 2}
                                    inputRef={refFor(2)}
                                    onFocus={focusFor(2)}
                                />
                                <Field
                                    label="Password"
                                    type="password"
                                    value={xtreamPass}
                                    onInput={setXtreamPass}
                                    placeholder="password"
                                    disabled={loading}
                                    focused={focusArea === "inputs" && focusInput === 3}
                                    inputRef={refFor(3)}
                                    onFocus={focusFor(3)}
                                />
                            </div>
                        </div>
                    )}

                    {tab === "stalker" && (
                        <div class="flex flex-col gap-4">
                            <Field
                                label="Name (optional)"
                                value={name}
                                onInput={setName}
                                placeholder="My Stalker portal"
                                disabled={loading}
                                focused={focusArea === "inputs" && focusInput === 0}
                                inputRef={refFor(0)}
                                onFocus={focusFor(0)}
                            />
                            <Field
                                label="Portal URL"
                                type="url"
                                value={stalkerUrl}
                                onInput={setStalkerUrl}
                                placeholder="http://portal.example.com"
                                disabled={loading}
                                focused={focusArea === "inputs" && focusInput === 1}
                                inputRef={refFor(1)}
                                onFocus={focusFor(1)}
                            />
                            <Field
                                label="MAC Address"
                                value={stalkerMac}
                                onInput={setStalkerMac}
                                placeholder="00:1A:79:XX:XX:XX"
                                disabled={loading}
                                focused={focusArea === "inputs" && focusInput === 2}
                                inputRef={refFor(2)}
                                onFocus={focusFor(2)}
                            />
                            <p class="text-[13px] text-text-3">
                                Use the same MAC address your provider has authorised.
                            </p>
                        </div>
                    )}

                    {tab === "qr" && (
                        <div class="flex flex-col sm:flex-row items-center gap-10 py-3">
                            <div class="flex h-[212px] w-[212px] shrink-0 items-center justify-center rounded-xl bg-[#f4f7fb] p-5">
                                <QrCode size={156} strokeWidth={1.6} class="text-[#0b0e14]" />
                            </div>
                            <div class="flex flex-col items-start text-left">
                                <div class="flex items-baseline gap-3">
                                    <h3 class="font-display text-[26px] font-semibold tracking-[-0.02em] text-text">
                                        Phone Pairing
                                    </h3>
                                    <span class="text-[13px] font-medium text-text-3">v2.1</span>
                                </div>
                                <p class="mt-2 max-w-[420px] text-[16px] leading-relaxed text-text-2">
                                    Send playlists from your phone without typing on the TV.
                                </p>
                                <ol class="mt-6 space-y-2.5 text-[15px] text-text-2">
                                    <li class="flex gap-3">
                                        <span class="w-3 shrink-0 tabular-nums text-text-3">1</span>
                                        <span>Scan with your camera</span>
                                    </li>
                                    <li class="flex gap-3">
                                        <span class="w-3 shrink-0 tabular-nums text-text-3">2</span>
                                        <span>Paste playlist or credentials</span>
                                    </li>
                                    <li class="flex gap-3">
                                        <span class="w-3 shrink-0 tabular-nums text-text-3">3</span>
                                        <span>Sent encrypted to your TV</span>
                                    </li>
                                </ol>
                                <p class="mt-5 text-[13px] text-text-3">Coming soon</p>
                            </div>
                        </div>
                    )}

                    {error && (
                        <div
                            role="alert"
                            class="mt-4 flex items-start gap-3 rounded-[var(--radius-md)] border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"
                        >
                            <AlertCircle size={18} class="mt-0.5 shrink-0" />
                            <span class="break-words">{error}</span>
                        </div>
                    )}

                    {loading && (
                        <div class="mt-4 flex flex-col gap-2">
                            <div class="flex items-center justify-between gap-3 text-sm text-text-2">
                                <span class="flex items-center gap-2">
                                    <Loader2 size={16} class="animate-spin" />
                                    {progress?.label ?? "Testing source…"}
                                </span>
                                {typeof progress?.count === "number" && (
                                    <span class="tabular-nums text-text-3">
                                        {progress.count.toLocaleString()} channels
                                    </span>
                                )}
                            </div>
                            <div class="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                                <div class="h-full w-1/2 animate-pulse rounded-full bg-accent" />
                            </div>
                        </div>
                    )}
                </div>

                <div class="mt-7 flex flex-wrap items-center justify-end gap-3 border-t border-white/[0.06] pt-5">
                    <Button
                        variant="ghost"
                        size="lg"
                        focused={focusArea === "footer" && footerFocus === "cancel"}
                        onClick={closeModal}
                    >
                        Cancel
                    </Button>
                    {canSaveUntested && (
                        <Button
                            variant="secondary"
                            size="lg"
                            focused={focusArea === "footer" && footerFocus === "saveUntested"}
                            disabled={loading}
                            onClick={handleSaveUntested}
                        >
                            Save Without Testing
                        </Button>
                    )}
                    {tab !== "qr" && (
                        <Button
                            variant="primary"
                            size="lg"
                            focused={focusArea === "footer" && footerFocus === "submit"}
                            disabled={loading}
                            onClick={() => void handleSubmit()}
                        >
                            {loading && <Loader2 size={18} class="animate-spin" />}
                            Test & Save
                        </Button>
                    )}
                </div>
            </div>
        </div>
    )
}
