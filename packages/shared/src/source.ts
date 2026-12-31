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
}

export type SourceDraft = Omit<Source, "id">

export interface Channel {
    name: string
    group: string
    logo: string
    url: string
    streamId?: string
    cmd?: string
    searchKey?: string
}

export interface Program {
    title: string
    description: string
    start: string
    end: string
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

export function originOf(url?: string): string | null {
    const match = (url || "").match(/^https?:\/\/[^/?#]+/i)
    return match ? match[0] : null
}

export function hostOf(url?: string): string {
    const match = (url || "").match(/^https?:\/\/([^/?#]+)/i)
    return match ? match[1] : "Lista"
}

export function isValidMac(mac: string): boolean {
    return typeof mac === "string" && MAC_PATTERN.test(mac.trim())
}

export function parseXtreamUrl(url?: string): XtreamPortal | null {
    if (!url || !/^https?:\/\/[^/?#]+\/(?:get|player_api|panel_api)\.php/i.test(url)) return null
    const origin = originOf(url)
    const user = url.match(/[?&]username=([^&]*)/i)
    const pass = url.match(/[?&]password=([^&]*)/i)
    if (!origin || !user || !pass || !user[1] || !pass[1]) return null
    return {
        origin,
        user: decodeURIComponent(user[1]),
        pass: decodeURIComponent(pass[1]),
    }
}

export function parsePortal(url: string, user?: string, pass?: string): XtreamPortal | null {
    const parsed = parseXtreamUrl(url)
    if (parsed) return parsed
    const origin = originOf(url)
    if (!origin || !user || !pass) return null
    return { origin, user, pass }
}

export function parseLiveUrl(url?: string): LiveUrlInfo | null {
    const match = (url || "").match(
        /^(https?:\/\/[^/?#]+)\/live\/([^/]+)\/([^/]+)\/([^/.]+)\.(?:ts|m3u8)/i,
    )
    if (!match) return null
    return {
        origin: match[1],
        user: decodeURIComponent(match[2]),
        pass: decodeURIComponent(match[3]),
        id: match[4],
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

export function normalizeSourceDraft(input: unknown): SourceDraft {
    const record = asRecord(input)
    const kind = readString(record, "kind")
    const name = readString(record, "name")
    const source = readString(record, "source")
    const url = readString(record, "url")
    const text = readString(record, "text")
    const origin = readString(record, "origin")
    const user = readString(record, "user")
    const pass = readString(record, "pass")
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
        if (!originOf(origin))
            throw new Error("Xtream portal origin must start with http:// or https://")
        if (!user) throw new Error("Xtream source needs a username")
        if (!pass) throw new Error("Xtream source needs a password")
        const draft: SourceDraft = {
            kind,
            source: source || (url ? "url" : "creds"),
            origin,
            user,
            pass,
            name: name || hostOf(origin),
        }
        if (url) {
            if (!originOf(url)) throw new Error("Xtream URL must start with http:// or https://")
            draft.url = url
        }
        if (token) draft.token = token
        if (endpoint) draft.endpoint = endpoint
        return draft
    }

    if (kind === "stalker") {
        if (!origin) throw new Error("Stalker source needs a portal origin")
        if (!originOf(origin))
            throw new Error("Stalker portal origin must start with http:// or https://")
        const normalizedMac = mac.toUpperCase()
        if (!isValidMac(normalizedMac)) {
            throw new Error("Stalker source needs a valid MAC address")
        }
        const draft: SourceDraft = {
            kind,
            source: source || "mac",
            origin,
            mac: normalizedMac,
            name: name || hostOf(origin),
        }
        if (token) draft.token = token
        if (endpoint) draft.endpoint = endpoint
        return draft
    }

    throw new Error("Source kind must be m3u, xtream or stalker")
}
