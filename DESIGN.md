---
version: "2.0"
name: VexonTV Design System
description: Unified 10-foot Samsung Tizen TV design language for VexonTV v2 — calm, showroom-scale translucent panels over the tinted cloudbreaker backdrop, rounded-[18px] cards and modals matching Home channel tiles, rounded-[10px] form inputs, high-contrast pill CTAs, subtle horizontal gradient status chips, tight Geist typography, four theme token sets (Midnight, Obsidian, Aurora, Amber), and Motion-driven View Transitions.

colors:
  # Default theme (Midnight) — mapped dynamically per theme via body[data-theme]
  bg: "#07090d"                      # body canvas fallback (never set on html or :root)
  rail-bg: "rgba(6, 9, 14, 0.88)"    # expanded sidebar scrim
  panel-bg: "rgba(11, 15, 22, 0.72)" # cards, QR panel, section containers
  modal-bg: "#0e121a"                # modal dialog shell (used at /96 and in VT group)
  surface: "rgba(255, 255, 255, 0.04)"
  surface-2: "rgba(255, 255, 255, 0.08)"
  surface-3: "rgba(255, 255, 255, 0.13)"
  surface-focus: "rgba(255, 255, 255, 0.11)"
  line: "rgba(255, 255, 255, 0.08)"    # hairline divider
  line-2: "rgba(255, 255, 255, 0.15)"  # resting card/modal/input border
  line-3: "rgba(255, 255, 255, 0.28)"  # secondary pill outline
  text: "#f3f5f8"                      # primary ink
  text-2: "#9ba4b4"                    # secondary copy, endpoints, labels
  text-3: "#646e80"                    # muted hints, placeholders, timestamps
  accent: "#8ab4f8"                    # theme accent (midnight)
  accent-soft: "rgba(138, 180, 248, 0.16)"
  on-accent: "#070a10"
  ok: "#2ee6a6"                        # active source / connected phone / valid detection
  warn: "#f6c445"                      # insecure http:// relay / expired QR code
  danger: "#f87171"                    # errors / destructive resting text
  danger-soft: "rgba(248, 113, 113, 0.14)"
  danger-border: "rgba(248, 113, 113, 0.38)"
  danger-focus-bg: "#dc2626"           # destructive D-pad focus fill (#e11d48 on aurora)
  danger-focus-text: "#ffffff"         # destructive D-pad focus ink
  live: "#ef4444"                      # live TV indicator dot
  primary-bg: "#f3f5f8"                # resting primary / preselected pill fill (distinct from focus)
  primary-text: "#080a0f"              # resting primary pill ink
  primary-border: "rgba(255, 255, 255, 0.22)"
  focus-bg: "#2563eb"                  # interactive D-pad focus fill (bold accent family)
  focus-text: "#ffffff"                # D-pad focus pill ink
  focus-ring: "rgba(96, 165, 250, 0.92)"
  scrim: "rgba(7, 9, 13, 0.82)"        # modal backdrop (bg-bg/82)
  qr-surface: "#ffffff"                # high-contrast QR backing plate
  qr-ink: "#0b0e14"                    # QR loader / error glyph

  # Theme accents & primary vs. focus pairs (body[data-theme])
  theme-midnight-accent: "#8ab4f8"
  theme-midnight-primary-bg: "#f3f5f8"
  theme-midnight-focus-bg: "#2563eb"
  theme-obsidian-accent: "#e4e4e7"
  theme-obsidian-primary-bg: "#27272a"
  theme-obsidian-focus-bg: "#ffffff"
  theme-aurora-accent: "#2dd4bf"
  theme-aurora-primary-bg: "#eef9f7"
  theme-aurora-focus-bg: "#2dd4bf"
  theme-amber-accent: "#febc06"
  theme-amber-primary-bg: "#f8f5ef"
  theme-amber-focus-bg: "#febc06"

