import { isValidPairCode, normalizePairCode, type PairPollResponse } from "@vexontv/shared"
import {
    errorResponse,
    jsonResponse,
    preflightResponse,
    rawPairCode,
    timingSafeEqualStr,
    type PairRouteContext,
} from "../../../../server/http"
import { resolvePairStore, type PairStore } from "../../../../server/pairStore"

function bearerToken(request: Request): string | null {
    const header = request.headers.get("authorization") ?? ""
    const match = header.match(/^Bearer\s+(.+)$/i)
    const token = match?.[1]?.trim()
    return token ? token : null
}

function readSince(request: Request): number {
    const raw = new URL(request.url).searchParams.get("since")
    if (!raw) return 0
    const parsed = Number(raw)
    if (!Number.isSafeInteger(parsed) || parsed < 0) return 0
    return parsed
}

export async function handlePollPair(
    context: PairRouteContext,
    store: PairStore,
): Promise<Response> {
    const code = normalizePairCode(rawPairCode(context))
    if (!isValidPairCode(code)) return errorResponse("Invalid pair code", 400)

    const token = bearerToken(context.request)
    if (!token) return errorResponse("Missing poll token", 401)

    const session = await store.getSession(code)
    if (!session) {
        const body: PairPollResponse = { status: "expired" }
        return jsonResponse(body)
    }
    if (!timingSafeEqualStr(token, session.pollToken)) {
        return errorResponse("Invalid poll token", 401)
    }

    if (session.live) {
        if (session.envelope && session.rev > readSince(context.request)) {
            const body: PairPollResponse = {
                status: "ready",
                rev: session.rev,
                phoneConnected: session.phoneConnected,
                envelope: session.envelope,
            }
            return jsonResponse(body)
        }
        const status = session.phoneConnected ? "connected" : "pending"
        const body: PairPollResponse = {
            status,
            rev: session.rev,
            phoneConnected: session.phoneConnected,
        }
        return jsonResponse(body)
    }

    if (session.status === "pending") {
        const status = session.phoneConnected ? "connected" : "pending"
        const body: PairPollResponse = {
            status,
            rev: session.rev,
            phoneConnected: session.phoneConnected,
        }
        return jsonResponse(body)
    }
    if (session.envelope) {
        await store.deleteSession(code)
        const body: PairPollResponse = {
            status: "ready",
            rev: session.rev,
            phoneConnected: session.phoneConnected,
            envelope: session.envelope,
        }
        return jsonResponse(body)
    }
    const body: PairPollResponse = { status: "expired" }
    return jsonResponse(body)
}

export async function GET(context: PairRouteContext): Promise<Response> {
    return handlePollPair(context, await resolvePairStore(context.locals))
}

export async function OPTIONS(_context?: PairRouteContext): Promise<Response> {
    return preflightResponse()
}
