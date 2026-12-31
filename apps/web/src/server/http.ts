export const CORS_HEADERS: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
}

export const PAIR_RATE_LIMIT_MAX = 30
export const PAIR_RATE_LIMIT_WINDOW_SECONDS = 60
export const MAX_PAIR_PAYLOAD_REQUEST_BYTES = 2_000_000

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
