/// <reference types="vite/client" />

interface AvPlayError {
    name?: string
    message?: string
}

interface AvPlayListener {
    onerror?: (error: AvPlayError) => void
    onbufferingstart?: () => void
    onbufferingprogress?: (percent: number) => void
    onbufferingcomplete?: () => void
    oncurrentplaytime?: (milliseconds: number) => void
    onevent?: (eventType: string, eventData: string) => void
    onstreamcompleted?: () => void
    ondrmerror?: (error: AvPlayError) => void
    onconnectionfailed?: (error: AvPlayError) => void
    onnetworkdisconnected?: () => void
}

interface AvPlay {
    open(url: string): void
    prepareAsync(success: () => void, error: (error: AvPlayError) => void): void
    play(): void
    pause(): void
    stop(): void
    close(): void
    getState(): string
    setDisplayRect(x: number, y: number, w: number, h: number): void
    setDisplayMethod(method: string): void
    setListener(listener: AvPlayListener): void
}

interface TvInputDevice {
    registerKey(key: string): void
    registerKeyBatch(keys: string[]): void
    unregisterKey(key: string): void
}

interface TizenApplication {
    exit(): void
}

interface TizenApplicationManager {
    getCurrentApplication(): TizenApplication
}

interface TvAudioControl {
    getVolume(): number
    setVolume(volume: number): void
    isMute(): boolean
    setMute(mute: boolean): void
}

interface WebApis {
    avplay: AvPlay
}

declare const webapis: WebApis

declare const tizen: {
    tvinputdevice: TvInputDevice
    application: TizenApplicationManager
    tvaudiocontrol?: TvAudioControl
}
