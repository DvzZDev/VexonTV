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
    hashTokenSha256,
    jsonResponse,
    MAX_PAIR_PAYLOAD_REQUEST_BYTES,
    PAIR_CODE_RATE_LIMIT_MAX,
    PAIR_RATE_LIMIT_MAX,
    PAIR_RATE_LIMIT_WINDOW_SECONDS,
    preflightResponse,
    rawPairCode,
    readBoundedJsonBody,
    readWriteToken,
    timingSafeEqualStr,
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

    const codeAllowed = await store.checkRateLimit(
        `pair:code:${code}`,
        PAIR_CODE_RATE_LIMIT_MAX,
        PAIR_RATE_LIMIT_WINDOW_SECONDS,
    )
    if (!codeAllowed) return errorResponse("Too many requests", 429)

    const session = await store.getSession(code)
    if (!session) return errorResponse("Session expired", 410)
    if (!session.live && session.status === "ready") {
        return errorResponse("Session already received a playlist", 409)
    }

    const bounded = await readBoundedJsonBody(context.request, MAX_PAIR_PAYLOAD_REQUEST_BYTES, {
        requireJsonContentType: true,
    })
    if (!bounded.ok) return bounded.response
    const parsed = bounded.data

    const record =
        typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null
    const isRevisionUpdate = record !== null && "envelope" in record && "rev" in record

    const liveExpiresAt = Date.now() + PAIR_SESSION_TTL_SECONDS * 1000
    const writeToken = readWriteToken(context.request)
    let hasValidWriteToken = false
    if (session.writeTokenHash && writeToken) {
        const tokenHash = await hashTokenSha256(writeToken)
        hasValidWriteToken = timingSafeEqualStr(tokenHash, session.writeTokenHash)
    }

    if (session.live) {
        if (isRevisionUpdate) {
            if (session.writeTokenHash && !hasValidWriteToken) {
                return errorResponse("Invalid or missing pair write token", 401)
            }
            const rev = record?.rev
            if (typeof rev !== "number" || !Number.isSafeInteger(rev) || rev <= 0) {
                return errorResponse("Revision must be a positive integer", 400)
            }
            if (rev <= session.rev) {
                return jsonResponse({ error: "Stale revision", rev: session.rev }, 409)
            }
            if (rev > session.rev + 1) {
                return errorResponse("Unexpected revision jump", 400)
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
            if (!envelope.encrypted) {
                return errorResponse("Live revision updates must be encrypted", 400)
            }
            const readySession = {
                ...session,
                status: "ready" as const,
                rev,
                phoneConnected: true,
                keyConnected: Boolean(session.writeTokenHash || session.keyConnected),
                envelope,
                snapshot: envelope,
                snapshotRev: rev,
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
        if (envelope.encrypted) {
            if (session.writeTokenHash && !hasValidWriteToken) {
                return errorResponse("Invalid or missing pair write token", 401)
            }
        } else if (session.keyConnected) {
            return errorResponse(
                "Plaintext updates are disabled once an encrypted phone is connected",
                403,
            )
        }
        const rev = session.rev + 1
        const readySession = {
            ...session,
            status: "ready" as const,
            rev,
            phoneConnected: true,
            keyConnected: envelope.encrypted ? true : Boolean(session.keyConnected),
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
    if (!envelope.encrypted && session.keyConnected) {
        return errorResponse(
            "Plaintext updates are disabled once an encrypted phone is connected",
            403,
        )
    }

    const rev = session.rev + 1
    const readySession = {
        ...session,
        status: "ready" as const,
        rev,
        envelope,
        keyConnected: envelope.encrypted ? true : Boolean(session.keyConnected),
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
