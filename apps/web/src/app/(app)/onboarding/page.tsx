import { Cable, Compass, Gauge } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";

import { Panel, PanelBody } from "@/components/ui/panel";
import { Button } from "@/components/ui/primitives";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Welcome" };
export const dynamic = "force-dynamic";

/**
 * Landed on straight after signup. Real next steps, not a fake progress wizard — APEXLAB
 * has exactly two useful next actions for a brand-new account (connect real telemetry, or
 * look around with the simulator), so that is exactly what this page offers.
 */
export default async function OnboardingPage() {
  const user = await requireUser();
  const name = user.profile?.display_name ?? "Driver";

  return (
    <div className="mx-auto max-w-2xl space-y-6 py-8 text-center">
      <div>
        <p className="eyebrow">Welcome</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink-50">
          You&apos;re in, {name}.
        </h1>
        <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-ink-400">
          APEXLAB works from telemetry your game sends it — nothing shows up until it has
          some. Two ways to get started:
        </p>
      </div>

      <div className="grid gap-4 text-left sm:grid-cols-2">
        <Panel>
          <PanelBody className="space-y-3">
            <Cable className="size-6 text-amber-400" />
            <h2 className="text-sm font-semibold text-ink-50">Connect your device</h2>
            <p className="text-xs leading-relaxed text-ink-500">
              Run the APEXLAB Bridge on the machine your game is on (or on the same network,
              for console), pair it with a code, and your next session appears here live.
            </p>
            <Button asChild size="sm" className="w-full">
              <Link href="/settings/devices">Connect a device</Link>
            </Button>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelBody className="space-y-3">
            <Compass className="size-6 text-amber-400" />
            <h2 className="text-sm font-semibold text-ink-50">Look around first</h2>
            <p className="text-xs leading-relaxed text-ink-500">
              A full session&apos;s worth of simulator-generated telemetry, clearly labelled and
              never mixed with real laps, so you can see the race engineer working before
              you connect anything.
            </p>
            <Button asChild variant="outline" size="sm" className="w-full">
              <Link href="/demo">Explore the demo</Link>
            </Button>
          </PanelBody>
        </Panel>
      </div>

      <Button asChild variant="ghost" size="sm">
        <Link href="/dashboard">
          <Gauge className="size-3.5" /> Skip to dashboard
        </Link>
      </Button>
    </div>
  );
}
