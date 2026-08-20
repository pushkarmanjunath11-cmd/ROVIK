import { userSetupsForTrack } from "@apexlab/db";
import { MAPPED_TRACK_IDS, TRACKS_BY_ID } from "@apexlab/telemetry-core";
import { Lock } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";

import { GarageForm } from "@/components/app/GarageForm";
import { EmptyState } from "@/components/ui/feedback";
import { Panel } from "@/components/ui/panel";
import { Button } from "@/components/ui/primitives";
import { can, requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Garage" };
export const dynamic = "force-dynamic";

const GAME_ID = "f1-25";

export default async function GaragePage({
  searchParams,
}: {
  searchParams: Promise<{ track?: string }>;
}) {
  const user = await requireUser();

  if (!can(user, "setup_engine_enabled")) {
    return (
      <div className="mx-auto max-w-3xl">
        <Panel>
          <EmptyState
            icon={<Lock className="size-8" />}
            title="The setup engine is part of Pro"
            body="Enter your current setup and APEXLAB measures your telemetry against it — braking, balance and traction signatures the game itself doesn't surface — and recommends the smallest change that addresses what it finds."
            action={
              <Button asChild>
                <Link href="/settings/billing">See plans</Link>
              </Button>
            }
          />
        </Panel>
      </div>
    );
  }

  const { track: trackParam } = await searchParams;
  const trackId = trackParam && TRACKS_BY_ID.has(trackParam) ? trackParam : MAPPED_TRACK_IDS[0]!;
  const saved = await userSetupsForTrack(user.id, GAME_ID, trackId).catch(() => []);
  const latest = saved[0] ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <header className="pb-2">
        <p className="eyebrow">Garage</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink-50">
          Setup engine — {TRACKS_BY_ID.get(trackId)?.displayName ?? trackId}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-400">
          The game does not expose your current setup over telemetry and accepts no setup
          input back, so enter what you are running below. APEXLAB measures your own
          recorded laps on this circuit against it and recommends the smallest change that
          addresses what the telemetry actually shows.
        </p>
      </header>

      <GarageForm
        trackId={trackId}
        tracks={MAPPED_TRACK_IDS.map((id) => ({ id, displayName: TRACKS_BY_ID.get(id)?.displayName ?? id }))}
        defaultValues={latest?.values ?? {}}
      />
    </div>
  );
}
