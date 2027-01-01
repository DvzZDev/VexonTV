import type { JSX } from "preact"
import { AlertTriangle, Home, Layers, Settings, Tv } from "lucide-preact"
import {
    focusContent,
    focusZone,
    sidebarExpanded,
    sidebarHovered,
    sidebarIndex,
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
import { availableUpdate, openUpdateModal, type UpdateInfo } from "../core/updates"
import { cn } from "../lib/cn"
import { activeThemeMeta } from "../theme/themes"

const UPDATE_INDEX = NAV_ITEMS.length

const NAV_ICONS: Record<RouteId, typeof Home> = {
    home: Home,
    tv: Tv,
    sources: Layers,
    settings: Settings,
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
            aria-label={item.label}
            title={!expanded ? item.label : undefined}
            aria-current={active ? "page" : undefined}
            data-focused={focused ? "true" : undefined}
            class="group relative flex items-center gap-4 h-12 text-left rounded-[14px] outline-none cursor-pointer"
        >
            <span
                aria-hidden="true"
                class={cn(
                    "w-12 h-12 rounded-[14px] relative flex items-center justify-center shrink-0 transition-[transform,background-color,color,border-color,box-shadow] duration-[170ms] ease-[var(--ease-tv)]",
                    focused
                        ? "bg-focus-bg text-focus-text shadow-[var(--t-shadow-focus)] scale-[1.07]"
                        : active
                          ? "tv-pill-primary border shadow-[0_10px_28px_rgba(0,0,0,0.42)] scale-100"
                          : "bg-transparent text-white/60 scale-100",
                )}
            >
                <Icon size={22} strokeWidth={1.9} aria-hidden="true" class="shrink-0" />
                {isSources && count > 0 && !expanded && (
                    <span
                        class="min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold flex items-center justify-center absolute -top-1 -right-1 bg-accent text-on-accent"
                        aria-label={`${count} sources`}
                    >
                        {count}
                    </span>
                )}
            </span>
            <span
                aria-hidden={!expanded}
                class={cn(
                    "font-display text-[19px] tracking-[-0.01em] whitespace-nowrap transition-[transform,opacity,color] duration-[200ms] ease-[var(--ease-tv)] flex items-center gap-2.5",
                    expanded
                        ? "opacity-100 translate-x-0"
                        : "opacity-0 -translate-x-2.5 pointer-events-none",
                    focused
                        ? "font-semibold text-accent"
                        : active
                          ? "font-semibold text-text"
                          : "font-medium text-white/55",
                )}
            >
                <span>{item.label}</span>
                {isSources && count > 0 && (
                    <span class="text-[12px] font-semibold tabular-nums px-2 py-0.5 rounded-full bg-white/12 text-white/80">
                        {count}
                    </span>
                )}
            </span>
        </button>
    )
}

function UpdateWarningRow({ update, expanded }: { update: UpdateInfo; expanded: boolean }) {
    const focused = focusZone.value === "sidebar" && sidebarIndex.value === UPDATE_INDEX

    return (
        <div class="px-5 pb-3 shrink-0">
            <button
                type="button"
                onClick={openUpdateModal}
                aria-label={`Update available: v${update.version}`}
                title={!expanded ? `Update available: v${update.version}` : undefined}
                data-focused={focused ? "true" : undefined}
                data-testid="sidebar-update-warning"
                class="group relative flex items-center gap-4 h-12 text-left rounded-[14px] outline-none cursor-pointer"
            >
                <span
                    aria-hidden="true"
                    class={cn(
                        "w-12 h-12 rounded-[14px] relative flex items-center justify-center shrink-0 transition-[transform,background-color,color] duration-[170ms] ease-[var(--ease-tv)]",
                        focused
                            ? "bg-warn text-[#0b0e14] scale-[1.07] shadow-[0_10px_28px_rgba(0,0,0,0.45)]"
                            : "bg-warn/12 text-warn scale-100",
                    )}
                >
                    <AlertTriangle size={20} strokeWidth={2} aria-hidden="true" class="shrink-0" />
                    {!expanded && (
                        <span class="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-warn" />
                    )}
                </span>
                <span
                    aria-hidden={!expanded}
                    class={cn(
                        "font-display text-[15px] tracking-[-0.01em] whitespace-nowrap transition-[transform,opacity,color] duration-[200ms] ease-[var(--ease-tv)] flex items-center gap-2.5",
                        expanded
                            ? "opacity-100 translate-x-0"
                            : "opacity-0 -translate-x-2.5 pointer-events-none",
                        focused ? "font-semibold text-white" : "font-medium text-warn/90",
                    )}
                >
                    <span>Update available</span>
                    <span class="text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-full bg-warn/15 text-warn">
                        v{update.version}
                    </span>
                </span>
            </button>
        </div>
    )
}

