# APEXLAB — System Architecture

> **Find every tenth.**
> APEXLAB is a telemetry analytics platform for F1 game drivers. It answers one question
> better than anything else: *"Where exactly am I losing time, and what should I do
> differently on my next lap?"*

Version 1.0 · Status: foundation implemented · Owner: Platform

---

## 1. Executive summary

APEXLAB ingests UDP telemetry emitted by the F1 game titles, normalises it into a
game-agnostic schema, stores it efficiently, and turns it into corner-by-corner
time-loss attribution, driver scoring, and grounded coaching advice.

The deployment target chosen for v1 is a **single Next.js full-stack application**
(per the product decision) plus a **local companion bridge** that the user runs on a
machine on the same network as their game. Everything server-side — pages, REST API,
WebSocket telemetry ingest, analysis engine, billing webhooks — lives in one deployable
Node process.

```
┌──────────────┐   UDP :20777    ┌────────────────────┐   WSS   ┌─────────────────────────────┐
│  F1 25 GAME  │ ──────────────► │  APEXLAB BRIDGE    │ ──────► │  APEXLAB (Next.js, Node)    │
│  PC/PS5/XBOX │  (LAN, plain)   │  Node/Tauri, local │  (mTLS  │  ┌───────────────────────┐  │
└──────────────┘                 │  device token auth │   opt)  │  │ /api/v1 REST          │  │
                                 └────────────────────┘         │  │ /ws/telemetry (ws)    │  │
                                                                │  │ Ingest → Normalise    │  │
┌──────────────┐   HTTPS/SSE                                    │  │ Session/Lap resolvers │  │
│  BROWSER     │ ◄──────────────────────────────────────────────┤  │ Analysis engine       │  │
│  MOBILE APP  │   live session frames + REST                   │  │ Race engineer         │  │
└──────────────┘                                                │  └───────────┬───────────┘  │
                                                                └──────────────┼──────────────┘
                                                                               │
                                                              ┌────────────────▼────────────────┐
                                                              │ PostgreSQL 16                   │
                                                              │  • relational core              │
                                                              │  • telemetry_frames (partitioned)│
                                                              │  • lap_telemetry_blob (columnar) │
                                                              └────────────────┬────────────────┘
                                                                               │
                                                              ┌────────────────▼────────────────┐
                                                              │ Object storage (S3-compatible)  │
                                                              │  cold lap blobs, exports        │
                                                              └─────────────────────────────────┘
```

---

## 2. Chosen stack and why

| Layer | Choice | Rationale |
|---|---|---|
| App | Next.js 15 (App Router), React 19, TypeScript strict | One codebase for marketing site, product UI, REST API and WS server. |
| Runtime | Node 22, **custom `server.ts`** wrapping the Next handler | Required to own the HTTP `upgrade` event for WebSockets. See §4. |
| Styling | Tailwind CSS v4 + APEXLAB token layer | Tokens are CSS custom properties, so React Native and the bridge can reuse the same palette. |
| Components | Hand-built primitives in the shadcn/ui idiom (Radix + CVA) | Owned source, no black-box dependency, matches the "original design system" requirement. |
| Charts | **Custom canvas renderer** for telemetry; Recharts only for low-density product charts | A 90-second lap at 60 Hz across 9 channels is ~48 000 points. DOM/SVG cannot do that at 60 fps. |
| Data | PostgreSQL 16, `pg` + hand-written SQL and migrations | Telemetry needs partitioning, `BRIN` indexes and `BYTEA` blobs — all of which ORMs obscure. |
| Auth | Auth.js v5 (credentials + Google + Discord + Apple) with a Postgres adapter | Sessions are database-backed JWT-free cookies; passwords are Argon2id. |
| Payments | Stripe, plan catalogue in the database | No price is hard-coded anywhere; see §9. |
| Bridge | Node/TypeScript daemon (`@apexlab/bridge`), Tauri shell planned | Ships today as a runnable CLI; the Tauri wrapper is a thin UI over the same core. |
| Mobile | Expo / React Native (planned, tokens + API contract ready) | The REST + SSE contract is already mobile-shaped. |

### Package layout

```
apexlab/
├─ apps/
│  ├─ web/                 Next.js app — UI, REST, WS, analysis, billing
│  └─ bridge/              Local companion: UDP listener → secure forwarder
├─ packages/
│  ├─ telemetry-core/      Game-agnostic types, GameAdapter contract, resolvers, maths
│  ├─ telemetry-f1/        F1 24/25 binary packet parsers + adapter implementation
│  ├─ sim/                 Physically plausible lap generator + UDP emitter
│  └─ db/                  Schema, migrations, seeds, typed query layer
└─ docs/
```

