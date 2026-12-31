import { useCallback, useEffect, useState } from "preact/hooks"
import type { SyncPayloadV1, SyncStateV2 } from "@vexontv/shared"
import {
    applySyncedSources,
    buildSyncSnapshot,
    refreshSource,
    testAndSaveSource,
} from "../core/sources"
import {
    closeQrPairSession,
    createQrPairSession,
    pollQrPairSession,
    type QrPairSession,
    type QrPollResult,
} from "../core/sync"

const POLL_INTERVAL_MS = 1800
const POLL_BACKOFF_MAX_MS = 15_000
const MAX_CONSECUTIVE_POLL_FAILURES = 5
const MAX_RECENT_CHANGES = 3

export type LivePairPhase = "loading" | "waiting" | "connected" | "expired" | "error"

export type LivePairSession = {
    session: QrPairSession | null
    phase: LivePairPhase
    error: string | null
    remainingMs: number
    recentChanges: string[]
    syncingCount: number
    retry: () => void
}

function abortError(): Error {
    const error = new Error("Aborted")
    error.name = "AbortError"
    return error
}

function isAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === "AbortError"
}

function waitForPoll(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal.aborted) {
            reject(abortError())
            return
        }
        const timer = setTimeout(() => {
            signal.removeEventListener("abort", onAbort)
            resolve()
        }, ms)
        const onAbort = () => {
            clearTimeout(timer)
            reject(abortError())
        }
        signal.addEventListener("abort", onAbort, { once: true })
    })
}

