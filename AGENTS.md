# VexonTV v2 — Agent Guide

Reference for future coding sessions on the **`v2`** branch (`2.0.0-alpha.0`).
`main` remains frozen on `1.x` so existing Apps2Samsung builds keep working until `v2.0.0` ships.

## Stack & Target

- **Target:** Modern Samsung Tizen TVs (Chromium-based WebView).
- **Runtime:** Preact (`preact`) + `@preact/signals`
- **Web:** Astro 6 + Preact + Tailwind v4 on Cloudflare Workers (`@astrojs/cloudflare`, Wrangler)
- **Build & Tooling:** Vite (`vite-plugin-singlefile`, `base: "./"`, `target: "es2020"`), `@preact/preset-vite`, TypeScript (`strict: true`, `verbatimModuleSyntax: true`), Tailwind CSS v4 (`@tailwindcss/vite`), Vitest + `@testing-library/preact` + `jsdom`, ESLint 10 (`typescript-eslint`), Prettier.
- **Package manager:** **pnpm only** (`tools/only-pnpm.mjs` enforces this on `preinstall`).

## Commands

```bash
pnpm dev             # Vite dev server for TV app (@vexontv/tv)
pnpm dev:tv          # Vite dev server for TV app (@vexontv/tv)
pnpm dev:web         # Astro dev server for landing + QR sync (@vexontv/web)
pnpm build           # Build all workspace packages
pnpm build:tv        # Single-file TV bundle -> apps/tv/dist/index.html
pnpm build:web       # Astro + Cloudflare Workers bundle -> apps/web/dist/
pnpm deploy:web      # Build and deploy @vexontv/web via Wrangler
pnpm build:wgt       # build:tv + python3 tools/build-wgt.py -> dist/VexonTV.wgt
pnpm version:check   # Verify lockstep versions across all 4 package.json files + apps/tv/config.xml + no hardcoded app versions
pnpm version:set <ver>  # Bump all 4 package.json files + numeric x.y.z in apps/tv/config.xml
pnpm typecheck       # Typecheck all workspace packages
pnpm lint            # eslint apps/*/src packages/*/src tools/*.{js,mjs}
pnpm format          # prettier --write .
pnpm format:check    # prettier --check .
pnpm test            # Version tooling tests + Vitest across all workspace packages
pnpm check           # version:check && format:check && lint && typecheck && test && build
```

## Project Structure

```text
pnpm-workspace.yaml         # Workspace packages: apps/*, packages/*
eslint.config.mjs           # Flat ESLint config for apps/*/src, packages/*/src, tools/
packages/
  shared/                   # @vexontv/shared: Source types/parsers, SyncPayloadV1 contract, E2EE (@noble/ciphers)
apps/
  tv/                       # @vexontv/tv: Samsung Tizen TV player & UI (AVPlay + HTML5 fallback, config.xml, .wgt)
    config.xml              # Tizen manifest (id/package preserved, numeric version core only, e.g. version="2.0.0")
    index.html              # Inline #splash + body-only #07080a bg + Vite entry
    vite.config.ts          # Preact + Tailwind v4 + vite-plugin-singlefile (target: es2020, injects __APP_VERSION__)
    src/
      core/                 # player.ts, playback.ts, devPlayer.ts, api.ts, sources.ts, sync.ts, focus.ts, tizen.ts, updates.ts
      screens/              # HomeScreen, LiveTvScreen, SourcesScreen, SettingsScreen
      components/           # AddSourceModal (with live QR pairing), PlayerOverlay, Sidebar, ui/
  web/                      # @vexontv/web: Astro + Preact + Tailwind v4 + Cloudflare Workers (no player code)
    astro.config.mjs        # Cloudflare Workers adapter, Preact integration, Tailwind v4
    wrangler.jsonc          # Workers + Static Assets + PAIR_KV binding
    src/
      pages/index.astro     # Prerendered static VexonTV landing page
      pages/sync/           # Mobile QR pairing routes (/sync and /sync/[code])
      pages/api/pair/       # Ephemeral pairing relay API (burn-after-reading + TTL)
      server/               # PairStore (KvPairStore + MemoryPairStore) and CORS/HTTP helpers
      components/SyncApp.tsx # Mobile-first Preact sync island (Smart Paste, M3U/Xtream/Stalker, E2EE)
tools/
  build-wgt.py              # Packages apps/tv/dist/ + config.xml + icon.png + brand.png -> dist/VexonTV.wgt
  make-icon.py              # Brand/icon generator -> apps/tv/{icon,brand}.png
  only-pnpm.mjs             # Blocks npm/yarn on preinstall
  version.mjs               # Lockstep version check/set across package.json files and apps/tv/config.xml
.github/
  pull_request_template.md  # PR checklist (checks, Tizen/AVPlay notes, versioning)
  workflows/
    test.yml                # CI on PRs, pushes (main, v2), and workflow_dispatch: pnpm check + build:wgt, 7-day WGT artifact
    release.yml             # Release on v* tags or workflow_dispatch: validates versions, publishes WGT + SHA256 and release notes
    deploy-web.yml          # Manual Deploy Web (workflow_dispatch, optional dry_run): Cloudflare Workers deploy for vexontv.app
```

