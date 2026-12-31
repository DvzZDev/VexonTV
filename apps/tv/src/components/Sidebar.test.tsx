import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
    focusZone,
    handleRemoteKey,
    sidebarHovered,
    sidebarIndex,
    sidebarPinned,
} from "../core/focus"
import { activeRoute, NAV_ITEMS } from "../core/routes"
import { resetSourcesState, sources } from "../core/sources"
import {
    availableUpdate,
    resetUpdateState,
    updateModalOpen,
    type UpdateInfo,
} from "../core/updates"
import { activeThemeMeta, themeId } from "../theme/themes"
import { Sidebar } from "./Sidebar"

vi.mock("../core/player", () => ({
    player: {
        hardware: vi.fn(() => false),
    },
}))

function makeUpdate(version = "2.1.0"): UpdateInfo {
    return {
        version,
        tagName: `v${version}`,
        name: `VexonTV ${version}`,
        url: `https://github.com/DvzZDev/VexonTV/releases/tag/v${version}`,
        notes: "- Faster zapping",
        publishedAt: "2026-01-01T00:00:00Z",
        prerelease: false,
        assetName: "VexonTV.wgt",
    }
}

function remoteKey(key: string, keyCode?: number) {
    act(() => {
        handleRemoteKey(
            new KeyboardEvent("keydown", {
                key,
                keyCode,
                bubbles: true,
                cancelable: true,
            }),
        )
    })
}

function resetState() {
    activeRoute.value = "sources"
    focusZone.value = "sidebar"
    sidebarIndex.value = NAV_ITEMS.findIndex((item) => item.id === "sources")
    sidebarPinned.value = false
    sidebarHovered.value = false
    themeId.value = "midnight"
    resetSourcesState()
    resetUpdateState()
}

describe("Sidebar", () => {
    afterEach(() => {
        cleanup()
    })

    beforeEach(() => {
        vi.clearAllMocks()
        resetState()
    })

    it("renders the brand logo and all four nav items expanded", () => {
        const { container, getByText } = render(<Sidebar />)

        expect(container.querySelector('img[alt="VexonTV"]')).not.toBeNull()

        for (const label of ["Home", "Live TV", "Sources", "Settings"]) {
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

    it("does not render an update warning when no update is available", () => {
        const { queryByTestId } = render(<Sidebar />)

        expect(queryByTestId("sidebar-update-warning")).toBeNull()
    })

    it("renders the update warning with version and opens the modal on click", () => {
        availableUpdate.value = makeUpdate("2.1.0")
        const { getByTestId, getByText } = render(<Sidebar />)

        const warning = getByTestId("sidebar-update-warning")
        expect(warning.getAttribute("aria-label")).toBe("Update available: v2.1.0")
        expect(getByText("Update available")).not.toBeNull()
        expect(getByText("v2.1.0")).not.toBeNull()

        fireEvent.click(warning)
        expect(updateModalOpen.value).toBe(true)
    })

    it("moves D-pad focus to and from the update warning and opens it on Enter", () => {
        availableUpdate.value = makeUpdate("2.1.0")
        sidebarIndex.value = NAV_ITEMS.length - 1
        const { container, getByTestId } = render(<Sidebar />)
        const settings = container.querySelector("button[aria-label='Settings']") as HTMLElement
        const warning = getByTestId("sidebar-update-warning")

        expect(settings.getAttribute("data-focused")).toBe("true")

        remoteKey("ArrowDown", 40)
        expect(warning.getAttribute("data-focused")).toBe("true")
        expect(settings.getAttribute("data-focused")).toBeNull()

        remoteKey("ArrowUp", 38)
        expect(settings.getAttribute("data-focused")).toBe("true")
        expect(warning.getAttribute("data-focused")).toBeNull()

        remoteKey("ArrowDown", 40)
        remoteKey("Enter", 13)
        expect(updateModalOpen.value).toBe(true)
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
