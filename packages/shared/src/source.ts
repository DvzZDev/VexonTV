export type SourceKind = "m3u" | "xtream" | "stalker"

export interface Source {
    id: string
    name?: string
    kind: SourceKind
    source: string
    url?: string
    text?: string
    origin?: string
    user?: string
    pass?: string
    mac?: string
    token?: string
    endpoint?: string
    epgUrl?: string
}

export type SourceDraft = Omit<Source, "id">

export interface Channel {
    name: string
    group: string
    logo: string
    url: string
    streamId?: string
    cmd?: string
    tvgId?: string
    searchKey?: string
}

export interface Program {
    title: string
    description: string
    start: string
    end: string
    icon?: string
}

export interface LoadProgress {
    label: string
    count?: number
}

export interface XtreamPortal {
    origin: string
    user: string
    pass: string
}

export interface LiveUrlInfo {
    origin: string
    user: string
    pass: string
    id: string
}

const MAC_PATTERN = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i
const XTREAM_PORTAL_PATH_PATTERN = /^\/(?:get|player_api|panel_api)\.php$/i
const RELATIVE_ENDPOINT_PATTERN = /^\/(?!\/)[^\s\\]*$/

function hasControlChar(value: string): boolean {
    for (let index = 0; index < value.length; index += 1) {
        const code = value.charCodeAt(index)
        if (code <= 0x1f || code === 0x7f) return true
    }
    return false
}

export function safeDecodeURIComponent(value: string): string {
    try {
        return decodeURIComponent(value)
    } catch {
        return value
    }
}

