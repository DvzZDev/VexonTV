import cloudflare from "@astrojs/cloudflare"
import preact from "@astrojs/preact"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "astro/config"

export default defineConfig({
    site: "https://vexontv.app",
    output: "server",
    security: {
        checkOrigin: false,
    },
    adapter: cloudflare({
        // `astro:assets` images are optimized at build time; no runtime Images binding needed.
        imageService: "compile",
        // The adapter always enables a KV session driver (even if the app doesn't use
        // `Astro.session`). Reuse PAIR_KV instead of requiring an extra SESSION namespace.
        sessionKVBindingName: "PAIR_KV",
    }),
    integrations: [preact()],
    vite: {
        plugins: [tailwindcss()],
    },
})
