import { cva } from "class-variance-authority"
import type { HTMLAttributes } from "preact"
import { cn } from "../../lib/cn"

const badgeVariants = cva(
    "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
    {
        variants: {
            tone: {
                neutral: "border-line-2 bg-surface-2 text-text-2",
                accent: "border-accent/40 bg-accent/15 text-accent",
                ok: "border-ok/40 bg-ok/15 text-ok",
                warn: "border-warn/40 bg-warn/15 text-warn",
                danger: "border-live/40 bg-live/15 text-live",
                m3u: "border-line-2 bg-surface-2 text-text-2",
                xtream: "border-accent/40 bg-accent/15 text-accent",
                stalker: "border-ok/40 bg-ok/15 text-ok",
            },
            inverted: {
                true: "border-black/15 bg-black/10 text-on-accent",
                false: "",
            },
        },
        defaultVariants: {
            tone: "neutral",
            inverted: false,
        },
    },
)

export type BadgeTone =
    "neutral" | "accent" | "ok" | "warn" | "danger" | "m3u" | "xtream" | "stalker"

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
    tone?: BadgeTone
    inverted?: boolean
}

export function Badge({
    tone = "neutral",
    inverted = false,
    class: className,
    ...rest
}: BadgeProps) {
    return <span {...rest} class={cn(badgeVariants({ tone, inverted }), className)} />
}
