import { signal } from "@preact/signals"
import { navigate } from "astro:transitions/client"
import type {
    PairPayloadEnvelope,
    PairStatusResponse,
    SourceDraft,
    SourceKind,
    SyncPayloadV1,
    SyncSourceItem,
} from "@vexontv/shared"
import {
    decodeBase64Url,
    decryptAnySyncPayload,
    derivePairWriteToken,
    encryptSyncPayload,
    hostOf,
    inspectSyncHashKey,
    normalizePairCode,
    normalizeSourceDraft,
    PAIR_WRITE_TOKEN_HEADER,
    SYNC_KEY_BYTES,
    validateSyncPayload,
    validateSyncStateV2,
} from "@vexontv/shared"

export type SyncStatus = "loading" | "synced" | "syncing" | "closed" | "expired" | "error"
export type EnsureSessionResult = "live" | "manual" | "closed" | "expired" | "error"
export type TerminalStatus = "closed" | "expired"
export type UndoEntry = { item: SyncSourceItem; index: number; name: string }

interface StoredSession {
    code: string
    keyBase64Url: string | null
    live: boolean
    rev: number
    items: SyncSourceItem[]
    hasSaved: boolean
    terminalStatus?: TerminalStatus
    terminalMessage?: string
}

const STORAGE_PREFIX = "vexontv.sync.session."

export const sessionCode = signal<string>("")
export const sessionLive = signal<boolean>(false)
export const sessionHasKey = signal<boolean>(false)
export const sessionKeyInvalid = signal<boolean>(false)
export const sessionItems = signal<SyncSourceItem[]>([])
export const sessionStatus = signal<SyncStatus>("loading")
export const sessionError = signal<string | null>(null)
export const sessionUndo = signal<UndoEntry | null>(null)

let currentRev = 0
let currentKeyBytes: Uint8Array | null = null
let currentKeyBase64Url: string | null = null
let currentHasSaved = false
let hydratedCode = ""
let terminalStatus: TerminalStatus | null = null
let terminalMessage: string | null = null
let pushChain: Promise<void> = Promise.resolve()
let pendingPushes = 0
let undoTimer: ReturnType<typeof setTimeout> | null = null

const KIND_LABELS: Record<SourceKind, string> = {
    m3u: "Playlist",
    xtream: "Login",
    stalker: "MAC",
}

export function vtNameForId(id: string): string {
    return `pl-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`
}

export function displayName(item: SyncSourceItem): string {
    return item.name?.trim() || "Untitled playlist"
}

export function itemSubtitle(item: SyncSourceItem): string {
    const kindLabel = KIND_LABELS[item.kind]
    let detail: string

    if (item.kind === "m3u") {
        if (item.textOmitted) detail = "Uploaded file"
        else if (item.source === "text" || (!item.url && item.text)) detail = "Pasted list"
        else detail = item.url ? hostOf(item.url) : "Playlist"
    } else if (item.kind === "xtream") {
        detail = hostOf(item.origin)
    } else {
        detail = item.mac ?? "MAC"
    }

    const base = `${kindLabel} · ${detail}`
    if (item.channelCount && item.channelCount > 0) {
        return `${base} · ${item.channelCount.toLocaleString("en-US")} ch`
    }
    return base
}

export function safeGo(href: string, options?: { history?: "push" | "replace" }): void {
    try {
        void navigate(href, options)
    } catch {
        window.location.href = href
    }
}

