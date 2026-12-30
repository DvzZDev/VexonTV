import { signal } from "@preact/signals"

export type RouteId = "home" | "tv" | "search" | "sources" | "settings"

export type NavItem = {
    id: RouteId
    label: string
    description: string
    section: "main" | "footer"
}

export const MAIN_NAV_ITEMS: readonly NavItem[] = [
    {
        id: "home",
        label: "Home",
        description: "Continue watching, favorites & quick access",
        section: "main",
    },
    {
        id: "tv",
        label: "Live TV",
        description: "Channels, categories, favorites & preview",
        section: "main",
    },
    {
        id: "search",
        label: "Search",
        description: "Unified search across all sources",
        section: "main",
    },
    {
        id: "sources",
        label: "Sources",
        description: "Playlists & portal connections",
        section: "main",
    },
]

export const FOOTER_NAV_ITEMS: readonly NavItem[] = [
    {
        id: "settings",
        label: "Settings",
        description: "Themes, backdrop & playback",
        section: "footer",
    },
]

export const NAV_ITEMS: readonly NavItem[] = [...MAIN_NAV_ITEMS, ...FOOTER_NAV_ITEMS]

export const activeRoute = signal<RouteId>("sources")

export function navigate(route: RouteId): void {
    activeRoute.value = route
}
