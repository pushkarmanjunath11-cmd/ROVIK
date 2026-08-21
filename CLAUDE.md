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
apps/bridge/           Local UDP→WSS companion CLI. Built — see `pnpm bridge`.
packages/telemetry-core/  Game-agnostic types, codec, resamplers, ANALYSIS ENGINE. Zero deps.
packages/telemetry-f1/    F1 23/24/25 UDP packet parser + writer + adapter
packages/sim/             Physics-based lap simulator + Demo Mode data
packages/db/              Schema, migrations, seed, typed query layer
docs/ARCHITECTURE.md      Read this.
docs/SETUP.md             Local dev setup.
docs/DEPLOYMENT.md        Docker, env vars, migrations, Stripe webhooks, prod checklist.
NOTES.md                  Session-by-session log — what changed, why, and known gaps.
```

`packages/telemetry-core` must stay dependency-free — it is consumed by the server, the
browser bundle, the bridge and (later) React Native.

## Running it

```bash
pnpm install
pnpm dev                 # boots apps/web/server.ts (Next + WebSocket) on :3000
pnpm test                # vitest, currently 100 passing
pnpm sim --track zandvoort --laps 5   # emits real F1-format UDP, no game needed
pnpm bridge --pair <CODE>             # forwards it to a paired account
```

No database is required to run: without `DATABASE_URL` the app boots into Demo Mode and
`/setup` explains what is missing. With Postgres:

```bash
cp .env.example .env
docker compose up -d db
pnpm db:migrate && pnpm db:seed
```

Full detail on both paths: `docs/SETUP.md`. Docker/production: `docs/DEPLOYMENT.md`.

## Build status

| Phase | Scope | State |
|---|---|---|
| 1 | Architecture, schema (7 migrations), design system, monorepo | done |
| 2 | Landing page, auth, dashboard, lap storage | done |
| 3 | UDP parser, hub, WS server, pairing, ingest API, devices UI, bridge | done |
| 4 | Live session UI | done |
| 5 | Lap analysis, canvas telemetry viewer, track map | done |
| 6 | Comparison, ideal lap, driver score | done |
| 7 | AI race engineer / AI Coach | done |
| 8 | Setup engine | done |
| 9 | Mobile app | not started — explicitly out of scope, see NOTES.md |
| 10 | Subscriptions | done — checkout, portal, webhooks; not exercised against a real Stripe account (no API keys in the dev environment) |
| 11 | Leaderboards, leagues, social | done — leagues include a real Final Classification packet parser, round scheduling, and points computation (see NOTES.md "League standings engine" for the one documented heuristic limitation) |
| 12 | Admin, Docker, CI, docs | done |

Every phase above except 9 is implemented, reachable from the nav, covered by the full
test suite, and was verified live (redirects cleanly with no server exception in this
Postgres-less dev environment; see NOTES.md for exactly what "verified" means per phase —
it is not uniform, and the notes say so honestly rather than implying more than was
actually exercised).

For what changed, why, and the full list of known gaps: **read `NOTES.md` first**, then
this file. `NOTES.md` is the maintained, current source; treat anything below this line as
historical unless `NOTES.md` says otherwise.

## Things a fresh session will get wrong

- **Imports have no `.js` extension.** Webpack cannot resolve `./foo.js` → `foo.ts`. Keep
  relative imports extensionless.
- **`telemetryHub` is pinned to `globalThis` deliberately.** `server.ts` and Next's bundle
  are separate module registries; without the global pin they get two hubs and live
  telemetry never reaches the browser. Do not "clean this up".
- **`import "server-only"` breaks anything run outside Next's bundler** — `tsx`, `vitest`,
  a plain `node script.ts`. It is not a bug in the guard; Next's webpack config substitutes
  it with a no-op and nothing else does. `apps/web/server.ts` hit this for real (the guard
  was on a module it didn't need and was removed); `vitest.config.ts` hit it for real too
  (the guard was legitimate there, so it's aliased to a no-op shim instead — see
  `vitest.server-only-shim.ts`). If you add a new `"server-only"`-guarded module that also
  needs to run outside Next's bundler, apply whichever fix actually fits: remove the guard
  if it's genuinely unreachable from a client bundle, or alias/shim it if it's legitimate.
- **`packages/telemetry-f1` parsers derive per-car stride from the datagram** rather than
  trusting a constant, and `parseLapData` refuses to parse on a layout mismatch. That is
  intentional: mis-parsed telemetry silently corrupts every downstream analysis.
- **Track layouts are first-party approximations**, not surveyed data, and are documented
  as such. Corner names are factual. Ship no licensed circuit artwork.
- **Chart colours are validated for colour-blindness** (`#c48417 #5b93e8 #22a96f #b36fdb`
  on `#0e1014`). Do not substitute one without re-validating.
- Lap times from the simulator land within ~8% of real-world benchmarks. That is expected
  and documented, not a bug to chase.
- **`next build`'s standalone trace-copy step fails with `EPERM` on Windows** without
  Developer Mode enabled. The build itself (compile, typecheck, page generation) succeeds
  before that step runs — treat those as the signal, not the trailing symlink error. See
  `docs/SETUP.md`.
- **Never build an absolute redirect/callback URL from `new URL(request.url).origin`.**
  `server.ts` binds `HOST=0.0.0.0` by default (so does `docker-compose.yml`), and Next's
  custom-server integration echoes that bind address into the request URL handlers see —
  so that pattern produces `http://0.0.0.0:3000/...`, which no browser can open. Use
  `requestOrigin(request)` from `lib/http.ts` instead (prefers `Origin`, then
  `X-Forwarded-Host`/`Host` — what the client actually addressed). This shipped broken in
  three routes before being caught by clicking through the flow in a browser; typecheck
  and build both stay green on the bug, so a passing build is not evidence this is right.

## Known gaps worth naming to the user

The current, maintained list is in `NOTES.md` — it is kept next to the work that produced
each gap and is more reliable than a summary duplicated here. Current state: OAuth
sign-in works for real for Google and Discord (`lib/auth/oauth.ts`); Apple is deliberately
not implemented (its client secret is a self-minted JWT this hand-rolled module has
nowhere secure to hold) and its button always reports unconfigured, never a 404.
`/drivers/[username]` (public driver profile) is built. League standings compute for real
from an actual Final Classification packet parser and round scheduling — the one
documented limitation is that a race is linked to a round by track match only (no shared
identifier exists across different members' independently-uploaded sessions), not that
the engine doesn't exist. The Docker image ships full source rather than a pruned build.
Docker Desktop itself would not start in this dev environment (a stale socket file from an
earlier crash, and the fix needs a shell permission this session doesn't have — see
NOTES.md), so nothing here was tested against a real Postgres or a real Stripe account.
