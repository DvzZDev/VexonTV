import { computed, signal } from "@preact/signals"
import { readStorage, writeStorage } from "../core/tizen"

export type ThemeId = "midnight" | "obsidian" | "aurora" | "amber"

export type ThemeMeta = {
    id: ThemeId
    label: string
    description: string
    swatch: string
    bgPreview: string
    defaultBackdrop: boolean
}

export const THEMES: ThemeMeta[] = [
    {
        id: "midnight",
        label: "Midnight",
        description: "Deep blue-black canvas with cool ice-blue highlights",
        swatch: "#8ab4f8",
        bgPreview: "#07090d",
        defaultBackdrop: true,
    },
    {
        id: "obsidian",
        label: "Obsidian",
        description: "Pure monochrome black with crisp white focus",
        swatch: "#e4e4e7",
        bgPreview: "#050506",
        defaultBackdrop: true,
    },
    {
        id: "aurora",
        label: "Aurora",
        description: "Teal-tinted dark glass with vivid turquoise accents",
        swatch: "#2dd4bf",
        bgPreview: "#050b0e",
        defaultBackdrop: true,
    },
    {
        id: "amber",
        label: "Amber",
        description: "Warm charcoal with golden amber highlights",
        swatch: "#febc06",
        bgPreview: "#090806",
        defaultBackdrop: true,
    },
]

const THEME_STORAGE_KEY = "vexon.theme"
const BACKDROP_STORAGE_KEY = "vexon.backdrop"

const THEME_IDS = new Set<ThemeId>(THEMES.map((theme) => theme.id))

function isThemeId(value: unknown): value is ThemeId {
    return typeof value === "string" && THEME_IDS.has(value as ThemeId)
}

export const themeId = signal<ThemeId>("midnight")
export const backdropEnabled = signal<boolean>(true)

export const activeThemeMeta = computed(
    () => THEMES.find((theme) => theme.id === themeId.value) ?? THEMES[0],
)

function applyTheme(id: ThemeId): void {
    if (typeof document !== "undefined" && document.body) {
        document.body.dataset.theme = id
    }
}

export function setTheme(id: ThemeId): void {
    const next = isThemeId(id) ? id : "midnight"
    themeId.value = next
    applyTheme(next)
    writeStorage(THEME_STORAGE_KEY, next)
}

export function toggleBackdrop(next?: boolean): void {
    const value = typeof next === "boolean" ? next : !backdropEnabled.value
    backdropEnabled.value = value
    writeStorage(BACKDROP_STORAGE_KEY, value)
}

export function initTheme(): void {
    const savedTheme = readStorage<unknown>(THEME_STORAGE_KEY, "midnight")
    const resolvedTheme: ThemeId = isThemeId(savedTheme) ? savedTheme : "midnight"
    themeId.value = resolvedTheme

    const fallbackBackdrop = activeThemeMeta.value.defaultBackdrop
    const savedBackdrop = readStorage<unknown>(BACKDROP_STORAGE_KEY, fallbackBackdrop)
    backdropEnabled.value = typeof savedBackdrop === "boolean" ? savedBackdrop : fallbackBackdrop

    applyTheme(resolvedTheme)
}