typography:
  hero-title:
    fontFamily: Geist
    fontSize: 56px
    fontWeight: 600
    lineHeight: 1.06
    letterSpacing: -1.68px
  screen-title:
    fontFamily: Geist
    fontSize: 48px
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: -1.44px
  spec-value:
    fontFamily: Geist
    fontSize: 36px
    fontWeight: 400
    lineHeight: 1.0
    letterSpacing: -1.08px
  modal-title:
    fontFamily: Geist
    fontSize: 34px
    fontWeight: 600
    lineHeight: 1.12
    letterSpacing: -1.02px
  card-title:
    fontFamily: Geist
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.16
    letterSpacing: -0.7px
  pair-code-modal:
    fontFamily: ui-monospace
    fontSize: 42px
    fontWeight: 600
    lineHeight: 1.0
    letterSpacing: 6.72px
  pair-code-empty:
    fontFamily: ui-monospace
    fontSize: 32px
    fontWeight: 600
    lineHeight: 1.0
    letterSpacing: 5.12px
  lead:
    fontFamily: Geist
    fontSize: 21px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: -0.42px
  screen-subtitle:
    fontFamily: Geist
    fontSize: 19px
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: -0.38px
  cta-lg:
    fontFamily: Geist
    fontSize: 18px
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: -0.36px
  input:
    fontFamily: Geist
    fontSize: 18px
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: -0.27px
  input-mono:
    fontFamily: ui-monospace
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0px
  body:
    fontFamily: Geist
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: -0.26px
  button-md:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: -0.24px
  label:
    fontFamily: Geist
    fontSize: 15px
    fontWeight: 500
    lineHeight: 1.35
    letterSpacing: -0.22px
  kicker:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: -0.21px
  helper:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: -0.21px
  chip:
    fontFamily: Geist
    fontSize: 12px
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: -0.12px

rounded:
  input: 10px      # text inputs, textareas, inline alerts, detection bar, loading bar
  qr-plate: 12px   # rounded-xl — QR code white plate
  nav-tile: 14px   # sidebar icon buttons
  card: 18px       # rounded-[18px] — source cards, home channel tiles, modals, empty QR card
  pill: 9999px     # rounded-full — buttons, status chips, progress tracks

spacing:
  xxs: 4px         # chip icon-to-text gap (gap-1)
  xs: 8px          # field label gap, chip cluster gap
  sm: 12px         # action pill gap
  md: 16px         # compact horizontal rhythm
  lg: 20px         # form row gap (gap-5)
  xl: 24px         # card grid gap & section gap (gap-6)
  xxl: 32px        # card padding (p-8)
  modal-x: 40px    # modal horizontal padding (px-10)
  page-x: 56px     # screen horizontal padding (px-14)

