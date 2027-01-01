import { signal } from "@preact/signals"
import { resolveProxyUrl } from "@vexontv/shared"
import type { Channel, Program } from "../types/domain"
import { devProxyUrl } from "./devPlayer"

export interface XmltvChannel {
    id: string
    displayNames: string[]
    icon?: string
}

export interface IndexedProgram {
    startMs: number
    endMs: number
    program: Program
}

export interface XmltvGuide {
    url: string
    fetchedAt: number
    channels: XmltvChannel[]
    channelIdByName: Map<string, string>
    programsByChannel: Map<string, IndexedProgram[]>
}

export interface ParseXmltvOptions {
    windowStartMs?: number
    windowEndMs?: number
}

const EPG_CACHE_TTL_MS = 30 * 60 * 1000
const DEFAULT_LOOKBACK_MS = 2 * 60 * 60 * 1000
const DEFAULT_LOOKAHEAD_MS = 24 * 60 * 60 * 1000

const XML_ENTITY_MAP: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
}

const cache = new Map<string, XmltvGuide>()
const inFlight = new Map<string, Promise<XmltvGuide | null>>()

/** Bumped whenever an XMLTV guide finishes loading so UI screens re-evaluate reactively. */
export const epgVersion = signal(0)

export function decodeXmlEntities(text: string): string {
    if (!text || text.indexOf("&") === -1) return text
    return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
        if (entity.charAt(0) === "#") {
            const isHex = entity.charAt(1).toLowerCase() === "x"
            const code = parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10)
            if (Number.isFinite(code) && code > 0) {
                try {
                    return String.fromCodePoint(code)
                } catch {
                    return match
                }
            }
            return match
        }
        return XML_ENTITY_MAP[entity.toLowerCase()] ?? match
    })
}

export function normalizeChannelName(name: string): string {
    return name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/@[a-z0-9_-]+$/i, "")
        .replace(/\.(tv|es|us|uk|fr|de|it|pt|hd|sd)$/i, "")
        .replace(/\b(hd|fhd|uhd|4k|sd|hevc|tv)\b/g, " ")
        .replace(/[^a-z0-9]+/g, "")
}

export function parseXmltvDate(raw?: string): number | null {
    if (!raw) return null
    const match = raw
        .trim()
        .match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\s*([+-]\d{4}|Z))?/)
    if (!match) return null

    const year = Number(match[1])
    const month = Number(match[2]) - 1
    const day = Number(match[3])
    const hour = Number(match[4])
    const minute = Number(match[5])
    const second = match[6] ? Number(match[6]) : 0
    const tz = match[7]

    if (!tz) {
        const ms = new Date(year, month, day, hour, minute, second).getTime()
        return Number.isFinite(ms) ? ms : null
    }

    let utcMs = Date.UTC(year, month, day, hour, minute, second)
    if (tz !== "Z") {
        const sign = tz.charAt(0) === "-" ? -1 : 1
        const tzHours = Number(tz.slice(1, 3))
        const tzMins = Number(tz.slice(3, 5))
        utcMs -= sign * (tzHours * 60 + tzMins) * 60 * 1000
    }
    return Number.isFinite(utcMs) ? utcMs : null
}

function formatLocalTimestamp(ms: number): string {
    const d = new Date(ms)
    const pad = (n: number) => String(n).padStart(2, "0")
    return (
        `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
        `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    )
}

function extractAttr(attrs: string, name: string): string {
    const re = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i")
    const match = re.exec(attrs)
    if (!match) return ""
    return decodeXmlEntities(match[1] ?? match[2] ?? "").trim()
}

function extractTagText(block: string, tag: string): string {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i")
    const match = re.exec(block)
    if (!match) return ""
    return decodeXmlEntities(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).trim()
}

function extractIconSrc(block: string): string {
    const match = /<icon\s+([^>]*?)\/?>/i.exec(block)
    if (!match) return ""
    return extractAttr(match[1], "src")
}

