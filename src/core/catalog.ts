import type { Channel } from "../types/domain"
import { channelKey, favorites, recents } from "./library"
import type { PlayableItem } from "./playback"
import { channelsBySource, sources } from "./sources"

export const CAT_FAVORITES = "__vexon_favorites__"
export const CAT_RECENTS = "__vexon_recents__"
export const CAT_ALL = "__vexon_all__"

export type SearchScope = "active" | "all"

export interface CategorySummary {
    key: string
    label: string
    count: number
    virtual?: boolean
}

function splitTokens(query: string): string[] {
    const trimmed = query.trim().toLowerCase()
    return trimmed ? trimmed.split(/\s+/) : []
}

function matchesTokens(channel: Channel, tokens: string[]): boolean {
    if (tokens.length === 0) return true
    if (channel.searchKey === undefined) {
        channel.searchKey = channel.name.toLowerCase()
    }
    const groupKey = (channel.group || "").toLowerCase()
    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i]
        if (channel.searchKey.indexOf(token) === -1 && groupKey.indexOf(token) === -1) {
            return false
        }
    }
    return true
}

function collectScopedItems(sourceId: string | null, scope: SearchScope): PlayableItem[] {
    if (scope === "all") {
        const out: PlayableItem[] = []
        const list = sources.value
        for (let i = 0; i < list.length; i++) {
            const id = list[i].id
            const channels = channelsBySource.value[id]
            if (!channels) continue
            for (let j = 0; j < channels.length; j++) {
                out.push({ sourceId: id, channel: channels[j] })
            }
        }
        return out
    }
    if (!sourceId) return []
    const channels = channelsBySource.value[sourceId] ?? []
    const out: PlayableItem[] = []
    for (let i = 0; i < channels.length; i++) {
        out.push({ sourceId, channel: channels[i] })
    }
    return out
}

export function buildCategories(
    sourceId: string | null,
    query = "",
    scope: SearchScope = "active",
): CategorySummary[] {
    const tokens = splitTokens(query)
    const scopedItems = collectScopedItems(sourceId, scope)

    const favCount =
        tokens.length > 0
            ? favorites.value.filter((entry) => matchesTokens(entry.channel, tokens)).length
            : favorites.value.length
    const recCount =
        tokens.length > 0
            ? recents.value.filter((entry) => matchesTokens(entry.channel, tokens)).length
            : recents.value.length

    let allCount = 0
    const groupCounts = new Map<string, number>()

    for (let i = 0; i < scopedItems.length; i++) {
        const channel = scopedItems[i].channel
        if (!matchesTokens(channel, tokens)) continue
        allCount++
        const group = channel.group || "Other"
        groupCounts.set(group, (groupCounts.get(group) ?? 0) + 1)
    }

    const categories: CategorySummary[] = [
        { key: CAT_FAVORITES, label: "Favorites", count: favCount, virtual: true },
        { key: CAT_RECENTS, label: "Recents", count: recCount, virtual: true },
        { key: CAT_ALL, label: "All channels", count: allCount, virtual: true },
    ]

    for (const [label, count] of groupCounts.entries()) {
        categories.push({ key: label, label, count })
    }

    return categories
}

export function getCategoryItems(
    sourceId: string | null,
    categoryKey: string,
    query = "",
    scope: SearchScope = "active",
): PlayableItem[] {
    const tokens = splitTokens(query)

    if (categoryKey === CAT_FAVORITES) {
        const list =
            tokens.length > 0
                ? favorites.value.filter((entry) => matchesTokens(entry.channel, tokens))
                : favorites.value
        return list.map((entry) => ({ sourceId: entry.sourceId, channel: entry.channel }))
    }

    if (categoryKey === CAT_RECENTS) {
        const list =
            tokens.length > 0
                ? recents.value.filter((entry) => matchesTokens(entry.channel, tokens))
                : recents.value
        return list.map((entry) => ({ sourceId: entry.sourceId, channel: entry.channel }))
    }

    const scopedItems = collectScopedItems(sourceId, scope)

    if (categoryKey === CAT_ALL) {
        if (tokens.length === 0) return scopedItems
        const out: PlayableItem[] = []
        for (let i = 0; i < scopedItems.length; i++) {
            const entry = scopedItems[i]
            if (matchesTokens(entry.channel, tokens)) out.push(entry)
        }
        return out
    }

    const out: PlayableItem[] = []
    for (let i = 0; i < scopedItems.length; i++) {
        const entry = scopedItems[i]
        const group = entry.channel.group || "Other"
        if (group !== categoryKey) continue
        if (tokens.length > 0 && !matchesTokens(entry.channel, tokens)) continue
        out.push(entry)
    }
    return out
}

export function categoryOfPlaying(
    item: PlayableItem | null,
    currentSourceId: string | null,
): string {
    if (!item) return CAT_ALL
    if (currentSourceId && item.sourceId === currentSourceId) {
        return item.channel.group || "Other"
    }
    const key = channelKey(item.channel)
    if (favorites.value.some((e) => e.sourceId === item.sourceId && e.key === key)) {
        return CAT_FAVORITES
    }
    return CAT_RECENTS
}
