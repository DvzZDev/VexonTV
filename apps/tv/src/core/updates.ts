import { signal } from "@preact/signals"
import { readStorage, writeStorage } from "./tizen"

export const APP_VERSION = __APP_VERSION__
export const RELEASES_PAGE_URL = "https://github.com/DvzZDev/VexonTV/releases"
export const UPDATE_CACHE_KEY = "vexon.updateCheck"
export const UPDATE_CACHE_TTL_MS = 6 * 60 * 60 * 1000

const RELEASES_API_URL = "https://api.github.com/repos/DvzZDev/VexonTV/releases?per_page=10"
const LATEST_API_URL = "https://api.github.com/repos/DvzZDev/VexonTV/releases/latest"
const REQUEST_TIMEOUT_MS = 10_000
const NOTES_MAX_LENGTH = 500

export type UpdateInfo = {
    version: string
    tagName: string
    name: string
    url: string
    notes: string
    publishedAt: string | null
    prerelease: boolean
    assetName: string | null
}

type UpdateCache = {
    checkedAt: number
    currentVersion: string
    latest: UpdateInfo | null
}

type ParsedVersion = {
    core: [number, number, number]
    prerelease: string[]
}

type RawRelease = {
    tag_name?: unknown
    name?: unknown
    html_url?: unknown
    body?: unknown
    published_at?: unknown
    prerelease?: unknown
    draft?: unknown
    assets?: unknown
}

export const availableUpdate = signal<UpdateInfo | null>(null)
export const updateModalOpen = signal<boolean>(false)
export const updateChecking = signal<boolean>(false)

let inFlight: Promise<UpdateInfo | null> | null = null

export function openUpdateModal(): void {
    updateModalOpen.value = true
}

export function closeUpdateModal(): void {
    updateModalOpen.value = false
}

export function resetUpdateState(): void {
    availableUpdate.value = null
    updateModalOpen.value = false
    updateChecking.value = false
    inFlight = null
}

function parseVersion(input: string): ParsedVersion | null {
    if (typeof input !== "string") return null
    const trimmed = input.trim()
    if (!trimmed) return null
    const withoutV = trimmed.replace(/^[vV]/, "")
    const [withoutBuild] = withoutV.split("+")
    const parts = withoutBuild.split("-")
    const corePart = parts[0]
    const prereleasePart = parts.slice(1).join("-")
    const coreSegments = corePart.split(".")
    if (coreSegments.length !== 3) return null
    if (coreSegments.some((segment) => !/^\d+$/.test(segment))) return null
    const core = coreSegments.map((segment) => Number(segment)) as [number, number, number]
    if (core.some((value) => !Number.isSafeInteger(value))) return null

    let prerelease: string[] = []
    if (withoutBuild.includes("-")) {
        if (!prereleasePart) return null
        prerelease = prereleasePart.split(".")
        if (prerelease.some((id) => !id || !/^[0-9A-Za-z-]+$/.test(id))) return null
    }

    return { core, prerelease }
}

function compareParsed(a: ParsedVersion, b: ParsedVersion): number {
    for (let i = 0; i < 3; i += 1) {
        if (a.core[i] !== b.core[i]) return a.core[i] > b.core[i] ? 1 : -1
    }

    const aPre = a.prerelease
    const bPre = b.prerelease
    if (aPre.length === 0 && bPre.length === 0) return 0
    if (aPre.length === 0) return 1
    if (bPre.length === 0) return -1

    const length = Math.min(aPre.length, bPre.length)
    for (let i = 0; i < length; i += 1) {
        const aId = aPre[i]
        const bId = bPre[i]
        const aNumeric = /^\d+$/.test(aId)
        const bNumeric = /^\d+$/.test(bId)

        if (aNumeric && bNumeric) {
            const aNum = Number(aId)
            const bNum = Number(bId)
            if (aNum !== bNum) return aNum > bNum ? 1 : -1
        } else if (aNumeric !== bNumeric) {
            return aNumeric ? -1 : 1
        } else if (aId !== bId) {
            return aId > bId ? 1 : -1
        }
    }

    if (aPre.length === bPre.length) return 0
    return aPre.length > bPre.length ? 1 : -1
}

export function compareVersions(a: string, b: string): number | null {
    const parsedA = parseVersion(a)
    const parsedB = parseVersion(b)
    if (!parsedA || !parsedB) return null
    return compareParsed(parsedA, parsedB)
}

function stripVersionPrefix(version: string): string {
    return version.trim().replace(/^[vV]/, "")
}

function resolveReleaseUrl(value: unknown): string {
    if (typeof value === "string") {
        const candidate = value.trim()
        if (candidate.startsWith("https://")) {
            try {
                const parsed = new URL(candidate)
                if (parsed.protocol === "https:") return candidate
            } catch {
                // ignore
            }
        }
    }
    return RELEASES_PAGE_URL
}

function cleanNotes(body: unknown): string {
    if (typeof body !== "string") return ""
    const cleaned = body
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/^#{1,6}\s+/gm, "")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .trim()
    if (cleaned.length <= NOTES_MAX_LENGTH) return cleaned
    return `${cleaned.slice(0, NOTES_MAX_LENGTH - 3).trimEnd()}...`
}

