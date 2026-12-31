import {
    isValidPairCode,
    normalizePairCode,
    PAIR_SESSION_TTL_SECONDS,
    type PairStatusResponse,
} from "@vexontv/shared"
import {
    errorResponse,
    jsonResponse,
    preflightResponse,
    rawPairCode,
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

    let session = await store.getSession(code)
    if (!session) {
        const body: PairStatusResponse = { status: "expired" }
        return jsonResponse(body)
    }

    const url = new URL(context.request.url)
    if (url.searchParams.get("connect") === "1") {
        session = {
            ...session,
            phoneConnected: true,
            expiresAt: Date.now() + PAIR_SESSION_TTL_SECONDS * 1000,
        }
        await store.putSession(session, PAIR_SESSION_TTL_SECONDS)
    }

    const status =
        session.phoneConnected && session.status === "pending" ? "connected" : session.status
    const body: PairStatusResponse = {
        status,
        expiresAt: session.expiresAt,
        rev: session.rev,
        live: session.live,
        ...(session.snapshot ? { snapshot: session.snapshot } : {}),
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