export function parseHttpUrl(raw?: string): URL | null {
    if (typeof raw !== "string") return null
    const trimmed = raw.trim()
    if (!trimmed) return null
    if (trimmed.includes("\\")) return null
    if (hasControlChar(trimmed)) return null
    let parsed: URL
    try {
        parsed = new URL(trimmed)
    } catch {
        return null
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
    if (parsed.username !== "" || parsed.password !== "") return null
    if (!parsed.hostname) return null
    return parsed
}

export function originOf(url?: string): string | null {
    return parseHttpUrl(url)?.origin ?? null
}

export function hostOf(url?: string): string {
    return parseHttpUrl(url)?.host ?? "Lista"
}

export function isValidMac(mac: string): boolean {
    return typeof mac === "string" && MAC_PATTERN.test(mac.trim())
}

function readQueryCredentials(search: string): { user: string; pass: string } | null {
    const raw = search.startsWith("?") ? search.slice(1) : search
    let user: string | null = null
    let pass: string | null = null
    for (const part of raw.split("&")) {
        if (!part) continue
        const separator = part.indexOf("=")
        if (separator < 0) continue
        const key = safeDecodeURIComponent(part.slice(0, separator)).toLowerCase()
        const value = part.slice(separator + 1)
        if (key === "username" && user === null) {
            user = safeDecodeURIComponent(value)
        } else if (key === "password" && pass === null) {
            pass = safeDecodeURIComponent(value)
        }
    }
    if (!user || !pass) return null
    return { user, pass }
}

export function parseXtreamUrl(url?: string): XtreamPortal | null {
    const parsed = parseHttpUrl(url)
    if (!parsed) return null
    if (!XTREAM_PORTAL_PATH_PATTERN.test(parsed.pathname)) return null
    const credentials = readQueryCredentials(parsed.search)
    if (!credentials) return null
    return {
        origin: parsed.origin,
        user: credentials.user,
        pass: credentials.pass,
    }
}

export function parsePortal(url: string, user?: string, pass?: string): XtreamPortal | null {
    if (typeof user === "string" && user.trim() && typeof pass === "string" && pass) {
        const origin = originOf(url)
        if (!origin) return null
        return { origin, user, pass }
    }
    return parseXtreamUrl(url)
}

export function parseLiveUrl(url?: string): LiveUrlInfo | null {
    const parsed = parseHttpUrl(url)
    if (!parsed) return null
    const match = parsed.pathname.match(/^\/live\/([^/]+)\/([^/]+)\/([^/.]+)\.(?:ts|m3u8)$/i)
    if (!match) return null
    return {
        origin: parsed.origin,
        user: safeDecodeURIComponent(match[1]),
        pass: safeDecodeURIComponent(match[2]),
        id: match[3],
    }
}

export function parseAuto(text: string, name?: string): { list: SourceDraft } | { error: string } {
    const value = (text || "").trim()
    if (!value) return { error: "Paste the address, the credentials or the playlist text" }

    if (/^#EXTM3U/i.test(value) || /#EXTINF/i.test(value)) {
        return {
            list: { kind: "m3u", source: "text", text: value, name: name || "Pasted list" },
        }
    }

    const macMatch = value.match(/\b(?:[0-9A-F]{2}:){5}[0-9A-F]{2}\b/i)
    const urlMatch = value.match(/https?:\/\/[^\s"'<>]+/i)
    const userMatch = value.match(/(?:user(?:name)?|usuario)\s*[:=]\s*([^\s,;]+)/i)
    const passMatch = value.match(/(?:pass(?:word)?|contrase(?:n|ñ)a|clave)\s*[:=]\s*([^\s,;]+)/i)

    if (macMatch && urlMatch) {
        return {
            list: {
                kind: "stalker",
                source: "mac",
                mac: macMatch[0].toUpperCase(),
                origin: originOf(urlMatch[0]) || urlMatch[0].replace(/\/+$/, ""),
                name: name || hostOf(urlMatch[0]),
            },
        }
    }

    if (urlMatch) {
        const url = urlMatch[0]
        const inline = parseXtreamUrl(url)
        if (inline) {
            return {
                list: {
                    kind: "xtream",
                    source: "url",
                    url,
                    name: name || hostOf(url),
                    user: inline.user,
                    pass: inline.pass,
                    origin: inline.origin,
                },
            }
        }
        if (userMatch && passMatch) {
            const origin = originOf(url) || url
            return {
                list: {
                    kind: "xtream",
                    source: "creds",
                    origin,
                    user: userMatch[1],
                    pass: passMatch[1],
                    name: name || hostOf(origin),
                },
            }
        }
        return { list: { kind: "m3u", source: "url", url, name: name || hostOf(url) } }
    }

    return { error: "No playlist, portal or MAC found in that text" }
}

function asRecord(input: unknown): Record<string, unknown> {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
        throw new Error("Source must be an object")
    }
    return input as Record<string, unknown>
}

function readString(record: Record<string, unknown>, key: string): string {
    const value = record[key]
    if (value === undefined || value === null) return ""
    if (typeof value !== "string") throw new Error(`Source field "${key}" must be a string`)
    return value.trim()
}

function readRawString(record: Record<string, unknown>, key: string): string {
    const value = record[key]
    if (value === undefined || value === null) return ""
    if (typeof value !== "string") throw new Error(`Source field "${key}" must be a string`)
    return value
}

function validateEndpoint(endpoint: string, kind: string): string | undefined {
    if (!endpoint) return undefined
    const isRelative = RELATIVE_ENDPOINT_PATTERN.test(endpoint) && !hasControlChar(endpoint)
    if (!parseHttpUrl(endpoint) && !isRelative) {
        throw new Error(`${kind} endpoint must start with http:// or https://`)
    }
    return endpoint
}

export function normalizeSourceDraft(input: unknown): SourceDraft {
    const record = asRecord(input)
    const kind = readString(record, "kind")
    const name = readString(record, "name")
    const source = readString(record, "source")
    const url = readString(record, "url")
    const text = readString(record, "text")
    const origin = readString(record, "origin")
    const user = readString(record, "user")
    const pass = readRawString(record, "pass")
    const mac = readString(record, "mac")
    const token = readString(record, "token")
    const endpoint = readString(record, "endpoint")

    if (kind === "m3u") {
        if (!url && !text) throw new Error("M3U source needs a playlist URL or text")
        if (url && !originOf(url))
            throw new Error("M3U playlist URL must start with http:// or https://")
        const draft: SourceDraft = {
            kind,
            source: source || (url ? "url" : "text"),
            name: name || (url ? hostOf(url) : "Pasted list"),
        }
        if (url) draft.url = url
        if (text) draft.text = text
        return draft
    }

    if (kind === "xtream") {
        if (!origin) throw new Error("Xtream source needs a portal origin")
        const normalizedOrigin = originOf(origin)
        if (!normalizedOrigin)
            throw new Error("Xtream portal origin must start with http:// or https://")
        if (!user) throw new Error("Xtream source needs a username")
        if (!pass) throw new Error("Xtream source needs a password")
        const draft: SourceDraft = {
            kind,
            source: source || (url ? "url" : "creds"),
            origin: normalizedOrigin,
            user,
            pass,
            name: name || hostOf(normalizedOrigin),
        }
        if (url) {
            if (!originOf(url)) throw new Error("Xtream URL must start with http:// or https://")
            draft.url = url
        }
        if (token) draft.token = token
        const validEndpoint = validateEndpoint(endpoint, "Xtream")
        if (validEndpoint) draft.endpoint = validEndpoint
        return draft
    }

    if (kind === "stalker") {
        if (!origin) throw new Error("Stalker source needs a portal origin")
        const normalizedOrigin = originOf(origin)
        if (!normalizedOrigin)
            throw new Error("Stalker portal origin must start with http:// or https://")
        const normalizedMac = mac.toUpperCase()
        if (!isValidMac(normalizedMac)) {
            throw new Error("Stalker source needs a valid MAC address")
        }
        const draft: SourceDraft = {
            kind,
            source: source || "mac",
            origin: normalizedOrigin,
            mac: normalizedMac,
            name: name || hostOf(normalizedOrigin),
        }
        if (token) draft.token = token
        const validEndpoint = validateEndpoint(endpoint, "Stalker")
        if (validEndpoint) draft.endpoint = validEndpoint
        return draft
    }

    throw new Error("Source kind must be m3u, xtream or stalker")
}
