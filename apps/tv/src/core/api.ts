import type { Channel, LoadProgress, Program, Source, XtreamPortal } from "../types/domain"
import {
    hostOf,
    originOf,
    parseAuto,
    parseLiveUrl,
    parsePortal,
    parseXtreamUrl,
    resolveProxyUrl,
} from "@vexontv/shared"
import { devProxyUrl } from "./devPlayer"
import { effectiveProxyUrl } from "./library"

export { hostOf, originOf, parseAuto, parseLiveUrl, parsePortal, parseXtreamUrl }

const MOVIE_OR_SERIES = /\/(?:movie|series)\//i
const TIMEOUT_MS = 60000
const STALKER_UA =
    "Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3"

const STALKER_PATHS = ["/portal.php", "/stalker_portal/server/load.php", "/server/load.php"]

function enc(value: string): string {
    return encodeURIComponent(value)
}

interface PendingChannel {
    name: string
    group: string
    logo: string
    tvgId?: string
    url?: string
}

export function parseM3uEpgUrl(headerLine: string): string | null {
    const cleaned = headerLine.replace(/^\uFEFF/, "").trim()
    if (!cleaned || !/^#EXTM3U\b/i.test(cleaned)) return null
    const attrRe = /([a-zA-Z0-9-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s,]+))/g
    let match: RegExpExecArray | null
    while ((match = attrRe.exec(cleaned)) !== null) {
        const key = match[1].toLowerCase()
        if (key !== "url-tvg" && key !== "x-tvg-url" && key !== "tvg-url" && key !== "epg-url") {
            continue
        }
        const value = match[2] ?? match[3] ?? match[4] ?? ""
        const parts = value.split(",").map((part) => part.trim())
        for (const part of parts) {
            if (/^https?:\/\//i.test(part)) return part
        }
    }
    return null
}

function findM3uEpgUrl(text: string): string | null {
    const lines = text.split("\n", 10)
    for (let i = 0; i < lines.length; i++) {
        const url = parseM3uEpgUrl(lines[i])
        if (url) return url
    }
    return null
}

function lineFeeder(
    emit: (channel: Channel) => void,
    onEpgUrl?: (url: string) => void,
): (line: string) => void {
    let pending: PendingChannel | null = null
    let foundEpgUrl = false
    const attrRe = /([a-zA-Z0-9-]+)="([^"]*)"/g
    return function (line: string) {
        line = line.replace(/^\uFEFF/, "").trim()
        if (!line) return
        if (/^#EXTM3U\b/i.test(line)) {
            if (!foundEpgUrl) {
                const epgUrl = parseM3uEpgUrl(line)
                if (epgUrl) {
                    foundEpgUrl = true
                    if (onEpgUrl) onEpgUrl(epgUrl)
                }
            }
            return
        }
        if (line.indexOf("#EXTINF") === 0) {
            const map: Record<string, string> = {}
            let match: RegExpExecArray | null
            attrRe.lastIndex = 0
            while ((match = attrRe.exec(line)) !== null) map[match[1].toLowerCase()] = match[2]
            const name = line.match(/,(.*)$/)
            const tvgId = (map["tvg-id"] || "").trim()
            pending = {
                name: name ? name[1].trim() : "Canal",
                group: map["group-title"] || "Otros",
                logo: map["tvg-logo"] || "",
                ...(tvgId ? { tvgId } : {}),
            }
            return
        }
        if (line.charAt(0) === "#" || !pending) return
        if (MOVIE_OR_SERIES.test(line)) {
            pending = null
            return
        }
        pending.url = line
        emit(pending as Channel)
        pending = null
    }
}

export function parseM3u(text: string): Channel[] {
    const channels: Channel[] = []
    const feed = lineFeeder((channel) => {
        channels.push(channel)
    })
    const lines = text.split("\n")
    for (let i = 0; i < lines.length; i++) feed(lines[i])
    return channels
}

function withTimeout<T>(promise: Promise<T>, message: string): Promise<T> {
    return new Promise((resolve, reject) => {
        let settled = false
        const timer = setTimeout(() => {
            if (settled) return
            settled = true
            reject(new Error(message))
        }, TIMEOUT_MS)
        promise.then(
            (value) => {
                if (settled) return
                settled = true
                clearTimeout(timer)
                resolve(value)
            },
            (error) => {
                if (settled) return
                settled = true
                clearTimeout(timer)
                reject(error)
            },
        )
    })
}

interface XtreamCategory {
    category_id?: string | number
    category_name?: string
}

interface XtreamStream {
    stream_id?: string | number
    name?: string
    category_id?: string | number
    stream_icon?: string
}

interface EpgItem {
    title?: string
    description?: string
    start?: string
    end?: string
}

