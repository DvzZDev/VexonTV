import {
    isValidPairCode,
    normalizePairCode,
    PAIR_SESSION_TTL_SECONDS,
    type PairStatusResponse,
} from "@vexontv/shared"
import {
    clientIp,
    errorResponse,
    hashTokenSha256,
    jsonResponse,
    PAIR_CODE_RATE_LIMIT_MAX,
    PAIR_RATE_LIMIT_MAX,
    PAIR_RATE_LIMIT_WINDOW_SECONDS,
    preflightResponse,
    rawPairCode,
    readWriteToken,
    timingSafeEqualStr,
    type PairRouteContext,
} from "../../../server/http"
import { resolvePairStore, type PairStore } from "../../../server/pairStore"

function bearerToken(request: Request): string | null {
    const header = request.headers.get("authorization") ?? ""
    const match = header.match(/^Bearer\s+(.+)$/i)
    const token = match?.[1]?.trim()
    return token ? token : null
}

export async function handleGetPairStatus(
    context: PairRouteContext,
    store: PairStore,
): Promise<Response> {
    const code = normalizePairCode(rawPairCode(context))
    if (!isValidPairCode(code)) return errorResponse("Invalid pair code", 400)

    const ip = clientIp(context.request)
    const ipAllowed = await store.checkRateLimit(
        `pair:status:${ip}`,
        PAIR_RATE_LIMIT_MAX,
        PAIR_RATE_LIMIT_WINDOW_SECONDS,
    )
    if (!ipAllowed) return errorResponse("Too many requests", 429)
    const codeAllowed = await store.checkRateLimit(
        `pair:code:${code}`,
        PAIR_CODE_RATE_LIMIT_MAX,
        PAIR_RATE_LIMIT_WINDOW_SECONDS,
    )
    if (!codeAllowed) return errorResponse("Too many requests", 429)

    let session = await store.getSession(code)
    if (!session) {
        const body: PairStatusResponse = { status: "expired" }
        return jsonResponse(body)
    }

    const writeToken = readWriteToken(context.request)
    let hasValidWriteToken = false
    if (session.writeTokenHash && writeToken) {
        const tokenHash = await hashTokenSha256(writeToken)
        hasValidWriteToken = timingSafeEqualStr(tokenHash, session.writeTokenHash)
    }

    const url = new URL(context.request.url)
    if (url.searchParams.get("connect") === "1") {
        const now = Date.now()
        if (session.writeTokenHash) {
            if (writeToken && !hasValidWriteToken) {
                return errorResponse("Invalid pair write token", 401)
            }
            if (hasValidWriteToken) {
                const remaining = session.expiresAt - now
                const alreadyConnected =
                    session.phoneConnected === true && session.keyConnected === true
                if (!alreadyConnected || remaining <= 60_000) {
                    session = {
                        ...session,
                        phoneConnected: true,
                        keyConnected: true,
                        expiresAt: now + PAIR_SESSION_TTL_SECONDS * 1000,
                    }
                    await store.putSession(session, PAIR_SESSION_TTL_SECONDS)
                }
            }
        } else {
            const remaining = session.expiresAt - now
            if (!(session.phoneConnected === true && remaining > 60_000)) {
                session = {
                    ...session,
                    phoneConnected: true,
                    expiresAt: now + PAIR_SESSION_TTL_SECONDS * 1000,
                }
                await store.putSession(session, PAIR_SESSION_TTL_SECONDS)
            }
        }
    }

    const status =
        session.phoneConnected && session.status === "pending" ? "connected" : session.status
    const mayReadSnapshot = !session.writeTokenHash || hasValidWriteToken
    const body: PairStatusResponse = {
        status,
        expiresAt: session.expiresAt,
        expiresInMs: Math.max(0, session.expiresAt - Date.now()),
        rev: session.rev,
        live: session.live,
        ...(session.snapshot && mayReadSnapshot
            ? { snapshot: session.snapshot, snapshotRev: session.snapshotRev ?? 0 }
            : {}),
    }
    return jsonResponse(body)
}

export async function handleDeletePair(
    context: PairRouteContext,
    store: PairStore,
): Promise<Response> {
    const code = normalizePairCode(rawPairCode(context))
    if (!isValidPairCode(code)) return errorResponse("Invalid pair code", 400)

    const token = bearerToken(context.request)
    if (!token) return errorResponse("Missing poll token", 401)

    const session = await store.getSession(code)
    if (!session) return jsonResponse({ ok: true })
    if (!timingSafeEqualStr(token, session.pollToken)) {
        return errorResponse("Invalid poll token", 401)
    }
    await store.deleteSession(code)
    return jsonResponse({ ok: true })
}

export async function GET(context: PairRouteContext): Promise<Response> {
    return handleGetPairStatus(context, await resolvePairStore(context.locals))
}

export async function DELETE(context: PairRouteContext): Promise<Response> {
    return handleDeletePair(context, await resolvePairStore(context.locals))
}

export async function OPTIONS(_context?: PairRouteContext): Promise<Response> {
    return preflightResponse()
}
