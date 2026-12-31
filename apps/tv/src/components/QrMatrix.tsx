import { useMemo } from "preact/hooks"
import { encode } from "uqr"
import { cn } from "../lib/cn"

export function QrMatrix({ url, class: className }: { url: string; class?: string }) {
    const { data, size } = useMemo(() => encode(url, { ecc: "M", border: 2 }), [url])
    const path = useMemo(() => {
        let d = ""
        for (let y = 0; y < data.length; y += 1) {
            const row = data[y]
            for (let x = 0; x < row.length; x += 1) {
                if (row[x]) d += `M${x},${y}h1v1h-1z`
            }
        }
        return d
    }, [data])
    return (
        <svg
            viewBox={`0 0 ${size} ${size}`}
            class={cn("h-full w-full", className)}
            role="img"
            aria-label="QR code to pair your phone"
        >
            <rect width={size} height={size} fill="#ffffff" />
            <path d={path} fill="#0b0e14" shape-rendering="crispEdges" />
        </svg>
    )
}
