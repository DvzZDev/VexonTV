import {
    buildSyncUrl,
    decryptAnySyncPayload,
    decryptSyncPayload,
    DEFAULT_SYNC_API_URL,
    derivePairWriteToken,
    encodeBase64Url,
    encryptSyncPayload,
    formatPairCode,
    generateSyncKey,
    isValidPairCode,
    normalizePairCode,
    validatePairEnvelope,
    validateSyncPayload,
    type SyncPayload,
    type SyncStateV2,
} from "@vexontv/shared"

export type QrPairSession = {
    code: string
    formattedCode: string
    pollToken: string
    expiresAt: number
    url: string
    key: Uint8Array
    apiBaseUrl: string
    rev: number
}

export type QrPollResult =
    | { status: "expired" }
    | { status: "pending"; rev: number; phoneConnected: boolean }
    | { status: "connected"; rev: number; phoneConnected: boolean }
    | { status: "ready"; rev: number; phoneConnected: boolean; payload: SyncPayload }

type HttpMethod = "GET" | "POST" | "DELETE"

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
}

function normalizeApiBaseUrl(value: string): string {
    return value.trim().replace(/\/+$/, "")
}

function resolveApiBaseUrl(value?: string): string {
    const override = value ? normalizeApiBaseUrl(value) : ""
    return override || getSyncApiBaseUrl()
}

function requestInit(
    method: HttpMethod,
    headers: Record<string, string>,
    signal?: AbortSignal,
    body?: string,
) {
    const init: RequestInit = { method, headers }
    if (signal) init.signal = signal
    if (body !== undefined) init.body = body
    return init
}

async function readJson(response: Response): Promise<unknown> {
    try {
        return await response.json()
    } catch {
        throw new Error("Sync server returned invalid JSON")
    }
}

function readRev(value: unknown, fallback: number): number {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function readPhoneConnected(value: unknown, fallback: boolean): boolean {
    return typeof value === "boolean" ? value : fallback
}

export function getSyncApiBaseUrl(): string {
    const configured = (import.meta.env.VITE_SYNC_API_URL as string | undefined)
        ?.trim()
        .replace(/\/+$/, "")
    return configured || DEFAULT_SYNC_API_URL
}

export async function createQrPairSession(options?: {
    apiBaseUrl?: string
    signal?: AbortSignal
    snapshot?: SyncStateV2
}): Promise<QrPairSession> {
    const apiBaseUrl = resolveApiBaseUrl(options?.apiBaseUrl)
    const key = generateSyncKey()
    const writeToken = derivePairWriteToken(key)
    const snapshot = options?.snapshot
        ? encryptSyncPayload(options.snapshot, key, { direction: "tv->phone", rev: 0 })
        : undefined
    const body = { live: true, writeToken, ...(snapshot ? { snapshot } : {}) }
    const response = await fetch(
        `${apiBaseUrl}/api/pair`,
        requestInit(
            "POST",
            { Accept: "application/json", "Content-Type": "application/json" },
            options?.signal,
            JSON.stringify(body),
        ),
    )
    if (!response.ok) {
        throw new Error(`Could not create pairing session (${response.status})`)
    }
    const data = await readJson(response)
    if (!isRecord(data)) throw new Error("Invalid pair session response")
    const code = typeof data.code === "string" ? normalizePairCode(data.code) : ""
    if (!isValidPairCode(code)) throw new Error("Invalid pair session code")
    if (typeof data.pollToken !== "string" || data.pollToken.trim() === "") {
        throw new Error("Invalid pair session token")
    }
    let expiresAt: number
    if (
        typeof data.expiresInMs === "number" &&
        Number.isFinite(data.expiresInMs) &&
        data.expiresInMs >= 0
    ) {
        expiresAt = Date.now() + Math.max(0, data.expiresInMs)
    } else if (typeof data.expiresAt === "number" && Number.isFinite(data.expiresAt)) {
        expiresAt = data.expiresAt
    } else {
        throw new Error("Invalid pair session expiry")
    }
    const rev = data.rev === undefined ? 0 : data.rev
    if (typeof rev !== "number" || !Number.isFinite(rev)) {
        throw new Error("Invalid pair session revision")
    }
    const url = buildSyncUrl(apiBaseUrl, code, encodeBase64Url(key))
    return {
        code,
        formattedCode: formatPairCode(code),
        pollToken: data.pollToken,
        expiresAt,
        url,
        key,
        apiBaseUrl,
        rev,
    }
}

export async function pollQrPairSession(
    session: QrPairSession,
    sinceRev = 0,
    signal?: AbortSignal,
): Promise<QrPollResult> {
    const response = await fetch(
        `${session.apiBaseUrl}/api/pair/${encodeURIComponent(session.code)}/poll?since=${sinceRev}`,
        requestInit(
            "GET",
            {
                Accept: "application/json",
                Authorization: `Bearer ${session.pollToken}`,
            },
            signal,
        ),
    )
    if (response.status === 401 || response.status === 404 || response.status === 410) {
        return { status: "expired" }
    }
    if (!response.ok) {
        throw new Error(`Could not check pairing session (${response.status})`)
    }
    const data = await readJson(response)
    if (!isRecord(data)) throw new Error("Invalid pair poll response")
    if (data.status === "expired") return { status: "expired" }
    if (data.status === "pending") {
        return {
            status: "pending",
            rev: readRev(data.rev, sinceRev),
            phoneConnected: readPhoneConnected(data.phoneConnected, false),
        }
    }
    if (data.status === "connected") {
        return {
            status: "connected",
            rev: readRev(data.rev, sinceRev),
            phoneConnected: readPhoneConnected(data.phoneConnected, true),
        }
    }
    if (data.status === "ready") {
        const resultRev = readRev(data.rev, sinceRev + 1)
        const envelope = validatePairEnvelope(data.envelope)
        let payload: SyncPayload
        if (envelope.encrypted) {
            let primaryError: unknown = null
            let currentPayload: SyncPayload | null = null
            try {
                currentPayload = decryptAnySyncPayload(envelope, session.key, {
                    direction: "phone->tv",
                    rev: resultRev,
                })
            } catch (error) {
                primaryError = error
            }
            if (currentPayload) {
                payload = currentPayload
            } else {
                try {
                    payload = decryptSyncPayload(envelope, session.key, {
                        direction: "phone->tv",
                    })
                } catch {
                    throw primaryError instanceof Error
                        ? primaryError
                        : new Error("Unable to decrypt sync payload: authentication failed")
                }
            }
            if (payload.version === 2 && payload.rev !== resultRev) {
                throw new Error("Sync payload revision mismatch")
            }
        } else {
            payload = validateSyncPayload(envelope.payload)
        }
        return {
            status: "ready",
            rev: resultRev,
            phoneConnected: readPhoneConnected(data.phoneConnected, true),
            payload,
        }
    }
    throw new Error("Unexpected pair status")
}

export async function closeQrPairSession(session: QrPairSession): Promise<void> {
    try {
        await fetch(
            `${session.apiBaseUrl}/api/pair/${encodeURIComponent(session.code)}`,
            requestInit("DELETE", {
                Accept: "application/json",
                Authorization: `Bearer ${session.pollToken}`,
            }),
        )
    } catch {
        // ignore cleanup failure on close
    }
}
