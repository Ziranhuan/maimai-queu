---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: ["src/App.tsx"]
---

# Surface Brief: 排卡主控台 & 大屏看板

- **Scope:** Whole application (`index.html`, `src/App.tsx`, player/host queue console, full-viewport TV callout display board, admin & game/Supabase settings panel).
- **Visitor Mode:** Operate.
- **Audience & Job:** Rhythm-game room players joining queues on phone between credits (1-2 taps), room host managing cabinets/games via passcode, and room spectators reading live status & callouts from 4-5m away on a TV/iPad.
- **Confirmed Constraints:**
  - 舞萌 maimai DX: 2 cabinets sharing 1 queue; supports 2P duo (2 nicknames) and 1P solo (mandatory extra remark).
  - 中二节奏 CHUNITHM (1 cab, 1P), 音击 O.N.G.E.K.I. (1 cab, 1P), SDVX (1 cab, 1P).
  - Extensible game & cabinet settings; one-tap finish & re-queue; pass/defer by 1 slot; admin passcode mode; big-screen voice/chime callout mode; GitHub Pages + Supabase Free realtime sync + localStorage fallback.
- **Chosen Direction:** 机厅亚克力排卡轨道板 (Acrylic Card Rail, `model-pick`, seed key `59141c51`, code-led).
- **Signature Visual & Interaction Moment:** Recessed frosted pearl-acrylic rail channel holding physical Aime/e-amusement style PVC queue cards with chamfered IC-pad emblems, duo/solo pinned note ribbons, custom geometric SVG cabinet controller emblems, and seamless switch to high-contrast dark arcade-room TV callout board with live animated callout ribbon + synthesized chime + zh-CN voice.
