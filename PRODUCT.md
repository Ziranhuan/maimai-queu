# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React + TypeScript + Vite, deployed as a static site to GitHub Pages with Supabase Free (PostgreSQL + Realtime) as the temporary multi-device sync backend, plus an automatic localStorage fallback mode when Supabase credentials are not configured.

## Users

- **Rhythm game players (primary):** Visitors at a private rhythm-game room / arcade studio who scan a QR code on their phones or walk up to a shared tablet to join machine queues, check turn order, renew their spot after playing, or step aside when temporarily away. No account registration required; players type a nickname (remembered locally).
- **Room host / admin (secondary):** The cabinet owner who unlocks admin mode via a passcode to manage games and cabinet counts, reorder or remove entries, force-advance stuck bays, clear queues, and configure Supabase sync.
- **Room spectators / big-screen viewers:** Players across the room reading a wall-mounted TV or iPad display board showing live active players, next-up callouts, and audio/voice announcements.

## Product Purpose

Provide a fast, reliable, zero-friction card-lining ("排卡") and turn-calling system tailored to a multi-cabinet Japanese rhythm game setup:
- **舞萌 maimai DX**: 2 cabinets (1号机, 2号机) sharing **one unified queue** for maximum throughput. Supports **2-player pair play** (entering two player nicknames together) and **1-player solo play** (which **mandates** an extra remark explaining the solo session, e.g. 单刷/录手元/冲段).
- **中二节奏 CHUNITHM**: 1 cabinet, 1-player queue.
- **音击 O.N.G.E.K.I.**: 1 cabinet, 1-player queue.
- **SDVX (SOUND VOLTEX)**: 1 cabinet, 1-player queue.
- Extensible settings allowing the host to freely add/remove games, change cabinet counts, and toggle dual-play / solo-remark rules.

## Positioning

Purpose-built for real Chinese/Japanese rhythm-game arcade card-lining etiquette rather than generic restaurant or clinic waiting numbers: natively handles maimai's shared dual-cabinet queue + pair-vs-solo remark rule, one-tap post-game re-queuing ("打完一键续排"), polite pass/deferral ("过号/暂离顺延"), and an across-the-room TV callout board with voice announcements.

## Operating Context

- **Environment:** Indoor rhythm game room / private arcade studio with bright illuminated arcade screens and dim-to-mixed ambient lighting, noisy game audio, players holding phones between songs, plus a dedicated TV/iPad mounted nearby showing the live callout board.
- **Rituals:** Players finish a credit, tap "打完并续排" to free the cabinet and cycle straight to the tail of the queue; if a called player stepped away, anyone or the host triggers "暂离顺延" to shift them back one slot without kicking them out.
- **Deployment:** Static build hosted on GitHub Pages; live cross-device state synced via Supabase Free (temporary database); zero-config local demo mode works immediately offline or before Supabase is configured.

## Capabilities and Constraints

- Default games: 舞萌 maimai DX (2 cabinets, shared queue, dual/solo with mandatory solo remark), 中二节奏 CHUNITHM (1 cabinet, solo), 音击 O.N.G.E.K.I. (1 cabinet, solo), SDVX (1 cabinet, solo).
- Dynamic game & cabinet management in settings (add/edit/delete games, change cabinet count, toggle pair support and solo remark requirement).
- Frictionless player entry: nickname only, localStorage remembers last nickname; maimai pair mode accepts 2 nicknames; maimai solo mode blocks submission unless remark is filled.
- Queue actions: call next to vacant cabinet, finish play (free cabinet), finish & one-tap re-queue to tail ("打完一键续排"), pass/defer by one slot ("过号/暂离顺延"), cancel own entry.
- Admin passcode mode: unlock to force-finish cabinets, delete/edit any queue entry, reorder queue (move up/down), clear queue per game or globally, configure Supabase connection, change admin passcode.
- Big-screen display board mode: dedicated full-viewport view optimized for TV / wall-mounted iPad with Web Speech API Chinese voice announcements + synthesized chime alerts when a player is called to a cabinet.
- Must work on both mobile phones (375px+) and desktop/TV displays (1280px–1920px+).
- Must deploy cleanly to GitHub Pages (relative base path / hash or SPA-safe routing).

## Evidence on Hand

- All product rules confirmed directly by the user.
- No pre-existing brand logo, photography, or Supabase project credentials on hand yet; Supabase SQL schema, setup dialog, and step-by-step GitHub Pages + Supabase deployment guide must be delivered as part of the project.

## Product Principles

1. **Zero-friction between credits:** Joining, finishing, and re-queuing must take at most 1–2 taps on a phone while standing beside a cabinet.
2. **Instant cabinet legibility:** At a glance (on phone or 4 meters away on a TV), anyone must see which cabinet is occupied, who is playing, who is next, and whether a maimai slot is duo or solo (with its remark clearly shown).
3. **Arcade-native fairness:** One-tap re-queuing and gentle one-slot deferral replace punitive kicks, while admin passcode mode prevents accidental interference.
4. **Resilient temporary cloud sync:** Works immediately in local demo mode and upgrades seamlessly to multi-device Supabase Realtime sync via simple configuration.