export function parseXmltv(xml: string, url = "", options?: ParseXmltvOptions): XmltvGuide {
    const now = Date.now()
    const windowStartMs = options?.windowStartMs ?? now - DEFAULT_LOOKBACK_MS
    const windowEndMs = options?.windowEndMs ?? now + DEFAULT_LOOKAHEAD_MS

    const channels: XmltvChannel[] = []
    const channelIdByName = new Map<string, string>()
    const programsByChannel = new Map<string, IndexedProgram[]>()

    const channelRe = /<channel\b([^>]*)>([\s\S]*?)<\/channel>/gi
    let match: RegExpExecArray | null
    while ((match = channelRe.exec(xml)) !== null) {
        const id = extractAttr(match[1], "id")
        if (!id) continue
        const body = match[2]
        const displayNames: string[] = []
        const nameRe = /<display-name(?:\s[^>]*)?>([\s\S]*?)<\/display-name>/gi
        let nameMatch: RegExpExecArray | null
        while ((nameMatch = nameRe.exec(body)) !== null) {
            const rawName = decodeXmlEntities(
                nameMatch[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1"),
            ).trim()
            if (rawName) displayNames.push(rawName)
        }
        const icon = extractIconSrc(body)
        const entry: XmltvChannel = { id, displayNames, ...(icon ? { icon } : {}) }
        channels.push(entry)

        const normId = normalizeChannelName(id)
        if (normId && !channelIdByName.has(normId)) channelIdByName.set(normId, id)
        for (const dn of displayNames) {
            const key = normalizeChannelName(dn)
            if (key && !channelIdByName.has(key)) channelIdByName.set(key, id)
        }
    }

    const programmeRe = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/gi
    while ((match = programmeRe.exec(xml)) !== null) {
        const attrs = match[1]
        const channelId = extractAttr(attrs, "channel")
        if (!channelId) continue

        const startMs = parseXmltvDate(extractAttr(attrs, "start"))
        const endMs = parseXmltvDate(extractAttr(attrs, "stop"))
        if (startMs === null || endMs === null || endMs <= startMs) continue
        if (endMs < windowStartMs || startMs > windowEndMs) continue

        const body = match[2]
        const title = extractTagText(body, "title")
        if (!title) continue
        const description = extractTagText(body, "desc")
        const icon = extractIconSrc(body)

        const program: Program = {
            title,
            description,
            start: formatLocalTimestamp(startMs),
            end: formatLocalTimestamp(endMs),
            ...(icon ? { icon } : {}),
        }

        let bucket = programsByChannel.get(channelId)
        if (!bucket) {
            bucket = []
            programsByChannel.set(channelId, bucket)
        }
        bucket.push({ startMs, endMs, program })
    }

    for (const bucket of programsByChannel.values()) {
        bucket.sort((a, b) => a.startMs - b.startMs)
    }

    return {
        url,
        fetchedAt: now,
        channels,
        channelIdByName,
        programsByChannel,
    }
}

async function readResponseXml(res: Response): Promise<string> {
    if (typeof res.arrayBuffer === "function") {
        const buf = await res.arrayBuffer()
        const bytes = new Uint8Array(buf)
        const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
        if (isGzip && typeof DecompressionStream !== "undefined") {
            const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))
            return new Response(stream).text()
        }
        return new TextDecoder("utf-8").decode(bytes)
    }
    return res.text()
}

function epgCacheKey(epgUrl: string, proxy?: string): string {
    return proxy ? `${epgUrl}\n${proxy}` : epgUrl
}

function fetchTargetUrl(rawUrl: string, proxy?: string): string {
    if (proxy) return resolveProxyUrl(proxy, rawUrl, { raw: true })
    if (import.meta.env.DEV && import.meta.env.MODE !== "test") {
        return devProxyUrl(rawUrl)
    }
    return rawUrl
}

export function getCachedEpg(epgUrl?: string | null, proxy?: string): XmltvGuide | null {
    if (!epgUrl) return null
    return cache.get(epgCacheKey(epgUrl, proxy)) ?? null
}

