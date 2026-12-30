import { beforeEach, describe, expect, it, vi } from "vitest"
import {
    AUTOPLAY_LAST_KEY,
    autoplayLast,
    cycleDisplayMethod,
    DISPLAY_METHOD_KEY,
    displayMethod,
    favorites,
    FAVORITES_KEY,
    initLibrary,
    isFavorite,
    lastPlayed,
    recents,
    RECENTS_KEY,
    recordRecent,
    resetLibraryState,
    setAutoplayLast,
    setDisplayMethodPref,
    toggleAutoplayLast,
    toggleFavorite,
} from "./library"
import { player } from "./player"
import { LEGACY_STORAGE_KEYS } from "./tizen"

vi.mock("./player", () => ({
    player: {
        setDisplayMethod: vi.fn(),
    },
}))

const ch1 = { name: "News 1", group: "News", logo: "", url: "http://example.com/1.ts" }
const ch2 = { name: "Sport 2", group: "Sports", logo: "", url: "http://example.com/2.ts" }

describe("library", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        localStorage.clear()
        resetLibraryState()
    })

    it("migrates legacy favorites and recents keys once", () => {
        localStorage.setItem(
            LEGACY_STORAGE_KEYS.favorites,
            JSON.stringify([{ listId: "s1", name: "Old Fav", group: "TV", url: "http://a/1.ts" }]),
        )
        localStorage.setItem(
            LEGACY_STORAGE_KEYS.recent,
            JSON.stringify([{ listId: "s2", name: "Old Rec", group: "TV", url: "http://b/2.ts" }]),
        )

        initLibrary()

        expect(favorites.value).toHaveLength(1)
        expect(favorites.value[0].sourceId).toBe("s1")
        expect(recents.value).toHaveLength(1)
        expect(recents.value[0].sourceId).toBe("s2")
        expect(localStorage.getItem(FAVORITES_KEY)).not.toBeNull()
        expect(localStorage.getItem(RECENTS_KEY)).not.toBeNull()
    })

    it("toggles cross-source favorites", () => {
        expect(toggleFavorite("src-a", ch1)).toBe(true)
        expect(toggleFavorite("src-b", ch1)).toBe(true)
        expect(isFavorite("src-a", ch1)).toBe(true)
        expect(isFavorite("src-b", ch1)).toBe(true)
        expect(favorites.value).toHaveLength(2)

        expect(toggleFavorite("src-a", ch1)).toBe(false)
        expect(isFavorite("src-a", ch1)).toBe(false)
        expect(isFavorite("src-b", ch1)).toBe(true)
    })

    it("records recents deduped and persists lastPlayed", () => {
        recordRecent("src-a", ch1)
        recordRecent("src-a", ch2)
        recordRecent("src-a", ch1)

        expect(recents.value).toHaveLength(2)
        expect(recents.value[0].channel.name).toBe("News 1")
        expect(lastPlayed.value?.sourceId).toBe("src-a")
        expect(lastPlayed.value?.channel.name).toBe("News 1")
    })

    it("persists and cycles display method across AVPlay and body data attribute", () => {
        setDisplayMethodPref("PLAYER_DISPLAY_MODE_FULL_SCREEN")
        expect(displayMethod.value).toBe("PLAYER_DISPLAY_MODE_FULL_SCREEN")
        expect(document.body.dataset.display).toBe("stretch")
        expect(player.setDisplayMethod).toHaveBeenCalledWith("PLAYER_DISPLAY_MODE_FULL_SCREEN")
        expect(localStorage.getItem(DISPLAY_METHOD_KEY)).toBe(
            JSON.stringify("PLAYER_DISPLAY_MODE_FULL_SCREEN"),
        )

        expect(cycleDisplayMethod()).toBe("PLAYER_DISPLAY_MODE_CROPPED_FULL_SCREEN")
        expect(document.body.dataset.display).toBe("crop")

        expect(cycleDisplayMethod()).toBe("PLAYER_DISPLAY_MODE_LETTER_BOX")
        expect(document.body.dataset.display).toBe("fit")
    })

    it("persists, toggles, loads and resets autoplayLast", () => {
        expect(autoplayLast.value).toBe(false)

        setAutoplayLast(true)
        expect(autoplayLast.value).toBe(true)
        expect(localStorage.getItem(AUTOPLAY_LAST_KEY)).toBe("true")

        expect(toggleAutoplayLast()).toBe(false)
        expect(autoplayLast.value).toBe(false)
        expect(localStorage.getItem(AUTOPLAY_LAST_KEY)).toBe("false")

        localStorage.setItem(AUTOPLAY_LAST_KEY, "true")
        resetLibraryState()
        expect(autoplayLast.value).toBe(false)

        initLibrary()
        expect(autoplayLast.value).toBe(true)

        resetLibraryState()
        expect(autoplayLast.value).toBe(false)
    })
})
