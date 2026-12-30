import type { JSX } from "preact"
import {
    Clock,
    Heart,
    Home,
    Layers,
    PanelLeftClose,
    PanelLeftOpen,
    Search,
    Settings,
    Tv,
} from "lucide-preact"
import {
    focusContent,
    focusZone,
    sidebarExpanded,
    sidebarHovered,
    sidebarIndex,
    sidebarPinned,
    syncSidebarToRoute,
} from "../core/focus"
import { player } from "../core/player"
import {
    activeRoute,
    FOOTER_NAV_ITEMS,
    MAIN_NAV_ITEMS,
    NAV_ITEMS,
    navigate,
    type NavItem,
    type RouteId,
} from "../core/routes"
import { sourceCount } from "../core/sources"
import { cn } from "../lib/cn"
import { activeThemeMeta } from "../theme/themes"

const NAV_ICONS: Record<RouteId, typeof Home> = {
    home: Home,
    tv: Tv,
    search: Search,
    favs: Heart,
    recents: Clock,
    sources: Layers,
    settings: Settings,
}

function emblem(): JSX.Element {
    return (
        <div class="w-9 h-9 rounded-xl bg-accent-soft border border-line-2 flex items-center justify-center text-accent shrink-0">
            <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                aria-hidden="true"
                focusable="false"
            >
                <path
                    d="M4.5 6.5 12 19l7.5-12.5"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
                <path
                    d="M8.5 6.5h7"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                />
            </svg>
        </div>
    )
}

type NavRowProps = {
    item: NavItem
    globalIndex: number
    expanded: boolean
}

function NavRow({ item, globalIndex, expanded }: NavRowProps) {
    const Icon = NAV_ICONS[item.id]
    const focused = focusZone.value === "sidebar" && sidebarIndex.value === globalIndex
    const active = activeRoute.value === item.id
    const isSources = item.id === "sources"
    const count = isSources ? sourceCount.value : 0

    const handleClick = () => {
        navigate(item.id)
        syncSidebarToRoute(item.id)
        focusContent(item.id)
    }

    return (
        <button
            type="button"
            onClick={handleClick}
            title={!expanded ? item.label : undefined}
            aria-current={active ? "page" : undefined}
            data-focused={focused ? "true" : undefined}
            class={cn(
                "h-[54px] rounded-[var(--radius-md)] relative flex items-center gap-3.5 px-4 w-full text-left transition-all duration-[180ms] ease-[var(--ease-tv)]",
                !expanded && "justify-center px-0",
                focused
                    ? "tv-pill-focused border border-transparent"
                    : active
                      ? "bg-surface-2 border border-line-2 text-text"
                      : "border border-transparent text-text-2 hover:bg-surface hover:text-text",
            )}
        >
            {active && !focused && (
                <span
                    aria-hidden="true"
                    class="w-[3px] h-6 rounded-r-full bg-accent absolute left-0"
                />
            )}
            <Icon
                size={22}
                strokeWidth={1.9}
                aria-hidden="true"
                class={cn("shrink-0", focused && "text-focus-text")}
            />
            {expanded && (
                <span class="text-[18px] font-medium whitespace-nowrap truncate">{item.label}</span>
            )}
            {isSources && expanded && (
                <span
                    class={cn(
                        "ml-auto text-[13px] font-semibold tabular-nums px-2.5 py-0.5 rounded-full",
                        focused
                            ? "bg-black/15 text-focus-text"
                            : count > 0
                              ? "bg-accent-soft text-accent"
                              : "bg-surface-2 text-text-3",
                    )}
                >
                    {count}
                </span>
            )}
            {isSources && !expanded && count > 0 && (
                <span
                    class="min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold flex items-center justify-center absolute top-2 right-2 bg-accent text-on-accent"
                    aria-label={`${count} sources`}
                >
                    {count}
                </span>
            )}
        </button>
    )
}

