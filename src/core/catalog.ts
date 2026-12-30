import type { Channel } from "../types/domain"
import { channelKey, favorites, recents } from "./library"
import type { PlayableItem } from "./playback"
import { channelsBySource } from "./sources"

export const CAT_FAVORITES = "__vexon_favorites__"
export const CAT_RECENTS = "__vexon_recents__"
export const CAT_ALL = "__vexon_all__"

export interface CategorySummary {
    key: string
    label: string
    count: number
    virtual?: boolean
}

function matchesQuery(channel: Channel, needle: string): boolean {
    if (!needle) return true
    if (channel.searchKey === undefined) channel.searchKey = channel.name.toLowerCase()
    return (
        channel.searchKey.indexOf(needle) !== -1 ||
        channel.group.toLowerCase().indexOf(needle) !== -1
    )
}

export function buildCategories(sourceId: string | null, query = ""): CategorySummary[] {
    const needle = query.trim().toLowerCase()
    const sourceChannels = sourceId ? (channelsBySource.value[sourceId] ?? []) : []

    const favCount = needle
        ? favorites.value.filter((entry) => matchesQuery(entry.channel, needle)).length
        : favorites.value.length
    const recCount = needle
        ? recents.value.filter((entry) => matchesQuery(entry.channel, needle)).length
        : recents.value.length

    const filteredAll = needle
        ? sourceChannels.filter((channel) => matchesQuery(channel, needle))
        : sourceChannels

    const groupCounts = new Map<string, number>()
    for (let i = 0; i < sourceChannels.length; i++) {
        const channel = sourceChannels[i]
        const group = channel.group || "Other"
        if (
            needle &&
            !matchesQuery(channel, needle) &&
            group.toLowerCase().indexOf(needle) === -1
        ) {
            continue
        }
        groupCounts.set(group, (groupCounts.get(group) ?? 0) + 1)
    }

    const categories: CategorySummary[] = [
        { key: CAT_FAVORITES, label: "Favorites", count: favCount, virtual: true },
        { key: CAT_RECENTS, label: "Recents", count: recCount, virtual: true },
        { key: CAT_ALL, label: "All channels", count: filteredAll.length, virtual: true },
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
): PlayableItem[] {
    const needle = query.trim().toLowerCase()

    if (categoryKey === CAT_FAVORITES) {
        const list = needle
            ? favorites.value.filter((entry) => matchesQuery(entry.channel, needle))
            : favorites.value
        return list.map((entry) => ({ sourceId: entry.sourceId, channel: entry.channel }))
    }

    if (categoryKey === CAT_RECENTS) {
        const list = needle
            ? recents.value.filter((entry) => matchesQuery(entry.channel, needle))
            : recents.value
        return list.map((entry) => ({ sourceId: entry.sourceId, channel: entry.channel }))
    }

    if (!sourceId) return []
    const sourceChannels = channelsBySource.value[sourceId] ?? []

    if (categoryKey === CAT_ALL) {
        const list = needle
            ? sourceChannels.filter((channel) => matchesQuery(channel, needle))
            : sourceChannels
        return list.map((channel) => ({ sourceId, channel }))
    }

    const list: Channel[] = []
    for (let i = 0; i < sourceChannels.length; i++) {
        const channel = sourceChannels[i]
        const group = channel.group || "Other"
        if (group !== categoryKey) continue
        if (needle && !matchesQuery(channel, needle)) continue
        list.push(channel)
    }
    return list.map((channel) => ({ sourceId, channel }))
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