interface EpgResponse {
    epg_listings?: EpgItem[]
}

interface StalkerRow {
    id?: string | number
    name?: string
    tv_genre_id?: string | number
    logo?: string
    tv_icon?: string
    cmd?: string
    cmds?: string
}

interface StalkerGenre {
    id?: string | number
    title?: string
}

function fetchJson<T = unknown>(url: string, headers?: Record<string, string>): Promise<T> {
    return fetch(url, headers ? { headers } : undefined).then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<T>
    })
}

function readStream(
    res: Response,
    onProgress?: (p: LoadProgress) => void,
    onActivity?: () => void,
    onEpgUrl?: (url: string) => void,
): Promise<Channel[]> {
    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    const channels: Channel[] = []
    let tail = ""
    const feed = lineFeeder((channel) => {
        channels.push(channel)
    }, onEpgUrl)

    function step(): Promise<Channel[]> {
        return reader.read().then((result) => {
            if (onActivity) onActivity()
            if (result.done) {
                if (tail) feed(tail)
                return channels
            }
            const chunk = tail + decoder.decode(result.value, { stream: true })
            const lines = chunk.split("\n")
            tail = lines.pop() ?? ""
            for (let i = 0; i < lines.length; i++) feed(lines[i])
            if (onProgress) onProgress({ label: "Downloading", count: channels.length })
            return step()
        })
    }
    return step()
}

function withStreamTimeout<T>(
    run: (onActivity: () => void) => Promise<T>,
    onTimeout: () => void,
): Promise<T> {
    return new Promise((resolve, reject) => {
        let settled = false
        let timer: ReturnType<typeof setTimeout> | undefined
        const clearTimer = () => {
            if (timer !== undefined) {
                clearTimeout(timer)
                timer = undefined
            }
        }
        const finish = (callback: () => void) => {
            if (settled) return
            settled = true
            clearTimer()
            callback()
        }
        const arm = () => {
            clearTimer()
            timer = setTimeout(() => {
                finish(() => {
                    onTimeout()
                    reject(new Error("The playlist is not responding"))
                })
            }, TIMEOUT_MS)
        }
        arm()
        run(arm).then(
            (value) =>
                finish(() => {
                    resolve(value)
                }),
            (error) =>
                finish(() => {
                    reject(error)
                }),
        )
    })
}

function fetchPlaylistUrl(rawUrl: string, proxy?: string): string {
    if (proxy) return resolveProxyUrl(proxy, rawUrl, { raw: true })
    if (import.meta.env.DEV && import.meta.env.MODE !== "test" && /^https?:\/\//i.test(rawUrl)) {
        return `${devProxyUrl(rawUrl)}&raw=1`
    }
    return rawUrl
}

function loadM3uUrl(
    url: string,
    onProgress?: (p: LoadProgress) => void,
    onEpgUrl?: (epgUrl: string) => void,
    proxy?: string,
): Promise<Channel[]> {
    if (onProgress) onProgress({ label: "Connecting" })
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null
    const init = controller ? { signal: controller.signal } : undefined
    return withTimeout(
        fetch(fetchPlaylistUrl(url, proxy), init),
        "The playlist is not responding",
    ).then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)

        const canStream = Boolean(
            res.body &&
            typeof res.body.getReader === "function" &&
            typeof TextDecoder !== "undefined",
        )
        if (canStream) {
            return withStreamTimeout(
                (onActivity) => readStream(res, onProgress, onActivity, onEpgUrl),
                () => controller?.abort(),
            )
        }

        return withStreamTimeout(
            () => res.text(),
            () => controller?.abort(),
        ).then((text) => {
            const epgUrl = findM3uEpgUrl(text)
            if (epgUrl && onEpgUrl) onEpgUrl(epgUrl)
            return parseM3u(text)
        })
    })
}

function loadM3uText(
    text: string,
    onProgress?: (p: LoadProgress) => void,
    onEpgUrl?: (epgUrl: string) => void,
): Promise<Channel[]> {
    if (onProgress) onProgress({ label: "Reading" })
    const epgUrl = findM3uEpgUrl(text)
    if (epgUrl && onEpgUrl) onEpgUrl(epgUrl)
    const channels = parseM3u(text)
    if (!channels.length) throw new Error("That text has no channels (missing #EXTM3U?)")
    return Promise.resolve(channels)
}

