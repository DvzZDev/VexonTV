import { cleanup, fireEvent, render } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { focusZone, sidebarHovered, sidebarIndex, sidebarPinned } from "../core/focus"
import { activeRoute, NAV_ITEMS } from "../core/routes"
import { resetSourcesState, sources } from "../core/sources"
import { themeId } from "../theme/themes"
import { Sidebar } from "./Sidebar"

vi.mock("../core/player", () => ({
    player: {
        hardware: vi.fn(() => false),
    },
}))

function resetState() {
    activeRoute.value = "sources"
    focusZone.value = "sidebar"
    sidebarIndex.value = NAV_ITEMS.findIndex((item) => item.id === "sources")
    sidebarPinned.value = false
    sidebarHovered.value = false
    themeId.value = "midnight"
    resetSourcesState()
}

describe("Sidebar", () => {
    afterEach(() => {
        cleanup()
    })

    beforeEach(() => {
        vi.clearAllMocks()
        resetState()
    })

    it("renders all seven nav items expanded with the focused item focused", () => {
        const { container, getByText } = render(<Sidebar />)

        for (const label of [
            "Home",
            "Live TV",
            "Search",
            "Favorites",
            "Recents",
            "Sources",
            "Settings",
        ]) {
            expect(getByText(label)).not.toBeNull()
        }

        const aside = container.querySelector("aside")
        expect(aside?.className).toContain("w-[288px]")

        const buttons = container.querySelectorAll("button")
        const focused = Array.from(buttons).filter(
            (button) => button.getAttribute("data-focused") === "true",
        )
        expect(focused).toHaveLength(1)
        expect(focused[0].textContent).toContain("Sources")
    })

    it("shows the live source count badge when sources exist", () => {
        sources.value = [
            {
                id: "src-1",
                name: "Primary",
                kind: "m3u",
                source: "url",
            },
            {
                id: "src-2",
                name: "Backup",
                kind: "xtream",
                source: "portal",
            },
        ]

        const { container } = render(<Sidebar />)
        const sourcesButton = Array.from(container.querySelectorAll("button")).find((button) =>
            button.textContent?.includes("Sources"),
        )
        expect(sourcesButton?.textContent).toContain("2")
    })

    it("shows the active theme label and Web engine status", () => {
        const { getByText } = render(<Sidebar />)

        expect(getByText("Midnight")).not.toBeNull()
        expect(getByText("Web")).not.toBeNull()
    })

    it("navigates and moves focus to content when clicking a nav item", () => {
        const { getByText } = render(<Sidebar />)

        fireEvent.click(getByText("Home"))

        expect(activeRoute.value).toBe("home")
        expect(focusZone.value).toBe("content")
        expect(sidebarIndex.value).toBe(0)
    })

    it("toggles sidebarPinned from the pin button", () => {
        const { getByLabelText } = render(<Sidebar />)

        const pinButton = getByLabelText("Pin sidebar")
        fireEvent.click(pinButton)

        expect(sidebarPinned.value).toBe(true)
        expect(getByLabelText("Unpin sidebar")).not.toBeNull()
    })

    it("collapses and hides text labels when content is focused and unpinned", () => {
        focusZone.value = "content"
        const { container, queryByText } = render(<Sidebar />)

        const aside = container.querySelector("aside")
        expect(aside?.className).toContain("w-[88px]")
        expect(queryByText("Home")).toBeNull()

        const homeButton = container.querySelector("button[title='Home']")
        expect(homeButton).not.toBeNull()
    })
})