## Versioning, CI/CD & Release Policy

- **Single source of truth (lockstep):** `package.json`, `apps/tv/package.json`, `apps/web/package.json`, and `packages/shared/package.json` share the exact same SemVer version. `apps/tv/config.xml` stores only the numeric `x.y.z` core (Tizen requirement).
- **No hardcoded versions in code:** The TV app reads `__APP_VERSION__` (injected by Vite/Vitest from `apps/tv/package.json`, exposed as `APP_VERSION` in `apps/tv/src/core/updates.ts`). Do not hardcode versions in UI or source files.
- **Bumping:** Always use `pnpm version:set <x.y.z[-prerelease]>`; never hand-edit individual version fields. `pnpm version:check` runs automatically inside `pnpm check` and verifies all four packages, the numeric `apps/tv/config.xml` core, and the absence of hardcoded app versions.
- **Workflows:**
    - `.github/workflows/test.yml` (`CI`): runs on PRs, pushes to `main`/`v2`, and manual `workflow_dispatch`; runs full checks and uploads `dist/VexonTV.wgt` as a 7-day artifact for TV testing on any branch.
    - `.github/workflows/release.yml` (`Release`): triggers on `v*` tags or manual `workflow_dispatch`; validates tag == `package.json` == `config.xml`. Stable releases (`vX.Y.Z`) are restricted to `main` (feeds Apps2Samsung); prereleases (`vX.Y.Z-alpha.N`) are allowed on `main` or `v2`. Publishes `VexonTV.wgt` + `VexonTV.wgt.sha256` with auto-generated release notes.
    - `.github/workflows/deploy-web.yml` (`Deploy Web`): manual `workflow_dispatch` (with `dry_run` option) deploying `apps/web` to Cloudflare Workers (`vexontv.app`) using `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`.
- **Agent guardrails:** Never manually edit version numbers across files (use `pnpm version:set`), never push release tags or trigger production deploys unless explicitly requested by the user, and always run `pnpm check` before handing back work.

## Changes Made in v2 Foundation (vs `main`)

### Added / Modernized

- Vite + Preact + `@preact/signals` + TypeScript strict + Tailwind CSS v4 + Vitest toolchain (`package.json`, `pnpm-lock.yaml`, `apps/tv/tsconfig.json`, `apps/tv/vite.config.ts`, `apps/tv/vitest.config.ts`, `eslint.config.mjs`).
- `apps/tv/src/types/domain.ts` and `apps/tv/src/types/tizen.d.ts`.
- `apps/tv/src/core/player.ts` + `apps/tv/src/core/player.test.ts`: faithful 1:1 port of `main:js/player.js` using a `createPlayer()` factory (plus exported `player` singleton). Adds explicit `setRect` and `setDisplayMethod(method: DisplayMethod)` (default `"PLAYER_DISPLAY_MODE_LETTER_BOX"`).
- `apps/tv/src/core/api.ts` + `apps/tv/src/core/api.test.ts`: typed port of `main:js/api.js` (named exports + `api` object + default export). Replaces `escape()` in `decodeBase64` with `TextDecoder`, removes unnecessary regex escapes and `any`.
- `apps/tv/src/core/tizen.ts`: `REMOTE_KEYS`, defensive `registerTizenKeys()`, `exitTizenApp()`, `LEGACY_STORAGE_KEYS`, and safe `readStorage<T>` / `writeStorage<T>`.
- `apps/tv/src/app.tsx`, `apps/tv/src/main.tsx`, `apps/tv/src/app.test.tsx`: minimal blank v2 shell with both player surfaces wired to `player.init(...)` / `player.stop()`.
- `apps/tv/src/styles/app.css` and `apps/tv/src/styles/tizen.css`: Tailwind v4 `@theme` tokens (`--color-bg: #07080a` unified with `apps/tv/index.html` inline splash) and Tizen-only rules.
- `tools/build-wgt.py`: updated to package Vite's `apps/tv/dist/` output alongside `apps/tv/config.xml`, `apps/tv/icon.png`, and `apps/tv/brand.png` into `dist/VexonTV.wgt` (requires `apps/tv/dist/index.html`).
- `.github/workflows/test.yml`: runs on pull requests, pushes to `main`/`v2`, and manual `workflow_dispatch` (`pnpm check && pnpm build:wgt`); uploads `dist/VexonTV.wgt` as a 7-day artifact.
- `.github/workflows/release.yml`: publishes GitHub Releases on `v*` tags or manual `workflow_dispatch` with `dist/VexonTV.wgt` + `dist/VexonTV.wgt.sha256`; tags containing `-` (e.g. `v2.0.0-beta.1`) are automatically marked `prerelease: true`.
- `.gitignore` / `.prettierignore`: ignore `*.wgt`, `coverage/`, `dist/`, `__pycache__/`.
- `apps/tv/config.xml`: bumped `version="2.0.0"` numeric core, keeping exact app identity (`id="ts9k4m2w8p.VexonTV"`, `package="ts9k4m2w8p"`).
- `apps/tv/index.html`: preserved inline `#splash` and `body`-only `#07080a` background; swapped legacy `<link>`/`<script>` tags for `/src/main.tsx`.

