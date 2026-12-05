---
name: "音游机房排卡板 (Acrylic Card Rail)"
description: "Frosted pearl-acrylic arcade card rail console paired with a true neutral matte-charcoal 5m TV callout board for Japanese rhythm game rooms."
colors:
  maimai-blue: "#0b67c2"
  maimai-blue-hover: "#0954a0"
  maimai-blue-soft: "#e6f1fc"
  chunithm-amber: "#965900"
  ongeki-crimson: "#c41e4c"
  sdvx-violet: "#5632d6"
  tv-callout-gold: "#f3c424"
  live-emerald: "#0a744d"
  live-emerald-soft: "#e4f6ee"
  live-pulse: "#109e68"
  idle-slate: "#475569"
  idle-slate-soft: "#ebf0f6"
  duo-rose: "#ad1843"
  duo-rose-soft: "#fcebf0"
  solo-slate: "#334155"
  solo-slate-soft: "#eaeff6"
  memo-ochre: "#5e3a00"
  memo-cream: "#fff7dc"
  memo-border: "#e5cb7c"
  defer-rust: "#b03216"
  defer-rust-soft: "#fff0eb"
  danger-crimson: "#bd1f38"
  danger-crimson-soft: "#fdecef"
  pearl-acrylic: "#eef2f7"
  frosted-channel: "#dde4ee"
  pvc-white: "#ffffff"
  acrylic-veil: "#f5f7fb"
  topbar-frost: "rgba(255, 255, 255, 0.94)"
  cabinet-ink: "#121826"
  slate-ink: "#414e65"
  muted-ink: "#5a6880"
  hairline-subtle: "rgba(18, 24, 38, 0.08)"
  hairline-default: "rgba(18, 24, 38, 0.14)"
  hairline-strong: "rgba(18, 24, 38, 0.24)"
  tv-charcoal: "#121213"
  tv-panel: "#1b1b1d"
  tv-band: "#232326"
  tv-ink: "#f5f5f4"
  tv-ink-secondary: "#b4b4ba"
  tv-ink-muted: "#9c9ca4"
  tv-line: "rgba(255, 255, 255, 0.12)"
  tv-line-subtle: "rgba(255, 255, 255, 0.07)"