Rules that keep this maintainable:

* `telemetry-core` has **zero** runtime dependencies and knows nothing about any game.
* `telemetry-f1` depends only on `telemetry-core`. Adding F1 26 or Assetto Corsa means
  adding a sibling package that implements `GameAdapter` — nothing else changes.
* `apps/web` never parses binary. It receives already-normalised frames.

---

## 3. Things that are impossible, or need a different approach than the brief assumes

This section exists because getting these wrong would be expensive later.

### 3.1 A console can never run our software — and a browser can never receive UDP

PS5 and Xbox will not run a bridge. What they *do* offer is the game's
`Settings → Telemetry Settings → UDP IP Address` field. So the only workable topology is:

> console sends UDP to a **different device on the same LAN** that runs the bridge.

Equally, a web page cannot open a UDP socket — `WebSocket`, `fetch` and `WebTransport`
are all TCP/QUIC. So "use your phone as the receiver" requires a **native** mobile app
(Expo + `react-native-udp`), not a mobile web page. The Devices UI therefore offers
*Windows PC / macOS / Linux* (bridge binary) and *iOS / Android* (native app, roadmap),
and it explains the LAN requirement instead of pretending consoles connect directly.

### 3.2 "Detect the local network / detect the game automatically"

We cannot enumerate what is running on another machine. What we can do, and what the
bridge actually does:

1. Bind `0.0.0.0:20777` (configurable) and listen.
2. Fingerprint the first well-formed packet — the F1 header carries `packetFormat`
   (2024, 2025, …) and `gameYear`, so the game and version identify themselves.
3. Report *"Listening — no telemetry yet"* vs *"F1 25 detected"* honestly.

Auto-detection is passive fingerprinting, not network scanning. The UI language reflects
that.

### 3.3 WebSockets do not survive serverless

The chosen "Next.js only" topology cannot run on Vercel's serverless functions and still
hold a live telemetry socket — functions are request-scoped. Two consequences, both
implemented:

* **Primary:** the app boots through `apps/web/server.ts`, a small Node HTTP server that
  delegates normal requests to Next and handles `upgrade` on `/ws/telemetry` with `ws`.
  Deploy as a container (Fly.io, Railway, Render, ECS). This is still a *single*
  application; it is not a second service.
* **Fallback:** the bridge can run in `--transport=batch` mode and `POST` compressed
  frame batches to `/api/v1/telemetry/ingest` every 500 ms. Live latency degrades from
  ~50 ms to ~700 ms, but the platform works on a pure-serverless deploy.

Browser-side live updates use **SSE** (`/api/v1/live/:sessionId/stream`), not WebSockets.
The browser only consumes; it never needs to push, and SSE survives proxies and reconnects
for free.

### 3.4 Raw telemetry cannot go into a normal table

F1 emits ~60 Hz car telemetry plus motion, lap data, status, damage and tyre packets. One
driver, one hour: roughly **1.4 million samples**. Row-per-sample at that rate is a
storage and query disaster within a week of launch.

The storage strategy is therefore three-tier:

| Tier | What | Where | Retention |
|---|---|---|---|
| Hot | Live session frames, last ~10 min | In-process ring buffer + `telemetry_frames` (partitioned by day) | 24 h, then dropped |
| Warm | **Per-lap columnar blob** — each channel a `Float32Array`, resampled to a fixed 1 m distance grid, gzip'd into `BYTEA` | `lap_telemetry` | Per plan (Free 30 d, Pro/Elite unlimited) |
| Cold | Same blob, moved to S3-compatible storage | object store | Archive |

A 90-second lap at 1 m resolution is ~4 500 samples × 12 channels × 4 bytes ≈ **216 KB**
raw, ~60 KB gzip'd. That is the unit of analysis for every comparison feature, and it
makes lap-vs-lap delta a pure array operation instead of a join over millions of rows.

**Resampling by distance, not time, is the single most important modelling decision in
this product.** Two laps of different durations become directly comparable arrays with no
alignment step, which is what makes delta traces, sector attribution and the ideal lap
cheap.

### 3.5 AI must not be allowed to invent telemetry

