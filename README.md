# APEXLAB

Telemetry analytics for F1 game drivers. Ingests UDP telemetry from the F1 titles,
normalises it into a game-agnostic schema, and turns it into corner-by-corner time-loss
attribution, driver scoring and grounded coaching advice.

> **Find every tenth.** *Where exactly am I losing time, and what should I do differently
> on my next lap?*

## Quickstart

```bash
pnpm install
pnpm dev                 # boots apps/web/server.ts (Next + WebSocket) on :3000
```

No database is required to run: without `DATABASE_URL` the app boots into **Demo Mode** and
`/setup` reports exactly what is missing. With Postgres:

```bash
cp .env.example .env     # fill in DATABASE_URL at minimum
pnpm db:migrate
pnpm db:seed
pnpm dev
```

See a lap analysed with no setup at all — no database, no bridge, no game — at
`/demo/zandvoort` once the app is running: synthetic telemetry through the real analysis
engine.

To see real telemetry end to end without owning the game:

```bash
pnpm sim --track zandvoort --laps 5     # emits real F1-format UDP, one terminal
pnpm bridge --pair <CODE>               # from Settings → Devices, another terminal
```

## Layout

```
apps/web/              Next.js app — UI, REST API, WS server, analysis, billing
apps/bridge/            Local companion: UDP listener → secure WSS forwarder
packages/telemetry-core/  Game-agnostic types, codec, resamplers, analysis engine
packages/telemetry-f1/    F1 23/24/25 UDP packet parser + writer + adapter
packages/sim/              Physics-based lap simulator + Demo Mode data
packages/db/                Schema, migrations, seed, typed query layer
docs/                        Deeper documentation — start with ARCHITECTURE.md
```

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — the system design and the reasoning
  behind every non-obvious decision. Read §3 before changing anything structural.
- [`docs/SETUP.md`](docs/SETUP.md) — local development setup in detail.
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) — Docker, environment variables, migrations,
  Stripe webhooks, production checklist.
- [`CLAUDE.md`](CLAUDE.md) — build status and what to work on next.
- [`NOTES.md`](NOTES.md) — session-by-session log of what changed and why, including known
  gaps and environment quirks.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Run the app locally |
| `pnpm build` | Build packages then the web app |
| `pnpm test` | Run the full test suite (vitest) |
| `pnpm typecheck` | Typecheck every workspace package |
| `pnpm lint` | ESLint over `apps/web` (the only workspace package with a lint config) |
| `pnpm sim` | Emit real F1-format UDP telemetry with no game running |
| `pnpm bridge` | Run the local telemetry bridge |
| `pnpm db:migrate` / `db:seed` / `db:reset` | Database lifecycle |

## License

Unlicensed — private project.
