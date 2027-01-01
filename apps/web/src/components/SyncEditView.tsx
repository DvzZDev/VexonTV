import { Loader2 } from "lucide-preact"
import { useEffect, useState } from "preact/hooks"
import type { SyncSourceItem } from "@vexontv/shared"
import {
    hostOf,
    isValidMac,
    normalizePairCode,
    normalizeSourceDraft,
    normalizeSyncSourceItem,
    originOf,
    parsePortal,
    parseProxyUrl,
} from "@vexontv/shared"
import {
    displayName,
    ensureSyncSession,
    removeSourceLive,
    safeGo,
    sessionItems,
    updateSourceLive,
    vtNameForId,
} from "../lib/syncSession"

export default function SyncEditView({ code: rawCode, id }: { code: string; id: string }) {
    const code = normalizePairCode(rawCode)
    const [ready, setReady] = useState(false)
    const [name, setName] = useState("")
    const [m3uUrl, setM3uUrl] = useState("")
    const [xtreamUrl, setXtreamUrl] = useState("")
    const [xtreamUser, setXtreamUser] = useState("")
    const [xtreamPass, setXtreamPass] = useState("")
    const [stalkerUrl, setStalkerUrl] = useState("")
    const [stalkerMac, setStalkerMac] = useState("")
    const [proxyUrl, setProxyUrl] = useState("")
    const [saving, setSaving] = useState(false)
    const [removing, setRemoving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        let active = true
        void ensureSyncSession(code).then((state) => {
            if (!active) return
            if (state !== "live") {
                safeGo(`/sync/${encodeURIComponent(code)}`, { history: "replace" })
                return
            }
            const found = sessionItems.value.find((entry) => entry.id === id)
            if (found) {
                setName(found.name ?? "")
                setM3uUrl(found.url ?? "")
                setXtreamUrl(found.origin ?? "")
                setXtreamUser(found.user ?? "")
                setXtreamPass(found.pass ?? "")
                setStalkerUrl(found.origin ?? "")
                setStalkerMac(found.mac ?? "")
                setProxyUrl(found.proxyUrl ?? "")
            }
            setReady(true)
        })
        return () => {
            active = false
        }
    }, [code, id])

    if (!ready) {
        return (
            <div class="flex flex-1 flex-col items-center justify-center pb-16 text-muted">
                <Loader2 size={22} class="animate-spin" aria-hidden="true" />
            </div>
        )
    }

    const item = sessionItems.value.find((entry) => entry.id === id) ?? null
    if (!item) {
        return (
            <div class="flex flex-1 flex-col items-center justify-center pb-16 text-center">
                <h1 class="text-[24px] font-semibold tracking-[-0.02em] text-text">
                    Playlist not found
                </h1>
                <p class="mt-2 text-[15px] text-muted">It may have been removed from your TV.</p>
                <a
                    href={`/sync/${encodeURIComponent(code)}`}
                    class="pressable mt-7 inline-flex h-11 items-center justify-center rounded-xl bg-surface px-5 text-[15px] font-medium text-text hover:bg-surface-hover backdrop-blur-md"
                >
                    Back to playlists
                </a>
            </div>
        )
    }

    const isInlineM3u =
        item.textOmitted ||
        (item.kind === "m3u" && (item.source === "text" || (!item.url && item.text)))

    async function handleSave(event: Event): Promise<void> {
        event.preventDefault()
        if (!item || saving || removing) return
        const trimmedName = name.trim()
        const trimmedProxy = proxyUrl.trim()
        let validProxy: string | undefined
        if (!item.textOmitted && trimmedProxy) {
            const parsed = parseProxyUrl(trimmedProxy)
            if (!parsed) {
                setError("Start the proxy URL with http:// or https://")
                return
            }
            validProxy = parsed
        }
        const proxyField = validProxy ? { proxyUrl: validProxy } : {}

        try {
            let updated: SyncSourceItem
            if (item.textOmitted) {
                const normalized = normalizeSyncSourceItem({
                    ...item,
                    name: trimmedName || item.name || "Pasted list",
                })
                updated = item.proxyUrl ? { ...normalized, proxyUrl: item.proxyUrl } : normalized
            } else if (isInlineM3u) {
                const { proxyUrl: _previousProxyUrl, ...restItem } = item
                updated = normalizeSyncSourceItem({
                    ...restItem,
                    name: trimmedName || item.name || "Pasted list",
                    ...proxyField,
                })
            } else if (item.kind === "m3u") {
                const url = m3uUrl.trim()
                if (!url) {
                    setError("Paste a playlist link.")
                    return
                }
                if (!originOf(url)) {
                    setError("Start the link with http:// or https://")
                    return
                }
                const draft = normalizeSourceDraft({
                    kind: "m3u",
                    source: "url",
                    url,
                    name: trimmedName || hostOf(url),
                    ...proxyField,
                })
                updated = normalizeSyncSourceItem({
                    ...draft,
                    id: item.id,
                    ...(item.channelCount !== undefined ? { channelCount: item.channelCount } : {}),
                })
            } else if (item.kind === "xtream") {
                const portal = parsePortal(xtreamUrl.trim(), xtreamUser.trim(), xtreamPass)
                if (!portal) {
                    setError("Fill in server address, username, and password.")
                    return
                }
                const draft = normalizeSourceDraft({
                    kind: "xtream",
                    source: "creds",
                    origin: portal.origin,
                    user: portal.user,
                    pass: portal.pass,
                    name: trimmedName || hostOf(portal.origin),
                    ...(item.token ? { token: item.token } : {}),
                    ...(item.endpoint ? { endpoint: item.endpoint } : {}),
                    ...proxyField,
                })
                updated = normalizeSyncSourceItem({
                    ...draft,
                    id: item.id,
                    ...(item.channelCount !== undefined ? { channelCount: item.channelCount } : {}),
                })
            } else {
                const origin = originOf(stalkerUrl.trim())
                const mac = stalkerMac.trim().toUpperCase()
                if (!origin) {
                    setError("Start the server address with http:// or https://")
                    return
                }
                if (!isValidMac(mac)) {
                    setError("Use the format 00:1A:79:XX:XX:XX")
                    return
                }
                const draft = normalizeSourceDraft({
                    kind: "stalker",
                    source: "mac",
                    origin,
                    mac,
                    name: trimmedName || hostOf(origin),
                    ...(item.token ? { token: item.token } : {}),
                    ...(item.endpoint ? { endpoint: item.endpoint } : {}),
                    ...proxyField,
                })
                updated = normalizeSyncSourceItem({
                    ...draft,
                    id: item.id,
                    ...(item.channelCount !== undefined ? { channelCount: item.channelCount } : {}),
                })
            }

            setSaving(true)
            await updateSourceLive(updated)
            safeGo(`/sync/${encodeURIComponent(code)}`)
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Check the details and try again.")
        } finally {
            setSaving(false)
        }
    }

    async function handleRemove(): Promise<void> {
        if (!item || saving || removing) return
        setRemoving(true)
        try {
            await removeSourceLive(item.id)
        } finally {
            safeGo(`/sync/${encodeURIComponent(code)}`)
            setRemoving(false)
        }
    }

    const busy = saving || removing

    return (
        <div class="flex flex-1 flex-col pb-28">
            <h1
                class="text-[30px] leading-[1.12] font-semibold tracking-[-0.03em] text-text"
                style={{ viewTransitionName: vtNameForId(item.id) }}
            >
                {displayName(item)}
            </h1>

            <form
                id="sync-edit-form"
                class="mt-6 space-y-5"
                noValidate
                onSubmit={(event) => void handleSave(event)}
            >
                <div class="ios-group">
                    <label class="block px-4 py-3">
                        <span class="block text-[12px] font-medium text-muted">Name</span>
                        <input
                            class="ios-input mt-1 h-7"
                            value={name}
                            placeholder="Living room"
                            autoComplete="off"
                            onInput={(event) => setName(event.currentTarget.value)}
                        />
                    </label>
                </div>

                {isInlineM3u ? (
                    <p class="px-1 text-[13px] leading-relaxed text-faint">
                        Uploaded playlist file — you can rename or remove it here.
                    </p>
                ) : item.kind === "m3u" ? (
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
                                onInput={(event) => setM3uUrl(event.currentTarget.value)}
                            />
                        </label>
                    </div>
                ) : item.kind === "xtream" ? (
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
                                onInput={(event) => setXtreamPass(event.currentTarget.value)}
                            />
                        </label>
                    </div>
                ) : (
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
                                onInput={(event) => setStalkerMac(event.currentTarget.value)}
                            />
                        </label>
                    </div>
                )}

                {!item.textOmitted && (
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
                                    disabled={busy}
                                    onInput={(event) => {
                                        setProxyUrl(event.currentTarget.value)
                                        setError(null)
                                    }}
                                />
                            </label>
                        </div>
                        <div class="mt-1.5 space-y-1 px-1">
                            <p class="text-[12px] leading-relaxed text-faint">
                                Optional. Traffic and source credentials pass through this relay.
                                Use HTTPS when possible.
                            </p>
                            {proxyUrl.trim().toLowerCase().startsWith("http://") && (
                                <p class="text-[12px] leading-relaxed text-amber-300/90">
                                    This relay uses unencrypted HTTP. Your credentials may be
                                    visible on the network.
                                </p>
                            )}
                        </div>
                    </div>
                )}

                {error && (
                    <p role="alert" class="px-1 text-[14px] leading-snug text-red-300">
                        {error}
                    </p>
                )}

                <div class="ios-group">
                    <button
                        type="button"
                        onClick={() => void handleRemove()}
                        disabled={busy}
                        class="flex h-12 w-full items-center justify-center px-4 text-[16px] font-medium text-red-300 transition-colors hover:bg-red-500/10 active:bg-red-500/15 disabled:opacity-40"
                    >
                        {removing ? "Removing…" : "Remove from TV"}
                    </button>
                </div>
            </form>

            <div class="mobile-dock">
                <button
                    type="submit"
                    form="sync-edit-form"
                    disabled={busy}
                    class="pressable inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-[16px] font-semibold text-accent-ink hover:opacity-92 disabled:cursor-not-allowed disabled:opacity-40"
                >
                    {saving && <Loader2 size={18} class="animate-spin" aria-hidden="true" />}
                    {saving ? "Saving…" : "Save"}
                </button>
            </div>
        </div>
    )
}