export function ensureEpgLoaded(
    epgUrl?: string | null,
    proxy?: string,
): Promise<XmltvGuide | null> {
    if (!epgUrl) return Promise.resolve(null)
    const key = epgCacheKey(epgUrl, proxy)
    const cached = cache.get(key)
    if (cached && Date.now() - cached.fetchedAt < EPG_CACHE_TTL_MS) {
        return Promise.resolve(cached)
    }
    const existing = inFlight.get(key)
    if (existing) return existing

    const task = fetch(fetchTargetUrl(epgUrl, proxy))
        .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            return readResponseXml(res)
        })
        .then((xml) => {
            const guide = parseXmltv(xml, epgUrl)
            cache.set(key, guide)
            epgVersion.value += 1
            return guide
        })
        .catch((error: unknown) => {
            console.warn("XMLTV load failed:", epgUrl, error)
            return cached ?? null
        })
        .finally(() => {
            inFlight.delete(key)
        })

    inFlight.set(key, task)
    return task
}

function resolveChannelId(guide: XmltvGuide, channel: Channel): string | null {
    if (channel.tvgId) {
        if (guide.programsByChannel.has(channel.tvgId)) return channel.tvgId
        const lower = channel.tvgId.toLowerCase()
        for (const key of guide.programsByChannel.keys()) {
            if (key.toLowerCase() === lower) return key
        }
        const stripped = channel.tvgId.replace(/@[a-z0-9_-]+$/i, "").toLowerCase()
        for (const key of guide.programsByChannel.keys()) {
            if (key.replace(/@[a-z0-9_-]+$/i, "").toLowerCase() === stripped) return key
        }
        const normTvg = normalizeChannelName(channel.tvgId)
        if (normTvg) {
            const matched = guide.channelIdByName.get(normTvg)
            if (matched && guide.programsByChannel.has(matched)) return matched
        }
    }
    const normName = normalizeChannelName(channel.name)
    if (normName) {
        const matched = guide.channelIdByName.get(normName)
        if (matched && guide.programsByChannel.has(matched)) return matched
    }
    return null
}

/** Returns the current live program followed by up to 2 upcoming programs for Home/Live TV/OSD. */
export function getNowAndNext(
    channel: Channel,
    epgUrl?: string | null,
    nowMs = Date.now(),
    proxy?: string,
): Program[] {
    const guide = getCachedEpg(epgUrl, proxy)
    if (!guide) return []
    const channelId = resolveChannelId(guide, channel)
    if (!channelId) return []
    const list = guide.programsByChannel.get(channelId)
    if (!list || list.length === 0) return []

    const activeIdx = list.findIndex((item) => item.startMs <= nowMs && nowMs < item.endMs)
    if (activeIdx >= 0) {
        return list.slice(activeIdx, activeIdx + 3).map((item) => item.program)
    }
    const upcomingIdx = list.findIndex((item) => item.startMs > nowMs)
    if (upcomingIdx >= 0) {
        return list.slice(upcomingIdx, upcomingIdx + 2).map((item) => item.program)
    }
    return []
}

/** Returns all programs intersecting [fromMs, toMs] for a channel (ready for the TV Guide screen). */
export function getGuidePrograms(
    channel: Channel,
    epgUrl?: string | null,
    fromMs = Date.now() - 60 * 60 * 1000,
    toMs = Date.now() + 12 * 60 * 60 * 1000,
    proxy?: string,
): Program[] {
    const guide = getCachedEpg(epgUrl, proxy)
    if (!guide) return []
    const channelId = resolveChannelId(guide, channel)
    if (!channelId) return []
    const list = guide.programsByChannel.get(channelId)
    if (!list || list.length === 0) return []
    return list
        .filter((item) => item.endMs > fromMs && item.startMs < toMs)
        .map((item) => item.program)
}

export function getGuideChannels(epgUrl?: string | null, proxy?: string): XmltvChannel[] {
    return getCachedEpg(epgUrl, proxy)?.channels ?? []
}

export function resetEpgCache(): void {
    cache.clear()
    inFlight.clear()
    epgVersion.value = 0
}