typography:
  display-tv:
    fontFamily: "Chakra Petch, Noto Sans SC, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  display:
    fontFamily: "Chakra Petch, Noto Sans SC, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Chakra Petch, Noto Sans SC, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Chakra Petch, Noto Sans SC, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  card-title:
    fontFamily: "Chakra Petch, Noto Sans SC, sans-serif"
    fontSize: "1.15rem"
    fontWeight: 700
    lineHeight: 1.25
  body:
    fontFamily: "Lexend, Noto Sans SC, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Lexend, Noto Sans SC, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.4
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "0.9375rem"
    fontWeight: 700
    lineHeight: 1
    fontFeature: "tnum"
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
components:
  button-primary:
    backgroundColor: "{colors.maimai-blue}"
    textColor: "{colors.pvc-white}"
    typography: "{typography.body}"
    rounded: "10px"
    padding: "8px 14px"
    height: "38px"
  button-primary-hover:
    backgroundColor: "{colors.maimai-blue-hover}"
    textColor: "{colors.pvc-white}"
  button-game-tint:
    backgroundColor: "color-mix(in srgb, #0b67c2 10%, #ffffff)"
    textColor: "{colors.maimai-blue}"
    typography: "{typography.body}"
    rounded: "10px"
    padding: "8px 14px"
    height: "38px"
  button-game-tint-hover:
    backgroundColor: "{colors.maimai-blue}"
    textColor: "{colors.pvc-white}"
  button-soft:
    backgroundColor: "{colors.acrylic-veil}"
    textColor: "{colors.slate-ink}"
    typography: "{typography.body}"
    rounded: "10px"
    padding: "8px 14px"
    height: "38px"
  button-soft-hover:
    backgroundColor: "{colors.frosted-channel}"
    textColor: "{colors.cabinet-ink}"
  button-danger:
    backgroundColor: "{colors.danger-crimson-soft}"
    textColor: "{colors.danger-crimson}"
    rounded: "10px"
    padding: "8px 14px"
    height: "38px"
  button-sm:
    rounded: "{rounded.sm}"
    padding: "5px 10px"
    height: "32px"
    typography: "{typography.label}"
  rack-game-tab:
    backgroundColor: "rgba(255, 255, 255, 0.56)"
    textColor: "{colors.slate-ink}"
    typography: "{typography.body}"
    rounded: "12px 12px 0 0"
    padding: "11px 14px 12px"
  rack-game-tab-selected:
    backgroundColor: "{colors.pvc-white}"
    textColor: "{colors.cabinet-ink}"
  cabinet-dock:
    backgroundColor: "{colors.pvc-white}"
    textColor: "{colors.cabinet-ink}"
    typography: "{typography.display}"
    rounded: "{rounded.lg}"
    padding: "20px 18px 18px"
  pvc-queue-card:
    backgroundColor: "{colors.pvc-white}"
    textColor: "{colors.cabinet-ink}"
    typography: "{typography.card-title}"
    rounded: "{rounded.md}"
    padding: "12px 15px 12px 12px"
  text-input:
    backgroundColor: "{colors.pvc-white}"
    textColor: "{colors.cabinet-ink}"
    typography: "{typography.body}"
    rounded: "10px"
    padding: "9px 12px"
    height: "42px"
  remark-ribbon:
    backgroundColor: "{colors.memo-cream}"
    textColor: "{colors.memo-ochre}"
    typography: "{typography.label}"
    rounded: "6px"
    padding: "2px 9px"
  tv-panel:
    backgroundColor: "{colors.tv-panel}"
    textColor: "{colors.tv-ink}"
    typography: "{typography.display-tv}"
    rounded: "{rounded.lg}"
    padding: "22px 24px"
  tv-callout-ribbon:
    backgroundColor: "{colors.tv-callout-gold}"
    textColor: "{colors.tv-charcoal}"
    typography: "{typography.headline}"
    padding: "14px 28px"
---

# Design System: 音游机房排卡板 (Acrylic Card Rail)

## Overview

**Creative North Star: "The Acrylic Card Rail"**

This design system translates the physical frosted-acrylic card rail mounted beside Japanese rhythm-game cabinets into a fast, zero-friction operate console and an across-the-room TV callout board. Players holding a phone between credits encounter a bright pearl-acrylic backplate (`#eef2f7`), flush rack-edge game index tabs, side-by-side cabinet bays, and a recessed acrylic slot channel (`#dde4ee`) carrying crisp single-layer white PVC queue cards (`#ffffff`) stamped with etched `#01` stubs, IC contact pads, and pinned memo-note ribbons for solo remarks.

The system deliberately rejects both dark-neon SaaS cards and sterile clinic waiting-ticket screens. Operate-mode surfaces stay bright, calm, and scannable under mixed indoor arcade lighting, while the dedicated big-screen TV mode shifts into a true neutral matte-charcoal board (`#121213`) with high-contrast callout ribbons (`#f3c424`) tuned for five-meter legibility beside illuminated cabinets.

**Key Characteristics:**
- Tactile pearl-acrylic and frosted-channel tonal layering on the operate console, paired with a true neutral matte-charcoal TV board.
- Per-game color coding (maimai blue, CHUNITHM amber, O.N.G.E.K.I. crimson, SDVX violet) calibrated to a shared WCAG AA contrast band (`>= 5.6:1` with white).
- Single-source elevation: hairline structural strokes at rest, clearing cleanly to borderless shadows only on card hover lift and modal overlays.
- Arcade-native semantic separation for 2P pair play, 1P solo play, mandatory solo remarks, and polite one-slot deferrals.
- Dominant player-name display typography (`2rem` operate bays, `2.5rem` TV board) anchored by tabular monospace indices and bespoke geometric controller emblems.

