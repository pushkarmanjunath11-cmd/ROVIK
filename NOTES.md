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

## Session status (through P3b)

Completed and verified live, per CLAUDE.md's roadmap:

- **P7 — AI Race Engineer.** All tests passed on the existing fixture (no tuning needed).
  Added `grounding.test.ts`. Fixed a real RSC bug (function prop crossing the server/client
  boundary broke `next build`) and a real boot bug (`server-only` imported by the custom
  `server.ts` entrypoint, which runs outside Next's bundler). Verified live: `/demo/zandvoort`
  renders a focus, ranked findings with evidence, and a pace trend.
- **P3b — Bridge.** Built `apps/bridge` from nothing: UDP listener, adapter fingerprinting,
  pairing-code claim, wire-protocol frame/lap encoding, WSS client with reconnect and token
  rotation, status CLI. Found and fixed two real bugs by actually running it against
  `pnpm sim` (see the P3b commit message for detail) rather than trusting typecheck alone.

Not started: P4 (live session UI), P6b (lap comparison UI), P11 (leaderboards/leagues UI),
P8 (setup engine UI), P10 (Stripe), P12 (Docker/CI/docs/admin). All of the underlying
engines/schema/query layers these would sit on already exist per ARCHITECTURE.md — the
gap is UI + wiring, same shape as P7/P3b. Session paused here by explicit user instruction
to conserve budget rather than push through the full remaining roadmap unattended.