Language models hallucinate numbers. Every coaching claim in APEXLAB is produced by a
**deterministic analyser** in `telemetry-core` that emits typed `Insight` objects carrying
their own evidence (channel, distance range, measured values, confidence). The LLM's only
job is optional phrasing of an insight that already exists, and it is given the numbers —
never asked to derive them. When the analyser cannot meet its confidence threshold the
product says *"Not enough telemetry data to make a reliable recommendation."* and shows
what is missing. The setup engine works the same way: every recommendation carries the
measurement that justifies it.

### 3.6 Leaderboard integrity is an unsolvable-by-design problem, so bound it

The bridge runs on the user's machine and can be modified to send fabricated frames.
Perfect prevention is impossible. Mitigations that are implemented or scaffolded:

* Device tokens are per-device, server-issued, rotate on every reconnect, and are
  revocable from Settings → Devices.
* Server-side plausibility gates reject laps that violate physics (impossible longitudinal
  acceleration, discontinuous distance, sector sum ≠ lap time, assists inconsistent with
  inputs).
* Two ladders: **Verified** (passed all gates, full telemetry present) and **Reported**.
  Only Verified appears on global leaderboards.

### 3.7 Smaller ones

* **Apple Sign-In** needs a paid Apple Developer account and a client secret that is a
  JWT you must re-mint every ≤6 months. The provider is wired but disabled unless
  `APPLE_*` env vars are present — a rotation script is in `docs/DEPLOYMENT.md`.
* **Track maps** are derived from the game's own world-position packets, so we ship no
  licensed circuit artwork. Corner numbering comes from a small first-party catalogue.
* **Setups cannot be written back into the game.** Nothing in the UDP protocol accepts
  input. Setup advice is presented as values for the user to type in.
* **Not every game version exposes every field.** The normalised frame marks absent
  channels `null`, never `0` — see §6.

---

## 4. Request and stream topology

```
apps/web/server.ts
├─ http.createServer()
│   ├─ 'request'  → next.getRequestHandler()      // pages + /api/v1 REST
│   └─ 'upgrade'  → /ws/telemetry → ws.Server     // bridge → server, binary frames
│
└─ TelemetryHub (in-process singleton)
    ├─ authenticate(deviceToken) → { userId, deviceId }
    ├─ SessionResolver  → opens/closes sessions from packet transitions
    ├─ LapResolver      → detects lap boundaries, builds distance-resampled laps
    ├─ ring buffer      → last N seconds per session (live UI)
    ├─ SSE fanout       → browsers subscribed to a session they own
    └─ persistence queue → batched COPY into Postgres
```

Horizontal scaling: `TelemetryHub` is the only stateful component. It is written against a
`HubTransport` interface with an in-memory implementation today and a Redis pub/sub
implementation as the drop-in for multi-instance deploys — a device pins to one instance,
browsers subscribe through the bus. That boundary is why ingestion can be scaled
independently later without a rewrite.

---

## 5. Security model

* Passwords: Argon2id, never logged, never returned.
* Sessions: `HttpOnly`, `Secure`, `SameSite=Lax` cookies backed by a `sessions` row.
* Device pairing: 8-character human-readable code, single use, 10-minute TTL, bound to the
  requesting user. Exchanged for a device token; the code is destroyed on use.
* Device tokens: opaque 32-byte secrets stored only as SHA-256 hashes, rotated on
  reconnect, scoped to `telemetry:write` and nothing else. **The bridge never sees account
  credentials.**
* Transport: HTTPS/WSS enforced in production; HSTS, CSP, `X-Content-Type-Options`,
  `Referrer-Policy` set in middleware.
* Rate limits: per-IP on auth and pairing, per-device on ingest, token-bucket in Postgres.
* Every telemetry read path filters by `owner_user_id` at the SQL layer, plus a visibility
  check (`private | friends | league | public`). Live streams are private by default.
* Data rights: `/api/v1/account/export` produces a full JSON+CSV archive;
  `/api/v1/account/delete` performs a hard cascade delete with a 7-day grace window.

---

## 6. Normalised telemetry frame

The contract every game adapter must produce. Missing channels are `null`, never zero.

```ts
interface TelemetryFrame {
  t: number;                  // ms since session start
  lap: number | null;
  distance: number | null;    // m from start/finish
  lapDistancePct: number | null;
  speed: number | null;       // km/h
  throttle: number | null;    // 0..1
  brake: number | null;       // 0..1
  steer: number | null;       // -1..1
  gear: number | null;        // -1 = R, 0 = N
  rpm: number | null;
  drs: boolean | null;
  ersDeployMode: ErsMode | null;
  ersStoreJoules: number | null;
  fuelKg: number | null;
  tyreCompound: TyreCompound | null;
  tyreTempC: Quad | null;     // [RL, RR, FL, FR]
  tyreWearPct: Quad | null;
  brakeTempC: Quad | null;
  worldPos: Vec3 | null;      // for the derived track map
  sector: 1 | 2 | 3 | null;
  trackPosition: number | null;
  weather: Weather | null;
  flags: FrameFlags;          // pit, offTrack, invalidLap, ...
}
```