## Colors

The palette balances a cool frosted-acrylic neutral ladder for handheld operation, four equally luminous game identity hues, non-colliding semantic etiquette tags, and an achromatic matte-charcoal dark scheme reserved strictly for the 5-meter TV display board.

### Primary
- **Maimai Cabinet Blue** (`#0b67c2`): Primary interactive accent, focus outline, links, default maimai DX game accent, and primary submit CTAs.
- **Maimai Blue Hover** (`#0954a0`): Deepened hover fill for solid primary buttons.
- **Maimai Blue Soft** (`#e6f1fc`): Soft highlight fill used for "my card" (`我的排卡`) ownership tags.

### Secondary
- **CHUNITHM Amber** (`#965900`): Game accent for CHUNITHM index tabs, cabinet emblem shells, and action CTAs.
- **O.N.G.E.K.I. Crimson** (`#c41e4c`): Game accent for O.N.G.E.K.I. index tabs, cabinet emblem shells, and action CTAs.
- **SOUND VOLTEX Violet** (`#5632d6`): Game accent for SDVX index tabs, cabinet emblem shells, and action CTAs.
- **TV Callout Gold** (`#f3c424`): High-visibility accent on the matte-charcoal TV board for active voice callout ribbons, `NEXT` / `#02` slot indices, and the unlocked admin badge.

### Tertiary
- **Live Emerald** (`#0a744d`), **Live Emerald Soft** (`#e4f6ee`), **Live Pulse** (`#109e68`): Active playing cabinet status chip, connected cloud sync badge, and animated playing indicator dot.
- **Idle Slate** (`#475569`), **Idle Slate Soft** (`#ebf0f6`): Vacant cabinet status chip and local-mode sync pill.
- **Duo Rose** (`#ad1843`), **Duo Rose Soft** (`#fcebf0`): 2P pair-play badge and the `&` separator linking paired player names.
- **Solo Cool Slate** (`#334155`), **Solo Cool Slate Soft** (`#eaeff6`): 1P solo-play badge on operate consoles, visually separated from pinned remarks.
- **Memo Ochre** (`#5e3a00`), **Memo Cream** (`#fff7dc`), **Memo Border** (`#e5cb7c`): Pinned solo-remark memo-note ribbon, required-remark badge, and hover state for quick-remark preset chips.
- **Deferral Rust** (`#b03216`), **Deferral Rust Soft** (`#fff0eb`): Pass/deferral counter badge (`已顺延 N 次`).
- **Danger Crimson** (`#bd1f38`), **Danger Crimson Soft** (`#fdecef`): Destructive actions (remove card, clear queue), form validation error banners, invalid input rings, and sync error pills.

### Neutral
- **Pearl Acrylic** (`#eef2f7`): Main operate-mode canvas backplate and scrollbar track.
- **Frosted Channel** (`#dde4ee`): Recessed queue rail track, view-switcher well, segmented control track, and inactive queue count pill fill.
- **PVC White** (`#ffffff`): Single-layer PVC queue cards, cabinet docks, active rack-edge tabs, enqueue and settings panels, modal dialogs, inputs, and inverse button ink.
- **Acrylic Veil** (`#f5f7fb`): Recessed card stubs, dock header/action bands, soft buttons, quick-remark chips, and panel banners.
- **Topbar Frost** (`rgba(255, 255, 255, 0.94)`): Sticky station header paired with `10px` backdrop blur.
- **Cabinet Ink** (`#121826`), **Slate Ink** (`#414e65`), **Muted Ink** (`#5a6880`): Three-step light-mode ink hierarchy, all clearing WCAG AA (`>= 4.5:1`) on white and pearl surfaces.
- **Structural Hairlines** (`rgba(18, 24, 38, 0.08)` subtle, `rgba(18, 24, 38, 0.14)` default, `rgba(18, 24, 38, 0.24)` strong): Crisp resting contours, internal dividers, dashed empty-rail outline, and hover border upgrades.
- **TV Matte Charcoal Stack** (`#121213` canvas & callout ink, `#1b1b1d` panel surface, `#232326` panel header band): Achromatic dark surfaces (`OKLCH C <= 0.006`) for 5-meter TV viewing without blue-slate cast.
- **TV Ink & Dividers** (`#f5f5f4` primary ink, `#b4b4ba` secondary ink, `#9c9ca4` muted ink, `rgba(255, 255, 255, 0.12)` line, `rgba(255, 255, 255, 0.07)` subtle line): Crisp dark-mode legibility and edge-to-edge cabinet cell dividers.

