import {
    encodeBase64Url,
    generatePairCode,
    PAIR_SESSION_TTL_SECONDS,
    validatePairEnvelope,
    type EncryptedEnvelope,
    type PairPayloadEnvelope,
    type PairSessionResponse,
} from "@vexontv/shared"
import {
    clientIp,
    errorResponse,
    hashTokenSha256,
    jsonResponse,
    MAX_PAIR_CREATE_REQUEST_BYTES,
    PAIR_RATE_LIMIT_MAX,
    PAIR_RATE_LIMIT_WINDOW_SECONDS,
    preflightResponse,
    readBoundedJsonBody,
    type PairRouteContext,
} from "../../../server/http"
import { resolvePairStore, type PairStore } from "../../../server/pairStore"

const MAX_CODE_ATTEMPTS = 12
const POLL_TOKEN_BYTES = 32
const WRITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]+$/
const MAX_WRITE_TOKEN_CHARS = 128

export async function handleCreatePair(
    context: PairRouteContext,
    store: PairStore,
): Promise<Response> {
    const ip = clientIp(context.request)
    const allowed = await store.checkRateLimit(
        `pair:create:${ip}`,
        PAIR_RATE_LIMIT_MAX,
        PAIR_RATE_LIMIT_WINDOW_SECONDS,
    )
    if (!allowed) return errorResponse("Too many requests", 429)

    const bounded = await readBoundedJsonBody(context.request, MAX_PAIR_CREATE_REQUEST_BYTES, {
        allowEmpty: true,
        requireJsonContentType: true,
    })
    if (!bounded.ok) return bounded.response
    const parsedBody = bounded.data
    if (typeof parsedBody !== "object" || parsedBody === null || Array.isArray(parsedBody)) {
        return errorResponse("Request body must be an object", 400)
    }
    const bodyRecord = parsedBody as Record<string, unknown>

    let writeTokenHash: string | undefined
    if (bodyRecord.writeToken !== undefined) {
        const writeToken = bodyRecord.writeToken
        if (
            typeof writeToken !== "string" ||
            writeToken.length === 0 ||
            writeToken.length > MAX_WRITE_TOKEN_CHARS ||
            !WRITE_TOKEN_PATTERN.test(writeToken)
        ) {
            return errorResponse("Invalid write token", 400)
        }
        writeTokenHash = await hashTokenSha256(writeToken)
    }

    let snapshot: EncryptedEnvelope | undefined
    if (bodyRecord.snapshot !== undefined) {
        let validated: PairPayloadEnvelope
        try {
            validated = validatePairEnvelope(bodyRecord.snapshot)
        } catch (error) {
            return errorResponse(
                error instanceof Error ? error.message : "Invalid pair snapshot",
                400,
            )
        }
        if (validated.encrypted !== true) {
            return errorResponse("Snapshot must be encrypted", 400)
        }
        snapshot = validated
    }

    let code = ""
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
        const candidate = generatePairCode()
        if (!(await store.getSession(candidate))) {
            code = candidate
            break
        }
    }
    if (!code) return errorResponse("Could not allocate pair code", 503)

    const pollTokenBytes = new Uint8Array(POLL_TOKEN_BYTES)
    globalThis.crypto.getRandomValues(pollTokenBytes)
    const pollToken = encodeBase64Url(pollTokenBytes)
    const expiresAt = Date.now() + PAIR_SESSION_TTL_SECONDS * 1000
    const live = Boolean(bodyRecord.live || snapshot)

    await store.putSession(
        {
            code,
            pollToken,
            status: "pending",
            expiresAt,
            rev: 0,
            live,
            phoneConnected: false,
            keyConnected: false,
            ...(writeTokenHash ? { writeTokenHash } : {}),
            ...(snapshot ? { snapshot, snapshotRev: 0 } : {}),
        },
        PAIR_SESSION_TTL_SECONDS,
    )

    const body: PairSessionResponse = {
        code,
        pollToken,
        expiresAt,
        expiresInMs: PAIR_SESSION_TTL_SECONDS * 1000,
        rev: 0,
    }
    return jsonResponse(body, 201)
}

export async function POST(context: PairRouteContext): Promise<Response> {
    return handleCreatePair(context, await resolvePairStore(context.locals))
}

export async function OPTIONS(_context?: PairRouteContext): Promise<Response> {
    return preflightResponse()
}
