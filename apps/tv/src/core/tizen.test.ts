import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { recoverSavedVolume, restorePreviewAudio, silencePreviewAudio } from "./tizen"

describe("tizen preview audio control", () => {
    const originalTizen = (globalThis as { tizen?: unknown }).tizen

    beforeEach(() => {
        localStorage.clear()
        document.body.innerHTML = ""
    })

    afterEach(() => {
        if (originalTizen === undefined) {
            delete (globalThis as { tizen?: unknown }).tizen
        } else {
            ;(globalThis as { tizen?: unknown }).tizen = originalTizen
        }
    })

    it("mutes and unmutes the HTML5 video element when tvaudiocontrol is absent", () => {
        delete (globalThis as { tizen?: unknown }).tizen
        const video = document.createElement("video")
        video.id = "videoPlayer"
        document.body.appendChild(video)

        silencePreviewAudio()
        expect(video.muted).toBe(true)

        restorePreviewAudio()
        expect(video.muted).toBe(false)
    })

    it("drops TV volume to 0 without setMute and restores the saved volume cleanly", () => {
        let currentVolume = 18
        const setVolume = vi.fn((next: number) => {
            currentVolume = next
        })
        const setMute = vi.fn()
        ;(globalThis as { tizen?: unknown }).tizen = {
            tvaudiocontrol: {
                getVolume: () => currentVolume,
                setVolume,
                setMute,
            },
        }

        silencePreviewAudio()
        expect(setMute).not.toHaveBeenCalled()
        expect(setVolume).toHaveBeenCalledWith(0)
        expect(currentVolume).toBe(0)
        expect(localStorage.getItem("vexontv.prevVolume")).toBe("18")

        // Calling silence again while volume is already 0 must not overwrite the saved volume.
        silencePreviewAudio()
        expect(localStorage.getItem("vexontv.prevVolume")).toBe("18")

        restorePreviewAudio()
        expect(setVolume).toHaveBeenLastCalledWith(18)
        expect(currentVolume).toBe(18)
        expect(localStorage.getItem("vexontv.prevVolume")).toBeNull()
    })

    it("does not overwrite a manual volume change made while preview was silenced", () => {
        let currentVolume = 20
        const setVolume = vi.fn((next: number) => {
            currentVolume = next
        })
        ;(globalThis as { tizen?: unknown }).tizen = {
            tvaudiocontrol: {
                getVolume: () => currentVolume,
                setVolume,
            },
        }

        silencePreviewAudio()
        expect(currentVolume).toBe(0)

        // User turns volume up on the physical remote.
        currentVolume = 28
        setVolume.mockClear()

        restorePreviewAudio()
        expect(setVolume).not.toHaveBeenCalled()
        expect(currentVolume).toBe(28)
        expect(localStorage.getItem("vexontv.prevVolume")).toBeNull()
    })

    it("recovers a persisted volume after an abrupt restart while volume is still 0", () => {
        let currentVolume = 0
        const setVolume = vi.fn((next: number) => {
            currentVolume = next
        })
        localStorage.setItem("vexontv.prevVolume", "24")
        ;(globalThis as { tizen?: unknown }).tizen = {
            tvaudiocontrol: {
                getVolume: () => currentVolume,
                setVolume,
            },
        }

        recoverSavedVolume()
        expect(setVolume).toHaveBeenCalledWith(24)
        expect(currentVolume).toBe(24)
        expect(localStorage.getItem("vexontv.prevVolume")).toBeNull()
    })
})
