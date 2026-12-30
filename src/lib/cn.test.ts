import { describe, expect, it } from "vitest"
import { cn } from "./cn"

describe("cn", () => {
    it("merges conditional classes", () => {
        expect(cn("base", { active: true, disabled: false })).toBe("base active")
    })

    it("filters falsy values", () => {
        expect(cn("a", false, null, undefined, 0, "", "b")).toBe("a b")
    })

    it("resolves Tailwind conflicts", () => {
        expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4")
    })
})
