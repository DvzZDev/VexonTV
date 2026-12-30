import { History, Home, Search, Star, Tv } from "lucide-preact"
import { useEffect, useState } from "preact/hooks"
import { Badge } from "../components/ui/Badge"
import { Button } from "../components/ui/Button"
import {
    focusContent,
    focusZone,
    getContentFocus,
    registerZoneHandler,
    setContentFocus,
} from "../core/focus"
import type { RouteId } from "../core/routes"
import { sources } from "../core/sources"

type PlaceholderInfo = {
    icon: typeof Home
    title: string
    description: string
    highlights: string[]
}

const PLACEHOLDER_INFO: Partial<Record<RouteId, PlaceholderInfo>> = {
    home: {
        icon: Home,
        title: "Home",
        description: "Continue watching & quick access to your most-used channels.",
        highlights: ["Continue watching", "Quick resume", "Pinned sources"],
    },
    tv: {
        icon: Tv,
        title: "Live TV",
        description: "Channels, categories & live preview.",
        highlights: ["Virtualized list", "Live preview", "Quick zapping"],
    },
    search: {
        icon: Search,
        title: "Search",
        description: "Unified channel & category search across your sources.",
        highlights: ["Unified search", "Categories & channels"],
    },
    favs: {
        icon: Star,
        title: "Favorites",
        description: "Your saved channels, ready for quick switching.",
        highlights: ["Saved channels", "Quick filter"],
    },
    recents: {
        icon: History,
        title: "Recents",
        description: "Watch history and recently tuned channels.",
        highlights: ["Watch history", "Resume playback"],
    },
}

const FALLBACK_INFO: PlaceholderInfo = {
    icon: Home,
    title: "Coming soon",
    description: "This area is planned for a future v2 update.",
    highlights: ["Planned for v2"],
}

export function PlaceholderScreen({ route }: { route: RouteId }) {
    const info = PLACEHOLDER_INFO[route] ?? FALLBACK_INFO
    const Icon = info.icon
    const [index, setIndex] = useState(() => {
        const saved = getContentFocus(route, { section: "ctas", index: 0 })
        return saved.index === 1 ? 1 : 0
    })

    useEffect(() => {
        const saved = getContentFocus(route, { section: "ctas", index: 0 })
        setIndex(saved.index === 1 ? 1 : 0)
    }, [route])

    function commitIndex(next: number): void {
        setIndex(next)
        setContentFocus(route, { section: "ctas", index: next })
    }

    useEffect(() => {
        return registerZoneHandler("content", (dir) => {
            if (dir === "left") {
                if (index === 0) return false
                commitIndex(0)
                return true
            }
            if (dir === "right") {
                if (index === 1) return true
                commitIndex(1)
                return true
            }
            if (dir === "select") {
                if (index === 0) focusContent("sources")
                else focusContent("settings")
                return true
            }
            if (dir === "up" || dir === "down") return true
            return false
        })
    }, [index, route])

    const inContent = focusZone.value === "content"

    return (
        <div class="flex h-full w-full items-center justify-center px-12 py-10">
            <div class="w-full max-w-[760px] rounded-[var(--radius-xl)] border border-line bg-panel p-10 shadow-panel">
                <div class="flex items-start gap-5">
                    <div class="rounded-[var(--radius-lg)] bg-surface-2 p-3 text-accent">
                        <Icon size={28} />
                    </div>
                    <div>
                        <Badge tone="accent">Planned for v2</Badge>
                        <h1 class="font-display mt-3 text-3xl font-semibold tracking-[-0.02em] text-text">
                            {info.title}
                        </h1>
                        <p class="mt-2 text-text-2">{info.description}</p>
                    </div>
                </div>

                <ul class="mt-6 flex flex-wrap gap-2">
                    {info.highlights.map((highlight) => (
                        <li key={highlight}>
                            <Badge tone="neutral">{highlight}</Badge>
                        </li>
                    ))}
                </ul>

                {sources.value.length === 0 && (
                    <p class="mt-6 text-sm text-text-2">
                        Connect a source first to load channels and playlists.
                    </p>
                )}

                <div class="mt-8 flex flex-wrap gap-3">
                    <Button
                        variant="primary"
                        size="lg"
                        focused={inContent && index === 0}
                        onClick={() => focusContent("sources")}
                    >
                        Go to Sources
                    </Button>
                    <Button
                        variant="secondary"
                        size="lg"
                        focused={inContent && index === 1}
                        onClick={() => focusContent("settings")}
                    >
                        Open Settings
                    </Button>
                </div>
            </div>
        </div>
    )
}
