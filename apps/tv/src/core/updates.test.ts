import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
    APP_VERSION,
    availableUpdate,
    checkForUpdate,
    closeUpdateModal,
    compareVersions,
    openUpdateModal,
    RELEASES_PAGE_URL,
    resetUpdateState,
    UPDATE_CACHE_KEY,
    UPDATE_CACHE_TTL_MS,
    updateChecking,
    updateModalOpen,
    type UpdateInfo,
} from "./updates"

const RELEASES_URL = "https://api.github.com/repos/DvzZDev/VexonTV/releases?per_page=10"
const LATEST_URL = "https://api.github.com/repos/DvzZDev/VexonTV/releases/latest"

function jsonResponse(data: unknown, status = 200): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: () => Promise.resolve(data),
    } as unknown as Response
}

function invalidJsonResponse(status = 200): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: () => Promise.reject(new SyntaxError("Unexpected token")),
    } as unknown as Response
}

function release(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        tag_name: "v2.0.0-beta.0",
        name: "VexonTV 2.0.0-beta.0",
        html_url: "https://github.com/DvzZDev/VexonTV/releases/tag/v2.0.0-beta.0",
        body: "Fixes and improvements",
        published_at: "2026-01-01T00:00:00Z",
        prerelease: true,
        draft: false,
        assets: [],
        ...overrides,
    }
}

function cacheEntry(
    currentVersion: string,
    latest: UpdateInfo | null,
    checkedAt = Date.now(),
): string {
    return JSON.stringify({ checkedAt, currentVersion, latest })
}

const SAMPLE_INFO: UpdateInfo = {
    version: "2.0.0-beta.0",
    tagName: "v2.0.0-beta.0",
    name: "VexonTV 2.0.0-beta.0",
    url: "https://github.com/DvzZDev/VexonTV/releases/tag/v2.0.0-beta.0",
    notes: "Fixes and improvements",
    publishedAt: "2026-01-01T00:00:00Z",
    prerelease: true,
    assetName: null,
}

describe("compareVersions", () => {
    it("returns 0 for equal versions", () => {
        expect(compareVersions("2.0.0", "2.0.0")).toBe(0)
        expect(compareVersions("v2.0.0", "2.0.0")).toBe(0)
        expect(compareVersions("2.0.0-alpha.0", "v2.0.0-alpha.0")).toBe(0)
    })

    it("compares major, minor and patch numerically", () => {
        expect(compareVersions("2.0.0", "1.9.9")).toBe(1)
        expect(compareVersions("1.9.9", "2.0.0")).toBe(-1)
        expect(compareVersions("2.1.0", "2.0.9")).toBe(1)
        expect(compareVersions("2.0.10", "2.0.2")).toBe(1)
    })

    it("accepts a leading v/V and ignores build metadata", () => {
        expect(compareVersions("v2.1.0", "2.0.0")).toBe(1)
        expect(compareVersions("V2.1.0", "2.1.0")).toBe(0)
        expect(compareVersions("2.0.0+abc123", "2.0.0")).toBe(0)
        expect(compareVersions("2.0.0-beta.0+abc", "2.0.0-beta.0")).toBe(0)
    })

    it("orders prereleases per SemVer", () => {
        expect(compareVersions("2.0.0-alpha.0", "2.0.0-alpha.1")).toBe(-1)
        expect(compareVersions("2.0.0-alpha.1", "2.0.0-alpha.10")).toBe(-1)
        expect(compareVersions("2.0.0-alpha.10", "2.0.0-beta.0")).toBe(-1)
        expect(compareVersions("2.0.0-beta.0", "2.0.0")).toBe(-1)
        expect(compareVersions("2.0.0", "2.0.0-beta.0")).toBe(1)
        expect(compareVersions("1.9.9", "2.0.0-alpha.0")).toBe(-1)
        expect(compareVersions("2.0.0-alpha.0", "1.9.9")).toBe(1)
    })

    it("orders numeric identifiers below alphanumeric ones", () => {
        expect(compareVersions("2.0.0-1", "2.0.0-alpha")).toBe(-1)
        expect(compareVersions("2.0.0-alpha", "2.0.0-1")).toBe(1)
        expect(compareVersions("2.0.0-2", "2.0.0-10")).toBe(-1)
        expect(compareVersions("2.0.0-alpha", "2.0.0-beta")).toBe(-1)
    })

    it("treats a shorter prerelease prefix as lower", () => {
        expect(compareVersions("2.0.0-alpha", "2.0.0-alpha.1")).toBe(-1)
        expect(compareVersions("2.0.0-alpha.1", "2.0.0-alpha")).toBe(1)
    })

    it("returns null for invalid strings", () => {
        expect(compareVersions("", "2.0.0")).toBeNull()
        expect(compareVersions("2.0", "2.0.0")).toBeNull()
        expect(compareVersions("2.0.0.1", "2.0.0")).toBeNull()
        expect(compareVersions("2.x.0", "2.0.0")).toBeNull()
        expect(compareVersions("latest", "2.0.0")).toBeNull()
        expect(compareVersions("2.0.0-", "2.0.0")).toBeNull()
        expect(compareVersions("2.0.0-alpha..1", "2.0.0")).toBeNull()
    })
})

