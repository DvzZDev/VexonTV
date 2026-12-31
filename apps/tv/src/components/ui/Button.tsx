import { cva } from "class-variance-authority"
import type { ButtonHTMLAttributes } from "preact"
import { cn } from "../../lib/cn"

const buttonVariants = cva(
    "inline-flex items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap transition-[transform,opacity,background-color,color] duration-[160ms] ease-[var(--ease-tv)] select-none disabled:pointer-events-none disabled:opacity-40",
    {
        variants: {
            variant: {
                primary: "bg-focus-bg text-focus-text hover:opacity-92",
                secondary: "bg-white/[0.09] text-text hover:bg-white/[0.14]",
                ghost: "bg-transparent text-text-2 hover:bg-white/[0.07] hover:text-text",
                danger: "bg-danger/15 text-danger hover:bg-danger/22",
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
            class={cn(buttonVariants({ variant, size }), focused && "tv-pill-focused", className)}
        />
    )
}
