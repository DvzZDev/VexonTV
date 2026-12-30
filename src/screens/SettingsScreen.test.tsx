import { cleanup, fireEvent, render } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { contentFocus, focusZone } from "../core/focus"
import { activeRoute } from "../core/routes"
import { sources } from "../core/sources"
import { backdropEnabled, themeId } from "../theme/themes"
import { PlaceholderScreen } from "./PlaceholderScreen"
import { SettingsScreen } from "./SettingsScreen"

vi.mock("../core/player", () => ({
    player: {
        hardware: vi.fn(() => false),
    },
}))

describe("SettingsScreen", () => {
    beforeEach(() => {
        localStorage.clear()
        delete document.body.dataset.theme
        themeId.value = "midnight"
        backdropEnabled.value = true
        contentFocus.value = {}
        focusZone.value = "sidebar"
        activeRoute.value = "sources"
        sources.value = []
    })

    afterEach(() => {
        cleanup()
        localStorage.clear()
        delete document.body.dataset.theme
    })

    it("renders all four theme cards", () => {
        const { getByText } = render(<SettingsScreen />)

        for (const label of ["Midnight", "Obsidian", "Aurora", "Amber"]) {
            expect(getByText(label)).toBeTruthy()
        }
    })

    it("selects a theme on card click and updates body dataset", () => {
        const { getByRole } = render(<SettingsScreen />)

        fireEvent.click(getByRole("button", { name: /Aurora/ }))

        expect(themeId.value).toBe("aurora")
        expect(document.body.dataset.theme).toBe("aurora")
    })

    it("toggles the atmospheric backdrop on click", () => {
        const { getByRole } = render(<SettingsScreen />)

        const toggle = getByRole("button", { name: "On" })
        expect(toggle.getAttribute("aria-pressed")).toBe("true")

        fireEvent.click(toggle)

        expect(backdropEnabled.value).toBe(false)
        const offToggle = getByRole("button", { name: "Off" })
        expect(offToggle.getAttribute("aria-pressed")).toBe("false")
    })

    it("displays the playback engine fallback status", () => {
        const { getByText } = render(<SettingsScreen />)

        expect(getByText("<video> fallback")).toBeTruthy()
    })
})

describe("PlaceholderScreen", () => {
    beforeEach(() => {
        contentFocus.value = {}
        focusZone.value = "sidebar"
        activeRoute.value = "sources"
        sources.value = []
    })

    afterEach(() => {
        cleanup()
    })

    it("renders the route title and navigates to sources on CTA click", () => {
        const { getByRole, getByText } = render(<PlaceholderScreen route="tv" />)

        expect(getByText("Live TV")).toBeTruthy()

        fireEvent.click(getByRole("button", { name: "Go to Sources" }))

        expect(activeRoute.value).toBe("sources")
        expect(focusZone.value).toBe("content")
    })
})
