import { Check, Loader2, Upload } from "lucide-preact"
import { useEffect, useRef, useState } from "preact/hooks"
import type { SourceDraft } from "@vexontv/shared"
import {
    hostOf,
    isValidMac,
    MAX_SYNC_SOURCES,
    normalizePairCode,
    originOf,
    parseAuto,
    parsePortal,
    parseProxyUrl,
} from "@vexontv/shared"
import {
    addSourceLive,
    ensureSyncSession,
    safeGo,
    sendManualSource,
    sessionError,
    sessionItems,
    sessionLive,
} from "../lib/syncSession"
import { SyncModeTabs, type SyncMode } from "./SyncModeTabs"

const MAX_M3U_FILE_BYTES = 1_000_000

function friendlyDetection(draft: SourceDraft): string {
    if (draft.kind === "xtream") {
        return `Found account details for ${hostOf(draft.origin ?? draft.url)}`
    }
    if (draft.kind === "stalker") {
        return `Found device MAC ${draft.mac ?? ""}`.trim()
    }
    return draft.source === "text"
        ? "Found playlist file text"
        : `Found playlist link from ${hostOf(draft.url)}`
}

export default function SyncAddView({ code: rawCode }: { code: string }) {
    const code = normalizePairCode(rawCode)
    const [ready, setReady] = useState(false)
    const [mode, setMode] = useState<SyncMode>("smart")
    const [name, setName] = useState("")
    const [smartText, setSmartText] = useState("")
    const [m3uUrl, setM3uUrl] = useState("")
    const [m3uText, setM3uText] = useState("")
    const [m3uFileName, setM3uFileName] = useState("")
    const [xtreamUrl, setXtreamUrl] = useState("")
    const [xtreamUser, setXtreamUser] = useState("")
    const [xtreamPass, setXtreamPass] = useState("")
    const [stalkerUrl, setStalkerUrl] = useState("")
    const [stalkerMac, setStalkerMac] = useState("")
    const [proxyUrl, setProxyUrl] = useState("")
    const [canClipboardRead, setCanClipboardRead] = useState(false)
    const [sending, setSending] = useState(false)
    const [sent, setSent] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const fileInputRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
        setCanClipboardRead(
            typeof navigator !== "undefined" && typeof navigator.clipboard?.readText === "function",
        )
        let active = true
        void ensureSyncSession(code).then((state) => {
            if (!active) return
            if (state === "closed" || state === "expired") {
                safeGo(`/sync/${encodeURIComponent(code)}`, { history: "replace" })
                return
            }
            if (state === "error") {
                setError(sessionError.value || "Could not connect to your TV. Try again.")
            }
            setReady(true)
        })
        return () => {
            active = false
        }
    }, [code])

    function hasInput(): boolean {
        if (mode === "smart") return smartText.trim().length > 0
        if (mode === "m3u") return m3uText.trim().length > 0 || m3uUrl.trim().length > 0
        if (mode === "xtream") {
            return Boolean(xtreamUrl.trim() || xtreamUser.trim() || xtreamPass)
        }
        return Boolean(stalkerUrl.trim() || stalkerMac.trim())
    }

    async function handlePaste(): Promise<void> {
        try {
            const text = await navigator.clipboard.readText()
            if (text.trim()) {
                setSmartText(text)
                setError(null)
            }
        } catch {
            setError("Long-press the box and tap Paste.")
        }
    }

    async function handleFileChange(input: HTMLInputElement): Promise<void> {
        const file = input.files?.[0]
        input.value = ""
        if (!file) return
        if (file.size > MAX_M3U_FILE_BYTES) {
            setError("Choose an .m3u file under 1 MB.")
            return
        }
        try {
            const text = await file.text()
            if (new TextEncoder().encode(text).length > MAX_M3U_FILE_BYTES) {
                setError("Choose an .m3u file under 1 MB.")
                return
            }
            setM3uText(text)
            setM3uFileName(file.name)
            setM3uUrl("")
            setError(null)
        } catch {
            setError("Could not read that file. Try another one.")
        }
    }

    function buildDraft(): { draft: SourceDraft } | { error: string } {
        const trimmedName = name.trim()
        const trimmedProxy = proxyUrl.trim()
        let validProxy: string | undefined
        if (trimmedProxy) {
            const parsed = parseProxyUrl(trimmedProxy)
            if (!parsed) return { error: "Start the proxy URL with http:// or https://" }
            validProxy = parsed
        }
        const proxyField = validProxy ? { proxyUrl: validProxy } : {}
        if (mode === "smart") {
            const result = parseAuto(smartText, trimmedName || undefined)
            if ("error" in result) {
                return { error: "We couldn't recognize that. Try Link, Login, or MAC." }
            }
            return { draft: { ...result.list, ...proxyField } }
        }
        if (mode === "m3u") {
            if (m3uText.trim()) {
                const fallbackName =
                    m3uFileName.replace(/\.(m3u8?|M3U8?)$/, "").trim() || "My playlist"
                return {
                    draft: {
                        kind: "m3u",
                        source: "text",
                        text: m3uText,
                        name: trimmedName || fallbackName,
                        ...proxyField,
                    },
                }
            }
            const url = m3uUrl.trim()
            if (!url) return { error: "Paste a playlist link or choose an .m3u file." }
            if (!originOf(url)) return { error: "Start the link with http:// or https://" }
            return {
                draft: {
                    kind: "m3u",
                    source: "url",
                    url,
                    name: trimmedName || hostOf(url),
                    ...proxyField,
                },
            }
        }
        if (mode === "xtream") {
            const portal = parsePortal(xtreamUrl.trim(), xtreamUser.trim(), xtreamPass)
            if (!portal) return { error: "Fill in server address, username, and password." }
            return {
                draft: {
                    kind: "xtream",
                    source: "creds",
                    origin: portal.origin,
                    user: portal.user,
                    pass: portal.pass,
                    name: trimmedName || hostOf(portal.origin),
                    ...proxyField,
                },
            }
        }
        const url = stalkerUrl.trim()
        const mac = stalkerMac.trim().toUpperCase()
        const origin = originOf(url)
        if (!origin) return { error: "Start the server address with http:// or https://" }
        if (!isValidMac(mac)) return { error: "Use the format 00:1A:79:XX:XX:XX" }
        return {
            draft: {
                kind: "stalker",
                source: "mac",
                origin,
                mac,
                name: trimmedName || hostOf(origin),
                ...proxyField,
            },
        }
    }

    async function handleSubmit(event: Event): Promise<void> {
        event.preventDefault()
        if (sending) return
        const built = buildDraft()
        if ("error" in built) {
            setError(built.error)
            return
        }

        if (sessionLive.value) {
            if (sessionItems.value.length >= MAX_SYNC_SOURCES) {
                setError(`You can keep up to ${MAX_SYNC_SOURCES} playlists on your TV.`)
                return
            }
            try {
                addSourceLive(built.draft)
                safeGo(`/sync/${encodeURIComponent(code)}`)
            } catch (caught) {
                setError(
                    caught instanceof Error ? caught.message : "Check the details and try again.",
                )
            }
            return
        }

        setSending(true)
        setError(null)
        try {
            await sendManualSource(code, built.draft)
            setSent(true)
        } catch (caught) {
            setError(
                caught instanceof Error ? caught.message : "Could not send to your TV. Try again.",
            )
        } finally {
            setSending(false)
        }
    }

    if (!ready) {
        return (
            <div class="flex flex-1 flex-col items-center justify-center pb-16 text-muted">
                <Loader2 size={22} class="animate-spin" aria-hidden="true" />
            </div>
        )
    }

    if (sent) {
        return (
            <div class="flex flex-1 flex-col items-center justify-center pb-16 text-center">
                <div class="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300">
                    <Check size={28} strokeWidth={2.5} aria-hidden="true" />
                </div>
                <h1 class="mt-5 text-[26px] leading-tight font-semibold tracking-[-0.025em] text-text">
                    Sent to your TV
                </h1>
                <p class="mt-2.5 max-w-[280px] text-[15px] leading-relaxed text-muted">
                    Your playlist is loading on the TV now. You can close this page.
                </p>
                <a
                    href="/sync"
                    class="pressable mt-8 inline-flex h-11 items-center justify-center rounded-xl bg-surface px-5 text-[15px] font-medium text-text hover:bg-surface-hover backdrop-blur-md"
                >
                    Send another
                </a>
            </div>
        )
    }

    const isLive = sessionLive.value
    const smartPreview =
        mode === "smart" && smartText.trim() ? parseAuto(smartText, name.trim() || undefined) : null

    return (
        <div class="flex flex-1 flex-col pb-28">
            <div>
                <h1 class="text-[30px] leading-[1.12] font-semibold tracking-[-0.03em] text-text">
                    Add playlist
                </h1>
                {!isLive && (
                    <p class="mt-1.5 text-[14px] leading-relaxed text-muted">
                        Code-only mode: send one playlist to your TV. Scan the TV code with your
                        camera next time to edit or remove existing playlists.
                    </p>
                )}
            </div>

            <div class="mt-5">
                <SyncModeTabs
                    mode={mode}
                    disabled={sending}
                    onChange={(next) => {
                        setMode(next)
                        setError(null)
                    }}
                />
            </div>

            <form
                id="sync-add-form"
                class="mt-5 space-y-4"
                noValidate
                onSubmit={(event) => void handleSubmit(event)}
            >
                {mode === "smart" && (
                    <>
                        <div class="ios-group">
                            <div class="px-4 py-3">
                                <div class="mb-2 flex items-center justify-between">
                                    <label
                                        for="add-smart"
                                        class="text-[13px] font-medium text-muted"
                                    >
                                        Link or login details
                                    </label>
                                    {canClipboardRead && !smartText && (
                                        <button
                                            type="button"
                                            disabled={sending}
                                            onClick={() => void handlePaste()}
                                            class="pressable text-[13px] font-semibold text-text"
                                        >
                                            Paste
                                        </button>
                                    )}
                                </div>
                                <textarea
                                    id="add-smart"
                                    class="ios-input min-h-[132px] resize-none leading-relaxed"
                                    value={smartText}
                                    placeholder="Paste what your TV provider sent you"
                                    autoCapitalize="none"
                                    autoCorrect="off"
                                    spellcheck={false}
                                    disabled={sending}
                                    onInput={(event) => {
                                        setSmartText(event.currentTarget.value)
                                        setError(null)
                                    }}
                                />
                            </div>
                        </div>
                        {smartPreview &&
                            ("list" in smartPreview ? (
                                <p class="flex items-center gap-1.5 px-1 text-[13px] text-emerald-300">
                                    <Check size={14} aria-hidden="true" />
                                    {friendlyDetection(smartPreview.list)}
                                </p>
                            ) : (
                                <p class="px-1 text-[13px] text-faint">
                                    Links, logins, and MAC addresses are detected automatically.
                                </p>
                            ))}
                    </>
                )}

                {mode === "m3u" && (
                    <div class="ios-group">
                        <label class="block px-4 py-3">
                            <span class="block text-[12px] font-medium text-muted">
                                Playlist link
                            </span>
                            <input
                                class="ios-input mt-1 h-7"
                                type="url"
                                value={m3uUrl}
                                placeholder="https://example.com/list.m3u"
                                autoComplete="off"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellcheck={false}
                                disabled={sending}
                                onInput={(event) => {
                                    const value = event.currentTarget.value
                                    setM3uUrl(value)
                                    if (value.trim()) {
                                        setM3uText("")
                                        setM3uFileName("")
                                    }
                                    setError(null)
                                }}
                            />
                        </label>
                        <div class="flex items-center justify-between gap-3 px-4 py-3.5">
                            <button
                                type="button"
                                disabled={sending}
                                onClick={() => fileInputRef.current?.click()}
                                class="pressable inline-flex items-center gap-2 text-[15px] font-medium text-text disabled:opacity-40"
                            >
                                <Upload size={16} aria-hidden="true" />
                                {m3uFileName ? "Change file" : "Upload .m3u file"}
                            </button>
                            <span class="min-w-0 truncate text-[13px] text-faint">
                                {m3uFileName || "Max 1 MB"}
                            </span>
                            <input
                                ref={fileInputRef}
                                type="file"
                                class="hidden"
                                accept=".m3u,.m3u8,text/plain,application/x-mpegurl,application/vnd.apple.mpegurl"
                                disabled={sending}
                                onChange={(event) => void handleFileChange(event.currentTarget)}
                            />
                        </div>
                    </div>
                )}

                {mode === "xtream" && (
                    <div class="ios-group">
                        <label class="block px-4 py-3">
                            <span class="block text-[12px] font-medium text-muted">
                                Server address
                            </span>
                            <input
                                class="ios-input mt-1 h-7"
                                type="url"
                                value={xtreamUrl}
                                placeholder="http://server.example:8080"
                                autoComplete="off"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellcheck={false}
                                disabled={sending}
                                onInput={(event) => setXtreamUrl(event.currentTarget.value)}
                            />
                        </label>
                        <label class="block px-4 py-3">
                            <span class="block text-[12px] font-medium text-muted">Username</span>
                            <input
                                class="ios-input mt-1 h-7"
                                value={xtreamUser}
                                placeholder="Your username"
                                autoComplete="off"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellcheck={false}
                                disabled={sending}
                                onInput={(event) => setXtreamUser(event.currentTarget.value)}
                            />
                        </label>
                        <label class="block px-4 py-3">
                            <span class="block text-[12px] font-medium text-muted">Password</span>
                            <input
                                class="ios-input mt-1 h-7"
                                type="password"
                                value={xtreamPass}
                                placeholder="Your password"
                                autoComplete="off"
                                disabled={sending}
                                onInput={(event) => setXtreamPass(event.currentTarget.value)}
                            />
                        </label>
                    </div>
                )}

                {mode === "stalker" && (
                    <div class="ios-group">
                        <label class="block px-4 py-3">
                            <span class="block text-[12px] font-medium text-muted">
                                Server address
                            </span>
                            <input
                                class="ios-input mt-1 h-7"
                                type="url"
                                value={stalkerUrl}
                                placeholder="http://portal.example"
                                autoComplete="off"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellcheck={false}
                                disabled={sending}
                                onInput={(event) => setStalkerUrl(event.currentTarget.value)}
                            />
                        </label>
                        <label class="block px-4 py-3">
                            <span class="block text-[12px] font-medium text-muted">Device MAC</span>
                            <input
                                class="ios-input mt-1 h-7 font-mono uppercase"
                                value={stalkerMac}
                                placeholder="00:1A:79:XX:XX:XX"
                                autoComplete="off"
                                autoCapitalize="characters"
                                autoCorrect="off"
                                spellcheck={false}
                                disabled={sending}
                                onInput={(event) => setStalkerMac(event.currentTarget.value)}
                            />
                        </label>
                    </div>
                )}

                <div class="ios-group">
                    <label class="block px-4 py-3">
                        <span class="block text-[12px] font-medium text-muted">
                            Name <span class="text-faint">(optional)</span>
                        </span>
                        <input
                            class="ios-input mt-1 h-7"
                            value={name}
                            placeholder="Living room"
                            autoComplete="off"
                            disabled={sending}
                            onInput={(event) => setName(event.currentTarget.value)}
                        />
                    </label>
                </div>

                <div>
                    <div class="ios-group">
                        <label class="block px-4 py-3">
                            <span class="block text-[12px] font-medium text-muted">
                                Proxy / Relay URL <span class="text-faint">(optional)</span>
                            </span>
                            <input
                                class="ios-input mt-1 h-7"
                                type="url"
                                value={proxyUrl}
                                placeholder="https://relay.example.com/?token=..."
                                autoComplete="off"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellcheck={false}
                                disabled={sending}
                                onInput={(event) => {
                                    setProxyUrl(event.currentTarget.value)
                                    setError(null)
                                }}
                            />
                        </label>
                    </div>
                    <div class="mt-1.5 space-y-1 px-1">
                        <p class="text-[12px] leading-relaxed text-faint">
                            Optional. Traffic and source credentials pass through this relay. Use
                            HTTPS when possible.
                        </p>
                        {proxyUrl.trim().toLowerCase().startsWith("http://") && (
                            <p class="text-[12px] leading-relaxed text-amber-300/90">
                                This relay uses unencrypted HTTP. Your credentials may be visible on
                                the network.
                            </p>
                        )}
                    </div>
                </div>

                {error && (
                    <p role="alert" class="px-1 text-[14px] leading-snug text-red-300">
                        {error}
                    </p>
                )}
            </form>

            <div class="mobile-dock">
                <button
                    type="submit"
                    form="sync-add-form"
                    disabled={sending || sent || !hasInput()}
                    class="pressable inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-[16px] font-semibold text-accent-ink hover:opacity-92 disabled:cursor-not-allowed disabled:opacity-35"
                >
                    {sending && <Loader2 size={18} class="animate-spin" aria-hidden="true" />}
                    {sending ? "Sending…" : isLive ? "Add to TV" : "Send to TV"}
                </button>
            </div>
        </div>
    )
}
