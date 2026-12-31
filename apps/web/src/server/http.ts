import { encodeBase64Url, PAIR_WRITE_TOKEN_HEADER } from "@vexontv/shared"

export { PAIR_WRITE_TOKEN_HEADER }

export const CORS_HEADERS: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": `Content-Type, Authorization, ${PAIR_WRITE_TOKEN_HEADER}`,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
}

export const PAIR_RATE_LIMIT_MAX = 30
export const PAIR_CODE_RATE_LIMIT_MAX = 20
export const PAIR_RATE_LIMIT_WINDOW_SECONDS = 60
export const MAX_PAIR_PAYLOAD_REQUEST_BYTES = 2_000_000
export const MAX_PAIR_CREATE_REQUEST_BYTES = MAX_PAIR_PAYLOAD_REQUEST_BYTES

export type PairRouteContext = {
    request: Request
    params?: Record<string, string | undefined>
    locals?: unknown
}

function rawPairCode(context: PairRouteContext): string {
    if (context.params?.code !== undefined) return context.params.code
    const segments = new URL(context.request.url).pathname.split("/").filter(Boolean)
    const pairIndex = segments.lastIndexOf("pair")
    if (pairIndex >= 0 && pairIndex + 1 < segments.length) {
        const candidate = segments[pairIndex + 1] ?? ""
        if (candidate && candidate !== "payload" && candidate !== "poll") return candidate
    }
    return segments[segments.length - 1] ?? ""
}

export { rawPairCode }

export function jsonResponse(
    body: unknown,
    status = 200,
    extraHeaders: Record<string, string> = {},
): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            ...CORS_HEADERS,
            "Content-Type": "application/json; charset=utf-8",
            ...extraHeaders,
        },
    })
}

export function preflightResponse(): Response {
    return new Response(null, { status: 204, headers: CORS_HEADERS })
}

export function errorResponse(error: string, status: number): Response {
    return jsonResponse({ error }, status)
}

export function timingSafeEqualStr(left: string, right: string): boolean {
    const a = new TextEncoder().encode(left)
    const b = new TextEncoder().encode(right)
    let diff = a.length ^ b.length
    const length = Math.max(a.length, b.length)
    for (let i = 0; i < length; i++) {
        diff |= (a[i] ?? 0) ^ (b[i] ?? 0)
    }
    return diff === 0
}

export function clientIp(request: Request): string {
    const cfIp = request.headers.get("cf-connecting-ip")?.trim()
    if (cfIp) return cfIp
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    if (forwarded) return forwarded
    return "unknown"
}

export function readWriteToken(request: Request): string | null {
    return request.headers.get("x-pair-token")?.trim() || null
}

export async function hashTokenSha256(token: string): Promise<string> {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))
    return encodeBase64Url(new Uint8Array(digest))
}

export type ReadBoundedJsonBodyOptions = {
    allowEmpty?: boolean
    requireJsonContentType?: boolean
}

export type ReadBoundedJsonBodyResult =
    { ok: true; data: unknown } | { ok: false; response: Response }

async function readBoundedBytes(
    request: Request,
    maxBytes: number,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; response: Response }> {
    const contentLengthHeader = request.headers.get("content-length")
    if (contentLengthHeader !== null) {
        const contentLength = Number(contentLengthHeader)
        if (Number.isFinite(contentLength) && contentLength > maxBytes) {
            return { ok: false, response: errorResponse("Payload too large", 413) }
        }
    }
    if (!request.body) {
        const buffer = await request.arrayBuffer()
        if (buffer.byteLength > maxBytes) {
            return { ok: false, response: errorResponse("Payload too large", 413) }
        }
        return { ok: true, bytes: new Uint8Array(buffer) }
    }
    const reader = request.body.getReader()
    const chunks: Uint8Array[] = []
    let totalBytes = 0
    try {
        while (true) {
            const { done, value } = await reader.read()
            if (done) break
            if (!value) continue
            totalBytes += value.byteLength
            if (totalBytes > maxBytes) {
                await reader.cancel().catch(() => {
                    // ignore stream cancel failure
                })
                return { ok: false, response: errorResponse("Payload too large", 413) }
            }
            chunks.push(value)
        }
    } finally {
        reader.releaseLock()
    }
    const bytes = new Uint8Array(totalBytes)
    let offset = 0
    for (const chunk of chunks) {
        bytes.set(chunk, offset)
        offset += chunk.byteLength
    }
    return { ok: true, bytes }
}

export async function readBoundedJsonBody(
    request: Request,
    maxBytes: number,
    options: ReadBoundedJsonBodyOptions = {},
): Promise<ReadBoundedJsonBodyResult> {
    const bounded = await readBoundedBytes(request, maxBytes)
    if (!bounded.ok) return bounded
    let text: string
    try {
        text = new TextDecoder().decode(bounded.bytes)
    } catch {
        return { ok: false, response: errorResponse("Invalid request body", 400) }
    }
    const isEmpty = text.trim() === ""
    if (!isEmpty && options.requireJsonContentType) {
        const contentType = request.headers.get("content-type") ?? ""
        const mime = contentType.split(";", 1)[0]?.trim().toLowerCase()
        if (mime !== "application/json") {
            return {
                ok: false,
                response: errorResponse("Content-Type must be application/json", 415),
            }
        }
    }
    if (isEmpty) {
        if (options.allowEmpty) return { ok: true, data: {} }
        return { ok: false, response: errorResponse("Invalid JSON body", 400) }
    }
    try {
        return { ok: true, data: JSON.parse(text) as unknown }
    } catch {
        return { ok: false, response: errorResponse("Invalid JSON body", 400) }
    }
}
