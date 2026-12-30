import { signal } from "@preact/signals"

export type RouteId = "home" | "tv" | "search" | "favs" | "recents" | "sources" | "settings"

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
        description: "Continue watching & quick access",
        section: "main",
    },
    {
        id: "tv",
        label: "Live TV",
        description: "Channels, categories & preview",
        section: "main",
    },
    {
        id: "search",
        label: "Search",
        description: "Unified channel & category search",
        section: "main",
    },
    {
        id: "favs",
        label: "Favorites",
        description: "Your saved channels",
        section: "main",
    },
    {
        id: "recents",
        label: "Recents",
        description: "Watch history",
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
