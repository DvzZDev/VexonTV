export const REMOTE_KEYS = {
    LEFT: 37,
    UP: 38,
    RIGHT: 39,
    DOWN: 40,
    ENTER: 13,
    BACK: 10009,
    RED: 403,
    GREEN: 404,
    YELLOW: 405,
    BLUE: 406,
    CH_UP: 427,
    CH_DOWN: 428,
    PLAY_PAUSE: 10252,
    PLAY: 415,
    PAUSE: 19,
    STOP: 413,
} as const

const TIZEN_KEYS = [
    "ColorF0Red",
    "ChannelUp",
    "ChannelDown",
    "MediaPlayPause",
    "MediaPlay",
    "MediaPause",
    "MediaStop",
    "0",
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
]

type TizenInputDevice = {
    registerKeyBatch?: (keys: string[]) => void
    registerKey?: (key: string) => void
}

type TizenApplication = {
    getCurrentApplication?: () => { exit?: () => void }
}

type TizenAudioControl = {
    getVolume?: () => number
    setVolume?: (volume: number) => void
}

type TizenGlobal = {
    tvinputdevice?: TizenInputDevice
    application?: TizenApplication
    tvaudiocontrol?: TizenAudioControl
}

function getTizen(): TizenGlobal | undefined {
    try {
        return (globalThis as { tizen?: TizenGlobal }).tizen
    } catch {
        return undefined
    }
}

export function registerTizenKeys(): void {
    try {
        const device = getTizen()?.tvinputdevice
        if (!device) return
        if (typeof device.registerKeyBatch === "function") {
            device.registerKeyBatch(TIZEN_KEYS)
            return
        }
        if (typeof device.registerKey === "function") {
            for (const key of TIZEN_KEYS) {
                try {
                    device.registerKey(key)
                } catch {
                    // ignore
                }
            }
        }
    } catch {
        // ignore
    }
}

export function exitTizenApp(): void {
    try {
        getTizen()?.application?.getCurrentApplication?.()?.exit?.()
    } catch {
        // ignore
    }
}

export const LEGACY_STORAGE_KEYS = {
    lists: "ts.lists",
    favorites: "ts.favorites",
    recent: "ts.recent",
} as const

export function hasStorageKey(key: string): boolean {
    try {
        return localStorage.getItem(key) !== null
    } catch {
        return false
    }
}

export function readStorage<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(key)
        if (raw === null) return fallback
        return JSON.parse(raw) as T
    } catch {
        return fallback
    }
}

export function writeStorage<T>(key: string, value: T): void {
    try {
        localStorage.setItem(key, JSON.stringify(value))
    } catch {
        // ignore
    }
}

const PREV_VOLUME_KEY = "vexontv.prevVolume"
let savedHardwareVolume: number | null = null
let audioLifecycleBound = false

function getAudioControl(): TizenAudioControl | null {
    const audio = getTizen()?.tvaudiocontrol
    if (!audio || typeof audio.getVolume !== "function" || typeof audio.setVolume !== "function") {
        return null
    }
    return audio
}

function clearSavedVolume(): void {
    savedHardwareVolume = null
    try {
        localStorage.removeItem(PREV_VOLUME_KEY)
    } catch {
        // ignore
    }
}

function readSavedVolume(): number | null {
    if (savedHardwareVolume !== null) return savedHardwareVolume
    const stored = readStorage<number | null>(PREV_VOLUME_KEY, null)
    if (typeof stored === "number" && Number.isFinite(stored) && stored > 0) {
        return Math.min(100, Math.round(stored))
    }
    return null
}

function bindAudioRestoreLifecycle(): void {
    if (audioLifecycleBound || typeof window === "undefined" || typeof document === "undefined") {
        return
    }
    audioLifecycleBound = true
    const restore = () => restorePreviewAudio()
    window.addEventListener("pagehide", restore)
    window.addEventListener("beforeunload", restore)
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) restorePreviewAudio()
    })
}

// Drop volume to 0 instead of calling setMute(true) so Samsung TVs do not pop up the Mute OSD icon.
export function silencePreviewAudio(): void {
    if (typeof document !== "undefined") {
        const videoEl = document.getElementById("videoPlayer") as HTMLVideoElement | null
        if (videoEl) videoEl.muted = true
    }

    const audio = getAudioControl()
    if (!audio) return
    bindAudioRestoreLifecycle()

    try {
        const current = audio.getVolume?.()
        if (typeof current === "number" && Number.isFinite(current) && current > 0) {
            const clamped = Math.min(100, Math.round(current))
            savedHardwareVolume = clamped
            writeStorage(PREV_VOLUME_KEY, clamped)
            audio.setVolume?.(0)
        }
    } catch {
        // ignore: TV may deny volume.set privilege or lack audio control
    }
}

export function restorePreviewAudio(): void {
    if (typeof document !== "undefined") {
        const videoEl = document.getElementById("videoPlayer") as HTMLVideoElement | null
        if (videoEl && videoEl.muted) videoEl.muted = false
    }

    const prev = readSavedVolume()
    if (prev === null) return

    const audio = getAudioControl()
    if (!audio) {
        clearSavedVolume()
        return
    }

    try {
        const current = audio.getVolume?.()
        // Only restore if volume is still 0 so manual remote changes are never overwritten.
        if (current === 0) {
            audio.setVolume?.(prev)
        }
    } catch {
        // ignore
    } finally {
        clearSavedVolume()
    }
}

export function recoverSavedVolume(): void {
    if (readSavedVolume() === null) return
    restorePreviewAudio()
}