export function loadXtream(
    portal: XtreamPortal,
    onProgress?: (p: LoadProgress) => void,
    proxy?: string,
): Promise<Channel[]> {
    const base = `${portal.origin}/player_api.php?username=${enc(portal.user)}&password=${enc(
        portal.pass,
    )}`
    const categoriesUrl = resolveProxyUrl(proxy, `${base}&action=get_live_categories`, {
        raw: true,
    })
    const streamsUrl = resolveProxyUrl(proxy, `${base}&action=get_live_streams`, { raw: true })
    const groups: Record<string, string> = {}
    let streams: XtreamStream[] | null = null

    if (onProgress) onProgress({ label: "Fetching categories" })
    return withTimeout(
        fetchJson<XtreamCategory[]>(categoriesUrl).catch(() => [] as XtreamCategory[]),
        "The panel is not responding",
    )
        .then((categories: XtreamCategory[]) => {
            ;(categories || []).forEach((category) => {
                groups[String(category.category_id)] = category.category_name || ""
            })
            if (onProgress) onProgress({ label: "Downloading" })
            return withTimeout(fetchJson<XtreamStream[]>(streamsUrl), "The panel is not responding")
        })
        .then((list: XtreamStream[]) => {
            if (!list || !list.length) throw new Error("The playlist has no live channels")
            streams = list
            if (onProgress) onProgress({ label: "Preparing", count: streams.length })
            return streams.map((stream) => {
                return {
                    name: stream.name || "Canal",
                    group: groups[String(stream.category_id)] || "Otros",
                    logo: stream.stream_icon || "",
                    streamId: String(stream.stream_id),
                    url: `${portal.origin}/live/${enc(portal.user)}/${enc(portal.pass)}/${
                        stream.stream_id
                    }.ts`,
                }
            })
        })
}

export function loadNowPlaying(url: string, proxy?: string): Promise<Program[] | null> {
    const live = parseLiveUrl(url)
    if (!live) return Promise.resolve(null)
    const api = `${live.origin}/player_api.php?username=${enc(live.user)}&password=${enc(
        live.pass,
    )}&action=get_short_epg&stream_id=${enc(live.id)}&limit=3`
    return Promise.resolve()
        .then(() => {
            return fetchJson<EpgResponse>(resolveProxyUrl(proxy, api, { raw: true }))
        })
        .then((data) => {
            const list = data && data.epg_listings
            if (!list || !list.length) return []
            return list.map((item) => {
                return {
                    title: decodeBase64(item.title) || item.title || "",
                    description: decodeBase64(item.description) || "",
                    start: decodeEpgTime(item.start),
                    end: decodeEpgTime(item.end),
                }
            })
        })
        .catch(() => {
            return []
        })
}

function decodeEpgTime(value?: string): string {
    if (!value) return ""
    const trimmed = value.trim()
    // Xtream panels typically return plain timestamps ("YYYY-MM-DD HH:MM:SS"), not base64.
    if (/^\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}/.test(trimmed)) return trimmed
    return decodeBase64(trimmed) || trimmed
}

function decodeBase64(value?: string): string {
    if (!value) return ""
    try {
        return new TextDecoder().decode(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)))
    } catch {
        return ""
    }
}

function stalkerCall<T = unknown>(
    endpoint: string,
    mac: string | undefined,
    params: string,
    token?: string,
    proxy?: string,
): Promise<T> {
    const query = `type=stb&mac=${enc(mac ?? "")}&token=${enc(token || "")}&${params}`
    const headers: Record<string, string> = {
        "User-Agent": STALKER_UA,
        Cookie: `mac=${mac}; stb_lang=es; timezone=Europe/Madrid`,
        Referer: `${originOf(endpoint)}/c/`,
    }
    if (token) headers.Authorization = `Bearer ${token}`
    return withTimeout(
        fetchJson<T>(resolveProxyUrl(proxy, `${endpoint}?${query}`, { raw: true }), headers),
        "The Stalker portal is not responding",
    )
}

function stalkerEndpoints(portal: string): string[] {
    if (/\.php$/i.test(portal)) return [portal]
    return STALKER_PATHS.map((path) => {
        return portal + path
    })
}

function firstEndpoint<T>(
    endpoints: string[],
    run: (endpoint: string) => Promise<T>,
): Promise<{ endpoint: string; value: T }> {
    let index = 0
    function step(): Promise<{ endpoint: string; value: T }> {
        if (index >= endpoints.length)
            return Promise.reject(new Error("The Stalker portal is not responding"))
        const endpoint = endpoints[index++]
        return run(endpoint).then(
            (value) => {
                return { endpoint, value }
            },
            () => step(),
        )
    }
    return step()
}

