import {
    isValidPairCode,
    normalizePairCode,
    PAIR_PAYLOAD_TTL_SECONDS,
    PAIR_SESSION_TTL_SECONDS,
    validatePairEnvelope,
    type PairPayloadEnvelope,
} from "@vexontv/shared"
import {
    clientIp,
    errorResponse,
    jsonResponse,
    MAX_PAIR_PAYLOAD_REQUEST_BYTES,
    PAIR_RATE_LIMIT_MAX,
    PAIR_RATE_LIMIT_WINDOW_SECONDS,
    preflightResponse,
    rawPairCode,
    type PairRouteContext,
} from "../../../../server/http"
import { resolvePairStore, type PairStore } from "../../../../server/pairStore"

function parseEnvelope(value: unknown): PairPayloadEnvelope {
    return validatePairEnvelope(value)
}

export async function handleSubmitPairPayload(
    context: PairRouteContext,
    store: PairStore,
): Promise<Response> {
    const ip = clientIp(context.request)
    const allowed = await store.checkRateLimit(
        `pair:payload:${ip}`,
        PAIR_RATE_LIMIT_MAX,
        PAIR_RATE_LIMIT_WINDOW_SECONDS,
    )
    if (!allowed) return errorResponse("Too many requests", 429)

    const code = normalizePairCode(rawPairCode(context))
    if (!isValidPairCode(code)) return errorResponse("Invalid pair code", 400)

    const contentLengthHeader = context.request.headers.get("content-length")
    if (contentLengthHeader !== null) {
        const contentLength = Number(contentLengthHeader)
        if (Number.isFinite(contentLength) && contentLength > MAX_PAIR_PAYLOAD_REQUEST_BYTES) {
            return errorResponse("Payload too large", 413)
        }
    }

    const rawBody = await context.request.text()
    if (new TextEncoder().encode(rawBody).length > MAX_PAIR_PAYLOAD_REQUEST_BYTES) {
        return errorResponse("Payload too large", 413)
    }

    let parsed: unknown
    try {
        parsed = JSON.parse(rawBody)
    } catch {
        return errorResponse("Invalid JSON body", 400)
    }

    const record =
        typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null
    const isRevisionUpdate = record !== null && "envelope" in record && "rev" in record

    const session = await store.getSession(code)
    if (!session) return errorResponse("Session expired", 410)
    const liveExpiresAt = Date.now() + PAIR_SESSION_TTL_SECONDS * 1000

    if (session.live) {
        if (isRevisionUpdate) {
            const rev = record?.rev
            if (typeof rev !== "number" || !Number.isSafeInteger(rev) || rev <= 0) {
                return errorResponse("Revision must be a positive integer", 400)
            }
            if (rev <= session.rev) {
                return jsonResponse({ error: "Stale revision", rev: session.rev }, 409)
            }
            let envelope: PairPayloadEnvelope
            try {
                envelope = parseEnvelope(record?.envelope)
            } catch (error) {
                return errorResponse(
                    error instanceof Error ? error.message : "Invalid pair envelope",
                    400,
                )
            }
            const readySession = {
                ...session,
                status: "ready" as const,
                rev,
                phoneConnected: true,
                envelope,
                ...(envelope.encrypted ? { snapshot: envelope } : {}),
                expiresAt: liveExpiresAt,
            }
            await store.putSession(readySession, PAIR_SESSION_TTL_SECONDS)
            return jsonResponse({ ok: true, status: "ready", rev })
        }

        let envelope: PairPayloadEnvelope
        try {
            envelope = parseEnvelope(parsed)
        } catch (error) {
            return errorResponse(
                error instanceof Error ? error.message : "Invalid pair envelope",
                400,
            )
        }
        const rev = session.rev + 1
        const readySession = {
            ...session,
            status: "ready" as const,
            rev,
            phoneConnected: true,
            envelope,
            expiresAt: liveExpiresAt,
        }
        await store.putSession(readySession, PAIR_SESSION_TTL_SECONDS)
        return jsonResponse({ ok: true, status: "ready", rev })
    }

    let envelope: PairPayloadEnvelope
    try {
        envelope = parseEnvelope(isRevisionUpdate ? record?.envelope : parsed)
    } catch (error) {
        return errorResponse(error instanceof Error ? error.message : "Invalid pair envelope", 400)
    }
    if (session.status === "ready") {
        return errorResponse("Session already received a playlist", 409)
    }

    const rev = session.rev + 1
    const readySession = {
        ...session,
        status: "ready" as const,
        rev,
        envelope,
        expiresAt: Date.now() + PAIR_PAYLOAD_TTL_SECONDS * 1000,
    }
    await store.putSession(readySession, PAIR_PAYLOAD_TTL_SECONDS)
    return jsonResponse({ ok: true, status: "ready", rev })
}

export async function POST(context: PairRouteContext): Promise<Response> {
    return handleSubmitPairPayload(context, await resolvePairStore(context.locals))
}

export async function OPTIONS(_context?: PairRouteContext): Promise<Response> {
    return preflightResponse()
}
