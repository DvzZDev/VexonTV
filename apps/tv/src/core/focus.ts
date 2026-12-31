import { computed, signal } from "@preact/signals"
import { activeRoute, NAV_ITEMS, navigate, type RouteId } from "./routes"
import { REMOTE_KEYS } from "./tizen"
import { availableUpdate, openUpdateModal } from "./updates"

export type FocusZone = "sidebar" | "content" | "modal"

export type Direction = "up" | "down" | "left" | "right" | "select" | "back"

export type ContentFocusPos = {
    section: string
    index: number
    subIndex?: number
}

export type ZoneHandler = (dir: Direction) => boolean | void

export const focusZone = signal<FocusZone>("content")

export const sidebarIndex = signal<number>(NAV_ITEMS.findIndex((item) => item.id === "sources"))

export const sidebarPinned = signal<boolean>(false)

export const sidebarHovered = signal<boolean>(false)

export const sidebarExpanded = computed<boolean>(
    () => focusZone.value === "sidebar" || sidebarPinned.value || sidebarHovered.value,
)

export const modalOpen = signal<boolean>(false)

export const contentFocus = signal<Partial<Record<RouteId, ContentFocusPos>>>({})

const handlers: Partial<Record<"content" | "modal", ZoneHandler>> = {}

let previousZone: FocusZone = "content"

export function registerZoneHandler(zone: "content" | "modal", handler: ZoneHandler): () => void {
    handlers[zone] = handler
    return () => {
        if (handlers[zone] === handler) delete handlers[zone]
    }
}

export function syncSidebarToRoute(route: RouteId): void {
    const index = NAV_ITEMS.findIndex((item) => item.id === route)
    if (index >= 0) sidebarIndex.value = index
}

export function focusSidebar(route?: RouteId): void {
    focusZone.value = "sidebar"
    syncSidebarToRoute(route ?? activeRoute.value)
}

export function focusContent(route?: RouteId): void {
    if (route) {
        navigate(route)
        syncSidebarToRoute(route)
    }
    focusZone.value = "content"
}

export function setContentFocus(route: RouteId, pos: ContentFocusPos): void {
    contentFocus.value = { ...contentFocus.value, [route]: pos }
}

export function getContentFocus(route: RouteId, fallback: ContentFocusPos): ContentFocusPos {
    return contentFocus.value[route] ?? fallback
}

export function openModalFocus(): void {
    if (focusZone.value !== "modal") previousZone = focusZone.value
    modalOpen.value = true
    focusZone.value = "modal"
}

export function closeModalFocus(): void {
    if (!modalOpen.value) return
    modalOpen.value = false
    focusZone.value = previousZone === "modal" ? "content" : previousZone
    previousZone = "content"
}

export function scrollFocusedIntoView(el: HTMLElement | null): void {
    el?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
}

function mapKey(event: KeyboardEvent): Direction | null {
    const key = event.key
    const code = event.keyCode

    if (key === "ArrowUp" || code === 38) return "up"
    if (key === "ArrowDown" || code === 40) return "down"
    if (key === "ArrowLeft" || code === 37) return "left"
    if (key === "ArrowRight" || code === 39) return "right"
    if (key === "Enter" || code === 13) return "select"
    if (key === "Escape" || key === "XF86Back" || code === REMOTE_KEYS.BACK) return "back"
    return null
}

function isTextInput(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
    if (!el) return false
    return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
}

export function handleRemoteKey(event: KeyboardEvent): void {
    const dir = mapKey(event)
    if (!dir) return

    const active = document.activeElement
    const textInput = isTextInput(active)

    if (textInput) {
        // Allow native typing, Backspace and caret movement.
        if (dir === "left" || dir === "right") return
        if (dir === "back") {
            active.blur()
            event.preventDefault()
            return
        }
        if (dir === "up" || dir === "down") {
            active.blur()
        }
        // Keep Enter newlines working in <textarea>.
        if (dir === "select" && active instanceof HTMLTextAreaElement) return
    }

    const zone = focusZone.value

    if (zone === "modal") {
        const handled = handlers.modal?.(dir) === true
        const passthroughInputSelect =
            textInput && active instanceof HTMLInputElement && dir === "select"
        if (!passthroughInputSelect || handled) event.preventDefault()
        return
    }

    if (zone === "sidebar") {
        const hasUpdate = availableUpdate.value !== null
        const updateIndex = NAV_ITEMS.length
        const last = hasUpdate ? updateIndex : NAV_ITEMS.length - 1
        if (dir === "up" || dir === "down") {
            const step = dir === "up" ? -1 : 1
            sidebarIndex.value = Math.min(last, Math.max(0, sidebarIndex.value + step))
        } else if (dir === "select") {
            if (hasUpdate && sidebarIndex.value === updateIndex) {
                openUpdateModal()
            } else {
                const item = NAV_ITEMS[sidebarIndex.value]
                if (item) focusContent(item.id)
            }
        } else if (dir === "right") {
            syncSidebarToRoute(activeRoute.value)
            focusContent()
        }
        // On "back" stay on the sidebar (never exit the app accidentally).
        event.preventDefault()
        return
    }

    // Content zone
    const handled = handlers.content?.(dir) === true
    if (handled) {
        event.preventDefault()
        return
    }
    if (dir === "back" || dir === "left") {
        focusSidebar()
        event.preventDefault()
        return
    }
    const passthroughInputSelect =
        textInput && active instanceof HTMLInputElement && dir === "select"
    if (!passthroughInputSelect) event.preventDefault()
}
