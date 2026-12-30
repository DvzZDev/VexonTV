import { useState } from "preact/hooks"
import { cn } from "../lib/cn"

function initialOf(name: string): string {
    const trimmed = name.trim()
    return trimmed ? trimmed.charAt(0).toUpperCase() : "?"
}

export function ChannelLogo({
    src,
    name,
    size = "md",
    class: className,
}: {
    src?: string
    name: string
    size?: "sm" | "md" | "lg"
    class?: string
}) {
    const [broken, setBroken] = useState(false)
    const showImage = Boolean(src) && !broken

    const sizeClass =
        size === "sm"
            ? "h-10 w-10 rounded-lg text-[14px]"
            : size === "lg"
              ? "h-24 w-24 rounded-2xl text-[36px]"
              : "h-11 w-11 rounded-xl text-[15px]"

    return (
        <span
            aria-hidden="true"
            class={cn(
                "relative flex shrink-0 items-center justify-center overflow-hidden bg-white/[0.08] font-display font-semibold text-white/75",
                sizeClass,
                className,
            )}
        >
            {showImage ? (
                <img
                    src={src}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    onError={() => setBroken(true)}
                    class="h-full w-full object-contain p-1"
                />
            ) : (
                <span>{initialOf(name)}</span>
            )}
        </span>
    )
}