components:
  screen-header:
    typography: "{typography.screen-title}"
    subtitleTypography: "{typography.screen-subtitle}"
    subtitleColor: "{colors.text-2}"
    ctaGap: "{spacing.md}"
    paddingBottom: "36px"

  source-card:
    baseClass: ".tv-card"
    focusedClass: ".tv-card-focused"
    backgroundColor: "{colors.panel-bg}"
    borderColor: "{colors.line-2}"
    borderColorActive: "rgba(138, 180, 248, 0.55)"
    borderColorFocused: "{colors.accent}"
    backgroundColorFocused: "{colors.modal-bg}"
    focusShadow: "0 18px 44px rgba(0, 0, 0, 0.58), inset 0 0 0 1px var(--t-accent)"
    rounded: "{rounded.card}"
    padding: "{spacing.xxl}"
    backdropBlur: "12px"
    metaRowHeight: "28px"
    statusSlotHeight: "58px"
    actionsRowHeight: "48px"

  home-hero:
    badgeRowHeight: "28px"
    titleSlotHeight: "96px (lg: 112px)"
    titleMaxLines: 2
    subtitleHeight: "24px"
    progressSlotHeight: "44px"
    actionsRowHeight: "48px"

  button-primary-lg:
    backgroundColor: "{colors.primary-bg}"
    textColor: "{colors.primary-text}"
    borderColor: "{colors.primary-border}"
    typography: "{typography.cta-lg}"
    rounded: "{rounded.pill}"
    height: "56px"
    padding: "0px 32px"

  button-secondary-lg:
    backgroundColor: "rgba(11, 15, 22, 0.58)"
    textColor: "{colors.text}"
    borderColor: "{colors.line-3}"
    typography: "{typography.cta-lg}"
    rounded: "{rounded.pill}"
    height: "56px"
    padding: "0px 32px"

  button-modal-primary:
    backgroundColor: "{colors.primary-bg}"
    textColor: "{colors.primary-text}"
    borderColor: "{colors.primary-border}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    height: "52px"
    padding: "0px 32px"

  button-modal-ghost:
    textColor: "{colors.text-2}"
    borderColor: "{colors.line-2}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    height: "52px"
    padding: "0px 28px"

  button-card-action:
    textColor: "{colors.text-2}"
    borderColor: "{colors.line-2}"
    typography: "{typography.button-md}"
    rounded: "{rounded.pill}"
    height: "48px"
    padding: "0px 24px"

  button-card-danger:
    backgroundColor: "{colors.danger-soft}"
    borderColor: "{colors.danger-border}"
    textColor: "{colors.danger}"
    focusedBackgroundColor: "{colors.danger-focus-bg}"
    focusedTextColor: "{colors.danger-focus-text}"
    typography: "{typography.button-md}"
    rounded: "{rounded.pill}"
    height: "48px"
    padding: "0px 24px"

  button-card-use:
    backgroundColor: "rgba(138, 180, 248, 0.18)"
    borderColor: "rgba(138, 180, 248, 0.45)"
    textColor: "{colors.text}"
    typography: "{typography.button-md}"
    rounded: "{rounded.pill}"
    height: "44px"
    minWidth: "104px"
    padding: "0px 24px"

  chip-live:
    textColor: "{colors.text}"
    borderColor: "rgba(239, 68, 68, 0.35)"
    backgroundGradient: "linear-gradient(to right, rgba(239, 68, 68, 0.25), rgba(239, 68, 68, 0.12), transparent)"
    backgroundSolidWhenPlaying: "{colors.live}"
    typography: "{typography.chip}"
    rounded: "{rounded.pill}"
    padding: "2px 10px"
    gap: "{spacing.xxs}"
    indicator: "6px solid dot"

  chip-active:
    textColor: "{colors.ok}"
    borderColor: "rgba(46, 230, 166, 0.35)"
    backgroundGradient: "linear-gradient(to right, rgba(46, 230, 166, 0.20), rgba(46, 230, 166, 0.10), transparent)"
    typography: "{typography.chip}"
    rounded: "{rounded.pill}"
    padding: "2px 10px"
    gap: "{spacing.xxs}"
    indicator: "6px solid dot"

  chip-proxy:
    textColor: "{colors.text-2}"
    borderColor: "rgba(138, 180, 248, 0.30)"
    backgroundGradient: "linear-gradient(to right, rgba(138, 180, 248, 0.18), rgba(138, 180, 248, 0.08), transparent)"
    typography: "{typography.chip}"
    rounded: "{rounded.pill}"
    padding: "2px 10px"
    gap: "{spacing.xxs}"
    indicator: "11px Shield icon"

  chip-proxy-insecure:
    textColor: "{colors.warn}"
    borderColor: "rgba(246, 196, 69, 0.35)"
    backgroundGradient: "linear-gradient(to right, rgba(246, 196, 69, 0.20), rgba(246, 196, 69, 0.10), transparent)"
    typography: "{typography.chip}"
    rounded: "{rounded.pill}"
    padding: "2px 10px"
    gap: "{spacing.xxs}"
    indicator: "11px Shield icon"

  text-input:
    backgroundColor: "rgba(7, 9, 13, 0.55)"
    textColor: "{colors.text}"
    placeholderColor: "{colors.text-3}"
    borderColor: "{colors.line-2}"
    borderColorFocused: "{colors.accent}"
    backgroundColorFocused: "{colors.surface-focus}"
    typography: "{typography.input}"
    rounded: "{rounded.input}"
    height: "56px"
    padding: "0px 16px"

  textarea-input:
    backgroundColor: "rgba(7, 9, 13, 0.55)"
    textColor: "{colors.text}"
    placeholderColor: "{colors.text-3}"
    borderColor: "{colors.line-2}"
    borderColorFocused: "{colors.accent}"
    typography: "{typography.input-mono}"
    rounded: "{rounded.input}"
    minHeight: "136px"
    padding: "14px 16px"

  modal-shell:
    backgroundColor: "rgba(14, 18, 26, 0.96)"
    borderColor: "{colors.line-2}"
    rounded: "{rounded.card}"
    maxWidth: "920px"
    shadow: "0 24px 64px rgba(0, 0, 0, 0.68)"

  modal-tabs:
    activeTextColor: "{colors.text}"
    inactiveTextColor: "{colors.text-3}"
    borderBottomColor: "{colors.line}"
    indicatorColor: "{colors.text}"
    indicatorFocusedColor: "{colors.accent}"
    indicatorHeight: "2px"
    typography: "{typography.body}"

  modal-scrim:
    backgroundColor: "{colors.scrim}"
    backdropBlur: "4px"

  qr-plate:
    backgroundColor: "{colors.qr-surface}"
    iconColor: "{colors.qr-ink}"
    rounded: "{rounded.qr-plate}"
    size: "256px"
    padding: "16px"
