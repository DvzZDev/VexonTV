import { cleanup, fireEvent, render } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { contentFocus, focusZone } from "../core/focus"
import { AUTOPLAY_LAST_KEY, autoplayLast, displayMethod, resetLibraryState } from "../core/library"
import { activeRoute } from "../core/routes"
import { sources } from "../core/sources"
import { APP_VERSION } from "../core/updates"
import { backdropEnabled, themeId } from "../theme/themes"
import { SettingsScreen } from "./SettingsScreen"

vi.mock("../core/player", () => ({
    player: {
        hardware: vi.fn(() => false),
        setDisplayMethod: vi.fn(),
    },
}))

describe("SettingsScreen", () => {
    beforeEach(() => {
        localStorage.clear()
        delete document.body.dataset.theme
        resetLibraryState()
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
        const { getAllByRole, getByRole } = render(<SettingsScreen />)

        const toggle = getByRole("button", { name: "On" })
        expect(toggle.getAttribute("aria-pressed")).toBe("true")

        fireEvent.click(toggle)

        expect(backdropEnabled.value).toBe(false)
        const offToggles = getAllByRole("button", { name: "Off" })
        expect(offToggles).toHaveLength(2)
        expect(offToggles.every((el) => el.getAttribute("aria-pressed") === "false")).toBe(true)
    })

    it("displays the playback engine fallback status", () => {
        const { getByText } = render(<SettingsScreen />)

        expect(getByText("<video> fallback")).toBeTruthy()
    })

    it("displays the app version from package.json", () => {
        const { getByText } = render(<SettingsScreen />)

        expect(getByText(`VexonTV v${APP_VERSION}`)).toBeTruthy()
    })

    it("toggles autoplay last channel", () => {
        const { getAllByRole, getByRole } = render(<SettingsScreen />)

        const toggle = getByRole("button", { name: "Off" })
        expect(toggle.getAttribute("aria-pressed")).toBe("false")

        fireEvent.click(toggle)

        expect(autoplayLast.value).toBe(true)
        expect(localStorage.getItem(AUTOPLAY_LAST_KEY)).toBe("true")
        expect(getAllByRole("button", { name: "On" })).toHaveLength(2)
    })

    it("selects a video aspect ratio", () => {
        const { getByRole } = render(<SettingsScreen />)

        const fit = getByRole("button", { name: "Fit" })
        const stretch = getByRole("button", { name: "Stretch" })
        const fill = getByRole("button", { name: "Fill" })
        expect(fit.getAttribute("aria-pressed")).toBe("true")

        fireEvent.click(stretch)
        expect(displayMethod.value).toBe("PLAYER_DISPLAY_MODE_FULL_SCREEN")
        expect(stretch.getAttribute("aria-pressed")).toBe("true")

        fireEvent.click(fill)
        expect(displayMethod.value).toBe("PLAYER_DISPLAY_MODE_CROPPED_FULL_SCREEN")
        expect(fill.getAttribute("aria-pressed")).toBe("true")
    })
})
