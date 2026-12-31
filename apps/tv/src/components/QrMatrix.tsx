import { useMemo } from "preact/hooks"
import { encode } from "uqr"
import { cn } from "../lib/cn"

function buildQr(url: string): ReturnType<typeof encode> | null {
    try {
        return encode(url, { ecc: "M", border: 4 })
    } catch {
        return null
    }
}

export function QrMatrix({ url, class: className }: { url: string; class?: string }) {
    const qr = useMemo(() => buildQr(url), [url])
    const path = useMemo(() => {
        if (!qr) return ""
        const { data } = qr
        let d = ""
        for (let y = 0; y < data.length; y += 1) {
            const row = data[y]
            for (let x = 0; x < row.length; x += 1) {
                if (row[x]) d += `M${x},${y}h1v1h-1z`
            }
        }
        return d
    }, [qr])
    if (!qr) {
        return (
            <div
                class={cn(
                    "flex h-full w-full items-center justify-center text-center text-[13px] text-[#0b0e14]",
                    className,
                )}
                role="img"
                aria-label="QR code unavailable"
            >
                QR unavailable
            </div>
        )
    }
    return (
        <svg
            viewBox={`0 0 ${qr.size} ${qr.size}`}
            class={cn("h-full w-full", className)}
            role="img"
            aria-label="QR code to pair your phone"
        >
            <rect width={qr.size} height={qr.size} fill="#ffffff" />
            <path d={path} fill="#0b0e14" shape-rendering="crispEdges" />
        </svg>
    )
}