---

## Overview

VexonTV v2 is a **10-foot Samsung Tizen TV** interface built to read comfortably from a sofa over a live, tinted backdrop (`cloudbreaker-evening.png`). Every screen balances generous breathing room, translucent theme-aware containers (`bg-panel` / `bg-modal/96`), clear D-pad focus states, and calm Motion-powered transitions — never dense web dashboards or boxed SaaS tables.

**Key Characteristics:**
- **Showroom scale at 10 feet:** large headings (`48px`–`56px`), readable card titles (`28px`), calm regular-weight numeric metrics (`36px` `tabular-nums`), and generous button targets (`44px`–`56px`).
- **Clear shape separation:** containers and modals are soft and unified at `18px` (`rounded-[18px]`, matching Home channel tiles); inputs and nested feedback blocks are crisp at `10px` (`rounded-[10px]`); interactive actions and status chips are full pills (`rounded-full`).
- **Theme-first tokens:** no hardcoded dark hexes inside screen components. All surfaces, borders, text, and accents read from CSS variables on `body[data-theme]` across `midnight`, `obsidian`, `aurora`, and `amber`.
- **Single-line calm motion:** vanilla `motion` (`animate` and `animateView`) is the default animation engine, respecting `prefers-reduced-motion` and degrading gracefully without WAAPI or View Transitions.

## Colors

Source of truth: [`apps/tv/src/styles/themes.css`](apps/tv/src/styles/themes.css), mapped into Tailwind v4 `@theme inline` in [`apps/tv/src/styles/app.css`](apps/tv/src/styles/app.css).

### Themes

| Theme | `--t-bg` | `--t-accent` | Primary resting (`.tv-pill-primary`) | D-pad focus (`.tv-pill-focused`) |
| --- | --- | --- | --- | --- |
| **Midnight (default)** | `#07090d` | `#8ab4f8` | `#f3f5f8` / `#080a0f` | `#2563eb` / `#ffffff` |
| **Obsidian** | `#050506` | `#e4e4e7` | `#27272a` / `#f7f7f8` (`border: rgba(255,255,255,0.34)`) | `#ffffff` / `#060608` |
| **Aurora** | `#050b0e` | `#2dd4bf` | `#eef9f7` / `#041312` | `#2dd4bf` / `#041312` |
| **Amber** | `#090806` | `#febc06` | `#f8f5ef` / `#120d05` | `#febc06` / `#120d05` |

### Tizen / AVPlay Invariant
- **Never** set `background` on `html` or `:root`. Opaque fallback lives on `body` only, and full-screen layout wrappers stay `bg-transparent` during playback (`body.playing`) so the AVPlay hardware plane stays visible underneath.
- **`backdrop-filter: blur()`:** supported on modern Samsung Tizen TVs (2022+ / Tizen 6.5+, Chromium 85+); older models (Tizen 5.5 / 2020 and earlier) gracefully fall back to the translucent `--t-panel-bg` surface. It never blurs the AVPlay hardware video plane underneath. Verify on real TV hardware for scroll performance on horizontal card shelves — if janky on lower-end SoCs, drop blur on cards and keep it for modals/scrim only.

