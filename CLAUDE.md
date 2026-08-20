# APEXLAB — context for Claude Code

Read this before doing anything. It is the handoff from the session that built the project.

## What this is

A commercial-grade telemetry analytics platform for F1 game drivers. Original brand
(APEXLAB), original design system, original architecture. The product answers one question
better than anything else: **"Where exactly am I losing time, and what should I do
differently on my next lap?"**

Full architecture and the reasoning behind every major decision: **`docs/ARCHITECTURE.md`**.
Read it before changing anything structural — §3 in particular documents the things that
are impossible or need a different approach than they first appear to.

## Ground rules this codebase is built on

Violating these is worse than leaving a feature unbuilt.

1. **Nothing fake.** Every button either works, has a real backend, or is explicitly
   labelled "Coming soon" via the `ComingSoon` component. No mock UI.
2. **The analysis engine never invents telemetry.** Every coaching statement is computed
   deterministically and carries its own evidence. An LLM may only *rephrase* a finding it
   is handed, and its output passes through `apps/web/src/lib/ai/grounding.ts`, which
   rejects any number not present in the evidence. If the data is thin the product says
   *"Not enough telemetry data to make a reliable recommendation."*
3. **Synthetic data is always labelled.** Demo Mode uses the `SyntheticBadge` /
   `DemoBanner` components, never writes to the telemetry tables, never reaches a
   leaderboard.
4. **Prices are never hard-coded.** Feature gates read entitlement *keys* from
   `plan_entitlements` (`can(user, 'ai_coach_enabled')`), never plan names.
5. **Laps are compared on a distance grid, not a time axis.** This is the single most
   important modelling decision in the product — see ARCHITECTURE §3.4.
6. **Error states answer WHAT / WHY / HOW.** The `ErrorState` component takes exactly
   those three props so a dead end is impossible to ship.

## Layout

```
apps/web/              Next.js 15 app — UI, REST API, WS server, analysis, billing
  server.ts            Custom Node server: Next handler + /ws/telemetry upgrade
apps/bridge/           EMPTY. The local UDP→WSS companion app. Not built yet.
packages/telemetry-core/  Game-agnostic types, codec, resamplers, ANALYSIS ENGINE. Zero deps.
packages/telemetry-f1/    F1 23/24/25 UDP packet parser + writer + adapter
packages/sim/             Physics-based lap simulator + Demo Mode data
packages/db/              Schema, migrations, seed, typed query layer
docs/ARCHITECTURE.md      Read this.
```

`packages/telemetry-core` must stay dependency-free — it is consumed by the server, the
browser bundle, the bridge and (later) React Native.

## Running it

```bash
pnpm install
pnpm dev                 # boots apps/web/server.ts (Next + WebSocket) on :3000
pnpm test                # vitest, currently 51 passing
pnpm sim --track zandvoort --laps 5   # emits real F1-format UDP, no game needed
```

No database is required to run: without `DATABASE_URL` the app boots into Demo Mode and
`/setup` explains what is missing. With Postgres:

```bash
docker compose up -d db   # compose file NOT WRITTEN YET
cp .env.example .env      # NOT WRITTEN YET
pnpm db:migrate && pnpm db:seed
```

## Build status

| Phase | Scope | State |
|---|---|---|
| 1 | Architecture, schema (7 migrations), design system, monorepo | done |
| 2 | Landing page, auth, dashboard, lap storage | done |
| 3 | UDP parser, hub, WS server, pairing, ingest API, devices UI | done except `apps/bridge` |
| 4 | Live session UI | **not started** (`/live` route missing) |
| 5 | Lap analysis, canvas telemetry viewer, track map | done |
| 6 | Comparison, ideal lap, driver score | engine done; `/compare` route missing |
| 7 | **AI race engineer / AI Coach** | **~85% — IN PROGRESS, see below** |
| 8 | Setup engine | analyser done (`analysis/setup.ts`), no UI |
| 9 | Mobile app | not started |
| 10 | Subscriptions | schema + entitlements + gates; Stripe handlers not written |
| 11 | Leaderboards, leagues, social | schema + query layer; routes missing |
| 12 | Admin, Docker, CI, docs | admin view in SQL only; no Dockerfile/CI |

