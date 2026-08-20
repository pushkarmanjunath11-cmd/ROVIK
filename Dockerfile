# APEXLAB — production image.
#
# The workspace packages ship TypeScript source rather than compiled output (see
# apps/web/next.config.ts), and apps/web/server.ts is a custom Node entrypoint run via
# `tsx` rather than Next's own `next start` — required to own the WebSocket `upgrade`
# event for /ws/telemetry (ARCHITECTURE §3.3/§4). That combination means the runtime
# image needs the full monorepo source and its devDependencies (tsx, typescript), not
# just a pruned production node_modules — `next build`'s `output: "standalone"` trace is
# therefore unused by this image today. Worth revisiting if image size becomes a problem;
# not solved here, since it would mean changing how server.ts boots.

FROM node:22-slim AS base
RUN corepack enable
WORKDIR /app

# ---------------------------------------------------------------- dependencies --
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY apps/bridge/package.json apps/bridge/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/sim/package.json packages/sim/package.json
COPY packages/telemetry-core/package.json packages/telemetry-core/package.json
COPY packages/telemetry-f1/package.json packages/telemetry-f1/package.json
RUN pnpm install --frozen-lockfile

# ---------------------------------------------------------------------- build --
FROM deps AS build
COPY . .
RUN pnpm build

# -------------------------------------------------------------------- runtime --
FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=3000
COPY --from=build /app /app
EXPOSE 3000

# Migrations are a separate, explicit step (`pnpm db:migrate`) run once against a fresh
# database — see docs/DEPLOYMENT.md — not run automatically on container start, so scaling
# to multiple replicas never races two containers migrating the same database at once.
CMD ["pnpm", "--filter", "@apexlab/web", "start"]
