import cloudbreakerEvening from "../assets/cloudbreaker-evening.png"
import { backdropEnabled } from "../theme/themes"

export function Backdrop() {
    return (
        <div
            id="backdrop"
            aria-hidden="true"
            hidden={!backdropEnabled.value}
            class="fixed inset-0 z-[1] overflow-hidden pointer-events-none [contain:strict]"
        >
            <img
                src={cloudbreakerEvening}
                alt=""
                decoding="async"
                class="h-full w-full object-cover object-center select-none"
                style={{
                    opacity: "var(--t-backdrop-opacity)",
                    filter: "var(--t-backdrop-filter)",
                }}
            />
            <div class="absolute inset-0" style={{ backgroundImage: "var(--t-backdrop-scrim)" }} />
        </div>
    )
}
