# Developing VexonTV

Notes for whoever works on the app. If you only want to watch TV, the
[README](../README.md) is all you need.

## Build and test

```bash
pnpm install                           # install workspace dependencies (pnpm only)
pnpm dev                               # Vite dev server for @vexontv/tv
pnpm dev:web                           # Astro dev server for @vexontv/web
pnpm check                             # version:check, format:check, lint, typecheck, test, build
pnpm test                              # version tooling tests + Vitest across workspaces
pnpm format                            # prettier --write .
pnpm lint                              # eslint apps/*/src packages/*/src tools/*.{js,mjs}
pnpm build:wgt                         # build @vexontv/tv + package -> dist/VexonTV.wgt
pnpm sim:tv                            # build @vexontv/tv and launch in Tizen TV Web Simulator
python3 tools/make-icon.py logo.png    # -> apps/tv/icon.png + apps/tv/brand.png
```

pnpm is the only package manager here. `tools/only-pnpm.mjs` runs on `preinstall` and aborts
`npm`/`yarn` so a second lockfile is never written next to `pnpm-lock.yaml`. `package.json`
pins the pnpm version in `packageManager`.

## Installing by hand

```bash
pnpm build:wgt
tizen install -n dist/VexonTV.wgt -t <tv>       # or drop it into Apps2Samsung
tizen run -p ts9k4m2w8p.VexonTV -t <tv>
```

The package is an unsigned `.wgt`; whoever installs it signs it.

## Testing without the TV

- `pnpm dev` runs the TV UI in a desktop browser with an HTML5 `<video>` fallback (`devPlayer.ts`)
  and keyboard navigation (arrows = D-pad, `Enter` = OK, `Escape` = Back).
- `pnpm sim:tv` packages the built TV app and launches it in the official Samsung Tizen TV Web
  Simulator when Tizen Studio is installed.
- Real Samsung hardware is still required to verify AVPlay decoding, `setDisplayMethod` modes,
  and `.wgt` execution from `file://`.

## Style

Prettier rules: four spaces, double quotes, **no semicolons**, 100 columns. ESLint 10 with
`typescript-eslint` enforces TypeScript rules across `apps/*/src`, `packages/*/src`, and
`tools/*.{js,mjs}`. Use `import type` for type-only imports, avoid `any`, and do not leave empty
`catch` blocks. `pnpm check` runs version checks, formatting, linting, typechecking, tests, and
builds.

## Project layout

```text
apps/tv/            @vexontv/tv — Preact + @preact/signals + Tailwind v4 + Vite (singlefile)
  config.xml        Tizen package manifest (id/package preserved, numeric version core only)
  index.html        Inline boot splash + body-only background + Vite entry
  src/core/         AVPlay/HTML5 player, API parsers, EPG, library, sources, sync, focus, updates
  src/screens/      HomeScreen, LiveTvScreen, SourcesScreen, SettingsScreen
  src/components/   Modals, PlayerOverlay, Sidebar, QR sync UI, shared ui/ primitives
apps/web/           @vexontv/web — Astro 6 + Preact + Tailwind v4 on Cloudflare Workers
packages/shared/    @vexontv/shared — shared types/parsers, SyncPayloadV1 contract, E2EE
tools/              .wgt packager, icon generator, simulator launcher, pnpm guard, version tool
docs/               these notes, publishing guide, banner and screenshots
```

## Two things you cannot see from the code

- **The boot splash is inline** in `apps/tv/index.html`, with its own styles, because it is the
  first frame: waiting for a stylesheet would show black instead. The app hides it as soon as it
  paints; if startup fails, the splash stays visible instead of a blank screen.
- **Never set `background` on `html` or `:root`.** Keep opaque canvas background on `body` only
  so it does not propagate to the root canvas and cover the AVPlay video plane.
