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

export type {
    Channel,
    LiveUrlInfo,
    LoadProgress,
    Program,
    Source,
    SourceDraft,
    SourceKind,
    XtreamPortal,
} from "@vexontv/shared"
