import { Loader2 } from "lucide-preact"
import { useState } from "preact/hooks"
import {
    formatPairCode,
    isValidPairCode,
    normalizePairCode,
    PAIR_CODE_ALPHABET,
    PAIR_CODE_LENGTH,
    type PairStatusResponse,
} from "@vexontv/shared"
import { safeGo } from "../lib/syncSession"

export default function SyncCodeEntry() {
    const [code, setCode] = useState("")
    const [connecting, setConnecting] = useState(false)
    const [error, setError] = useState<string | null>(null)

    async function handleSubmit(event: Event): Promise<void> {
        event.preventDefault()
        const normalized = normalizePairCode(code)
        if (!isValidPairCode(normalized)) {
            setError("Enter the 6-character code shown on your TV.")
            return
        }
        setConnecting(true)
        setError(null)
        try {
            const response = await fetch(`/api/pair/${encodeURIComponent(normalized)}`, {
                headers: { Accept: "application/json" },
            })
            const data = (await response.json().catch(() => ({}))) as PairStatusResponse & {
                error?: string
            }
            if (!response.ok) {
                throw new Error(data.error || "Could not connect to your TV. Try again.")
            }
            if (data.status === "expired") {
                setError("That code expired. Check your TV for a new one.")
                return
            }
            safeGo(`/sync/${normalized}`)
        } catch (caught) {
            setError(
                caught instanceof Error
                    ? caught.message
                    : "Could not connect to your TV. Try again.",
            )
        } finally {
            setConnecting(false)
        }
    }

    return (
        <div class="flex flex-1 flex-col justify-center pb-14">
            <h1 class="text-[30px] leading-[1.12] font-semibold tracking-[-0.03em] text-text">
                Connect to your TV
            </h1>
            <p class="mt-2.5 text-[15px] leading-relaxed text-muted">
                Enter the 6-character code shown on your Samsung TV screen.
            </p>

            <form class="mt-8 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
                <div class="ios-group">
                    <label class="block px-4 py-3">
                        <span class="sr-only">TV code</span>
                        <input
                            class="ios-input h-12 text-center font-mono text-[26px] font-semibold tracking-[0.26em] uppercase"
                            value={formatPairCode(code)}
                            placeholder="ABC-234"
                            autoComplete="off"
                            autoCapitalize="characters"
                            autoCorrect="off"
                            spellcheck={false}
                            enterKeyHint="go"
                            disabled={connecting}
                            onInput={(event) => {
                                const filtered = normalizePairCode(event.currentTarget.value)
                                    .split("")
                                    .filter((char) => PAIR_CODE_ALPHABET.includes(char))
                                    .join("")
                                setCode(filtered.slice(0, PAIR_CODE_LENGTH))
                                setError(null)
                            }}
                        />
                    </label>
                </div>

                {error && (
                    <p role="alert" class="text-[14px] leading-snug text-red-300">
                        {error}
                    </p>
                )}

                <button
                    type="submit"
                    disabled={connecting || code.length < PAIR_CODE_LENGTH}
                    class="pressable inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-[16px] font-semibold text-accent-ink hover:opacity-92 disabled:cursor-not-allowed disabled:opacity-35"
                >
                    {connecting && <Loader2 size={18} class="animate-spin" aria-hidden="true" />}
                    {connecting ? "Connecting…" : "Continue"}
                </button>
            </form>
        </div>
    )
}