function pickAssetName(assets: unknown): string | null {
    if (!Array.isArray(assets)) return null
    const names = assets
        .map((asset) => {
            if (!asset || typeof asset !== "object") return null
            const name = (asset as { name?: unknown }).name
            return typeof name === "string" && name.trim() ? name.trim() : null
        })
        .filter((name): name is string => name !== null)
    if (names.length === 0) return null
    const wgt = names.find((name) => name.toLowerCase().endsWith(".wgt"))
    return wgt ?? names[0] ?? null
}

function readCache(currentVersion: string): UpdateInfo | null | undefined {
    const raw = readStorage<UpdateCache | null>(UPDATE_CACHE_KEY, null)
    if (!raw || typeof raw !== "object") return undefined
    if (typeof raw.checkedAt !== "number" || raw.currentVersion !== currentVersion) {
        return undefined
    }
    const age = Date.now() - raw.checkedAt
    if (!(age >= 0) || age >= UPDATE_CACHE_TTL_MS) return undefined
    const latest = raw.latest ?? null
    if (latest && compareVersions(latest.version, currentVersion) === 1) return latest
    return null
}

function writeCache(currentVersion: string, latest: UpdateInfo | null): void {
    const payload: UpdateCache = {
        checkedAt: Date.now(),
        currentVersion,
        latest,
    }
    writeStorage(UPDATE_CACHE_KEY, payload)
}

function isRawRelease(value: unknown): value is RawRelease {
    return typeof value === "object" && value !== null && !Array.isArray(value)
}

function buildUpdateInfo(raw: RawRelease, version: string, prerelease: boolean): UpdateInfo {
    const tagName = typeof raw.tag_name === "string" ? raw.tag_name.trim() || version : version
    const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : tagName
    return {
        version,
        tagName,
        name,
        url: resolveReleaseUrl(raw.html_url),
        notes: cleanNotes(raw.body),
        publishedAt: typeof raw.published_at === "string" ? raw.published_at : null,
        prerelease,
        assetName: pickAssetName(raw.assets),
    }
}

async function performCheck(currentVersion: string, force: boolean): Promise<UpdateInfo | null> {
    if (!force) {
        const cached = readCache(currentVersion)
        if (cached !== undefined) {
            availableUpdate.value = cached
            return cached
        }
    }

    const isPrereleaseCurrent = currentVersion.includes("-")
    const endpoint = isPrereleaseCurrent ? RELEASES_API_URL : LATEST_API_URL
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

    try {
        const response = await fetch(endpoint, {
            headers: { Accept: "application/vnd.github+json" },
            signal: controller.signal,
        })
        if (!response.ok) return availableUpdate.value
        const data: unknown = await response.json()

        const rawReleases: unknown[] = isPrereleaseCurrent
            ? Array.isArray(data)
                ? data
                : []
            : isRawRelease(data)
              ? [data]
              : []
        if (isPrereleaseCurrent && !Array.isArray(data)) return availableUpdate.value
        if (!isPrereleaseCurrent && !isRawRelease(data)) return availableUpdate.value

        let bestVersion: string | null = null
        let bestParsed: ParsedVersion | null = null
        let bestRaw: RawRelease | null = null

        for (const entry of rawReleases) {
            if (!isRawRelease(entry)) continue
            if (entry.draft === true) continue
            const tag = typeof entry.tag_name === "string" ? entry.tag_name : ""
            const parsed = parseVersion(tag)
            if (!parsed) continue
            const entryPrerelease = entry.prerelease === true || parsed.prerelease.length > 0
            if (!isPrereleaseCurrent && entryPrerelease) continue
            if (!bestParsed || !bestVersion || compareParsed(parsed, bestParsed) > 0) {
                bestParsed = parsed
                bestVersion = stripVersionPrefix(tag)
                bestRaw = entry
            }
        }

        if (
            !bestVersion ||
            !bestParsed ||
            !bestRaw ||
            compareVersions(bestVersion, currentVersion) !== 1
        ) {
            writeCache(currentVersion, null)
            availableUpdate.value = null
            return null
        }

        const info = buildUpdateInfo(
            bestRaw,
            bestVersion,
            bestRaw.prerelease === true || bestParsed.prerelease.length > 0,
        )
        writeCache(currentVersion, info)
        availableUpdate.value = info
        return info
    } catch {
        // Silently ignore network, timeout, and parsing failures.
        return availableUpdate.value
    } finally {
        clearTimeout(timer)
    }
}

export function checkForUpdate(options?: {
    force?: boolean
    currentVersion?: string
}): Promise<UpdateInfo | null> {
    if (updateChecking.value) {
        return inFlight ?? Promise.resolve(availableUpdate.value)
    }
    const currentVersion = options?.currentVersion ?? APP_VERSION
    const force = options?.force === true
    updateChecking.value = true
    const run = performCheck(currentVersion, force).finally(() => {
        updateChecking.value = false
        inFlight = null
    })
    inFlight = run
    return run
}
