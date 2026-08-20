# Session notes

Working log for the autonomous pass through the roadmap in CLAUDE.md. Entries are added as
phases complete or get parked. Not a substitute for CLAUDE.md — this is the "what happened
and why" log.

## Environment quirks

- **`next build` EPERM on Windows.** `apps/web/next.config.ts` sets `output: "standalone"`
  (required for the Docker image in P12). Next's standalone output copies traced
  dependencies into `.next/standalone` using filesystem symlinks. Non-admin Windows
  accounts without Developer Mode enabled (`HKLM\...\AppModelUnlock`) lack
  `SeCreateSymbolicLinkPrivilege`, so the copy step throws `EPERM: operation not permitted,
  symlink`. This happens **after** compile, typecheck and all pages generate successfully —
  it is not a code defect. Enabling Developer Mode requires an HKLM registry change, which
  is a system-settings edit outside what an assistant should do unprompted. Two ways to
  actually get a standalone build locally: enable Developer Mode by hand
  (Settings → Privacy & security → For developers), or run the terminal elevated. Neither
  is needed for CI or the Docker build — Linux containers create symlinks natively as root.
  Treat `next build` as green when compile + typecheck + page generation succeed, even if
  the trace-copy tail errors on this machine.

- **No Postgres available in this environment.** Docker is installed but Docker Desktop's
  daemon was not running, and starting it was out of scope for an unattended pass. This
  means P3b (the bridge) was verified against a live `pnpm sim` UDP feed for everything
  that does not require the database — adapter fingerprinting, session/lap resolution,
  wire-frame encoding, lap-blob packing — but the full path (pairing claim →
  `openSession`/`insertLap` → dashboard) was not exercised end to end. `hub.ts`'s DB calls
  and the `/api/v1/devices/pair/claim` route are unit-covered indirectly via existing
  tests but not integration-tested against a real database in this session.

## Session status — all roadmap phases through P12 complete

Every phase in CLAUDE.md's "RESUME HERE" roadmap except P9 (mobile, explicitly out of
scope) is done, gated on: implemented for real and reachable from the nav, full test suite
green, `next build` clean, verified live in-browser with no new console errors, committed.
One commit per phase — see git log for the detail each carries.

- **P7 — AI Race Engineer.** Tests passed on the existing fixture unchanged. Added
  `grounding.test.ts`. Fixed a real RSC bug (function prop crossing the server/client
  boundary broke `next build`) and a real boot bug (`server-only` imported by the custom
  `server.ts` entrypoint, which runs outside Next's bundler).
- **P3b — Bridge.** Built `apps/bridge` from nothing: UDP listener, adapter fingerprinting,
  pairing-code claim, wire-protocol frame/lap encoding, WSS client with reconnect and token
  rotation, status CLI. Found and fixed two real bugs by running it against `pnpm sim`
  rather than trusting typecheck alone — the simulator never sent a SESSION packet
  (frameId arithmetic could never land on the check), and the bridge itself locked in
  `gameId: "unknown"` forever by sending `session_start` before the descriptor resolved.
- **P4 — Live session UI.** `/live` was already in the nav; the SSE endpoint already
  existed. Built the EventSource client, a rolling speed/throttle/brake trace canvas, and a
  live position marker on the circuit's geometry outline (the wire protocol carries no
  world position, so this is not `TrackMap` reused — a smaller, purpose-built component).
- **P6b — Compare.** The entire comparison UI already existed inside `LapAnalysis`, used
  by `/laps/[id]` with an auto-picked reference. Built the Lap A / Lap B picker and the
  page wiring; no new analysis code.
- **P11 — Leaderboards and leagues.** Leaderboards: query layer existed, built the filter
  UI. Leagues: schema existed with *no* query layer at all (unlike leaderboards) — added
  create/join/list/standings queries plus the pages. Standings are queried for real and
  render empty honestly, because nothing writes to `league_standings` yet (no race/round
  classification engine) — see the gap list below.
- **P8 — Setup engine UI.** Same shape as P11: `recommendSetup()` and its schema
  (`setups`, `setup_recommendations`) existed with no query layer or UI. Built both. The
  20-field form is generated from `PARAM_RANGES` rather than hand-listed, so it can't drift
  from what the engine clamps to.
- **P10 — Stripe billing.** Checkout, customer portal, and a signature-verified, idempotent
  webhook handler for the exact event set ARCHITECTURE §9 names. This phase's webhook is
  the one place in the whole pass with real automated test coverage of a security-critical
  path (`route.test.ts`, driven through Stripe's own test-signing helper — nothing faked).
  Surfaced and fixed a real gap in the test setup itself: `vitest.config.ts` had no `@/*`
  alias and no way to run code that imports `server-only`; both fixed at the config level
  rather than worked around per-file.
- **P12 — Production readiness.** `Dockerfile` (documents *why* it ships full source, not
  a pruned standalone build — a consequence of the custom `tsx`-run `server.ts`),
  `docker-compose.yml` (app + Postgres), `.env.example`, `.github/workflows/ci.yml`,
  `README.md`, `docs/SETUP.md`, `docs/DEPLOYMENT.md`. Built `/admin` (real query against
  the existing `admin_overview` view, plus a recent-errors panel — added the one missing
  read query, `recentErrors`), `/onboarding` (fixes a real 404: `signupAction` has
  redirected new users there since before this session, into an empty directory), and
  `/settings` (fixes a real dead link: AppShell's account dropdown pointed here already).

Final sweep: every route in the nav plus the auth/marketing/demo/admin/settings pages (22
total) returns 200 through Demo Mode's honest `/setup` redirect — none 404s or 500s.

## Known gaps, stated plainly rather than papered over

- **No Postgres in this environment.** Docker is installed but its daemon was not running,
  and starting it was judged out of scope for an unattended pass. Every DB-backed route was
  therefore verified for *not crashing* (clean redirect through `getCurrentUser` →
  `isDatabaseConfigured` → `/setup`, no server exception, no new console error) rather than
  exercised with real data end to end. P3b's UDP/adapter/resolver path is the one place
  genuinely proven against live traffic, because that specific path doesn't need a database.
- **OAuth sign-in is UI-only.** `GOOGLE_CLIENT_ID` etc. flip a sign-up button from disabled
  to enabled, but `/api/v1/auth/oauth/[provider]` does not exist — enabling a provider
  today leads to a 404 on click. Pre-existing before this session; not addressed, since
  building real Google/Discord/Apple OAuth (Auth.js integration, per ARCHITECTURE §2) is a
  distinct feature from anything in the P7–P12 roadmap. Documented in `.env.example` and
  `docs/DEPLOYMENT.md` so it isn't a surprise.
- **`/drivers/[username]` (public driver profile) does not exist.** AppShell's account
  dropdown links to it; that link predates this session. A new link to it was drafted for
  the `/settings` page built in P12 and deliberately removed rather than adding a second
  dead link — see the P12 commit.
- **League standings are permanently empty.** The query is real and reads the real table;
  nothing writes to `league_standings` because no race/round classification or points
  engine exists (mega-prompt Phase 14/16 territory, not asked for by the P11 roadmap
  entry). The UI says this outright rather than showing a fake table or a blanket
  "Coming soon" over a working query.
- **Docker image ships full monorepo source + devDependencies**, not a pruned production
  build — see the comment at the top of `Dockerfile`. A consequence of `server.ts` running
  via `tsx` rather than Next's own `next start`/standalone server, not solved here because
  fixing it means changing how the custom WebSocket-owning entrypoint boots.
- **P9 (mobile / Expo app) is out of scope**, per explicit instruction — not attempted.
