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
        sessionKVBindingName: "PAIR_KV",
    }),
    integrations: [preact()],
    vite: {
        plugins: [tailwindcss()],
    },
})