### Usage Rules
- **Resting primary / preselected action (`.tv-pill-primary`):** `{colors.primary-bg}` fill with `{colors.primary-text}` ink and `{colors.primary-border}` border. In `obsidian` (monochrome), primary drops to `#27272a` with `#f7f7f8` ink so it never clashes with pure white focus.
- **Interactive D-pad focus (`.tv-pill-focused` / `.tv-card-focused`):** bold, direct accent-family fill on pills (`{colors.focus-bg}` / `{colors.focus-text}` — `#2563eb` midnight, `#ffffff` obsidian, `#2dd4bf` aurora, `#febc06` amber) with `--t-shadow-focus` and `scale(1.02)`; single seamless `2px` accent border on cards (`border-accent` + `inset 0 0 0 1px var(--t-accent)`). **No CSS `:hover` styles on TV controls** — D-pad focus is the sole interactive highlight state. **Never** reuse `--t-focus-bg` for resting primary or active states.
- **Accent (`--t-accent`):** protocol kickers (`M3U`, `Xtream`, `Stalker`), focused borders/rings, active tab indicator when focused, progress bars, and subtle proxy chip gradient.
- **Destructive actions (`.tv-pill-danger` / `.tv-pill-danger-focused`):** resting uses `{colors.danger-soft}` fill, `{colors.danger-border}` border, and `{colors.danger}` ink (e.g., `Remove`, `Confirm Remove`). On D-pad focus, switches to bold `{colors.danger-focus-bg}` / `{colors.danger-focus-text}` (`#dc2626` / `#ffffff`, `#e11d48` / `#ffffff` on `aurora`) — never the normal accent focus color.
- **Semantic status:** `{colors.ok}` for active/connected states, `{colors.warn}` for insecure `http://` relays or expired codes, `{colors.danger}` for errors and destructive confirmation, `{colors.live}` for live stream dots.

## Typography

Single sans/display family: **`Geist`** (fallback: `SamsungOne`, `Samsung Sans`, `system-ui`). Monospace (`font-mono`) with `tabular-nums` is reserved for pairing codes, URLs, MAC addresses, and raw playlist text.

| Token | Size | Weight | Line Height | Tracking | Use |
| --- | --- | --- | --- | --- | --- |
| `{typography.hero-title}` | `56px` | `600` | `1.06` | `-1.68px` | Empty-state hero headings |
| `{typography.screen-title}` | `48px` | `600` | `1.08` | `-1.44px` | Top-level screen `h1` |
| `{typography.spec-value}` | `36px` | `400` | `1.0` | `-1.08px` | Large calm counters (channel count) |
| `{typography.modal-title}` | `34px` | `600` | `1.12` | `-1.02px` | Modal headings (`h2`) |
| `{typography.card-title}` | `28px` | `600` | `1.16` | `-0.7px` | Source / item card titles |
| `{typography.pair-code-modal}` | `42px` | `600` | `1.0` | `0.16em` | Modal pairing code (`font-mono`) |
| `{typography.pair-code-empty}` | `32px` | `600` | `1.0` | `0.16em` | Empty-state pairing code (`font-mono`) |
| `{typography.lead}` | `21px` | `400` | `1.5` | `-0.42px` | Empty-state supporting copy |
| `{typography.screen-subtitle}` | `19px` | `400` | `1.4` | `-0.38px` | Screen metadata summary |
| `{typography.cta-lg}` | `18px` | `500` | `1.25` | `-0.36px` | Screen header CTAs |
| `{typography.input}` | `18px` | `400` | `1.4` | `-0.27px` | Standard form inputs |
| `{typography.input-mono}` | `16px` | `400` | `1.5` | `0px` | URLs, credentials, MAC, M3U text |
| `{typography.button-md}` | `16px` | `500` | `1.25` | `-0.24px` | Card action pills |
| `{typography.label}` | `15px` | `500` | `1.35` | `-0.22px` | Input labels, modal alerts |
| `{typography.kicker}` | `14px` | `600` | `1.2` | `-0.21px` | Protocol label (`M3U`, `Xtream`, `Stalker`) |
| `{typography.helper}` | `14px` | `400` | `1.45` | `-0.21px` | Form hints and relay notices |
| `{typography.chip}` | `12px` | `600` | `1.25` | `-0.12px` | `Active`, `Proxy`, `Global proxy` chips |

## Layout

### Screen Shell
- Root content area clears the collapsed sidebar (`pl-[112px]`, expanded `pl-[300px]`).
- Standard screen padding: `px-14` (`56px`), content max width `max-w-[1540px]` centered (`mx-auto w-full`).
- Screen header sits at `pt-12 pb-9` with title/subtitle on the left and a pair of `h-14 rounded-full` CTAs on the right.
- Primary card grids use `grid-cols-1 xl:grid-cols-2 gap-6`.
- Empty states center a 2-column split (`max-w-[1220px]`, `lg:grid-cols-[1.18fr_0.82fr] gap-14`) directly over the backdrop: copy + CTAs left, translucent QR card right.