### Named Rules
**The Per-Game Accent Budget Rule.** Solid per-game accent fills belong only to the active game emblem, the main enqueue submit button, and the vacant-cabinet call-next CTA; secondary actions such as "打完并一键续排" use a 10% tinted fill (`color-mix(in srgb, var(--game-accent) 10%, #ffffff)`) that saturates solid only on hover, keeping active cabinet status louder than chrome.

**The Zero-Collision Etiquette Rule.** On operate consoles, every arcade etiquette state occupies a distinct hue family—emerald for live play, rose for 2P pairs, cool slate for 1P solo, warm memo-cream for pinned solo remarks, and rust for deferrals—so players decode turn status at a glance without reading a legend.

**The True Neutral Charcoal TV Rule.** Full-viewport big-screen mode drops cool pearl acrylic in favor of zero-slate matte charcoal (`#121213`, `#1b1b1d`, `#232326`) so `#f5f5f4` player names and `#f3c424` callout banners cut cleanly across dimly lit arcade rooms at 5 meters.

## Typography

**Display Font:** Chakra Petch (with Noto Sans SC, sans-serif)
**Body Font:** Lexend (with Noto Sans SC, sans-serif)
**Label/Mono Font:** JetBrains Mono (with ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)

**Character:** Self-hosted `@fontsource` faces combine Chakra Petch's chamfered arcade-hardware geometry for player names and cabinet titles with Lexend and Noto Sans SC's calm, open counters for Chinese/English UI copy, anchored by tabular JetBrains Mono for indices and live clocks.

### Hierarchy
- **TV Display** (`700`, `2.5rem` / `40px` multi-bay and `2.2rem` single-bay, `1.15` line-height, `-0.02em` tracking): Active player names on the 5-meter big-screen callout board (`2rem` below `720px`).
- **Display** (`700`, `2rem` / `32px` desktop and `1.65rem` mobile, `1.15` line-height, `-0.025em` tracking): Active player names staged inside operate-mode cabinet dock bays.
- **Headline** (`700`, `1.5rem` / `24px`, `1.2` line-height, `-0.02em` tracking): Selected game console heading (`舞萌 maimai DX`) and TV callout announcement text (`1.45rem`).
- **Title** (`700`, `1.25rem` / `20px`, `1.2` line-height, `-0.02em` tracking): Station header room title, queue rail title, enqueue panel banner, and settings card headers.
- **Card Title** (`700`, `1.15rem` / `18.4px`, `1.25` line-height): Waiting player nicknames on single-layer PVC queue cards and TV queue rows.
- **Body** (`400` copy / `600` controls, `0.9375rem` / `15px` base and `0.875rem` / `14px` inputs & buttons, `1.5` line-height): Descriptions (constrained to `max-width: 65ch` on settings panels and `44ch` on empty rail guidance), form controls, and navigation tabs.
- **Label** (`700`, `0.75rem` / `12px`, `1.4` line-height): Field labels, status chips, pinned memo-note ribbons, wait times, and compact action buttons (`11px` on `mode-tag` and `sync-pill`).
- **Mono** (`700`, `0.9375rem` / `15px` slot index, `0.75rem` timers & badges, `1.5rem` TV clock, `1` line-height, `tabular-nums`): PVC card `#01` indices, `NEXT`/`WAIT` stub tags (`10px`), elapsed cabinet timers, queue count badges, and the SQL schema preview box.

