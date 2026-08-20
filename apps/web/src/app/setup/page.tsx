import { health, isDatabaseConfigured } from "@apexlab/db";
import Link from "next/link";
import type { Metadata } from "next";

import { MarketingFooter, MarketingNav } from "@/components/marketing/chrome";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Badge, Button } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Setup" };
export const dynamic = "force-dynamic";

/**
 * Operator-facing setup page.
 *
 * Shown instead of a stack trace when the deployment is incomplete. It reports what is
 * missing and exactly how to fix it — the same WHAT / WHY / HOW contract the rest of the
 * product's error states follow.
 */
export default async function SetupPage() {
  const configured = isDatabaseConfigured();
  const db = configured ? await health() : null;

  const checks = [
    {
      name: "DATABASE_URL",
      ok: configured,
      detail: configured
        ? "Configured."
        : "Not set. Accounts, telemetry ingestion and persistence are disabled.",
    },
    {
      name: "Database reachable",
      ok: !!db?.reachable,
      detail: db
        ? db.reachable
          ? `Connected in ${db.latencyMs} ms · ${db.migrationsApplied} migrations applied.`
          : (db.error ?? "Could not connect.")
        : "Skipped — no connection string.",
    },
    {
      name: "SESSION_SECRET",
      ok: !!process.env.SESSION_SECRET,
      detail: process.env.SESSION_SECRET
        ? "Configured."
        : "Not set. Generate one with `openssl rand -base64 32`.",
    },
    {
      name: "Stripe",
      ok: !!process.env.STRIPE_SECRET_KEY,
      detail: process.env.STRIPE_SECRET_KEY
        ? "Configured. Prices are read from the plan catalogue, not from code."
        : "Not set. Subscriptions are disabled; everything else works.",
    },
    {
      name: "OAuth providers",
      ok:
        (!!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET) ||
        (!!process.env.DISCORD_CLIENT_ID && !!process.env.DISCORD_CLIENT_SECRET),
      detail:
        "Optional. Google and Discord need both a client id and secret to enable. Apple " +
        "is not implemented — its client secret is a self-minted JWT this deployment has " +
        "no secure way to hold; email and password sign-in works either way.",
    },
  ];

  return (
    <div className="min-h-dvh">
      <MarketingNav />
      <main id="main" className="mx-auto max-w-3xl px-5 py-16 lg:px-8">
        <p className="eyebrow">Deployment</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink-50">
          APEXLAB setup
        </h1>
        <p className="mt-3 text-pretty leading-relaxed text-ink-400">
          This page reports what this deployment has and has not been given. Demo Mode works
          with none of it; everything else needs at least a database.
        </p>

        <Panel className="mt-8">
          <PanelHeader eyebrow="Environment" title="Configuration checks" />
          <PanelBody className="space-y-4">
            {checks.map((c) => (
              <div key={c.name} className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-mono text-sm text-ink-100">{c.name}</p>
                  <p className="mt-0.5 text-sm text-ink-500">{c.detail}</p>
                </div>
                <Badge tone={c.ok ? "good" : "warn"}>{c.ok ? "OK" : "Missing"}</Badge>
              </div>
            ))}
          </PanelBody>
        </Panel>

        <Panel className="mt-4">
          <PanelHeader eyebrow="Quick start" title="From a fresh clone" />
          <PanelBody>
            <ol className="space-y-3 text-sm leading-relaxed text-ink-300">
              {[
                ["Install dependencies", "pnpm install"],
                ["Start Postgres", "docker compose up -d db"],
                ["Copy the environment file", "cp .env.example .env"],
                ["Apply the schema", "pnpm db:migrate"],
                ["Load circuits and plans", "pnpm db:seed"],
                ["Run the app", "pnpm dev"],
                ["Drive without a game", "pnpm sim --track zandvoort --laps 5"],
              ].map(([label, cmd], i) => (
                <li key={cmd} className="flex gap-3">
                  <span className="tnum mt-0.5 font-mono text-xs text-ink-600">{i + 1}</span>
                  <span>
                    <span className="block">{label}</span>
                    <code className="mt-1 inline-block rounded bg-graphite-800 px-2 py-1 font-mono text-xs text-amber-300">
                      {cmd}
                    </code>
                  </span>
                </li>
              ))}
            </ol>
          </PanelBody>
        </Panel>

        <div className="mt-6 flex gap-3">
          <Button asChild variant="outline">
            <Link href="/demo">Explore demo mode</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/">Back to the site</Link>
          </Button>
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
