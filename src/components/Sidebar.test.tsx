import { cleanup, fireEvent, render, waitFor } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { focusZone, sidebarHovered, sidebarIndex, sidebarPinned } from "../core/focus"
import { activeRoute, NAV_ITEMS } from "../core/routes"
import { resetSourcesState, sources } from "../core/sources"
import { activeThemeMeta, themeId } from "../theme/themes"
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

    it("renders the brand logo and all five nav items expanded", () => {
        const { container, getByText } = render(<Sidebar />)

        expect(container.querySelector('img[alt="VexonTV"]')).not.toBeNull()

        for (const label of ["Home", "Live TV", "Search", "Sources", "Settings"]) {
            expect(getByText(label)).not.toBeNull()
        }

        const scrim = container.querySelector("[data-expanded]")
        expect(scrim?.getAttribute("data-expanded")).toBe("true")
        expect(scrim?.className).toContain("opacity-100")

        const buttons = container.querySelectorAll("button")
        const focused = Array.from(buttons).filter(
            (button) => button.getAttribute("data-focused") === "true",
        )
        expect(focused).toHaveLength(1)
        expect(focused[0].getAttribute("aria-label")).toBe("Sources")

        const homeButton = container.querySelector("button[aria-label='Home']")
        const homeLabel = homeButton?.children[1]
        expect(homeLabel?.getAttribute("aria-hidden")).toBe("false")
        expect(homeLabel?.className).toContain("opacity-100")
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
        const sourcesButton = container.querySelector("button[aria-label='Sources']")
        expect(sourcesButton?.textContent).toContain("2")
        expect(sourcesButton?.querySelector('[aria-label="2 sources"]')).toBeNull()
    })

    it("floats icons over the backdrop with a hidden scrim when collapsed", () => {
        focusZone.value = "content"
        sources.value = [
            {
                id: "src-1",
                name: "Primary",
                kind: "m3u",
                source: "url",
            },
        ]
        const { container } = render(<Sidebar />)

        const scrim = container.querySelector("[data-expanded]")
        expect(scrim?.getAttribute("data-expanded")).toBe("false")
        expect(scrim?.className).toContain("opacity-0")

        const rail = container.querySelector("aside > div:not([aria-hidden])")
        expect(rail?.className).toContain("w-[96px]")

        const homeButton = container.querySelector("button[aria-label='Home']")
        expect(homeButton?.getAttribute("title")).toBe("Home")
        const homeLabel = homeButton?.children[1]
        expect(homeLabel?.getAttribute("aria-hidden")).toBe("true")
        expect(homeLabel?.className).toContain("opacity-0")

        const sourcesButton = container.querySelector("button[aria-label='Sources']")
        expect(sourcesButton?.querySelector('[aria-label="1 sources"]')).not.toBeNull()
    })

    it("shows the active theme label and Web engine status", () => {
        const { getByText } = render(<Sidebar />)

        expect(getByText("Midnight")).not.toBeNull()
        expect(getByText("Web")).not.toBeNull()
    })

    it("updates the brand logo when the active theme changes", async () => {
        const { container } = render(<Sidebar />)
        const logo = container.querySelector('img[alt="VexonTV"]')
        expect(logo?.getAttribute("src")).toBe(activeThemeMeta.value.logo)
        const midnightSrc = logo?.getAttribute("src")

        themeId.value = "amber"
        await waitFor(() => {
            expect(logo?.getAttribute("src")).toBe(activeThemeMeta.value.logo)
        })
        expect(logo?.getAttribute("src")).not.toBe(midnightSrc)
    })

    it("navigates and moves focus to content when clicking a nav item", () => {
        const { getByText } = render(<Sidebar />)

        fireEvent.click(getByText("Home"))

        expect(activeRoute.value).toBe("home")
        expect(focusZone.value).toBe("content")
        expect(sidebarIndex.value).toBe(0)
    })

    it("does not render a desktop pin/collapse button", () => {
        const { queryByLabelText } = render(<Sidebar />)

        expect(queryByLabelText("Pin sidebar")).toBeNull()
        expect(queryByLabelText("Unpin sidebar")).toBeNull()
    })

    it("expands on hover", () => {
        focusZone.value = "content"
        const { container } = render(<Sidebar />)

        const rail = container.querySelector("aside > div:not([aria-hidden])")
        fireEvent.mouseEnter(rail as Element)
        expect(sidebarHovered.value).toBe(true)

        fireEvent.mouseLeave(rail as Element)
        expect(sidebarHovered.value).toBe(false)
    })
})