### Named Rules
**The Dominant Player Stage Rule.** Active player names inside cabinet docks always render at `>= 2rem` (`32px`) on desktop operate consoles (`1.65rem` on mobile) and `>= 2.2rem`–`2.5rem` on the TV board, ensuring the person currently at the machine is the single largest visual anchor on screen.

**The Tabular Index Rule.** Every numeric counter, elapsed cabinet timer, `#01` card stub, and wall clock applies `font-variant-numeric: tabular-nums` (paired with JetBrains Mono for indices and clocks) so 1-second timer ticks and queue updates never jitter adjacent layout.

## Layout

Operate-mode views sit inside a centered `1360px` maximum-width workspace (`padding: 20px` desktop, `12px` at `<= 720px`) built on a 4px rhythm (`4px`, `8px`, `12px`, `16px`, `20px`, `24px`, `32px`). A sticky translucent top station bar (`padding: 10px 20px`, `z-index: 30`) holds the brand mark and sync pill on the left, a recessed three-tab view switcher in the center, and compact utility actions (refresh, QR share, admin lock) on the right.

Directly below the station bar on the console view, flush rack-edge game index tabs span the full container width (`gap: 4px`, `margin-bottom: 24px`) above an asymmetric two-column `.console-grid` (`minmax(0, 1fr) 364px`, `gap: 24px`). The left column stacks active cabinet docks (`repeat(auto-fit, minmax(280px, 1fr))`, `gap: 16px`, `margin-bottom: 32px`) directly over the open shared frosted-acrylic queue rail, while the right column pins the inline quick-enqueue form (`position: sticky; top: 76px`). The Settings surface uses a balanced two-column split (`minmax(0, 1.08fr) minmax(0, 0.92fr)`, `gap: 20px`).

The full-viewport TV board switches to a 12-column grid (`gap: 18px`, `padding: 22px 28px 28px`) where multi-cabinet games (such as 2-bay maimai DX) claim all 12 columns with a `1.45fr / 0.85fr` cabinets-to-queue internal split, while single-cabinet games sit three-across (`span 4`). Two structural breakpoints govern adaptation:
- **`<= 1080px` (Tablet / Narrow Desktop):** Console and settings layouts collapse to a single column, the enqueue form unsticks, a `快速排卡` jump button appears in the section header, and TV single-bay panels widen to `span 6` with stacked multi-bay queues.
- **`<= 720px` (Mobile Phone):** Workspace padding tightens to `12px`, the top view switcher drops onto a full-width bottom bar (`order: 3`), the rack-edge game strip switches to a single horizontally scrollable row with compact mobile titles (`舞萌 maimai`, `中二节奏`, `音击`, `SDVX`) and hidden secondary counts, cabinet stage heights compress (`min-height: 82px`), PVC card actions wrap cleanly into a full-width bottom row separated by a subtle hairline, and all TV panels stack to `span 12`.

## Elevation & Depth

This system is flat-by-default and relies primarily on cool tonal stepping paired with crisp hairlines to convey physical layering: the pearl-acrylic canvas (`#eef2f7`) recedes behind white cabinet docks (`#ffffff`) and drops down into the recessed frosted-acrylic rail channel (`#dde4ee`), inside which single-layer white PVC cards sit flush. Drop shadows are withheld completely at rest and reserved strictly for transient interactive lift and modal overlays.

### Shadow Vocabulary
- **Lift Shadow** (`box-shadow: 0 12px 26px -10px rgba(15, 25, 45, 0.2)`): Applied exclusively when hovering a PVC queue card inside the frosted rail channel as it rises `translateY(-1px)`.
- **Overlay Shadow** (`box-shadow: 0 22px 48px -12px rgba(12, 18, 30, 0.32)`): Applied to modal dialog cards (`QrShareDialog`, `AdminUnlockDialog`) over the blurred scrim (`rgba(14, 16, 22, 0.56)`) and fixed toast notifications.
- **Input Focus Halo** (`box-shadow: 0 0 0 3px rgba(11, 103, 194, 0.14)`, danger variant `0 0 0 3px rgba(189, 31, 56, 0.12)`): Tight ring around focused or invalid form fields.