### Removed (Legacy v1 UI / Harness)

- `js/` (all global `var App = App || {}` scripts, including `store.js`, `tv.js`, `ui.js`, `app.js`, and `ui/screens/*`).
- `css/` (all 7 global stylesheets).
- `vendor/` (`preact.umd.js`, `hooks.umd.js`, `htm.umd.js`, `LICENSE`).
- `test/check.js`, `test/dom.js`, `test/layout.js`, `test/report.js`.
- `tools/chrome.js`, `tools/shots.js`.

### Post-Review Fixes Applied

- `apps/tv/src/app.tsx` & `apps/tv/src/styles/tizen.css`: hid `#videoPlayer` when `player.hardware()` is true (`hidden={hardware}`) and hid `#avPlayer` when `!hardware` (`hidden={!hardware}`), with `#avPlayer[hidden], #videoPlayer[hidden] { display: none; }` and `z-index: 0` on both, so `<video>` never obscures the AVPlay surface.
- `apps/tv/src/styles/app.css`: unified `--color-bg` from `#050505` to `#07080a` to match the inline boot splash in `apps/tv/index.html`.
- `apps/tv/vite.config.ts`: adjusted build `target` from `"es2022"` to `"es2020"`.

## Critical Tizen & AVPlay Invariants (Do Not Break)

1. **Do NOT alter `apps/tv/src/core/player.ts` state machine blindly.** It intentionally mirrors `main:js/player.js` 1:1 — including the 4000ms `setTimeout(started, 4000)` fallback inside `play()`, the 12000ms `START_TIMEOUT_MS` timer, `PLAYER_ERROR_*` message mapping, `setDisplayRect` 1920x1080 rounding, and AVPlay-to-`<video>` fallback. Change only when verified on real Tizen hardware.
2. **Never set `background` on `html`.** Keep opaque canvas background on `body` only; setting it on `html` propagates to the root canvas and covers the AVPlay video plane.
3. **During playback**, toggle `document.body.classList.add("playing")` (and remove on exit) and keep full-screen wrapper elements transparent (`bg-transparent`) so the AVPlay plane underneath stays visible.
4. **Keep `<object id="avPlayer" type="application/avplayer">` mounted on AVPlay hardware** — without it AVPlay outputs audio with no video. Keep `#videoPlayer` hidden when `hardware` is true.
5. **Preserve widget identity in `apps/tv/config.xml`** (`id="ts9k4m2w8p.VexonTV"`, `package="ts9k4m2w8p"`) so Tizen updates v1 installs in-place without wiping user data.
6. **Migrate legacy `localStorage` keys** (`LEGACY_STORAGE_KEYS`: `ts.lists`, `ts.favorites`, `ts.recent`) when building the v2 store so existing users keep playlists and favorites.
7. **Keep `.wgt` `file://` compatibility**: `base: "./"` + `vite-plugin-singlefile` in `apps/tv/vite.config.ts` prevents broken relative ES module fetches on `file://`.
8. **Code style:** 4 spaces, double quotes, no semicolons, 100 columns (Prettier). Always use `import type` for type-only imports. Avoid `any` and empty `catch` blocks (`// ignore`).

## Open Notes / Pre-Release Verification

- **Real-TV check needed before v2.0.0:** confirm on target Samsung Tizen hardware that (a) inline `<script type="module">` output from `vite-plugin-singlefile` executes cleanly from `file://` inside the `.wgt`, (b) Tailwind v4 CSS (`@layer`, `@property`, `color-mix`) renders as expected, and (c) AVPlay hardware playback + `setDisplayMethod` modes work as expected.
- **Apps2Samsung:** current `tizen-community-packages` manifest uses `source: "build"` on `main` (`skip_npm: true`). Before merging `v2` -> `main`, open a PR switching Apps2Samsung to `source: "release"` pointing at the `VexonTV.wgt` uploaded by `.github/workflows/release.yml`.
- **Legacy docs:** `README.md`, `docs/DEVELOPING.md`, and `docs/PUBLISHING.md` still describe v1 ("no build step"); update them before releasing `v2.0.0`.
- **Backlog reference:** untracked `issues.md` in the repo root captures v1 UX pain points to address in the v2 rework (channel virtualization instead of 200 cap, unified search, double-OK fullscreen + zapping initialization, remember last source/channel, >3 sources in rail, AVPlay aspect ratio modes).
- **Minor cleanup candidates:** `apps/tv/src/core/player.test.ts` can add tests for `clearRect` and `setRect` small-rect fallback; `apps/tv/src/core/api.test.ts` can add `loadM3uUrl` streaming and `load()` Xtream/Stalker dispatch tests; `decodeBase64` assumes `TextDecoder` (safe on modern Tizen / Chromium >= 38).