export function Sidebar() {
    const expanded = sidebarExpanded.value
    const pinned = sidebarPinned.value
    const theme = activeThemeMeta.value
    const hardware = player.hardware()
    const engineLabel = hardware ? "AVPlay" : "Web"

    return (
        <aside
            class={cn(
                "h-full flex flex-col shrink-0 bg-rail border-r border-line overflow-hidden transition-[width] duration-[220ms] ease-[var(--ease-tv)]",
                expanded ? "w-[288px]" : "w-[88px]",
            )}
            aria-label="Primary navigation"
            onMouseEnter={() => {
                sidebarHovered.value = true
            }}
            onMouseLeave={() => {
                sidebarHovered.value = false
            }}
        >
            <div class="h-[84px] px-4 flex items-center gap-3 shrink-0">
                {emblem()}
                {expanded && (
                    <>
                        <div class="flex items-baseline min-w-0">
                            <span class="font-bold tracking-[0.16em] text-[17px] text-text">
                                VEXON
                            </span>
                            <span class="font-bold tracking-[0.16em] text-[17px] text-accent">
                                TV
                            </span>
                            <span class="ml-2 self-center text-[11px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-surface-2 border border-line text-text-3">
                                v2
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                sidebarPinned.value = !sidebarPinned.value
                            }}
                            aria-label={pinned ? "Unpin sidebar" : "Pin sidebar"}
                            title={pinned ? "Unpin sidebar" : "Pin sidebar"}
                            class="ml-auto w-9 h-9 shrink-0 rounded-[var(--radius-sm)] flex items-center justify-center border border-line bg-surface/60 text-text-2 hover:bg-surface-2 hover:text-text transition-colors duration-[180ms] ease-[var(--ease-tv)]"
                        >
                            {pinned ? (
                                <PanelLeftClose size={18} strokeWidth={1.9} />
                            ) : (
                                <PanelLeftOpen size={18} strokeWidth={1.9} />
                            )}
                        </button>
                    </>
                )}
            </div>

            <nav class="flex flex-col gap-1.5 px-3 py-2" aria-label="Main navigation">
                {MAIN_NAV_ITEMS.map((item) => (
                    <NavRow
                        key={item.id}
                        item={item}
                        globalIndex={NAV_ITEMS.findIndex((nav) => nav.id === item.id)}
                        expanded={expanded}
                    />
                ))}
            </nav>

            <div class="mt-auto border-t border-line pt-3 pb-4 px-3 flex flex-col gap-2 shrink-0">
                <div class="flex flex-col gap-1.5">
                    {FOOTER_NAV_ITEMS.map((item, index) => (
                        <NavRow
                            key={item.id}
                            item={item}
                            globalIndex={MAIN_NAV_ITEMS.length + index}
                            expanded={expanded}
                        />
                    ))}
                </div>
                {expanded ? (
                    <div class="flex items-center gap-2 px-4 h-8 min-w-0">
                        <span
                            aria-hidden="true"
                            class="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: theme.swatch }}
                        />
                        <span class="text-[13px] font-medium text-text-2 truncate">
                            {theme.label}
                        </span>
                        <span class="ml-auto flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider shrink-0">
                            <span
                                aria-hidden="true"
                                class={cn(
                                    "w-1.5 h-1.5 rounded-full",
                                    hardware ? "bg-ok" : "bg-warn",
                                )}
                            />
                            <span class={hardware ? "text-ok" : "text-warn"}>{engineLabel}</span>
                        </span>
                    </div>
                ) : (
                    <div class="flex justify-center py-2" title={`${theme.label} · ${engineLabel}`}>
                        <span
                            aria-hidden="true"
                            class="w-3 h-3 rounded-full"
                            style={{
                                backgroundColor: theme.swatch,
                                boxShadow: `0 0 10px ${theme.swatch}`,
                            }}
                        />
                    </div>
                )}
            </div>
        </aside>
    )
}
