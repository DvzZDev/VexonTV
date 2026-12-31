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

type TizenGlobal = {
    tvinputdevice?: TizenInputDevice
    application?: TizenApplication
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
