import { useEffect, useRef, useState } from "preact/hooks"
import { AddSourceModal } from "./components/AddSourceModal"
import { Backdrop } from "./components/Backdrop"
import { PhoneSyncModal } from "./components/PhoneSyncModal"
import { PlayerOverlay } from "./components/PlayerOverlay"
import { Sidebar } from "./components/Sidebar"
import { UpdateModal } from "./components/UpdateModal"
import {
    focusContent,
    handleRemoteKey,
    sidebarExpanded,
    sidebarHovered,
    sidebarPinned,
    syncSidebarToRoute,
} from "./core/focus"
import { autoplayLast, initLibrary, lastPlayed } from "./core/library"
import {
    handlePlayEnded,
    handlePlayError,
    handlePlayStarted,
    isPlayerOpen,
    playChannel,
    stopDevPlayback,
} from "./core/playback"
import { player } from "./core/player"
import { activeRoute, navigate } from "./core/routes"
import { initSources, sources } from "./core/sources"
import { availableUpdate, checkForUpdate, closeUpdateModal, updateModalOpen } from "./core/updates"
import { cn } from "./lib/cn"
import { HomeScreen } from "./screens/HomeScreen"
import { LiveTvScreen } from "./screens/LiveTvScreen"
import { SettingsScreen } from "./screens/SettingsScreen"
import { SourcesScreen } from "./screens/SourcesScreen"
import { initTheme } from "./theme/themes"

export function App() {
    const videoRef = useRef<HTMLVideoElement>(null)
    const hardware = player.hardware()
    const [addOpen, setAddOpen] = useState(false)
    const [phoneSyncOpen, setPhoneSyncOpen] = useState(false)

    useEffect(() => {
        initTheme()
        initLibrary()
        initSources()
        const initialRoute = sources.value.length === 0 ? "sources" : "home"
        navigate(initialRoute)
        syncSidebarToRoute(initialRoute)
        const last = lastPlayed.value
        if (autoplayLast.value && last && sources.value.some((s) => s.id === last.sourceId)) {
            playChannel(last.sourceId, last.channel)
        }
        void checkForUpdate()
    }, [])

    useEffect(() => {
        document.body.dataset.hardware = String(hardware)
        if (videoRef.current) {
            player.init(videoRef.current, {
                onStart: handlePlayStarted,
                onError: handlePlayError,
                onEnd: handlePlayEnded,
            })
        }
        window.addEventListener("keydown", handleRemoteKey)
        return () => {
            window.removeEventListener("keydown", handleRemoteKey)
            stopDevPlayback()
            player.stop()
        }
    }, [])

    function openAddModal() {
        setAddOpen(true)
    }

    function closeAddModal() {
        setAddOpen(false)
    }

    function openPhoneSyncModal() {
        setPhoneSyncOpen(true)
    }

    function closePhoneSyncModal() {
        setPhoneSyncOpen(false)
    }

    const route = activeRoute.value
    const playing = isPlayerOpen.value
    const showLiveTvScrim = route === "tv" && !playing && sources.value.length > 0
    const drawerDimming = sidebarExpanded.value && !sidebarPinned.value
    const liveTvScrimImage = [
        "linear-gradient(90deg, rgba(4, 6, 10, 0.9) 0%, rgba(4, 6, 10, 0.82) 30%, rgba(4, 6, 10, 0.56) 44%, rgba(4, 6, 10, 0.16) 60%, transparent 76%)",
        "linear-gradient(180deg, rgba(4, 6, 10, 0.52) 0%, transparent 22%)",
        "linear-gradient(0deg, rgba(4, 6, 10, 0.82) 0%, rgba(4, 6, 10, 0.38) 18%, transparent 38%)",
    ].join(", ")

    return (
        <div class="relative h-screen w-screen overflow-hidden bg-transparent text-text">
            <video
                id="videoPlayer"
                ref={videoRef}
                playsInline
                hidden={hardware}
                class="fixed inset-0 h-full w-full object-contain pointer-events-none"
            />
            <object
                id="avPlayer"
                type="application/avplayer"
                hidden={!hardware}
                class="fixed inset-0 h-full w-full pointer-events-none"
            />
            <Backdrop />
            <div
                id="shell"
                aria-hidden={playing || undefined}
                class={cn(
                    "relative z-10 flex h-full w-full overflow-hidden bg-transparent",
                    playing && "invisible pointer-events-none",
                )}
            >
                {showLiveTvScrim && (
                    <div
                        id="liveTvScrim"
                        aria-hidden="true"
                        class="pointer-events-none fixed inset-0 z-0"
                        style={{ backgroundImage: liveTvScrimImage }}
                    />
                )}
                <Sidebar />
                <main
                    onClick={() => {
                        if (drawerDimming) {
                            sidebarHovered.value = false
                            focusContent()
                        }
                    }}
                    class={cn(
                        "relative z-10 min-w-0 flex-1 overflow-y-auto overflow-x-hidden bg-transparent transition-opacity duration-[220ms] ease-[var(--ease-tv)]",
                        sidebarPinned.value ? "pl-[300px]" : "pl-[112px]",
                        drawerDimming ? "opacity-25" : "opacity-100",
                    )}
                >
                    <div key={route} class="tv-page-in h-full w-full">
                        {route === "sources" ? (
                            <SourcesScreen
                                onOpenAdd={openAddModal}
                                onOpenPhoneSync={openPhoneSyncModal}
                            />
                        ) : route === "tv" ? (
                            <LiveTvScreen />
                        ) : route === "settings" ? (
                            <SettingsScreen />
                        ) : (
                            <HomeScreen />
                        )}
                    </div>
                </main>
            </div>
            {playing && <PlayerOverlay />}
            <AddSourceModal open={addOpen} onClose={closeAddModal} />
            <PhoneSyncModal open={phoneSyncOpen} onClose={closePhoneSyncModal} />
            <UpdateModal
                open={updateModalOpen.value}
                update={availableUpdate.value}
                onClose={closeUpdateModal}
            />
        </div>
    )
}