### Zero-Layout-Shift Slots
Every interactive card and dynamic hero reserves fixed dimensions so state updates never jump sibling content:
- Home hero `[chips + title]` group: `h-[136px] lg:h-[152px] flex flex-col justify-end` so slack stays **above** the chips on 1-line titles while keeping the bottom edge fixed on 2-line titles (`line-clamp-2` + `max-h-[96px] lg:max-h-[112px]`).
- Home hero badge row: `h-7 shrink-0 flex flex-nowrap items-center gap-2 overflow-hidden` (always hugs the top of the title by `12px`).
- Home hero subtitle: `h-6 flex items-center` with single-line `truncate`.
- Home hero progress / up-next slot: `h-[44px] flex flex-col justify-center` (always mounted).
- Top metadata row (cards): `h-7 flex items-center justify-between gap-4`.
- Status/metric slot (cards): `h-[58px] flex flex-col justify-center`.
- Card footer action bar: `h-[48px] flex items-center gap-3` beneath `border-t border-line pt-6`.
- Primary card state button (`Use` / `Active`): `min-w-[104px]`.
- Multi-tab modals keep shared fields (`Name`, `Proxy / Relay URL`) mounted outside the conditional tab block inside a fixed-height scrollable viewport (`h-[540px] max-h-[calc(100vh-20rem)] overflow-y-auto`).

## Elevation & Depth

| Level | Treatment | Use |
| --- | --- | --- |
| Backdrop | Image + `--t-backdrop-scrim` | Ambient background beneath all non-playback screens |
| Translucent Panel | `.tv-card` (`bg-panel backdrop-blur-md` + `1px` `border-line-2`) | All cards (Home + Sources), empty QR card, Settings sections |
| Focused Card | `.tv-card-focused` (`bg-modal` + `border-accent` + `--t-shadow-card-focus` = single `inset 0 0 0 1px var(--t-accent)` ring) | Remote-selected card (never stack an outer `0 0 0 2px` ring) |
| Floating Modal | `bg-modal/96` + `border-line-2` + `0 24px 64px rgba(0, 0, 0, 0.68)` | `AddSourceModal`, `PhoneSyncModal`, `UpdateModal` |
| Scrim | `bg-bg/82 backdrop-blur-sm` | Behind open modals |

## Shapes

### Border Radius Scale

| Token | Value | Tailwind | Use |
| --- | --- | --- | --- |
| `{rounded.input}` | `10px` | `rounded-[10px]` | Inputs, textareas, inline alerts, detection bar, loading card |
| `{rounded.qr-plate}` | `12px` | `rounded-xl` | White QR code container |
| `{rounded.nav-tile}` | `14px` | `rounded-[14px]` | Sidebar icon buttons |
| `{rounded.card}` | `18px` | `rounded-[18px]` | Source cards, Home channel tiles, modal shells, empty QR card |
| `{rounded.pill}` | `9999px` | `rounded-full` | Buttons, status chips, progress tracks |

## Components

### Cards (unified `.tv-card` + `.tv-card-focused`)
All cards across **Home** (`Continue watching`, `Favorites`, empty Favorites CTA, `Your sources`) and **Sources** share `.tv-card` (`@layer components` in [`apps/tv/src/styles/app.css`](apps/tv/src/styles/app.css)) and unlayered `.tv-card-focused`:
- Surface: `--t-panel-bg`, `1px solid --t-line-2`, `rounded-[18px]`, `backdrop-filter: blur(12px)`.
- Active (unfocused) state: `border-accent/55`.
- Focused state: `--t-modal-bg`, `border-color: --t-accent`, `--t-shadow-card-focus` (single seamless `2px` border via `inset 0 0 0 1px var(--t-accent)` — no outer ring).
- Inner badges/icons on focused cards (e.g., `ContinueWatchingCard` Play badge) use a plain depth shadow (`shadow-[0_6px_16px_rgba(0,0,0,0.5)]`), not `--t-shadow-focus`, to avoid a double halo.
- **Full `source-card` (`SourcesScreen`):** tight 2-band layout (`px-6 py-5 gap-4`) on `.tv-card` — row 1 (`h-7`) pairs protocol kicker (`15px` `text-accent`) + `· endpoint` on the left with status chips (`13px` `px-3 py-1`) on the right; row 2 (`h-[48px]`) pairs truncated title (`30px`/`32px`) left with metric/status (`30px`/`32px` count + `15px` label, or compact loading/error/idle state) right; action bar (`border-t pt-4 h-[44px]`, `h-11` `16px` pills with red `variant="danger"` `Remove`).
- **Compact Home cards (`Favorites` & `Your sources`):** identical sleek horizontal proportion (`h-[78px] w-[304px] xl:w-[328px] px-4 py-3`), single two-line stack (`16px` title + `13px` metadata with inline `text-accent` kicker — no duplicated protocol/active text, no redundant star icon inside Favorites cards), with optional EPG progress pinned flush to the bottom edge (`h-[3px]`, clipped by `overflow-hidden`) so height never shifts. Home `Your sources` cards pair the inline protocol kicker with the `Active` gradient chip on the right.

