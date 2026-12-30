import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
    closeModalFocus,
    contentFocus,
    focusContent,
    focusSidebar,
    focusZone,
    getContentFocus,
    handleRemoteKey,
    modalOpen,
    openModalFocus,
    registerZoneHandler,
    setContentFocus,
    sidebarExpanded,
    sidebarHovered,
    sidebarIndex,
    sidebarPinned,
    syncSidebarToRoute,
} from "./focus"
import { activeRoute, FOOTER_NAV_ITEMS, MAIN_NAV_ITEMS, NAV_ITEMS, navigate } from "./routes"

function press(key: string, keyCode?: number): KeyboardEvent {
    const event = new KeyboardEvent("keydown", {
        key,
        keyCode,
        bubbles: true,
        cancelable: true,
    })
    handleRemoteKey(event)
    return event
}

describe("focus engine", () => {
    beforeEach(() => {
        activeRoute.value = "sources"
        navigate("sources")
        focusZone.value = "sidebar"
        sidebarIndex.value = NAV_ITEMS.findIndex((item) => item.id === "sources")
        sidebarPinned.value = false
        sidebarHovered.value = false
        modalOpen.value = false
        contentFocus.value = {}
        document.body.innerHTML = ""
    })

    afterEach(() => {
        document.body.innerHTML = ""
    })

    it("exposes 6 main routes and 1 footer route", () => {
        expect(MAIN_NAV_ITEMS).toHaveLength(6)
        expect(FOOTER_NAV_ITEMS).toHaveLength(1)
        expect(NAV_ITEMS).toHaveLength(7)
        expect(NAV_ITEMS.map((item) => item.id)).toEqual([
            "home",
            "tv",
            "search",
            "favs",
            "recents",
            "sources",
            "settings",
        ])
        expect(FOOTER_NAV_ITEMS[0].id).toBe("settings")
        expect(FOOTER_NAV_ITEMS[0].section).toBe("footer")
        expect(MAIN_NAV_ITEMS.every((item) => item.section === "main")).toBe(true)
    })

    it("derives sidebarExpanded from focus, pin and hover", () => {
        focusZone.value = "content"
        expect(sidebarExpanded.value).toBe(false)

        sidebarPinned.value = true
        expect(sidebarExpanded.value).toBe(true)

        sidebarPinned.value = false
        sidebarHovered.value = true
        expect(sidebarExpanded.value).toBe(true)

        sidebarHovered.value = false
        focusZone.value = "sidebar"
        expect(sidebarExpanded.value).toBe(true)
    })

    it("moves sidebar highlight with up/down without switching route until select", () => {
        expect(sidebarIndex.value).toBe(5)
        expect(activeRoute.value).toBe("sources")

        const downEvent = press("ArrowDown", 40)
        expect(downEvent.defaultPrevented).toBe(true)
        expect(sidebarIndex.value).toBe(6)
        expect(activeRoute.value).toBe("sources")

        press("ArrowDown", 40)
        expect(sidebarIndex.value).toBe(6)
        expect(activeRoute.value).toBe("sources")

        press("ArrowUp", 38)
        press("ArrowUp", 38)
        expect(sidebarIndex.value).toBe(4)
        expect(activeRoute.value).toBe("sources")

        press("Enter", 13)
        expect(activeRoute.value).toBe("recents")
        expect(focusZone.value).toBe("content")

        focusSidebar()
        sidebarIndex.value = 0
        press("ArrowUp", 38)
        expect(sidebarIndex.value).toBe(0)
        expect(activeRoute.value).toBe("recents")

        press("ArrowRight", 39)
        expect(activeRoute.value).toBe("recents")
        expect(sidebarIndex.value).toBe(4)
        expect(focusZone.value).toBe("content")
    })

    it("enters content with right or select", () => {
        press("ArrowRight", 39)
        expect(focusZone.value).toBe("content")

        focusSidebar()
        press("Enter", 13)
        expect(focusZone.value).toBe("content")
    })

    it("returns to sidebar on back or left from content", () => {
        focusZone.value = "content"
        const backEvent = press("Escape")
        expect(backEvent.defaultPrevented).toBe(true)
        expect(focusZone.value).toBe("sidebar")

        focusContent("tv")
        expect(sidebarIndex.value).toBe(1)
        press("ArrowLeft", 37)
        expect(focusZone.value).toBe("sidebar")
    })

    it("lets the content handler claim keys before fallback", () => {
        focusContent()
        const seen: string[] = []
        const unregister = registerZoneHandler("content", (dir) => {
            seen.push(dir)
            if (dir === "left") return true
            return false
        })

        const event = press("ArrowLeft", 37)
        expect(seen).toEqual(["left"])
        expect(event.defaultPrevented).toBe(true)
        expect(focusZone.value).toBe("content")

        press("Escape")
        expect(focusZone.value).toBe("sidebar")
        unregister()
    })

    it("traps focus in modal and restores the previous zone on close", () => {
        focusContent()
        const seen: string[] = []
        const unregister = registerZoneHandler("modal", (dir) => {
            seen.push(dir)
            return true
        })

        openModalFocus()
        expect(modalOpen.value).toBe(true)
        expect(focusZone.value).toBe("modal")

        const event = press("ArrowDown", 40)
        expect(event.defaultPrevented).toBe(true)
        expect(seen).toEqual(["down"])
        expect(focusZone.value).toBe("modal")

        closeModalFocus()
        expect(modalOpen.value).toBe(false)
        expect(focusZone.value).toBe("content")

        focusSidebar()
        openModalFocus()
        closeModalFocus()
        expect(focusZone.value).toBe("sidebar")
        unregister()
    })

    it("remembers content focus per route", () => {
        const fallback = { section: "rows", index: 0 }
        expect(getContentFocus("home", fallback)).toEqual(fallback)

        setContentFocus("home", { section: "continue", index: 2 })
        setContentFocus("tv", { section: "channels", index: 4, subIndex: 1 })

        expect(getContentFocus("home", fallback)).toEqual({ section: "continue", index: 2 })
        expect(getContentFocus("tv", fallback)).toEqual({
            section: "channels",
            index: 4,
            subIndex: 1,
        })
        expect(getContentFocus("search", fallback)).toEqual(fallback)
    })

    it("blurs text inputs on back and up/down, keeps caret movement native", () => {
        const input = document.createElement("input")
        document.body.appendChild(input)
        input.focus()
        expect(document.activeElement).toBe(input)

        const leftEvent = press("ArrowLeft", 37)
        expect(leftEvent.defaultPrevented).toBe(false)
        expect(document.activeElement).toBe(input)

        focusZone.value = "content"
        const backEvent = press("Unidentified", 10009)
        expect(backEvent.defaultPrevented).toBe(true)
        expect(document.activeElement).not.toBe(input)
        expect(focusZone.value).toBe("content")

        input.focus()
        const upEvent = press("ArrowUp", 38)
        expect(document.activeElement).not.toBe(input)
        expect(upEvent.defaultPrevented).toBe(true)
    })

    it("keeps Enter newlines native in a textarea", () => {
        const textarea = document.createElement("textarea")
        document.body.appendChild(textarea)
        textarea.focus()

        const event = press("Enter", 13)
        expect(event.defaultPrevented).toBe(false)
        expect(document.activeElement).toBe(textarea)
    })

    it("syncs sidebar index to a route and ignores unknown routes", () => {
        syncSidebarToRoute("favs")
        expect(sidebarIndex.value).toBe(3)
        syncSidebarToRoute("settings")
        expect(sidebarIndex.value).toBe(6)
    })

    it("handles Tizen XF86Back and legacy keyCode back keys", () => {
        focusZone.value = "content"
        const xf86 = press("XF86Back")
        expect(xf86.defaultPrevented).toBe(true)
        expect(focusZone.value).toBe("sidebar")

        focusZone.value = "content"
        const legacy = press("Unidentified", 10009)
        expect(legacy.defaultPrevented).toBe(true)
        expect(focusZone.value).toBe("sidebar")
    })
})