## RESUME HERE — Step 7 is unfinished

Everything below exists and is written, but **has never been executed**. The session ended
before verification.

Written but unverified:
- `packages/telemetry-core/src/analysis/coach.ts` — session-level coaching engine
- `packages/telemetry-core/src/analysis/coach.fixture.ts` — deterministic test laps
- `packages/telemetry-core/src/analysis/coach.test.ts` — ~15 tests, never run
- `apps/web/src/lib/ai/grounding.ts` — the no-hallucinated-numbers guard (untested)
- `apps/web/src/lib/ai/phrasing.ts` — optional LLM rephrasing, off by default
- `apps/web/src/lib/ai/coach.ts` — service: load laps, analyse, cache to `ai_analysis`
- `apps/web/src/app/api/v1/ai/analyze-lap/route.ts`, `.../analyze-session/route.ts`
- `apps/web/src/components/app/CoachBrief.tsx` — `CoachBrief` + `CoachCard`
- `apps/web/src/app/(app)/coach/page.tsx`
- `apps/web/src/app/(app)/laps/page.tsx`, `apps/web/src/app/(app)/laps/[id]/page.tsx`
- Dashboard + nav + Demo Mode wiring

**Do these in order:**

1. `npx vitest run packages/telemetry-core/src/analysis/coach.test.ts`
   Expect failures. The fixture in `coach.fixture.ts` builds two laps with a deliberate
   performance gap; the tests assume that gap produces segment deltas the engineer
   recognises. Tune the fixture (`skill`, `brakeMarginM`, `throttleDelayM`), **not** the
   assertions — the assertions describe the behaviour the product promises.
2. `npx vitest run` — confirm the existing 51 tests still pass.
3. Write `apps/web/src/lib/ai/grounding.test.ts`. Cover: a rephrasing that quotes a number
   absent from the evidence is rejected; rounding within tolerance is accepted; a forbidden
   claim (slip angle, weather, other drivers) is rejected; empty and over-long responses
   fall back.
4. `cd apps/web && npx next build` — roughly ten new files have never been typechecked.
   `noUncheckedIndexedAccess` is on, so expect index-access and narrowing errors.
5. Visually check `/demo/zandvoort` — the coach brief renders there without a database,
   which is the fastest way to see the engineer working.
6. Only then move to Step 8.

## Things a fresh session will get wrong

- **Imports have no `.js` extension.** Webpack cannot resolve `./foo.js` → `foo.ts`. Keep
  relative imports extensionless.
- **`telemetryHub` is pinned to `globalThis` deliberately.** `server.ts` and Next's bundle
  are separate module registries; without the global pin they get two hubs and live
  telemetry never reaches the browser. Do not "clean this up".
- **`packages/telemetry-f1` parsers derive per-car stride from the datagram** rather than
  trusting a constant, and `parseLapData` refuses to parse on a layout mismatch. That is
  intentional: mis-parsed telemetry silently corrupts every downstream analysis.
- **Track layouts are first-party approximations**, not surveyed data, and are documented
  as such. Corner names are factual. Ship no licensed circuit artwork.
- **Chart colours are validated for colour-blindness** (`#c48417 #5b93e8 #22a96f #b36fdb`
  on `#0e1014`). Do not substitute one without re-validating.
- Lap times from the simulator land within ~8% of real-world benchmarks. That is expected
  and documented, not a bug to chase.

## Known gaps worth naming to the user

- `apps/bridge` is an empty directory. Without it no real telemetry can be ingested — the
  server side of ingestion is complete and tested-by-construction, but nothing feeds it
  except `pnpm sim`.
- No `Dockerfile`, no `docker-compose.yml`, no `.env.example`, no CI workflow, no README.
- No Stripe webhook handlers.
- `/live`, `/compare`, `/leaderboards`, `/leagues`, `/settings`, `/admin`, `/onboarding`
  are linked from the nav but the routes do not exist yet — they will 404.