### Named Rules
**The Border-or-Shadow Rule.** Never stack a structural border and a drop shadow simultaneously on the same surface. Resting docks, tabs, panels, and PVC cards use `1px`–`1.5px` hairlines with zero shadow; on PVC card hover, `border-color` clears to `transparent` as `Lift Shadow` appears; dialogs and toasts carry `Overlay Shadow` with `border: none`.

## Shapes

Corner geometry follows a disciplined four-tier radius ladder anchored to hardware function:
- **Small (`8px`)**: Compact `.btn-sm` buttons, segmented control active pills, and highlighted TV next-up queue rows (`10px` on standard buttons and text inputs for tactile touch comfort).
- **Medium (`12px`)**: Single-layer PVC queue cards, the recessed top navigation switcher well, code preview blocks, toasts, and top-only rounded rack-edge game index tabs (`12px 12px 0 0`).
- **Large (`16px`)**: Architectural containers—cabinet dock bays, the recessed acrylic rail channel, empty-rail dashed wells, sticky enqueue panel, settings cards, TV game panels, and modal dialogs.
- **Full Pill (`999px`)**: Reserved strictly for compact indicators—status chips, mode tags, queue count badges, sync pills, required badges, and quick-remark preset chips—never for cards, inputs, or large action buttons.

Two recurring physical forms define the visual world: flush rack-edge index tabs that lock seamlessly into the horizontal `1.5px` divider (`border-bottom: 2px solid #ffffff; margin-bottom: -1.5px`) rather than floating as detached cards, and pinned solo-remark memo ribbons (`6px` radius with a `1px` `#e5cb7c` hairline) visually contrasting against rounded `999px` mode tags. All game emblems are bespoke `32x32` geometric controller line drawings (maimai 8-button ring, CHUNITHM slider + air towers, O.N.G.E.K.I. 3+3 lane buttons + central lever, SDVX twin rotary knobs + BT/FX keys) paired with a `20x15` gold IC contact pad SVG on PVC card stubs.

## Components

Every interactive surface responds crisply on exponential ease-out (`cubic-bezier(0.16, 1, 0.3, 1)`) at `150ms` for hover/press feedback and `220ms` for structural state transitions, collapsing to `0.01ms` under `prefers-reduced-motion: reduce`.

### Buttons
Tactile hardware-inspired controls with restrained accent weight and `translateY(1px)` active depression.
- **Shape:** Gently rounded tactile corners (`10px` default at `38px` min-height, `8px` on `.btn-sm` at `32px` min-height, `46px` min-height on full-width enqueue submit).
- **Primary / Game CTA:** Solid `#0b67c2` (`btn-primary`) or active `--game-accent` (`btn-game`) with `#ffffff` ink, transparent border, and `8px 14px` padding (`filter: brightness(0.91)` or `#0954a0` on hover).
- **Hover / Focus:** `150ms` transitions on background, border, color, and transform; global `2px solid #0b67c2` `:focus-visible` outline offset by `2px`; disabled buttons drop to `0.45` opacity.
- **Secondary / Tinted / Soft / Danger:** `btn-game-tint` uses a 10% game-accent wash and 30% border tint for "打完并一键续排" and fills solid on hover; `btn-soft` uses `#f5f7fb` with `#414e65` ink and steps to `#dde4ee` on hover; `btn-danger` pairs `#fdecef` fill with `#bd1f38` ink; unlocked admin toggle switches to `#141416` with `#f3c424` ink.