describe("update state helpers", () => {
    afterEach(() => {
        resetUpdateState()
    })

    it("opens, closes and resets modal state", () => {
        openUpdateModal()
        expect(updateModalOpen.value).toBe(true)
        closeUpdateModal()
        expect(updateModalOpen.value).toBe(false)
        updateChecking.value = true
        resetUpdateState()
        expect(availableUpdate.value).toBeNull()
        expect(updateModalOpen.value).toBe(false)
        expect(updateChecking.value).toBe(false)
    })
})

describe("checkForUpdate", () => {
    beforeEach(() => {
        localStorage.clear()
        resetUpdateState()
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.useRealTimers()
        resetUpdateState()
    })

    it("uses the releases list for prerelease builds and skips drafts", async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            jsonResponse([
                release({
                    tag_name: "v2.0.0-beta.9",
                    draft: true,
                    body: "draft should be ignored",
                }),
                release({
                    tag_name: "v1.9.9",
                    prerelease: false,
                }),
                release({
                    tag_name: "v2.0.0-beta.0",
                    body: "Beta release notes",
                    assets: [{ name: "source.zip" }, { name: "VexonTV-2.0.0-beta.0.wgt" }],
                }),
            ]),
        )
        vi.stubGlobal("fetch", fetchMock)

        const info = await checkForUpdate()

        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(fetchMock).toHaveBeenCalledWith(RELEASES_URL, {
            headers: { Accept: "application/vnd.github+json" },
            signal: expect.any(AbortSignal),
        })
        expect(info).toMatchObject({
            version: "2.0.0-beta.0",
            tagName: "v2.0.0-beta.0",
            name: "VexonTV 2.0.0-beta.0",
            url: "https://github.com/DvzZDev/VexonTV/releases/tag/v2.0.0-beta.0",
            notes: "Beta release notes",
            publishedAt: "2026-01-01T00:00:00Z",
            prerelease: true,
            assetName: "VexonTV-2.0.0-beta.0.wgt",
        })
        expect(availableUpdate.value).toEqual(info)
        expect(updateChecking.value).toBe(false)
    })

    it("uses the latest endpoint for stable builds and skips prereleases", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(jsonResponse(release({ tag_name: "v2.0.0", prerelease: false })))
        vi.stubGlobal("fetch", fetchMock)

        const info = await checkForUpdate({ force: true, currentVersion: "1.9.9" })

        expect(fetchMock).toHaveBeenCalledWith(LATEST_URL, expect.any(Object))
        expect(info?.version).toBe("2.0.0")
        expect(info?.prerelease).toBe(false)
    })

    it("returns null for equal or older releases and caches null", async () => {
        const stableRelease = release({ tag_name: "v2.0.0", prerelease: false })
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(stableRelease)))
        const stable = await checkForUpdate({ force: true, currentVersion: "2.0.0" })
        expect(stable).toBeNull()
        expect(availableUpdate.value).toBeNull()
        const stableCache = JSON.parse(localStorage.getItem(UPDATE_CACHE_KEY) ?? "null") as {
            currentVersion: string
            latest: UpdateInfo | null
        }
        expect(stableCache.currentVersion).toBe("2.0.0")
        expect(stableCache.latest).toBeNull()

        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(jsonResponse([release({ tag_name: "v1.9.9" })])),
        )
        const pre = await checkForUpdate({ force: true, currentVersion: "2.0.0-alpha.0" })
        expect(pre).toBeNull()
        expect(availableUpdate.value).toBeNull()
    })

    it("returns a fresh cached update without fetching", async () => {
        localStorage.setItem(UPDATE_CACHE_KEY, cacheEntry(APP_VERSION, SAMPLE_INFO))
        const fetchMock = vi.fn()
        vi.stubGlobal("fetch", fetchMock)

        const info = await checkForUpdate()

        expect(fetchMock).not.toHaveBeenCalled()
        expect(info).toEqual(SAMPLE_INFO)
        expect(availableUpdate.value).toEqual(SAMPLE_INFO)
        expect(updateChecking.value).toBe(false)
    })

    it("returns null when a fresh cache has no newer release", async () => {
        localStorage.setItem(UPDATE_CACHE_KEY, cacheEntry(APP_VERSION, null))
        const fetchMock = vi.fn()
        vi.stubGlobal("fetch", fetchMock)

        const info = await checkForUpdate()

        expect(info).toBeNull()
        expect(availableUpdate.value).toBeNull()
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it("refetches when the cache is stale, future-dated or version-mismatched", async () => {
        const fresh = SAMPLE_INFO
        const cases = [
            cacheEntry(APP_VERSION, fresh, Date.now() - UPDATE_CACHE_TTL_MS - 1),
            cacheEntry(APP_VERSION, fresh, Date.now() + 60_000),
            cacheEntry("1.0.0", fresh),
        ]
        for (const raw of cases) {
            resetUpdateState()
            localStorage.setItem(UPDATE_CACHE_KEY, raw)
            const fetchMock = vi
                .fn()
                .mockResolvedValue(jsonResponse([release({ tag_name: "v2.0.0-beta.1" })]))
            vi.stubGlobal("fetch", fetchMock)

            const info = await checkForUpdate()

            expect(fetchMock).toHaveBeenCalledTimes(1)
            expect(info?.version).toBe("2.0.0-beta.1")
        }
    })

    it("bypasses a fresh cache when force is true", async () => {
        localStorage.setItem(UPDATE_CACHE_KEY, cacheEntry(APP_VERSION, null))
        const fetchMock = vi
            .fn()
            .mockResolvedValue(jsonResponse([release({ tag_name: "v2.0.0-beta.1" })]))
        vi.stubGlobal("fetch", fetchMock)

        const info = await checkForUpdate({ force: true })

        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(info?.version).toBe("2.0.0-beta.1")
    })

    it("fails silently on network errors without overwriting cache or state", async () => {
        const cachedRaw = cacheEntry(APP_VERSION, null)
        localStorage.setItem(UPDATE_CACHE_KEY, cachedRaw)
        availableUpdate.value = SAMPLE_INFO
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))

        const info = await checkForUpdate({ force: true })

        expect(info).toEqual(SAMPLE_INFO)
        expect(availableUpdate.value).toEqual(SAMPLE_INFO)
        expect(localStorage.getItem(UPDATE_CACHE_KEY)).toBe(cachedRaw)
        expect(updateChecking.value).toBe(false)
    })

    it("fails silently on non-OK HTTP statuses such as 403 rate limits", async () => {
        availableUpdate.value = SAMPLE_INFO
        localStorage.setItem(UPDATE_CACHE_KEY, cacheEntry(APP_VERSION, null))
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({}, 403)))

        const info = await checkForUpdate({ force: true })

        expect(info).toEqual(SAMPLE_INFO)
        expect(availableUpdate.value).toEqual(SAMPLE_INFO)
    })

    it("fails silently on invalid JSON or an unexpected payload shape", async () => {
        availableUpdate.value = SAMPLE_INFO
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(invalidJsonResponse()))
        expect(await checkForUpdate({ force: true })).toEqual(SAMPLE_INFO)

        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ message: "not array" })))
        expect(await checkForUpdate({ force: true })).toEqual(SAMPLE_INFO)
    })

    it("times out after 10 seconds and fails silently", async () => {
        vi.useFakeTimers()
        const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
            return new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))
            })
        })
        vi.stubGlobal("fetch", fetchMock)

        const pending = checkForUpdate({ force: true })
        expect(updateChecking.value).toBe(true)
        await vi.advanceTimersByTimeAsync(10_000)
        const result = await pending

        expect(result).toBeNull()
        expect(updateChecking.value).toBe(false)
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it("prefers the .wgt asset and falls back to the first asset", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(
                jsonResponse([
                    release({
                        tag_name: "v2.0.0-beta.1",
                        assets: [{ name: "source.zip" }, { name: "app.wgt" }],
                    }),
                ]),
            ),
        )
        expect((await checkForUpdate({ force: true }))?.assetName).toBe("app.wgt")

        resetUpdateState()
        localStorage.clear()
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValue(
                    jsonResponse([
                        release({ tag_name: "v2.0.0-beta.1", assets: [{ name: "a.zip" }] }),
                    ]),
                ),
        )
        expect((await checkForUpdate({ force: true }))?.assetName).toBe("a.zip")
    })

    it("rejects non-https release URLs and falls back to the releases page", async () => {
        const urls = ["http://example.com/release", "javascript:alert(1)", "https://[bad"]
        for (const htmlUrl of urls) {
            resetUpdateState()
            localStorage.clear()
            vi.stubGlobal(
                "fetch",
                vi.fn().mockResolvedValue(jsonResponse([release({ html_url: htmlUrl })])),
            )
            const info = await checkForUpdate({ force: true })
            expect(info?.url).toBe(RELEASES_PAGE_URL)
        }
    })

    it("caps long release notes at 500 characters and cleans light markdown", async () => {
        const longBody = `## Notes\n\n${"a".repeat(1000)}`
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(jsonResponse([release({ body: longBody })])),
        )

        const info = await checkForUpdate({ force: true })

        expect(info?.notes.length).toBeLessThanOrEqual(500)
        expect(info?.notes.endsWith("...")).toBe(true)
        expect(info?.notes.startsWith("Notes")).toBe(true)
    })

    it("deduplicates concurrent calls while a check is in flight", async () => {
        let resolveFetch: (value: Response) => void = () => {}
        const fetchMock = vi.fn(
            () =>
                new Promise<Response>((resolve) => {
                    resolveFetch = resolve
                }),
        )
        vi.stubGlobal("fetch", fetchMock)

        const first = checkForUpdate({ force: true })
        const second = checkForUpdate({ force: true })

        expect(updateChecking.value).toBe(true)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(second).toBe(first)

        resolveFetch(jsonResponse([release({ tag_name: "v2.0.0-beta.1" })]))
        const [a, b] = await Promise.all([first, second])

        expect(a?.version).toBe("2.0.0-beta.1")
        expect(b?.version).toBe("2.0.0-beta.1")
        expect(updateChecking.value).toBe(false)
    })
})
