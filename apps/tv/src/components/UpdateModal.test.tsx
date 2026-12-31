import { cleanup, fireEvent, render } from "@testing-library/preact"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { focusZone, handleRemoteKey, modalOpen } from "../core/focus"
import { APP_VERSION, type UpdateInfo } from "../core/updates"
import { UpdateModal } from "./UpdateModal"

const baseUpdate: UpdateInfo = {
    version: "2.1.0",
    tagName: "v2.1.0",
    name: "VexonTV 2.1.0",
    url: "https://github.com/DvzZDev/VexonTV/releases/tag/v2.1.0",
    notes: "- Faster zapping\n- Refreshed sidebar",
    publishedAt: "2026-01-01T00:00:00Z",
    prerelease: false,
    assetName: "VexonTV.wgt",
}

function remoteKey(key: string, keyCode?: number) {
    handleRemoteKey(
        new KeyboardEvent("keydown", {
            key,
            keyCode,
            bubbles: true,
            cancelable: true,
        }),
    )
}

describe("UpdateModal", () => {
    afterEach(() => {
        cleanup()
    })

    beforeEach(() => {
        focusZone.value = "sidebar"
        modalOpen.value = false
    })

    it("renders nothing when closed", () => {
        const { queryByRole } = render(
            <UpdateModal open={false} update={baseUpdate} onClose={vi.fn()} />,
        )

        expect(queryByRole("dialog")).toBeNull()
    })

    it("renders nothing and does not grab focus when the update is null", () => {
        const { queryByRole } = render(<UpdateModal open update={null} onClose={vi.fn()} />)

        expect(queryByRole("dialog")).toBeNull()
        expect(modalOpen.value).toBe(false)
        expect(focusZone.value).toBe("sidebar")
    })

    it("shows version info, prerelease badge, notes, QR code and Tizen guidance", () => {
        const { container, getByRole, getByText, getByTestId } = render(
            <UpdateModal open update={{ ...baseUpdate, prerelease: true }} onClose={vi.fn()} />,
        )

        expect(getByRole("dialog", { name: "Update available" })).not.toBeNull()
        expect(getByText("Update to v2.1.0")).not.toBeNull()
        expect(getByText("Prerelease")).not.toBeNull()
        expect(getByText(`Installed: v${APP_VERSION}`)).not.toBeNull()
        expect(getByText("Latest: v2.1.0")).not.toBeNull()
        expect(getByTestId("update-notes").textContent).toContain("Faster zapping")
        expect(getByText(/Tizen apps can't auto-install updates/)).not.toBeNull()
        expect(getByText("github.com/DvzZDev/VexonTV/releases/tag/v2.1.0")).not.toBeNull()
        expect(container.querySelector("svg[role='img']")).not.toBeNull()
    })

    it("ignores arrow keys and closes on Back while restoring focus", () => {
        const onClose = vi.fn()
        const { getByRole } = render(<UpdateModal open update={baseUpdate} onClose={onClose} />)

        expect(getByRole("dialog", { name: "Update available" })).not.toBeNull()
        expect(focusZone.value).toBe("modal")

        remoteKey("ArrowUp")
        remoteKey("ArrowDown")
        remoteKey("ArrowLeft")
        remoteKey("ArrowRight")
        expect(onClose).not.toHaveBeenCalled()
        expect(focusZone.value).toBe("modal")

        remoteKey("Escape")
        expect(onClose).toHaveBeenCalledTimes(1)
        expect(focusZone.value).toBe("sidebar")
    })

    it("closes on Enter", () => {
        const onClose = vi.fn()
        render(<UpdateModal open update={baseUpdate} onClose={onClose} />)

        remoteKey("Enter")
        expect(onClose).toHaveBeenCalledTimes(1)
        expect(focusZone.value).toBe("sidebar")
    })

    it("closes when clicking the Close button", () => {
        const onClose = vi.fn()
        const { getByRole } = render(<UpdateModal open update={baseUpdate} onClose={onClose} />)

        fireEvent.click(getByRole("button", { name: "Close" }))
        expect(onClose).toHaveBeenCalledTimes(1)
    })

    it("closes when clicking the scrim", () => {
        const onClose = vi.fn()
        const { getByRole } = render(<UpdateModal open update={baseUpdate} onClose={onClose} />)

        fireEvent.click(getByRole("dialog"))
        expect(onClose).toHaveBeenCalledTimes(1)
    })
})
