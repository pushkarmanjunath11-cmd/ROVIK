# Local setup

## Prerequisites

- Node.js ≥ 22
- pnpm ≥ 9 (`npm install -g pnpm`, or let [Corepack](https://nodejs.org/api/corepack.html)
  pick up the version pinned in `package.json`)
- PostgreSQL 16, if you want persistence (optional — see below)

## Install

```bash
git clone <repo>
cd apexlab
pnpm install
```

## Running without a database

```bash
pnpm dev
```

Boots straight into **Demo Mode**: the marketing site, `/demo/*` (synthetic telemetry
through the real analysis engine) and `/setup` (an honest report of what's missing) all
work. Sign-up, live sessions, saved laps and everything else that needs persistence
redirects to `/setup` rather than crashing.

## Running with a database

```bash
cp .env.example .env
```

Fill in `DATABASE_URL`. The fastest way to get one locally is the Postgres service in
`docker-compose.yml`:

```bash
docker compose up -d db
# DATABASE_URL=postgres://apexlab:apexlab@localhost:5432/apexlab — already the default
# in .env.example
```

Then:

```bash
pnpm db:migrate
pnpm db:seed      # plan catalogue, track/car/game reference data, a demo achievement set
pnpm dev
```

Visit `/setup` any time to confirm what's configured — it re-checks `DATABASE_URL`,
`SESSION_SECRET`, Stripe and OAuth providers live, the same list `docs/DEPLOYMENT.md`
walks through for production.

## Seeing real telemetry without the game

The simulator emits genuine F1-format UDP datagrams — the ingest path cannot tell them
from a real game:

```bash
# terminal 1
pnpm sim --track zandvoort --laps 5

# terminal 2 — pair a device first from Settings → Devices in the running app,
# then:
pnpm bridge --pair <CODE>
```

`pnpm sim --help` lists every circuit with geometry, driver presets and playback speed.

## Tests and typechecking

```bash
pnpm test          # vitest, all workspaces
pnpm typecheck      # tsc --noEmit, all workspaces
```

## Common issues

- **`next build`'s standalone output fails with `EPERM: symlink` on Windows.** Non-admin
  Windows accounts without Developer Mode enabled lack the privilege to create symlinks,
  which the `output: "standalone"` trace-copy step needs. The build itself (compile,
  typecheck, page generation) still succeeds — only that copy step at the very end fails.
  Enable Developer Mode (Settings → Privacy & security → For developers) or build inside
  Docker/CI, both of which are unaffected. See `NOTES.md` for detail.
- **`server-only` import errors when running a file directly with `tsx` or `vitest`.**
  That guard only works inside Next's own bundler substitution. It's already handled for
  the two places that need to run outside it — `apps/web/server.ts` (the module it guarded
  didn't need the guard and it was removed) and `vitest.config.ts` (aliases `server-only`
  to a no-op shim, the same thing Next's webpack config does). If you add a new module
  that both uses `server-only` and needs to run outside Next's bundler, you'll hit this
  again — apply the same fix that fits the case.
