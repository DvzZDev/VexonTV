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
    plain = false,
    class: className,
}: {
    src?: string
    name: string
    size?: "sm" | "md" | "lg"
    plain?: boolean
    class?: string
}) {
    const [broken, setBroken] = useState(false)
    const showImage = Boolean(src) && !broken

    const sizeClass = plain
        ? "h-10 w-16 text-[14px]"
        : size === "sm"
          ? "h-10 w-10 rounded-lg text-[14px]"
          : size === "lg"
            ? "h-24 w-24 rounded-2xl text-[36px]"
            : "h-11 w-11 rounded-xl text-[15px]"

    return (
        <span
            aria-hidden="true"
            class={cn(
                "relative flex shrink-0 items-center justify-center overflow-hidden font-display font-semibold text-white/75",
                !plain && "bg-white/[0.08]",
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
                    class={cn("h-full w-full object-contain", !plain && "p-1")}
                />
            ) : (
                <span>{initialOf(name)}</span>
            )}
        </span>
    )
}
