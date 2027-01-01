import { cva } from "class-variance-authority"
import type { ButtonHTMLAttributes } from "preact"
import { cn } from "../../lib/cn"

const buttonVariants = cva(
    "inline-flex items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap transition-[transform,opacity,background-color,color] duration-[160ms] ease-[var(--ease-tv)] select-none disabled:pointer-events-none disabled:opacity-40",
    {
        variants: {
            variant: {
                primary: "tv-pill-primary border",
                secondary: "bg-white/[0.09] text-text",
                ghost: "bg-transparent text-text-2",
                danger: "tv-pill-danger border",
            },
            size: {
                md: "h-10 px-4 text-sm",
                lg: "h-14 px-6 text-lg",
            },
        },
        defaultVariants: {
            variant: "secondary",
            size: "md",
        },
    },
)

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "size"> & {
    variant?: "primary" | "secondary" | "ghost" | "danger"
    size?: "md" | "lg"
    focused?: boolean
    disabled?: boolean
    type?: "button" | "submit" | "reset"
}

export function Button({
    variant = "secondary",
    size = "md",
    focused = false,
    disabled = false,
    type = "button",
    class: className,
    ...rest
}: ButtonProps) {
    return (
        <button
            {...rest}
            type={type}
            disabled={disabled}
            data-focused={focused ? "true" : undefined}
            class={cn(
                buttonVariants({ variant, size }),
                focused && (variant === "danger" ? "tv-pill-danger-focused" : "tv-pill-focused"),
                className,
            )}
        />
    )
}
