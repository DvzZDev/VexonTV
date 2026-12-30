import { defineConfig } from "vite"
import preact from "@preact/preset-vite"
import tailwindcss from "@tailwindcss/vite"
import { viteSingleFile } from "vite-plugin-singlefile"

export default defineConfig({
    base: "./",
    plugins: [preact(), tailwindcss(), viteSingleFile()],
    build: {
        target: "es2020",
        outDir: "dist",
        emptyOutDir: true,
    },
})
