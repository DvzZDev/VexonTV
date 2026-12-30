import { render } from "@testing-library/preact"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { App } from "./app"
import { player } from "./core/player"
import { resetSourcesState } from "./core/sources"

vi.mock("./core/player", () => ({
    player: {
        init: vi.fn(),
        stop: vi.fn(),
        setDisplayMethod: vi.fn(),
        hardware: vi.fn(() => false),
    },
}))

describe("App", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        localStorage.clear()
        delete document.body.dataset.theme
        resetSourcesState()
    })

    it("mounts cleanly, preserves player surfaces, and renders shell with backdrop", () => {
        const { container } = render(<App />)

        const surface = container.querySelector("#avPlayer")
        expect(surface).not.toBeNull()
        expect(surface?.tagName).toBe("OBJECT")
        expect(surface?.getAttribute("type")).toBe("application/avplayer")
        expect(surface?.hasAttribute("hidden")).toBe(true)

        const video = container.querySelector("#videoPlayer")
        expect(video).not.toBeNull()
        expect(video?.tagName).toBe("VIDEO")
        expect(video?.hasAttribute("hidden")).toBe(false)

        expect(container.querySelector("#backdrop")).not.toBeNull()
        expect(container.querySelector("#shell")).not.toBeNull()
        expect(document.body.dataset.theme).toBe("midnight")

        const navButtons = container.querySelectorAll(
            "aside button[aria-current], aside nav button",
        )
        expect(navButtons.length).toBe(5)

        expect(player.init).toHaveBeenCalledTimes(1)
    })
})
