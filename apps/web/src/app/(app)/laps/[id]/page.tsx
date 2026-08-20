import {
  formatLapTime,
  getTrackGeometry,
  TRACKS_BY_ID,
} from "@apexlab/telemetry-core";
import {
  lapById,
  loadLapTelemetry,
  personalBest,
  sessionLaps,
} from "@apexlab/db";
import { ChevronLeft, Lock } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { LapAnalysis } from "@/components/telemetry/LapAnalysis";
import { EmptyState } from "@/components/ui/feedback";
import { Panel } from "@/components/ui/panel";
import { Badge, Button } from "@/components/ui/primitives";
import { analyseLapForUser } from "@/lib/ai/coach";
import { can, requireUser } from "@/lib/auth/session";
import { encodeLap } from "@/lib/telemetry/transport";
import type { LapSummaryProps } from "@/components/telemetry/LapAnalysis";

export const metadata: Metadata = { title: "Lap analysis" };
export const dynamic = "force-dynamic";

export default async function LapPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();

  const lap = await lapById(id, user.id).catch(() => null);
  if (!lap) notFound();

  const telemetry = await loadLapTelemetry(lap.id, user.id).catch(() => null);
  if (!telemetry) {
    return (
      <div className="mx-auto max-w-3xl">
        <Panel>
          <EmptyState
            title="This lap has no stored telemetry"
            body="The lap time was recorded, but the telemetry blob is missing — usually because the bridge disconnected mid-lap, or because the lap has aged out of your plan's retention window."
            action={
              <Button asChild variant="outline">
                <Link href="/laps">Back to laps</Link>
              </Button>
            }
          />
        </Panel>
      </div>
    );
  }

  /* ------------------------------------------------------------ reference -- */

  const siblings = await sessionLaps(lap.session_id, user.id).catch(() => []);
  let referenceId: string | null = null;
  let referenceLabel = "";

  if (lap.track_id) {
    const pb = await personalBest(user.id, lap.game_id, lap.track_id).catch(() => null);
    if (pb && pb.lap_id !== lap.id) {
      referenceId = pb.lap_id;
      referenceLabel = `Personal best · ${formatLapTime(pb.lap_time_ms)}`;
    }
  }
  if (!referenceId) {
    const bestOther = siblings
      .filter((l) => l.id !== lap.id && l.validity === "valid" && l.lap_time_ms)
      .sort((a, b) => (a.lap_time_ms ?? 0) - (b.lap_time_ms ?? 0))[0];
    if (bestOther) {
      referenceId = bestOther.id;
      referenceLabel = `Session best · ${formatLapTime(bestOther.lap_time_ms)}`;
    }
  }

  const referenceRow = referenceId ? siblings.find((l) => l.id === referenceId) ?? null : null;
  const referenceTelemetry = referenceId
    ? await loadLapTelemetry(referenceId, user.id).catch(() => null)
    : null;

  /* ------------------------------------------------------ race engineer -- */

  const coachEnabled = can(user, "ai_coach_enabled");
  const engineer = coachEnabled ? await analyseLapForUser(user.id, lap.id).catch(() => null) : null;

  const track = lap.track_id ? TRACKS_BY_ID.get(lap.track_id) : null;
  const segments = lap.track_id ? (getTrackGeometry(lap.track_id)?.segments ?? []) : [];

  const validSiblings = siblings.filter((l) => l.validity === "valid" && l.lap_time_ms);
  const idealMs = buildIdeal(validSiblings);
  const bestActualMs = validSiblings.reduce<number | null>(
    (a, l) => (a === null || (l.lap_time_ms as number) < a ? (l.lap_time_ms as number) : a),
    null,
  );

  const summary: LapSummaryProps = {
    id: lap.id,
    label: `Lap ${lap.lap_number} · ${formatLapTime(lap.lap_time_ms)}`,
    lapTimeMs: lap.lap_time_ms,
    sector1Ms: lap.sector_1_ms,
    sector2Ms: lap.sector_2_ms,
    sector3Ms: lap.sector_3_ms,
    valid: lap.validity === "valid",
    tyreCompound: lap.tyre_compound,
    topSpeedKph: lap.top_speed_kph,
    encoded: encodeLap(telemetry),
  };

  const reference: LapSummaryProps | null =
    referenceTelemetry && referenceRow
      ? {
          id: referenceRow.id,
          label: referenceLabel,
          lapTimeMs: referenceRow.lap_time_ms,
          sector1Ms: referenceRow.sector_1_ms,
          sector2Ms: referenceRow.sector_2_ms,
          sector3Ms: referenceRow.sector_3_ms,
          valid: true,
          tyreCompound: referenceRow.tyre_compound,
          topSpeedKph: referenceRow.top_speed_kph,
          encoded: encodeLap(referenceTelemetry),
        }
      : null;

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/laps"
          className="inline-flex items-center gap-1.5 text-sm text-ink-500 transition-colors hover:text-ink-200"
        >
          <ChevronLeft className="size-4" /> All laps
        </Link>
        <div className="flex items-center gap-2">
          {lap.verified ? <Badge tone="good">Verified lap</Badge> : null}
          <Button asChild variant="ghost" size="sm">
            <Link href={`/coach?session=${lap.session_id}`}>Session brief</Link>
          </Button>
        </div>
      </div>

      {!coachEnabled ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-[var(--hairline-strong)] bg-graphite-900/60 px-4 py-3">
          <Lock className="size-4 text-ink-600" />
          <p className="text-sm text-ink-400">
            Race engineer analysis is part of Pro. The telemetry below is complete and yours.
          </p>
          <Button asChild size="sm" variant="outline" className="ml-auto">
            <Link href="/settings/billing">See plans</Link>
          </Button>
        </div>
      ) : null}

      <LapAnalysis
        lap={summary}
        reference={reference}
        trackId={lap.track_id}
        trackName={track?.displayName ?? lap.track_name ?? "Unknown circuit"}
        segments={segments}
        insights={engineer?.insights ?? []}
        insightReasons={
          coachEnabled
            ? (engineer?.reasons ?? [])
            : ["Race engineer analysis is available on Pro."]
        }
        insufficientData={coachEnabled ? (engineer?.insufficientData ?? true) : true}
        idealMs={idealMs}
        bestActualMs={bestActualMs}
      />
    </div>
  );
}

/** Sector ideal across the session — the same rule the ideal-lap system uses. */
function buildIdeal(
  laps: { sector_1_ms: number | null; sector_2_ms: number | null; sector_3_ms: number | null }[],
): number | null {
  const best = (key: "sector_1_ms" | "sector_2_ms" | "sector_3_ms"): number | null =>
    laps.reduce<number | null>((a, l) => {
      const v = l[key];
      if (v === null || v <= 0) return a;
      return a === null || v < a ? v : a;
    }, null);
  const s1 = best("sector_1_ms");
  const s2 = best("sector_2_ms");
  const s3 = best("sector_3_ms");
  return s1 !== null && s2 !== null && s3 !== null ? s1 + s2 + s3 : null;
}
