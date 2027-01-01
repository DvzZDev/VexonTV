# VexonTV v2 — Agent Guide

Reference for coding sessions on the **`v2`** branch. Current version lives in `package.json` (lockstep across all workspace packages).
`main` remains frozen on `1.x` so existing Apps2Samsung builds keep working until `v2.0.0` ships.

## Stack & Target

- **Target:** Modern Samsung Tizen TVs (Chromium-based WebView).
- **TV Runtime:** Preact (`preact`) + `@preact/signals`
- **Web Runtime:** Astro 6 + Preact + Tailwind v4 on Cloudflare Workers (`@astrojs/cloudflare`, Wrangler)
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
pnpm sim:tv          # Build @vexontv/tv and launch in Samsung Tizen TV Web Simulator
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
    index.html              # Inline #splash (#050505) + body-only #07080a bg + Vite entry
    vite.config.ts          # Preact + Tailwind v4 + vite-plugin-singlefile (target: es2020, injects __APP_VERSION__)
    src/
      core/                 # api.ts, catalog.ts, devPlayer.ts, epg.ts, focus.ts, library.ts, playback.ts, player.ts, routes.ts, sources.ts, sync.ts, tizen.ts, updates.ts
      screens/              # HomeScreen, LiveTvScreen, SourcesScreen, SettingsScreen
      components/           # AddSourceModal, Backdrop, ChannelLogo, PhoneSyncModal, PlayerOverlay, QrMatrix, Sidebar, UpdateModal, useLivePairSession.ts, ui/ (Badge, Button)
      styles/               # app.css (Tailwind v4 @theme -> var(--t-bg)), themes.css (default --t-bg: #07090d), tizen.css
  web/                      # @vexontv/web: Astro + Preact + Tailwind v4 + Cloudflare Workers (no player code)
    astro.config.mjs        # Cloudflare Workers adapter, Preact integration, Tailwind v4
    wrangler.jsonc          # Workers + Static Assets + PAIR_KV binding
    src/
      pages/index.astro     # Prerendered static VexonTV landing page
      pages/sync/           # Mobile QR pairing routes (/sync, /sync/[code], /sync/[code]/add, /sync/[code]/[id])
      pages/api/pair/       # Ephemeral pairing relay API (index.ts, [code].ts, [code]/payload.ts, [code]/poll.ts)
      server/               # pairStore.ts (KvPairStore + MemoryPairStore), http.ts, cloudflareWorkersStub.ts
      lib/syncSession.ts    # Shared client session helpers
      components/           # SyncAddView, SyncCodeEntry, SyncEditView, SyncListView, SyncModeTabs
tools/
  build-wgt.py              # Packages apps/tv/dist/ + config.xml + icon.png + brand.png -> dist/VexonTV.wgt
  make-icon.py              # Brand/icon generator -> apps/tv/{icon,brand}.png
  only-pnpm.mjs             # Blocks npm/yarn on preinstall
  sim-tv.mjs                # Launches @vexontv/tv in the official Samsung Tizen TV Web Simulator
  version.mjs               # Lockstep version check/set across package.json files and apps/tv/config.xml
  version.test.mjs          # Unit tests for version tooling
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

## Critical Tizen & AVPlay Invariants (Do Not Break)

1. **Do NOT alter `apps/tv/src/core/player.ts` state machine blindly.** It intentionally mirrors `main:js/player.js` 1:1 — including the 4000ms `setTimeout(started, 4000)` fallback inside `play()`, the 12000ms `START_TIMEOUT_MS` timer, `PLAYER_ERROR_*` message mapping, `setDisplayRect` 1920x1080 rounding, and AVPlay-to-`<video>` fallback. Change only when verified on real Tizen hardware.
2. **Never set `background` on `html` or `:root`.** Keep opaque canvas background on `body` only; setting it on `html` propagates to the root canvas and covers the AVPlay video plane.
3. **During playback**, toggle `document.body.classList.add("playing")` (and remove on exit) and keep full-screen wrapper elements transparent (`bg-transparent`) so the AVPlay plane underneath stays visible.
4. **Keep `<object id="avPlayer" type="application/avplayer">` mounted on AVPlay hardware** — without it AVPlay outputs audio with no video. Keep `#videoPlayer` hidden when `hardware` is true.
5. **Preserve widget identity in `apps/tv/config.xml`** (`id="ts9k4m2w8p.VexonTV"`, `package="ts9k4m2w8p"`) so Tizen updates v1 installs in-place without wiping user data.
6. **Preserve legacy `localStorage` migration** (`LEGACY_STORAGE_KEYS`: `ts.lists`, `ts.favorites`, `ts.recent`) implemented in `apps/tv/src/core/sources.ts` and `apps/tv/src/core/library.ts` so existing v1 users keep playlists and favorites on upgrade.
7. **Keep `.wgt` `file://` compatibility**: `base: "./"` + `vite-plugin-singlefile` in `apps/tv/vite.config.ts` prevents broken relative ES module fetches on `file://`.
8. **Code style:** 4 spaces, double quotes, no semicolons, 100 columns (Prettier). Always use `import type` for type-only imports. Avoid `any` and empty `catch` blocks (`// ignore`).