### Chips
Non-colliding status and etiquette indicators that distinguish player count, turn status, and remarks without visual overlap.
- **Style:** `999px` pill geometry for `.status-chip` (`4px 10px`), `.mode-tag` (`2px 8px`, `11px` bold), `.sync-pill` (`1px 8px`), and `.quick-chip` (`4px 9px`, `#f5f7fb` fill with `1px` hairline); distinct `6px`-radius `.remark-ribbon-note` (`2px 9px`, `#fff7dc` fill, `1px solid #e5cb7c`, `#5e3a00` ink) for pinned remarks.
- **State:** Live cabinet chips include an animated `7px` `#109e68` pulse dot (`2s ease-in-out infinite`); quick-remark preset chips shift into memo-cream/ochre on hover.

### Cards / Containers
Un-nested, crisp structural containers separated by tonal wells and hairline seams rather than heavy boxes.
- **Corner Style:** Large container corners (`16px`).
- **Background:** Pure PVC white (`#ffffff`) with `#f5f7fb` subtle header and footer action bands on cabinet docks and enqueue panels.
- **Shadow Strategy:** Zero shadow at rest (`1px`–`1.5px` hairline borders, tinted to 40% `--game-accent` on playing cabinet docks); modal dialogs flip to borderless `Overlay Shadow`.
- **Border:** `1px solid rgba(18, 24, 38, 0.14)` on panels (`1.5px` on cabinet docks), `1px solid rgba(18, 24, 38, 0.08)` internal header/action dividers.
- **Internal Padding:** `12px 16px` dock bands, `20px 18px 18px` player display stage (animated with `cardDockReveal` `clip-path` slide-up when a new player seats), `20px` on settings cards and dialogs.

### Inputs / Fields
Clean, high-contrast touch inputs tuned for quick nickname entry between songs.
- **Style:** `42px` min-height, `10px` radius, `9px 12px` padding, `#ffffff` fill, `1px solid rgba(18, 24, 38, 0.14)` border, and `#59667d` placeholder ink (`>= 5.8:1` on white). Custom SVG chevron on `<select>` and `#0b67c2` SVG checkmark on `18x18` checkboxes. Pair/solo mode toggles sit inside a recessed `#dde4ee` two-column segmented control (`padding: 4px`, `8px` active white segment).
- **Focus:** Border shifts to `#0b67c2` with a `3px` `rgba(11, 103, 194, 0.14)` focus halo.
- **Error / Disabled:** `aria-invalid="true"` switches border to `#bd1f38` with a `3px` crimson halo, paired with a `#fdecef` `.form-error-banner`.

### Navigation
Dual-tier navigation pairing a global view switcher with hardware-inspired game tabs.
- **Station Bar Switcher:** Recessed `#dde4ee` pill container (`12px` radius, `4px` padding) holding three view tabs (`排卡轨道`, `大屏语音看板`, `机台与云端设置`). Active view receives a `#ffffff` face with a `1px` default hairline; below `720px`, the switcher moves to a full-width second row.
- **Rack-Edge Game Index Tabs:** Flush connected tabs (`12px 12px 0 0`, `rgba(255, 255, 255, 0.56)` at rest) along a continuous `1.5px` seam. The selected game lifts to `#ffffff`, locks seamlessly across the bottom rule, saturates its `34x34` emblem container to solid `--game-accent`, and tints its monospace queue count badge. Below `720px`, tabs compact into a single horizontal scroll rail (`26x26` emblem, shortened title, queue badge).

