import { render, waitFor } from "@testing-library/preact"
import { h } from "preact"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Backdrop } from "../components/Backdrop"
import { backdropEnabled, initTheme, setTheme, themeId, toggleBackdrop } from "./themes"

describe("themes", () => {
    beforeEach(() => {
        localStorage.clear()
        delete document.body.dataset.theme
        themeId.value = "midnight"
        backdropEnabled.value = true
    })

    afterEach(() => {
        localStorage.clear()
        delete document.body.dataset.theme
    })

    it("initializes midnight theme and backdrop by default", () => {
        initTheme()

        expect(themeId.value).toBe("midnight")
        expect(backdropEnabled.value).toBe(true)
        expect(document.body.dataset.theme).toBe("midnight")
    })

    it("sets theme, updates body dataset and persists to localStorage", () => {
        setTheme("aurora")

        expect(themeId.value).toBe("aurora")
        expect(document.body.dataset.theme).toBe("aurora")
        expect(localStorage.getItem("vexon.theme")).toBe(JSON.stringify("aurora"))
    })

    it("restores persisted theme and backdrop on init", () => {
        localStorage.setItem("vexon.theme", JSON.stringify("amber"))
        localStorage.setItem("vexon.backdrop", JSON.stringify(false))

        initTheme()

        expect(themeId.value).toBe("amber")
        expect(backdropEnabled.value).toBe(false)
        expect(document.body.dataset.theme).toBe("amber")
    })

    it("falls back to midnight for invalid stored theme", () => {
        localStorage.setItem("vexon.theme", JSON.stringify("neon"))

        initTheme()

        expect(themeId.value).toBe("midnight")
        expect(document.body.dataset.theme).toBe("midnight")
    })

    it("toggles and persists backdrop state", () => {
        toggleBackdrop()
        expect(backdropEnabled.value).toBe(false)
        expect(localStorage.getItem("vexon.backdrop")).toBe("false")

        toggleBackdrop(true)
        expect(backdropEnabled.value).toBe(true)
        expect(localStorage.getItem("vexon.backdrop")).toBe("true")

        toggleBackdrop(false)
        expect(backdropEnabled.value).toBe(false)
    })

    it("hides #backdrop when backdropEnabled is toggled off", async () => {
        const { container } = render(h(Backdrop, null))
        const backdrop = container.querySelector("#backdrop")
        expect(backdrop).not.toBeNull()
        expect(backdrop?.hasAttribute("hidden")).toBe(false)

        toggleBackdrop(false)
        await waitFor(() => expect(backdrop?.hasAttribute("hidden")).toBe(true))

        toggleBackdrop(true)
        await waitFor(() => expect(backdrop?.hasAttribute("hidden")).toBe(false))
    })
})
