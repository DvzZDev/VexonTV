export interface PlayerRect {
    x: number
    y: number
    w: number
    h: number
}

export type PlayerState = "NONE" | "IDLE" | "READY" | "PLAYING" | "PAUSED"

export type DisplayMethod =
    | "PLAYER_DISPLAY_MODE_LETTER_BOX"
    | "PLAYER_DISPLAY_MODE_FULL_SCREEN"
    | "PLAYER_DISPLAY_MODE_CROPPED_FULL_SCREEN"

export interface PlayerCallbacks {
    onStart?: () => void
    onError?: (message: string) => void
    onEnd?: () => void
}

export type SourceKind = "m3u" | "xtream" | "stalker"

export interface Source {
    id: string
    name?: string
    kind: SourceKind
    source: string
    url?: string
    text?: string
    origin?: string
    user?: string
    pass?: string
    mac?: string
    token?: string
    endpoint?: string
}

export interface Channel {
    name: string
    group: string
    logo: string
    url: string
    streamId?: string
    cmd?: string
    searchKey?: string
}

export interface Program {
    title: string
    description: string
    start: string
    end: string
}

export interface LoadProgress {
    label: string
    count?: number
}

export interface XtreamPortal {
    origin: string
    user: string
    pass: string
}

export interface LiveUrlInfo {
    origin: string
    user: string
    pass: string
    id: string
}