### Status Chips (Subtle Gradient)
All status chips on cards and hero share the exact same compact geometry (`gap-1`, `px-2.5 py-0.5`, `text-[12px]`, `font-semibold`, `leading-tight`, `rounded-full`, `border`):
- **Live:** `border-live/35 bg-gradient-to-r from-live/25 via-live/12 to-transparent text-text` with a `6px` dot (switches to solid `border-live/60 bg-live text-white` when preview video is actively playing).
- **Active:** `border-ok/35 bg-gradient-to-r from-ok/20 via-ok/10 to-transparent text-ok` with a `6px` dot.
- **Proxy / Global proxy:** `border-accent/30 bg-gradient-to-r from-accent/18 via-accent/8 to-transparent text-text-2` with an `11px` `Shield` icon.
- **Insecure `http://` proxy:** `border-warn/35 bg-gradient-to-r from-warn/20 via-warn/10 to-transparent text-warn` with an `11px` `Shield` icon.

### Buttons
- Screen header primary/secondary pair: `h-14 rounded-full px-8 text-[18px]`.
- Modal footer CTAs: `h-13 rounded-full px-7/px-8 text-[17px]`.
- Card actions: `h-11 rounded-full px-5/px-6 text-[16px]`.
- Resting primary / preselected action applies `.tv-pill-primary` (`@layer components` — `--t-primary-bg`, `--t-primary-text`, `--t-primary-border`).
- Destructive actions (`Remove`, `Confirm Remove`) apply `variant="danger"` (`.tv-pill-danger` at rest, unlayered `.tv-pill-danger-focused` on D-pad focus).
- Remote D-pad focus applies `.tv-pill-focused` (unlayered — bold accent-family `--t-focus-bg`, `--t-focus-text`, `--t-shadow-focus`, `scale(1.02)`). No CSS `:hover` styles on TV controls.

### Inputs
- Standard height `h-[56px]`, textarea `min-h-[136px]`, `rounded-[10px] border border-line-2 bg-bg/55 px-4`.
- **Never** make text inputs pill-shaped (`rounded-full`); keep them crisp at `10px`.
- Focused state: `border-accent bg-surface-focus shadow-[inset_0_0_0_1px_var(--t-accent)]`.
- Technical values (URLs, passwords, usernames, MACs, raw playlists) use `font-mono text-[16px] tracking-normal`.

### Modals
- Scrim (`bg-bg/82 backdrop-blur-sm`) + `rounded-[18px]` dialog shell (`max-w-[920px]` or `max-w-[960px]`).
- Header (`px-10 pt-9 pb-6`), optional tab strip (`px-10 border-b border-line`), scrollable fixed-height body (`h-[540px] max-h-[calc(100vh-20rem)] px-10 py-7`), and footer (`px-10 py-6 border-t border-line`).
- Shared fields (`Name`, `Proxy / Relay URL`) stay mounted outside conditional tab content so they never blink blank when switching tabs.

## Motion

Default engine: **vanilla `motion`** wrapped in [`apps/tv/src/lib/motion.ts`](apps/tv/src/lib/motion.ts). Always honor `prefers-reduced-motion` and degrade cleanly when WAAPI or `document.startViewTransition` is unavailable (e.g., `jsdom`, older Tizen WebViews).

### Tokens
- `TV_EASE = [0.23, 1, 0.32, 1]` — strong ease-out for entrances, crossfades, and morphs (never `ease-in`).
- `TV_EASE_IN_OUT = [0.77, 0, 0.175, 1]` — sliding tab indicator.
- Durations: `fast: 0.18s`, `base: 0.28s`, `modal: 0.38s`, `morphOpen: 0.42s`, `morphClose: 0.36s`, `exit: 0.22s`, `page: 0.38s`.