export function loadStalker(
    list: Source,
    onProgress?: (p: LoadProgress) => void,
): Promise<Channel[]> {
    const portal = (list.origin || "").replace(/\/+$/, "")
    const mac = list.mac
    if (!portal || !mac) return Promise.reject(new Error("Portal or MAC missing"))
    const proxy = effectiveProxyUrl(list)

    if (onProgress) onProgress({ label: "Fetching categories" })
    return firstEndpoint(stalkerEndpoints(portal), (endpoint) => {
        return stalkerCall<{ js?: { token?: string } }>(
            endpoint,
            mac,
            "action=handshake&prehash=0",
            undefined,
            proxy,
        )
    }).then((hello) => {
        const token = hello.value?.js?.token || ""
        if (!token) throw new Error("The portal gave no token (MAC not authorised?)")
        // What a real set-top box does, and strict portals refuse the content calls
        // until the session is opened here. Both the token and the endpoint that
        // answered are kept on the list: create_link needs them later.
        list.token = token
        list.endpoint = hello.endpoint
        if (onProgress) onProgress({ label: "Downloading" })
        return stalkerCall(hello.endpoint, mac, "action=get_profile", token, proxy)
            .catch(() => {})
            .then(() => {
                return stalkerCall<{ js?: { data?: StalkerRow[] } | StalkerRow[] }>(
                    hello.endpoint,
                    mac,
                    "action=get_all_channels",
                    token,
                    proxy,
                )
            })
            .then((data) => {
                const genres: Record<string, string | undefined> = {}
                return stalkerCall<{ js?: StalkerGenre[] }>(
                    hello.endpoint,
                    mac,
                    "action=get_genres",
                    token,
                    proxy,
                )
                    .then((genresData) => {
                        ;(genresData && genresData.js ? genresData.js : []).forEach((genre) => {
                            genres[String(genre.id)] = genre.title
                        })
                    })
                    .catch(() => {})
                    .then(() => {
                        const js = data && data.js
                        const rows: StalkerRow[] = Array.isArray(js) ? js : (js?.data ?? [])
                        if (!rows.length) throw new Error("The portal returned no channels")
                        return rows.map((row) => {
                            return {
                                name: row.name || "Canal",
                                group: genres[String(row.tv_genre_id)] || "Otros",
                                logo: row.logo || row.tv_icon || "",
                                cmd: row.cmd || row.cmds || "",
                                streamId: String(row.id || ""),
                                url: "",
                            }
                        })
                    })
            })
    })
}

export function resolveStalkerUrl(list: Source, channel: Channel): Promise<string> {
    const endpoint = list.endpoint || `${(list.origin || "").replace(/\/+$/, "")}/portal.php`
    return stalkerCall<{ js?: { cmd?: string } }>(
        endpoint,
        list.mac,
        `action=create_link&cmd=${enc(channel.cmd ?? "")}`,
        list.token,
        effectiveProxyUrl(list),
    ).then((data) => {
        const cmd = data && data.js && data.js.cmd
        if (!cmd) throw new Error("The portal returned no stream address")
        return cmd.replace(/^ffmpeg\s+/i, "").replace(/^auto\s+/i, "")
    })
}

export function load(list: Source, onProgress?: (p: LoadProgress) => void): Promise<Channel[]> {
    if (!list) return Promise.reject(new Error("Unknown source"))
    const proxy = effectiveProxyUrl(list)

    if (list.kind === "stalker") {
        return loadStalker(list, onProgress).then((channels) => {
            return channels
        })
    }

    if (list.kind === "xtream" || list.user) {
        const portal = list.origin
            ? { origin: list.origin, user: list.user!, pass: list.pass! }
            : parsePortal(list.url ?? "", list.user, list.pass)
        if (!portal) return Promise.reject(new Error("Server, username or password missing"))
        return loadXtream(portal, onProgress, proxy)
    }

    const captureEpgUrl = (epgUrl: string) => {
        if (!list.epgUrl) list.epgUrl = epgUrl
    }
    if (list.source === "text") return loadM3uText(list.text ?? "", onProgress, captureEpgUrl)
    if (list.source === "url" || list.url)
        return loadM3uUrl(list.url ?? "", onProgress, captureEpgUrl, proxy)
    return Promise.reject(new Error("I do not know how to load that source"))
}

export function match(channels: Channel[], query: string): Channel[] {
    const needle = (query || "").trim().toLowerCase()
    if (!needle) return channels
    const found: Channel[] = []
    for (let i = 0; i < channels.length; i++) {
        const channel = channels[i]
        if (channel.searchKey === undefined) channel.searchKey = channel.name.toLowerCase()
        if (channel.searchKey.indexOf(needle) !== -1) found.push(channel)
    }
    return found
}

const api = {
    load,
    match,
    parseM3u,
    parseM3uEpgUrl,
    parseXtreamUrl,
    parsePortal,
    parseLiveUrl,
    parseAuto,
    loadNowPlaying,
    resolveStalkerUrl,
    hostOf,
    originOf,
}

export { api }
export default api