function readStored(code: string): StoredSession | null {
    if (typeof window === "undefined") return null
    try {
        const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${code}`)
        if (!raw) return null
        return JSON.parse(raw) as StoredSession
    } catch {
        return null
    }
}

function writeStored(): void {
    if (typeof window === "undefined" || !sessionCode.value) return
    const payload: StoredSession = {
        code: sessionCode.value,
        // Terminal sessions must never leave the pair key or credentials behind.
        keyBase64Url: terminalStatus ? null : currentKeyBase64Url,
        live: terminalStatus ? false : sessionLive.value,
        rev: currentRev,
        items: terminalStatus ? [] : sessionItems.value,
        hasSaved: currentHasSaved,
        ...(terminalStatus ? { terminalStatus, terminalMessage: terminalMessage ?? "" } : {}),
    }
    try {
        window.sessionStorage.setItem(
            `${STORAGE_PREFIX}${sessionCode.value}`,
            JSON.stringify(payload),
        )
    } catch {
        // ignore storage quota errors
    }
}

function resetTerminal(): void {
    terminalStatus = null
    terminalMessage = null
}

function terminalFallbackMessage(status: TerminalStatus): string {
    if (status === "closed") {
        return currentHasSaved
            ? "Your TV closed the pairing screen. All your changes are saved."
            : "Your TV closed the pairing screen. Open Manage on phone on your TV to reconnect."
    }
    return "That code expired. Check your TV for a new one."
}

function markTerminal(status: TerminalStatus, message?: string): void {
    terminalStatus = status
    terminalMessage = message ?? terminalFallbackMessage(status)
    currentKeyBytes = null
    currentKeyBase64Url = null
    currentRev = 0
    sessionHasKey.value = false
    sessionLive.value = false
    sessionItems.value = []
    sessionStatus.value = status
    sessionError.value = terminalMessage
    dismissUndo()
    writeStored()
}

export function clearStoredSession(code?: string): void {
    if (typeof window === "undefined") return
    const target = code ? normalizePairCode(code) : sessionCode.value
    if (target) {
        try {
            window.sessionStorage.removeItem(`${STORAGE_PREFIX}${target}`)
        } catch {
            // ignore storage errors
        }
    }
    dismissUndo()
    hydratedCode = ""
    currentKeyBytes = null
    currentKeyBase64Url = null
    currentRev = 0
    currentHasSaved = false
    resetTerminal()
    sessionCode.value = ""
    sessionLive.value = false
    sessionHasKey.value = false
    sessionKeyInvalid.value = false
    sessionItems.value = []
    sessionStatus.value = "loading"
    sessionError.value = null
    sessionUndo.value = null
}

function decodeKey(raw: string): Uint8Array | null {
    try {
        const bytes = decodeBase64Url(raw)
        return bytes.length === SYNC_KEY_BYTES ? bytes : null
    } catch {
        return null
    }
}

function friendlySyncError(caught: unknown, fallback: string): string {
    if (!(caught instanceof Error)) return fallback
    if (/too large/i.test(caught.message)) return "That playlist is too large for your TV."
    if (/too many requests/i.test(caught.message)) {
        return "Too many changes at once. Try again in a moment."
    }
    if (
        /^(Stale revision|Invalid|Unsupported|Session|Sync |Source |Duplicate|M3U |Xtream |Stalker )/.test(
            caught.message,
        )
    ) {
        return fallback
    }
    return caught.message || fallback
}

function scrubHashFragment(): void {
    if (typeof window === "undefined") return
    try {
        window.history.replaceState(null, "", window.location.pathname + window.location.search)
    } catch {
        // ignore history restrictions (sandboxed webviews, file://, etc.)
    }
}

// Broken-link errors must drop every trace of a previous TV session so stale
// credentials/live state can never bleed into the error screen.
function markBrokenLink(): void {
    dismissUndo()
    hydratedCode = ""
    currentKeyBytes = null
    currentKeyBase64Url = null
    sessionHasKey.value = false
    sessionLive.value = false
    sessionItems.value = []
    sessionKeyInvalid.value = true
    sessionStatus.value = "error"
    sessionError.value = "This link looks broken. Scan the QR code on your TV again."
}

export async function ensureSyncSession(rawCode: string): Promise<EnsureSessionResult> {
    const code = normalizePairCode(rawCode)
    const hashState =
        typeof window !== "undefined"
            ? inspectSyncHashKey(window.location.hash)
            : ({ status: "absent" } as const)
    // Scrub any pair key out of the address bar / history immediately after reading it.
    if (hashState.status === "valid" || hashState.status === "invalid") scrubHashFragment()
    if (hashState.status === "invalid") {
        sessionCode.value = code
        markBrokenLink()
        return "error"
    }
    const hashKey = hashState.status === "valid" ? hashState.key : null

    // If a fresh QR key is present in the URL hash, always re-hydrate from the server
    const hasFreshHash = Boolean(hashKey)

    // Switching TVs must drop any pending undo — it carries the previous TV's credentials.
    if (hydratedCode && hydratedCode !== code) dismissUndo()

    if (!hasFreshHash && hydratedCode === code && sessionCode.value === code) {
        if (terminalStatus) return terminalStatus
        if (sessionStatus.value === "closed" || sessionStatus.value === "expired") {
            return sessionStatus.value
        }
        if (sessionStatus.value === "error" && !sessionLive.value) {
            // Do not short-circuit a failed session into "manual": either keep the
            // broken-link error or retry connecting to the server below.
            if (sessionKeyInvalid.value) return "error"
        } else {
            return sessionLive.value && sessionHasKey.value ? "live" : "manual"
        }
    }

    const stored = !hasFreshHash ? readStored(code) : null
    if (stored && stored.code === code) {
        const decoded = stored.keyBase64Url ? decodeKey(stored.keyBase64Url) : null
        hydratedCode = code
        sessionCode.value = code
        currentRev = stored.rev
        currentHasSaved = stored.hasSaved
        sessionKeyInvalid.value = false
        if (stored.terminalStatus) {
            terminalStatus = stored.terminalStatus
            terminalMessage =
                stored.terminalMessage || terminalFallbackMessage(stored.terminalStatus)
            currentKeyBytes = null
            currentKeyBase64Url = null
            sessionHasKey.value = false
            sessionLive.value = false
            sessionItems.value = []
            sessionStatus.value = stored.terminalStatus
            sessionError.value = terminalMessage
            dismissUndo()
            writeStored()
            return stored.terminalStatus
        }
        resetTerminal()
        currentKeyBase64Url = decoded ? stored.keyBase64Url : null
        currentKeyBytes = decoded
        sessionHasKey.value = Boolean(decoded)
        sessionLive.value = stored.live && Boolean(decoded)
        sessionItems.value = stored.items
        sessionStatus.value = "synced"
        sessionError.value = null
        if (sessionLive.value) return "live"
        return "manual"
    }

    sessionCode.value = code
    sessionStatus.value = "loading"
    sessionError.value = null
    sessionKeyInvalid.value = false
    resetTerminal()

    let keyBytes: Uint8Array | null = null
    let keyStr: string | null = null
    if (hashKey) {
        keyBytes = decodeKey(hashKey)
        if (!keyBytes) {
            markBrokenLink()
            return "error"
        }
        keyStr = hashKey
    }

    const writeToken = keyBytes ? derivePairWriteToken(keyBytes) : null

    try {
        const connectQuery = writeToken ? "?connect=1" : ""
        const response = await fetch(`/api/pair/${encodeURIComponent(code)}${connectQuery}`, {
            headers: {
                Accept: "application/json",
                ...(writeToken ? { [PAIR_WRITE_TOKEN_HEADER]: writeToken } : {}),
            },
        })
        const data = (await response.json().catch(() => ({}))) as PairStatusResponse & {
            error?: string
        }
        if (!response.ok) {
            throw new Error(data.error || "Could not connect to your TV. Try again.")
        }
        if (data.status === "expired") {
            hydratedCode = code
            currentKeyBytes = null
            currentKeyBase64Url = null
            markTerminal("expired", "That code expired. Check your TV for a new one.")
            return "expired"
        }

        hydratedCode = code
        currentKeyBytes = keyBytes
        currentKeyBase64Url = keyStr
        sessionHasKey.value = Boolean(keyBytes)

        if (data.live && keyBytes) {
            let loaded: SyncSourceItem[] = []
            currentRev = data.rev ?? 0
            if (data.snapshot) {
                const snapRev = data.snapshotRev ?? 0
                try {
                    const decrypted = decryptAnySyncPayload(
                        data.snapshot,
                        keyBytes,
                        snapRev > 0
                            ? { direction: "phone->tv", rev: snapRev }
                            : { direction: "tv->phone", rev: 0 },
                    )
                    if (decrypted.version === 2) {
                        loaded = decrypted.sources
                        currentRev = Math.max(data.rev ?? 0, decrypted.rev)
                    }
                } catch {
                    markBrokenLink()
                    return "error"
                }
            }
            sessionLive.value = true
            sessionItems.value = loaded
            currentHasSaved = false
            sessionStatus.value = "synced"
            writeStored()
            return "live"
        }

        if (data.live && !keyBytes) {
            if (data.status === "connected") {
                sessionLive.value = false
                sessionItems.value = []
                sessionStatus.value = "error"
                sessionError.value =
                    "This TV is already managed from another phone. Scan the QR code on your TV to reconnect."
                return "error"
            }
            sessionLive.value = false
            sessionItems.value = []
            sessionStatus.value = "synced"
            writeStored()
            return "manual"
        }

        if (data.status === "ready" && !data.live) {
            markTerminal("expired", "That TV already got a playlist. Open Manage on phone again.")
            return "expired"
        }

        sessionLive.value = false
        sessionItems.value = []
        sessionStatus.value = "synced"
        writeStored()
        return "manual"
    } catch (caught) {
        sessionLive.value = false
        sessionStatus.value = "error"
        sessionError.value =
            caught instanceof Error ? caught.message : "Could not connect to your TV. Try again."
        return "error"
    }
}

async function refreshRevisionFromServer(code: string, writeToken: string | null): Promise<void> {
    try {
        const response = await fetch(`/api/pair/${encodeURIComponent(code)}`, {
            headers: {
                Accept: "application/json",
                ...(writeToken ? { [PAIR_WRITE_TOKEN_HEADER]: writeToken } : {}),
            },
        })
        if (!response.ok) return
        const data = (await response.json().catch(() => ({}))) as PairStatusResponse
        const serverRev =
            typeof data.rev === "number" && Number.isSafeInteger(data.rev) && data.rev >= 0
                ? data.rev
                : 0
        const snapshotRev =
            typeof data.snapshotRev === "number" &&
            Number.isSafeInteger(data.snapshotRev) &&
            data.snapshotRev >= 0
                ? data.snapshotRev
                : 0
        currentRev = Math.max(currentRev, serverRev, snapshotRev)
    } catch {
        // ignore: the push retry below surfaces any real failure
    }
}

function pushLiveState(next: SyncSourceItem[]): Promise<void> {
    const code = sessionCode.value
    const keyBytes = currentKeyBytes
    if (!code || !keyBytes || !sessionLive.value) return Promise.resolve()

    pendingPushes += 1
    sessionStatus.value = "syncing"
    sessionError.value = null

    const run = async (): Promise<void> => {
        let outcome: SyncStatus = "synced"
        const writeToken = derivePairWriteToken(keyBytes)
        try {
            let retried = false
            while (true) {
                const rev = currentRev + 1
                const payload = validateSyncStateV2({
                    version: 2,
                    mode: "replace",
                    rev,
                    sources: next,
                })
                const envelope = encryptSyncPayload(payload, keyBytes, {
                    direction: "phone->tv",
                    rev,
                })
                const response = await fetch(`/api/pair/${encodeURIComponent(code)}/payload`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        [PAIR_WRITE_TOKEN_HEADER]: writeToken,
                    },
                    body: JSON.stringify({ rev, envelope }),
                })
                const data = (await response.json().catch(() => ({}))) as {
                    error?: string
                    rev?: number
                }

                if (response.status === 410) {
                    const status: TerminalStatus = currentHasSaved ? "closed" : "expired"
                    outcome = status
                    markTerminal(
                        status,
                        status === "closed"
                            ? "Your TV closed the pairing screen. All your changes are saved."
                            : "That code expired. Check your TV for a new one.",
                    )
                    return
                }

                if (
                    response.status === 409 &&
                    !retried &&
                    typeof data.rev === "number" &&
                    Number.isSafeInteger(data.rev) &&
                    data.rev >= 0
                ) {
                    currentRev = Math.max(currentRev, data.rev)
                    retried = true
                    // Re-sync the revision from the server before retrying so we do not
                    // blindly bump past remote state.
                    await refreshRevisionFromServer(code, writeToken)
                    continue
                }

                if (!response.ok) {
                    throw new Error(data.error || "Could not update your TV. Try again.")
                }

                currentRev =
                    typeof data.rev === "number" && Number.isSafeInteger(data.rev) ? data.rev : rev
                currentHasSaved = true
                writeStored()
                outcome = "synced"
                return
            }
        } catch (caught) {
            outcome = "error"
            sessionError.value = friendlySyncError(caught, "Could not update your TV. Try again.")
        } finally {
            pendingPushes = Math.max(0, pendingPushes - 1)
            if (pendingPushes === 0) {
                sessionStatus.value = outcome
            }
        }
    }

    const chained = pushChain.then(run, run)
    pushChain = chained
    return chained
}

export function retryLiveSync(): Promise<void> {
    if (!sessionLive.value || !currentKeyBytes) return Promise.resolve()
    sessionError.value = null
    return pushLiveState(sessionItems.value)
}

function applyItems(next: SyncSourceItem[]): Promise<void> {
    sessionItems.value = next
    writeStored()
    return pushLiveState(next)
}

export function addSourceLive(draft: SourceDraft): SyncSourceItem {
    const normalized = normalizeSourceDraft(draft)
    const item: SyncSourceItem = {
        ...normalized,
        id: `src-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    }
    void applyItems([...sessionItems.value, item])
    return item
}

