import { defineConfig } from "vite"
import type { Plugin } from "vite"
import preact from "@preact/preset-vite"
import tailwindcss from "@tailwindcss/vite"
import { viteSingleFile } from "vite-plugin-singlefile"
import pkg from "./package.json" with { type: "json" }

const CORS_HEADERS: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Range, Content-Type, Accept",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Content-Type, Accept-Ranges",
}

function rewriteM3u8(text: string, baseUrl: string): string {
    const toProxy = (raw: string): string => {
        let resolved: URL
        try {
            resolved = new URL(raw, baseUrl)
        } catch {
            return raw
        }
        if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return raw
        return `/__dev_stream?url=${encodeURIComponent(resolved.toString())}`
    }
    return text
        .split(/\r?\n/)
        .map((line) => {
            const trimmed = line.trim()
            if (trimmed === "") return line
            if (trimmed.startsWith("#")) {
                return line.replace(/URI="([^"]*)"/g, (match, uri: string) =>
                    uri === "" ? match : `URI="${toProxy(uri)}"`,
                )
            }
            return toProxy(trimmed)
        })
        .join("\n")
}

function devStreamProxy(): Plugin {
    return {
        name: "dev-stream-proxy",
        apply: "serve",
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                // Minimal structural view so this config does not need @types/node.
                const request = req as unknown as {
                    url?: string
                    method?: string
                    headers: {
                        range?: string | string[]
                        accept?: string | string[]
                        "user-agent"?: string | string[]
                    }
                }
                const reqUrl = new URL(request.url ?? "/", "http://localhost")
                if (reqUrl.pathname !== "/__dev_stream") {
                    next()
                    return
                }
                if (request.method === "OPTIONS") {
                    res.writeHead(204, CORS_HEADERS)
                    res.end()
                    return
                }
                void (async () => {
                    const targetParam = reqUrl.searchParams.get("url")
                    const badRequest = (message: string) => {
                        res.writeHead(400, {
                            ...CORS_HEADERS,
                            "Content-Type": "text/plain; charset=utf-8",
                            "Cache-Control": "no-store",
                        })
                        res.end(message)
                    }
                    if (!targetParam) {
                        badRequest("Missing url")
                        return
                    }
                    let target: URL
                    try {
                        target = new URL(targetParam)
                    } catch {
                        badRequest("Invalid url")
                        return
                    }
                    if (target.protocol !== "http:" && target.protocol !== "https:") {
                        badRequest("Unsupported protocol")
                        return
                    }
                    const controller = new AbortController()
                    const onClose = () => {
                        if (!res.writableEnded) controller.abort()
                    }
                    res.on("close", onClose)
                    try {
                        const requestHeaders: Record<string, string> = {}
                        const range = request.headers.range
                        if (typeof range === "string" && range !== "") {
                            requestHeaders.Range = range
                        }
                        const accept = request.headers.accept
                        if (typeof accept === "string" && accept !== "") {
                            requestHeaders.Accept = accept
                        }
                        const ua = request.headers["user-agent"]
                        if (typeof ua === "string" && ua !== "") {
                            requestHeaders["User-Agent"] = ua
                        }
                        const isHead = request.method === "HEAD"
                        const upstream = await fetch(target.toString(), {
                            method: isHead ? "HEAD" : "GET",
                            headers: requestHeaders,
                            redirect: "follow",
                            signal: controller.signal,
                        })
                        const contentType = upstream.headers.get("content-type") ?? ""
                        let isHls = /mpegurl/i.test(contentType)
                        if (!isHls) {
                            isHls = /\.m3u8$/i.test(target.pathname)
                        }
                        if (!isHls) {
                            try {
                                isHls = /\.m3u8$/i.test(new URL(upstream.url).pathname)
                            } catch {
                                // keep content-type result
                            }
                        }
                        const isRaw = reqUrl.searchParams.get("raw") === "1"
                        if (isHls && upstream.ok && !isHead && !isRaw) {
                            const playlist = await upstream.text()
                            const rewritten = rewriteM3u8(
                                playlist,
                                upstream.url || target.toString(),
                            )
                            res.writeHead(200, {
                                ...CORS_HEADERS,
                                "Content-Type": "application/vnd.apple.mpegurl",
                                "Cache-Control": "no-store",
                            })
                            res.end(rewritten)
                            return
                        }
                        const headers: Record<string, string> = {
                            ...CORS_HEADERS,
                            "Cache-Control": "no-store",
                        }
                        const hasContentEncoding = Boolean(upstream.headers.get("content-encoding"))
                        const forward = hasContentEncoding
                            ? ["content-type", "content-range", "accept-ranges"]
                            : ["content-type", "content-length", "content-range", "accept-ranges"]
                        for (const name of forward) {
                            const value = upstream.headers.get(name)
                            if (value) headers[name] = value
                        }
                        const body = upstream.body
                        if (isHead || !body) {
                            res.writeHead(upstream.status, headers)
                            res.end()
                            return
                        }
                        const reader = body.getReader()
                        const canSniffHls =
                            upstream.ok &&
                            !isHls &&
                            !isRaw &&
                            (contentType === "" ||
                                /text\/plain|application\/octet-stream/i.test(contentType))
                        let firstChunk: Uint8Array | null = null
                        if (canSniffHls) {
                            const first = await reader.read()
                            if (first.done) {
                                res.writeHead(upstream.status, headers)
                                res.end()
                                return
                            }
                            const head = new TextDecoder().decode(first.value.subarray(0, 64))
                            if (/^\uFEFF?\s*#EXTM3U/i.test(head)) {
                                const decoder = new TextDecoder()
                                let playlist = decoder.decode(first.value, { stream: true })
                                for (;;) {
                                    const nextChunk = await reader.read()
                                    if (nextChunk.done) break
                                    playlist += decoder.decode(nextChunk.value, { stream: true })
                                }
                                playlist += decoder.decode()
                                const rewritten = rewriteM3u8(
                                    playlist,
                                    upstream.url || target.toString(),
                                )
                                res.writeHead(200, {
                                    ...CORS_HEADERS,
                                    "Content-Type": "application/vnd.apple.mpegurl",
                                    "Cache-Control": "no-store",
                                })
                                res.end(rewritten)
                                return
                            }
                            firstChunk = first.value
                        }
                        res.writeHead(upstream.status, headers)
                        const writeChunk = async (chunk: Uint8Array): Promise<void> => {
                            if (res.writableEnded || res.destroyed) return
                            if (!res.write(chunk)) {
                                await new Promise<void>((resolve) => {
                                    const finish = () => {
                                        res.off("drain", finish)
                                        res.off("close", finish)
                                        resolve()
                                    }
                                    res.on("drain", finish)
                                    res.on("close", finish)
                                })
                            }
                        }
                        try {
                            if (firstChunk) await writeChunk(firstChunk)
                            for (;;) {
                                const { done, value } = await reader.read()
                                if (done) break
                                if (res.writableEnded || res.destroyed) break
                                await writeChunk(value)
                            }
                        } finally {
                            try {
                                await reader.cancel()
                            } catch {
                                // ignore cancel errors on aborted streams
                            }
                            if (!res.writableEnded) res.end()
                        }
                    } catch {
                        if (controller.signal.aborted) {
                            if (!res.headersSent && !res.writableEnded) res.end()
                            return
                        }
                        if (!res.headersSent) {
                            res.writeHead(502, {
                                ...CORS_HEADERS,
                                "Content-Type": "text/plain; charset=utf-8",
                                "Cache-Control": "no-store",
                            })
                            res.end("Bad Gateway")
                        } else if (!res.writableEnded) {
                            res.end()
                        }
                    } finally {
                        res.off("close", onClose)
                    }
                })()
            })
        },
    }
}

export default defineConfig({
    base: "./",
    define: {
        __APP_VERSION__: JSON.stringify(pkg.version),
    },
    plugins: [preact(), tailwindcss(), viteSingleFile(), devStreamProxy()],
    build: {
        target: "es2020",
        outDir: "dist",
        emptyOutDir: true,
    },
})