function SidebarHeader({ expanded, logo }: { expanded: boolean; logo: string }): JSX.Element {
    return (
        <div class="pt-8 px-6 flex items-center gap-3.5 shrink-0">
            <img
                src={logo}
                alt="VexonTV"
                class="w-11 h-11 object-contain shrink-0 drop-shadow-[0_6px_16px_rgba(0,0,0,0.65)]"
            />
            <div
                aria-hidden={!expanded}
                class={cn(
                    "flex flex-1 min-w-0 items-center gap-2 whitespace-nowrap transition-[transform,opacity] duration-[200ms] ease-[var(--ease-tv)]",
                    expanded
                        ? "opacity-100 translate-x-0"
                        : "opacity-0 -translate-x-2.5 pointer-events-none",
                )}
            >
                <span class="font-display text-[22px] font-bold tracking-[-0.02em] text-white">
                    Vexon<span class="text-accent">TV</span>
                </span>
            </div>
        </div>
    )
}

export function Sidebar() {
    const expanded = sidebarExpanded.value
    const theme = activeThemeMeta.value
    const hardware = player.hardware()
    const engineLabel = hardware ? "AVPlay" : "Web"
    const update = availableUpdate.value

    return (
        <aside
            class="fixed inset-y-0 left-0 z-30 flex flex-col select-none pointer-events-none"
            aria-label="Primary navigation"
        >
            <div
                aria-hidden="true"
                data-expanded={expanded ? "true" : "false"}
                class={cn(
                    "fixed inset-y-0 left-0 w-[360px] pointer-events-none transition-[transform,opacity] duration-[220ms] ease-[var(--ease-tv)] will-change-[transform,opacity]",
                    expanded ? "opacity-100 translate-x-0" : "opacity-0 -translate-x-6",
                )}
                style={{
                    backgroundImage:
                        "linear-gradient(90deg, rgba(4, 6, 10, 0.96) 0%, rgba(4, 6, 10, 0.9) 62%, rgba(4, 6, 10, 0.45) 84%, transparent 100%)",
                }}
            />
            <div
                class={cn(
                    "relative z-10 h-full flex flex-col pointer-events-auto",
                    expanded ? "w-[300px]" : "w-[96px]",
                )}
                onMouseEnter={() => {
                    sidebarHovered.value = true
                }}
                onMouseLeave={() => {
                    sidebarHovered.value = false
                }}
            >
                <SidebarHeader expanded={expanded} logo={theme.logo} />

                <nav class="my-auto px-5 flex flex-col gap-3" aria-label="Main navigation">
                    {MAIN_NAV_ITEMS.map((item) => (
                        <NavRow
                            key={item.id}
                            item={item}
                            globalIndex={NAV_ITEMS.findIndex((nav) => nav.id === item.id)}
                            expanded={expanded}
                        />
                    ))}
                    <div aria-hidden="true" class="w-5 h-px bg-white/15 my-1 ml-[14px]" />
                    {FOOTER_NAV_ITEMS.map((item, index) => (
                        <NavRow
                            key={item.id}
                            item={item}
                            globalIndex={MAIN_NAV_ITEMS.length + index}
                            expanded={expanded}
                        />
                    ))}
                </nav>

                {update && <UpdateWarningRow update={update} expanded={expanded} />}

                <div class="pb-7 px-6 flex items-center gap-3 shrink-0">
                    <span
                        aria-hidden="true"
                        class="w-2.5 h-2.5 rounded-full ml-[18px] shrink-0"
                        style={{
                            backgroundColor: theme.swatch,
                            boxShadow: `0 0 10px ${theme.swatch}`,
                        }}
                    />
                    <span
                        aria-hidden={!expanded}
                        class={cn(
                            "text-[13px] font-medium text-text-2 whitespace-nowrap transition-[transform,opacity] duration-[200ms] ease-[var(--ease-tv)] flex items-center gap-1.5",
                            expanded
                                ? "opacity-100 translate-x-0"
                                : "opacity-0 -translate-x-2.5 pointer-events-none",
                        )}
                    >
                        <span>{theme.label}</span>
                        <span aria-hidden="true">·</span>
                        <span>{engineLabel}</span>
                    </span>
                </div>
            </div>
        </aside>
    )
}