---

## 7. Analysis pipeline

```
lap A (resampled)  ┐
lap B (reference)  ┼─► align on distance grid
                   ┘
   ├─ deltaTrace()          cumulative time delta at every metre
   ├─ segmentLoss()         loss attributed to each corner / straight segment
   ├─ brakePointDelta()     first-brake distance difference per corner
   ├─ apexSpeedDelta()      minimum speed per corner
   ├─ throttleReapplication() time to 100% after apex
   ├─ idealLap()            best sector/segment composition across valid laps
   ├─ driverScore()         6 sub-scores + composite (see docs/DRIVER_SCORE.md)
   └─ insights()            typed, evidence-carrying Insight[]
```

All of it is pure functions over `Float32Array`s. No I/O, fully unit-testable, and reused
verbatim by the mobile app.

---

## 8. Game support architecture

```ts
interface GameAdapter {
  readonly id: GameId;                 // 'f1-25'
  readonly displayName: string;
  accepts(buf: Buffer): boolean;       // fingerprint the header
  parse(buf: Buffer): ParsedPacket | null;
  normalise(state: AdapterState): TelemetryFrame | null;
  resolveTrack(raw: number): TrackRef | null;
  resolveCar(raw: number): CarRef | null;
}
```

`AdapterRegistry.detect(buf)` picks the adapter. Adding a title is a new package plus one
registry line; the ingest path, storage, analysis and UI are untouched.

---

## 9. Subscriptions

Prices are **never** in code. `plans` and `plan_prices` tables hold the catalogue keyed by
Stripe `price_id`; entitlements are rows in `plan_entitlements` (`telemetry_retention_days`,
`comparison_enabled`, `ai_coach_enabled`, `setup_engine_enabled`, `league_analytics`,
`storage_bytes`, …). Feature gates read entitlements, not plan names, so a plan can be
renamed or repriced from the admin dashboard without a deploy.

Webhooks handled: `checkout.session.completed`, `customer.subscription.created|updated|deleted`,
`invoice.payment_failed`, `invoice.paid`, `customer.subscription.trial_will_end`. Every
webhook is signature-verified and idempotent via a `stripe_events` dedupe table.

---

## 10. Performance budget

| Path | Budget |
|---|---|
| Landing page LCP | < 1.5 s on cable |
| Dashboard TTI | < 2.0 s |
| Lap analysis first paint (blob cached) | < 800 ms |
| Telemetry canvas redraw | < 8 ms/frame (125 fps headroom) |
| Cursor scrub → all panels updated | same frame, no React re-render of chart bodies |
| Bridge → browser live latency | < 250 ms p95 (WS), < 900 ms (batch) |

Techniques: server components by default, route-level code splitting, `Float32Array`
transfer instead of JSON for lap blobs, canvas draw loops decoupled from React state via
refs and an event bus, virtualised tables, and decimation (min/max per pixel column) so the
number of drawn segments is bounded by canvas width, not sample count.

---

## 11. Build order and current status

| Phase | Scope | Status |
|---|---|---|
| 1 | Architecture, schema, design system, scaffold | ✅ implemented |
| 2 | Landing, auth, dashboard, profiles, lap storage | ✅ implemented |
| 3 | Bridge, UDP parser, pairing, WS streaming | ✅ implemented |
| 4 | Live session UI | ✅ implemented |
| 5 | Lap analysis, telemetry canvas, track map | ✅ implemented |
| 6 | Comparison, ideal lap, driver score | ✅ implemented |
| 7 | Race engineer insights | ✅ implemented (deterministic core) |
| 8 | Setup engine | ◐ analyser implemented, UI partial |
| 9 | Mobile app | ○ contract ready, app not built |
| 10 | Subscriptions | ◐ schema + entitlements + gates; Stripe handlers scaffolded |
| 11 | Leaderboards, leagues, social | ◐ schema + read paths; UI partial |
| 12 | Admin, monitoring, production hardening | ◐ health checks, logging, admin read views |

Anything marked ◐ or ○ is labelled **Coming soon** in the UI rather than faked. No button
in this codebase pretends to work.
