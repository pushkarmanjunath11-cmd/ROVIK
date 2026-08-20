# Deployment

## Why a container, not serverless

`apps/web/server.ts` is a small custom Node server wrapping Next's request handler so it
can own the HTTP `upgrade` event for `/ws/telemetry` — a live session needs a persistent
socket, which a serverless function cannot hold open (ARCHITECTURE §3.3). Deploy this as a
long-running container (Fly.io, Railway, Render, ECS, a VM — anything that runs a
container), not as a Vercel/Netlify function. If you need a pure-serverless deploy anyway,
the bridge supports `--transport=batch` mode, trading live latency (~50 ms → ~700 ms) for
compatibility — see ARCHITECTURE §3.3.

## Docker

```bash
cp .env.example .env
# fill in DATABASE_URL, SESSION_SECRET at minimum

docker compose up -d db
docker compose run --rm app pnpm db:migrate
docker compose run --rm app pnpm db:seed     # optional — plan catalogue etc.
docker compose up -d app
```

`docker-compose.yml` runs Postgres and the app together for local/staging use. For
production, point `DATABASE_URL` at a managed Postgres instance instead of the bundled
`db` service, and run `pnpm db:migrate` as an explicit release step (a `docker compose run`
one-off, or your platform's release-phase hook) — never automatically on container boot,
so scaling to multiple replicas can never race two containers migrating the same database
at once.

The image is built from the repo root `Dockerfile`. See the comment at its top for why the
runtime image ships the full monorepo source rather than a pruned `output: "standalone"`
build — a consequence of `server.ts` being a custom entrypoint run via `tsx`, not
`next start`.

## Environment variables

Full list with explanations: `.env.example`. At minimum for production:

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | Yes | Without it the app runs in Demo Mode — fine for a preview, not for production |
| `SESSION_SECRET` | Recommended | `openssl rand -base64 32` |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | Only if selling subscriptions | See below |
| `GOOGLE_CLIENT_ID` / `DISCORD_CLIENT_ID` / `APPLE_CLIENT_ID` (+secrets) | No | Sign-up UI reads these but the OAuth callback routes are not implemented yet — see NOTES.md |

Visit `/setup` on a running deployment to see this same list checked live.

## Database migrations

```bash
pnpm db:migrate
```

Runs every `.sql` file in `packages/db/migrations/` in order, tracked in a migrations
table so re-running is a no-op for anything already applied. `pnpm db:seed` loads
reference data (games, tracks, cars, the plan catalogue) — safe to run against an existing
database; it does not touch user data. `pnpm db:reset` drops and recreates the schema —
**destructive**, local/staging use only.

## Stripe webhooks

1. In the Stripe dashboard, add an endpoint at `https://<your-domain>/api/v1/billing/webhook`.
2. Subscribe it to: `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`,
   `invoice.payment_failed`, `customer.subscription.trial_will_end` — the handler
   acknowledges any other event type without processing it, so subscribing to more than
   this list is harmless but unnecessary.
3. Copy the endpoint's signing secret into `STRIPE_WEBHOOK_SECRET`.
4. The plan catalogue (`plans`, `plan_prices`, `plan_entitlements` tables) is the source of
   truth for what a driver can buy — create the corresponding Products/Prices in Stripe
   first, then insert matching rows via `pnpm db:seed` or directly. A price id that exists
   in Stripe but not in `plan_prices` is rejected by `/api/v1/billing/checkout` rather than
   silently accepted (see that route's comment).
5. Locally, `stripe listen --forward-to localhost:3000/api/v1/billing/webhook` from the
   Stripe CLI gives you a temporary webhook secret for testing without a public URL.

## Production checklist

- [ ] `DATABASE_URL` points at a managed Postgres instance with backups enabled
- [ ] `SESSION_SECRET` set
- [ ] Migrations applied (`pnpm db:migrate`) as a release step, not on container boot
- [ ] HTTPS/WSS terminated in front of the app (the app itself only sets HSTS when
      `NODE_ENV=production` — see `server.ts`; it does not terminate TLS itself)
- [ ] Stripe webhook endpoint registered and `STRIPE_WEBHOOK_SECRET` set, if selling
      subscriptions
- [ ] `.github/workflows/ci.yml` green on the commit being deployed (install, typecheck,
      lint, test, build)
- [ ] `apps/bridge` distributed to drivers however you intend — `pnpm bridge` from a
      checkout, or `npx tsx apps/bridge/src/main.ts` pointed at your deployed `--server`
      (a packaged installer/binary is not built by this repo)

## Known gaps

See `NOTES.md` for the current, maintained list — it changes as the project changes and
duplicating it here would only let the two drift.