### Recessed Acrylic Rail & PVC Queue Card
The signature queue track mimicking physical arcade cards slotted into an acrylic channel.
- **Structure:** A `#dde4ee` `.acrylic-rail-channel` (`16px` radius, `1px` hairline, `10px` padding, `8px` vertical card gap) holding three-column `.pvc-queue-card` rows (`74px minmax(0, 1fr) auto`, `12px` radius, `#ffffff` face). Empty queues display a dashed `#dde4ee` well with clear onboarding guidance.
- **Anchored Card Stub:** Left `74px` `#f5f7fb` stub displays monospace `#01`, `NEXT`/`WAIT`, and a `20x15` IC gold contact pad SVG (`NEXT` head card tints stub to 11% `--game-accent` and borders the card in 48% `--game-accent`).
- **Behavior:** Hover lifts the card `translateY(-1px)`, clears the border to `transparent`, and reveals `Lift Shadow`. Actions (`上1号机`, `暂离顺延`, admin reorder/edit, `退排`) sit right-aligned on desktop and fold beneath a hairline divider on mobile (`<= 720px`).

### Matte-Charcoal TV Callout Board
A dedicated full-viewport dark board engineered for wall-mounted TVs and iPads across a lit arcade room.
- **Structure:** `#121213` shell with a single compact `#161618` station header (room title, live monospace `1.5rem` clock, audio unlock/mute toggle, test chime, QR, fullscreen, exit) and an animated `#f3c424` `.tv-callout-ribbon` (`240ms` slide-in) announcing newly called players.
- **Panels:** `#1b1b1d` game panels (`16px` radius, `1px solid rgba(255, 255, 255, 0.12)`) topped by `#232326` header bands and divided internally by crisp edge-to-edge hairlines between `1号机`/`2号机` cells (`2.5rem` active player names) and the next-four queue list (`rgba(243, 196, 36, 0.13)` row highlight on `NEXT`).

## Do's and Don'ts

### Do:
- **Do** preserve the Border-or-Shadow Rule: use `1px`–`1.5px` structural hairlines on resting cards and docks, clear borders to `transparent` when `Lift Shadow` appears on PVC card hover, and omit borders on `Overlay Shadow` dialogs.
- **Do** keep all per-game accents calibrated in the 47%–53% OKLCH lightness band (`#0b67c2`, `#965900`, `#c41e4c`, `#5632d6`) so white text on active emblems and primary CTAs clears WCAG AA (`>= 5.6:1`).
- **Do** stage active cabinet player names at dominant display scale (`2rem` operate console, `2.5rem` TV board) in Chakra Petch + Noto Sans SC and apply `tabular-nums` to every live timer, queue count, and `#01` card stub.
- **Do** separate 2P duo badges (`#ad1843` / `#fcebf0`), 1P solo badges (`#334155` / `#eaeff6`), and pinned solo-remark memo ribbons (`#5e3a00` / `#fff7dc` with `#e5cb7c` hairline) by both hue family and corner geometry (`999px` pills vs. `6px` memo ribbons) on operate views.
- **Do** render full-viewport TV surfaces on true neutral matte charcoal (`#121213` / `#1b1b1d` / `#232326`) with edge-to-edge hairline dividers and `#f3c424` callout banners for 5-meter readability.
- **Do** honor `prefers-reduced-motion: reduce` (`0.01ms` collapse) and keep operate interactions fast on `150ms`–`220ms` `cubic-bezier(0.16, 1, 0.3, 1)`.

### Don't:
- **Don't** stack structural borders and drop shadows simultaneously on resting cards, rack-edge tabs, or modal dialogs.
- **Don't** turn the light frosted pearl-acrylic operate console (`#eef2f7`) into a dark-neon dashboard or introduce blue-slate dark backgrounds onto the neutral charcoal TV board.
- **Don't** detach rack-edge game index tabs into floating rounded cards or insert decorative eyebrow kickers above cabinet and PVC card player names.
- **Don't** apply pill radii (`999px`) to primary buttons, form inputs, cabinet docks, or PVC queue cards; restrict full pills to compact status chips, counts, and remark presets.
- **Don't** fill multiple competing buttons in the same cabinet action row with solid accent color; keep at most one solid CTA per cluster and step secondary actions down to `btn-game-tint` or `btn-soft`.
- **Don't** substitute generic emoji or icon-font glyphs for the four bespoke geometric controller emblems or the PVC card IC contact pad; keep inline SVGs.