export function updateSourceLive(updated: SyncSourceItem): Promise<void> {
    return applyItems(sessionItems.value.map((item) => (item.id === updated.id ? updated : item)))
}

export function dismissUndo(): void {
    if (undoTimer) {
        clearTimeout(undoTimer)
        undoTimer = null
    }
    sessionUndo.value = null
}

export function removeSourceLive(id: string): Promise<void> {
    const current = sessionItems.value
    const index = current.findIndex((entry) => entry.id === id)
    const target = current[index]
    if (index < 0 || !target) return Promise.resolve()
    const push = applyItems(current.filter((entry) => entry.id !== id))
    if (undoTimer) clearTimeout(undoTimer)
    sessionUndo.value = { item: target, index, name: displayName(target) }
    undoTimer = setTimeout(() => {
        sessionUndo.value = null
        undoTimer = null
    }, 5500)
    return push
}

export function undoRemoveLive(): void {
    const pending = sessionUndo.value
    if (!pending) return
    dismissUndo()
    const current = sessionItems.value
    if (current.some((entry) => entry.id === pending.item.id)) return
    const at = Math.min(pending.index, current.length)
    applyItems([...current.slice(0, at), pending.item, ...current.slice(at)])
}

export function moveSourceLive(index: number, delta: number): void {
    const current = sessionItems.value
    const target = index + delta
    if (index < 0 || index >= current.length || target < 0 || target >= current.length) return
    const moved = current[index]
    if (!moved) return
    const next = [...current]
    next.splice(index, 1)
    next.splice(target, 0, moved)
    applyItems(next)
}

