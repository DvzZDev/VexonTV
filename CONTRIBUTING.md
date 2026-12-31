# Contributing

Monorepo, still a small set of rules. `pnpm check` is the gate: if it is green and the commit
reads right, the pull request is fine. Nothing here is set in stone — if a rule gets in the way
of a good patch, say so in the pull request instead of working around it.

## Before you start

- Node 22+.
- **pnpm only.** `tools/only-pnpm.mjs` runs on `preinstall` and aborts `npm` and `yarn`,
  which would write a second lockfile next to `pnpm-lock.yaml`.
- Python 3 — only needed for `pnpm build:wgt`, which packages the TV bundle with
  `tools/build-wgt.py`.

## Monorepo layout

- `apps/tv` — Samsung Tizen TV app (`@vexontv/tv`): Preact + Vite single-file bundle, AVPlay
  with HTML5 fallback.
- `apps/web` — landing page + mobile QR pairing (`@vexontv/web`): Astro + Preact on Cloudflare
  Workers.
- `packages/shared` — shared source parsers, `SyncPayloadV1` contract, and E2EE
  (`@noble/ciphers`).

## The flow

```bash
# fork, then
git clone git@github.com:<you>/VexonTV.git && cd VexonTV
pnpm install
git switch -c fix/whatever origin/v2   # use origin/main once v2 ships
# change something
pnpm dev:tv   # TV app
pnpm dev:web  # landing page + QR pairing
pnpm check
git commit
```

Open the pull request against `v2` (or `main` once v2 ships). CI (`.github/workflows/test.yml`)
runs `pnpm check` on every pull request and also packages `dist/VexonTV.wgt` as a downloadable
artifact so you can test the build on a TV. Run `pnpm check` before you push: a red check reads
better on your machine.

## What `pnpm check` is

`pnpm version:check && pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`.

`version:check` verifies the lockstep versions across all four `package.json` files and the
numeric core in `apps/tv/config.xml`, and catches hardcoded app versions. Then Prettier, ESLint,
typechecks, the version tooling tests plus Vitest across every package, and the workspace
builds. A style nit fails before a real test runs, on purpose: `pnpm format` and `pnpm lint` fix
it for you.

## Commits

Conventional Commits, English, imperative, lowercase, scope when it helps:

```
fix(tv): the source shortcuts answer the remote, drop the recent block
feat(shared): a list that is already imported resyncs, it does not download
docs: document the v2 monorepo flow
```

One change per commit, not one file per commit. The body is for the why, not the what: the
diff already says what.

## Tests

Any change with a branch, a loop, a parser, or a money/security path leaves one runnable check
behind, in the package it belongs to (`apps/tv`, `apps/web`, `packages/shared`). No frameworks
beyond what is there, no fixtures nobody asked for. If what you fixed cannot be tested here —
anything that needs the TV, AVPlay, real hardware decoding — say how you checked it instead.

## Style

`pnpm format` and `pnpm lint` own the formatting: four spaces, double quotes, no semicolons,
100 columns, `const`/`let`, arrow functions, template literals. Do not hand-format and do not
fight the tools. `eslint.config.mjs` and `.prettierrc` are the whole story; the Tizen/AVPlay
invariants live in [AGENTS.md](AGENTS.md). Comments only where the code cannot say it, and in
English.

## Versioning

Versions are lockstep across the monorepo: root `package.json`, `apps/tv/package.json`,
`apps/web/package.json`, and `packages/shared/package.json` always share the same SemVer
version. `apps/tv/config.xml` stores only the numeric `x.y.z` core, as Tizen requires. Bump
with `pnpm version:set <x.y.z[-prerelease]>`; never hand-edit version strings in individual
files. `pnpm version:check` (also part of `pnpm check`) catches drift and hardcoded versions.

## Please do not

- **Paste real playlists, panel URLs, usernames or MAC addresses** in an issue or a pull
  request. This app is about provider portals; redact the credentials before you quote
  anything, and use the fake ones from `apps/tv/test/sample.m3u`.
- **Break the Tizen/AVPlay invariants.** Read [AGENTS.md](AGENTS.md) before touching
  `apps/tv/src/core/player.ts`, `apps/tv/config.xml`, or `apps/tv/vite.config.ts` — hardware
  behavior is not obvious from a browser, and those rules carry the app.
- **Hand-edit version drift.** Don't edit version strings in individual `package.json` files or
  `apps/tv/config.xml`; use `pnpm version:set <ver>`.
- **Load runtime code from a CDN.** The TV app is a single-file `.wgt` that must boot offline;
  add dependencies through pnpm only when they earn their place.
- **Reformat files you did not touch.** Prettier is enforced, so a stray reformat hides your
  actual change in the diff.