### Patterns
- **Card ↔ Modal shared-element morph (`animateView`):**
  - Use `runSourceModalViewTransition()` with `interrupt: "immediate"` so closing mid-open reverses cleanly without queuing.
  - Pair scrim with `.class("tv-vt-scrim")` (`z-index: 40`) and morphing surface with `.class("tv-vt-modal")` (`z-index: 50`, solid `var(--t-modal-bg)`, `1px` `var(--t-line-2)`, `border-radius: 18px`).
  - Keep `::view-transition-old/new(.tv-vt-modal)` at `1:1` scale (`object-fit: none !important; object-position: left top !important; mix-blend-mode: normal`).
  - Fade `old` out fast (`0.09s`) and reveal `new` after `0.07s–0.08s` so text never stretches or overlaps during resize.
- **Persistent exits (non-VT modals & badges):** use `usePresence(present, exitMs)` and `useModalMotion(open)`.
- **Tab switches:** animate only the changing slot (`[data-source-mode-fields]`) and layout position of reused siblings (`[data-source-proxy-field]`) using `animateView()` with `.crop(false)` and `interrupt: "immediate"`. Never reset opacity to `0` on reused fields.
- **Staggered screen mount:** subtle `opacity: [0, 1], y: [10, 0]` with `stagger(0.04, { startDelay: 0.02 })` only on initial mount.

## Remote & D-Pad Focus

- **D-pad focus is the sole interactive highlight state — NO CSS `:hover` styles on TV controls.** Never add `hover:` / `group-hover:` utilities on TV buttons, cards, or nav items; mouse hover creates confusing double highlights alongside D-pad focus.
- Keep `.tv-pill-primary` and `.tv-card` inside `@layer components` and `.tv-pill-focused` / `.tv-card-focused` unlayered in `apps/tv/src/styles/app.css` so D-pad focus always overrides resting styles cleanly.
- Every interactive region registers a zone handler (`content` / `modal`) supporting `up`, `down`, `left`, `right`, `select`, and `back`.
- Multi-column form rows (e.g., Xtream `Username` / `Password`) must support horizontal `left`/`right` focus traversal when not actively typing inside an input (`document.activeElement`).
- Store IDs/flags needed by animated close transitions in refs (not stale React/Preact closures) so rapid open/close presses always morph back to the correct element.

## Do's and Don'ts

### Do
- Match `rounded-[18px]` on cards, channel tiles, and modals across all screens, using `.tv-card` + `.tv-card-focused`.
- Separate resting primary/preselected actions (`.tv-pill-primary`) from bold accent-family D-pad focus (`.tv-pill-focused`).
- Use a single seamless `2px` accent focus border on cards (`border-accent` + `inset 0 0 0 1px var(--t-accent)`).
- Keep text inputs `rounded-[10px]` and buttons/chips `rounded-full`.
- Use identical compact sizing (`px-2.5 py-0.5 text-[12px] gap-1`) and subtle horizontal gradients on status chips (`Live`, `Active`, `Proxy`, `Global proxy`).
- Reserve fixed heights for changing hero and card slots and hoist shared form fields across tabs.
- Use theme tokens (`bg-panel`, `bg-modal`, `text-text`, `border-line-2`, `accent`, `ok`, `warn`, `danger`) so all four themes work automatically.
- Prefer `animateView()` / `motionAnimate()` over ad-hoc CSS keyframes for complex transitions and exits.

### Don't
- Don't add CSS `:hover` or `group-hover:` styles to TV controls — D-pad focus only.
- Don't reuse `--t-focus-bg` for resting primary or active states.
- Don't stack an outer `0 0 0 2px` ring on top of a `border` (produces a double-border seam); don't put `--t-shadow-focus` on tiny inner badges inside focused cards.
- Don't give Home `Your sources` cards a separate design language (no glowing dots or boxed icons — reuse the `source-card` kicker + `Active` gradient chip).
- Don't make text inputs pill-shaped (`rounded-full`).
- Don't hardcode dark background colors like `#070a10` or `#020408` inside screens or modals.
- Don't set `background` on `html` or `:root` (breaks the AVPlay video layer).
- Don't allow `object-fit: cover` to stretch text snapshots during card ↔ modal View Transitions.
- Don't use `interrupt: "wait"` on user-initiated modal open/close or tab switches.
- Don't reset opacity on reused form fields when switching tabs.