export async function sendManualSource(code: string, draft: SourceDraft): Promise<void> {
    const normalized = normalizeSourceDraft(draft)
    const payload: SyncPayloadV1 = validateSyncPayload({ version: 1, sources: [normalized] })
    const writeToken = currentKeyBytes ? derivePairWriteToken(currentKeyBytes) : null
    const envelope: PairPayloadEnvelope = currentKeyBytes
        ? encryptSyncPayload(payload, currentKeyBytes, { direction: "phone->tv" })
        : { encrypted: false, payload }
    const response = await fetch(`/api/pair/${encodeURIComponent(code)}/payload`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(writeToken ? { [PAIR_WRITE_TOKEN_HEADER]: writeToken } : {}),
        },
        body: JSON.stringify(envelope),
    })
    const data = (await response.json().catch(() => ({}))) as { error?: string }
    if (!response.ok) {
        if (response.status === 410) {
            throw new Error("That code expired. Check your TV for a new one.")
        }
        if (response.status === 403) {
            throw new Error(
                "This TV is already managed from another phone. Scan the QR code on your TV to reconnect.",
            )
        }
        if (response.status === 409) {
            throw new Error("Your TV already received this code's playlist. Scan a new code.")
        }
        throw new Error(data.error || "Could not send to your TV. Try again.")
    }
}