export function useLivePairSession(options?: { enabled?: boolean }): LivePairSession {
    const enabled = options?.enabled ?? true
    const [nonce, setNonce] = useState(0)
    const [session, setSession] = useState<QrPairSession | null>(null)
    const [phase, setPhase] = useState<LivePairPhase>("loading")
    const [error, setError] = useState<string | null>(null)
    const [remainingMs, setRemainingMs] = useState(0)
    const [recentChanges, setRecentChanges] = useState<string[]>([])
    const [syncingCount, setSyncingCount] = useState(0)

    const retry = useCallback(() => {
        setNonce((value) => value + 1)
    }, [])

    useEffect(() => {
        if (!enabled) {
            setSession(null)
            setPhase("loading")
            setError(null)
            setRemainingMs(0)
            setRecentChanges([])
            setSyncingCount(0)
            return
        }
        const controller = new AbortController()
        const isCancelled = () => controller.signal.aborted
        let activeSession: QrPairSession | null = null
        let countdown: ReturnType<typeof setInterval> | undefined
        let expired = false
        let lastRev = 0
        let appliedRev = -1

        setSession(null)
        setPhase("loading")
        setError(null)
        setRemainingMs(0)
        setRecentChanges([])
        setSyncingCount(0)

        const appendChanges = (changes: string[]) => {
            if (changes.length === 0 || isCancelled()) return
            setRecentChanges((previous) => [...previous, ...changes].slice(-MAX_RECENT_CHANGES))
        }

        const loadSource = (id: string): void => {
            void (async () => {
                try {
                    await refreshSource(id)
                } catch {
                    // keep live sync running when a playlist fails to load
                } finally {
                    if (!isCancelled()) {
                        setSyncingCount((count) => Math.max(0, count - 1))
                    }
                }
            })()
        }

        const initialSnapshot = buildSyncSnapshot(0)
        const syncedScopeIds = new Set(initialSnapshot.sources.map((source) => source.id))

        const applyV2 = (payload: SyncStateV2): void => {
            const { changes, toLoadIds } = applySyncedSources(payload.sources, syncedScopeIds)
            for (const item of payload.sources) syncedScopeIds.add(item.id)
            for (const id of toLoadIds) syncedScopeIds.add(id)
            appendChanges(changes)
            if (toLoadIds.length === 0) return
            setSyncingCount((count) => count + toLoadIds.length)
            for (const id of toLoadIds) loadSource(id)
        }

        const applyV1 = async (payload: SyncPayloadV1): Promise<void> => {
            const addedChanges: string[] = []
            // addSource prepends, so save in reverse to preserve the phone's source order.
            for (const draft of [...payload.sources].reverse()) {
                if (isCancelled()) return
                try {
                    const saved = await testAndSaveSource(draft, undefined, isCancelled)
                    if (isCancelled()) return
                    if (saved) syncedScopeIds.add(saved.id)
                    const name = saved?.name || draft.name || "Playlist"
                    addedChanges.unshift(`Added '${name}'`)
                } catch {
                    // keep polling even if one manual source fails to load
                }
            }
            appendChanges(addedChanges)
        }

        const markExpired = (): void => {
            expired = true
            setRemainingMs(0)
            setPhase("expired")
            if (countdown !== undefined) clearInterval(countdown)
            controller.abort()
        }

        async function run(): Promise<void> {
            try {
                const created = await createQrPairSession({
                    signal: controller.signal,
                    snapshot: initialSnapshot,
                })
                if (isCancelled()) {
                    void closeQrPairSession(created)
                    return
                }
                activeSession = created
                setSession(created)
                setPhase("waiting")
                const now = Date.now()
                if (now >= created.expiresAt) {
                    markExpired()
                    return
                }
                setRemainingMs(created.expiresAt - now)
                countdown = setInterval(() => {
                    if (!activeSession || isCancelled()) return
                    const current = Date.now()
                    if (current >= activeSession.expiresAt) {
                        markExpired()
                        return
                    }
                    setRemainingMs(activeSession.expiresAt - current)
                }, 1000)

                let consecutiveFailures = 0
                for (;;) {
                    if (isCancelled()) return
                    if (Date.now() >= created.expiresAt) {
                        markExpired()
                        return
                    }
                    let result: QrPollResult
                    try {
                        result = await pollQrPairSession(created, lastRev, controller.signal)
                    } catch (caught) {
                        if (isCancelled() || isAbortError(caught)) return
                        consecutiveFailures += 1
                        if (consecutiveFailures >= MAX_CONSECUTIVE_POLL_FAILURES) {
                            setPhase("error")
                            setError(caught instanceof Error ? caught.message : String(caught))
                            return
                        }
                        const delay = Math.min(
                            POLL_INTERVAL_MS * 2 ** (consecutiveFailures - 1),
                            POLL_BACKOFF_MAX_MS,
                        )
                        await waitForPoll(delay, controller.signal)
                        continue
                    }
                    consecutiveFailures = 0
                    if (isCancelled()) return
                    if (result.status === "expired") {
                        markExpired()
                        return
                    }
                    lastRev = result.rev
                    if (result.status === "connected") {
                        setPhase("connected")
                    } else if (result.status === "pending") {
                        setPhase(result.phoneConnected ? "connected" : "waiting")
                    } else {
                        setPhase(result.phoneConnected ? "connected" : "waiting")
                        if (result.rev !== appliedRev) {
                            appliedRev = result.rev
                            if (result.payload.version === 2) {
                                applyV2(result.payload)
                            } else {
                                await applyV1(result.payload)
                            }
                            if (isCancelled()) return
                        }
                    }
                    await waitForPoll(POLL_INTERVAL_MS, controller.signal)
                }
            } catch (caught) {
                if (isCancelled() || isAbortError(caught)) return
                setPhase("error")
                setError(caught instanceof Error ? caught.message : String(caught))
            }
        }

        void run()
        return () => {
            controller.abort()
            if (countdown !== undefined) clearInterval(countdown)
            if (activeSession && !expired) void closeQrPairSession(activeSession)
        }
    }, [enabled, nonce])

    return {
        session,
        phase,
        error,
        remainingMs,
        recentChanges,
        syncingCount,
        retry,
    }
}
