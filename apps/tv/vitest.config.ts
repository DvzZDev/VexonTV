import { defineConfig } from "vitest/config"
import preact from "@preact/preset-vite"
import pkg from "./package.json" with { type: "json" }

export default defineConfig({
    define: {
        __APP_VERSION__: JSON.stringify(pkg.version),
    },
    plugins: [preact()],
    test: {
        environment: "jsdom",
        include: ["src/**/*.test.{ts,tsx}"],
    },
})