## Design Language & Theme Invariants

1. **No CSS `:hover` on TV controls.** This is a 10-foot Samsung Tizen TV UI controlled via D-pad remote — there is no mouse pointer hover. The single interactive highlight state is D-pad focus (`.tv-pill-focused`, `.tv-card-focused`, `data-focused="true"`). Adding `hover:` / `group-hover:` utilities creates confusing double highlights where one item looks focused under the cursor while another holds D-pad focus.
2. **Never conflate Primary/Preselected actions with Focus.** A resting primary CTA (e.g., `Resume`, `Save`, `Open Live TV`) or active route indicator MUST use the primary tokens (`--t-primary-bg`, `--t-primary-text`, `--t-primary-border`, class `.tv-pill-primary` in `@layer components`). Interactive D-pad focus MUST use the focus tokens (`--t-focus-bg`, `--t-focus-text`, `--t-focus-ring`, unlayered class `.tv-pill-focused`). Never reuse `--t-focus-bg` for resting primary or active states.
3. **Focus must be a bold, direct color from the theme's accent family:**
    - `midnight` (`#8ab4f8`): primary `#f3f5f8` / `#080a0f`, focus `#2563eb` / `#ffffff`.
    - `obsidian` (`#e4e4e7`): monochrome theme — primary drops to elevated zinc `#27272a` / `#f7f7f8` with `rgba(255, 255, 255, 0.34)` border so it never clashes with `#ffffff` / `#060608` focus.
    - `aurora` (`#2dd4bf`): primary `#eef9f7` / `#041312`, focus `#2dd4bf` / `#041312`.
    - `amber` (`#febc06`): primary `#f8f5ef` / `#120d05`, focus `#febc06` / `#120d05`.
4. **Unified card surface (`.tv-card` + `.tv-card-focused`):** All cards across Home and Sources share `.tv-card` (`@layer components`: `--t-panel-bg`, `1px solid --t-line-2`, `rounded-[18px]`, `backdrop-filter: blur(12px)`) and unlayered `.tv-card-focused` (`border-color: --t-accent`, `--t-shadow-card-focus` with a single seamless `inset 0 0 0 1px --t-accent` ring — never add an outer `0 0 0 2px` ring on top of a border or you get a double border).
5. **Keep `.tv-pill-primary`, `.tv-pill-danger`, and `.tv-card` in `@layer components` and `.tv-pill-focused`, `.tv-pill-danger-focused`, and `.tv-card-focused` unlayered** in `apps/tv/src/styles/app.css` so D-pad focus always overrides resting styles cleanly. Destructive actions (`Remove`, `Confirm Remove`) use `variant="danger"` (`--t-danger-soft` / `--t-danger-border` at rest, bold `--t-danger-focus-bg` `#dc2626` or `#e11d48` on `aurora` when focused — never the normal accent focus color).
6. **Zero-layout-shift slots on dynamic views:** Reserve fixed heights for changing content slots (e.g., Home hero `[chips + title]` group `h-[136px] lg:h-[152px] flex flex-col justify-end` so slack stays above the chips on 1-line titles, badge row `h-7`, 2-line clamped title `max-h-[96px] lg:max-h-[112px]`, subtitle `h-6`, progress/up-next slot `h-[44px]`) so long channel names or EPG/preview status updates never shift buttons or shelves.

## Open Notes / Pre-Release Verification

- **Real-TV check needed before v2.0.0:** confirm on target Samsung Tizen hardware that (a) inline `<script type="module">` output from `vite-plugin-singlefile` executes cleanly from `file://` inside the `.wgt`, (b) Tailwind v4 CSS (`@layer`, `@property`, `color-mix`) renders as expected, and (c) AVPlay hardware playback + `setDisplayMethod` modes work as expected.
- **Apps2Samsung:** current `tizen-community-packages` manifest uses `source: "build"` on `main` (`skip_npm: true`). Before merging `v2` -> `main`, open a PR switching Apps2Samsung to `source: "release"` pointing at the `VexonTV.wgt` uploaded by `.github/workflows/release.yml`.
- **Minor background discrepancy:** `apps/tv/index.html` sets `body { background: #07080a }` and `#splash { background-color: #050505 }`, while `apps/tv/src/styles/themes.css` defaults `--t-bg` to `#07090d`. Align them if splash-to-app transition shows a seam on TV.
- **Backlog reference:** `issues.md` (tracked in repo root) captures v1 UX pain points for the v2 rework.
- **Minor test coverage gaps:** `apps/tv/src/core/player.test.ts` can add tests for `clearRect` and `setRect` small-rect fallback; `apps/tv/src/core/api.test.ts` can add `loadM3uUrl` streaming tests.
