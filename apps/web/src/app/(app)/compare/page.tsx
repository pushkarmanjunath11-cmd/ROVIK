import { formatLapTime, getTrackGeometry } from "@apexlab/telemetry-core";
import { loadLapTelemetry, recentLaps, sessionLaps } from "@apexlab/db";
import { Lock } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";

import { ComparePicker, type ComparePickerLap } from "@/components/app/ComparePicker";
import { LapAnalysis, type LapSummaryProps } from "@/components/telemetry/LapAnalysis";
import { EmptyState } from "@/components/ui/feedback";
import { Panel } from "@/components/ui/panel";
import { Button } from "@/components/ui/primitives";
import { analyseLapForUser } from "@/lib/ai/coach";
import { can, requireUser } from "@/lib/auth/session";
import { encodeLap } from "@/lib/telemetry/transport";

export const metadata: Metadata = { title: "Compare" };
export const dynamic = "force-dynamic";

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ a?: string; b?: string }>;
}) {
  const user = await requireUser();
  const { a: aParam, b: bParam } = await searchParams;

  if (!can(user, "comparison_enabled")) {
    return (
      <div className="mx-auto max-w-3xl">
        <Panel>
          <EmptyState
            icon={<Lock className="size-8" />}
            title="Lap comparison is part of Pro"
            body="Your laps are still being recorded in full. Upgrading turns on side-by-side comparison, the synchronised telemetry stack and corner-by-corner attribution."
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

  const laps = await recentLaps(user.id, 50).catch(() => []);
  const candidates = laps.filter((l) => l.lap_time_ms !== null);

  if (candidates.length < 2) {
    return (
      <div className="mx-auto max-w-3xl">
        <Panel>
          <EmptyState
            title="Not enough laps to compare yet"
            body="Comparison needs at least two recorded laps. Drive a few laps and they will show up here."
            action={
              <Button asChild variant="outline">
                <Link href="/laps">View laps</Link>
              </Button>
            }
          />
        </Panel>
      </div>
    );
  }

  const aId = candidates.find((l) => l.id === aParam)?.id ?? candidates[0]!.id;
  const bId =
    candidates.find((l) => l.id === bParam && l.id !== aId)?.id ??
    candidates.find((l) => l.id !== aId)?.id ??
    candidates[0]!.id;

  const rowA = candidates.find((l) => l.id === aId)!;
  const rowB = candidates.find((l) => l.id === bId)!;

  const pickerLaps: ComparePickerLap[] = candidates.map((l) => ({
    id: l.id,
    label: `${l.track_name ?? l.track_id ?? "Unknown"} · Lap ${l.lap_number} · ${formatLapTime(l.lap_time_ms)}`,
  }));

  const [telemetryA, telemetryB] = await Promise.all([
    loadLapTelemetry(rowA.id, user.id).catch(() => null),
    loadLapTelemetry(rowB.id, user.id).catch(() => null),
  ]);

  if (!telemetryA || !telemetryB) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <ComparePicker laps={pickerLaps} aId={aId} bId={bId} />
        <Panel>
          <EmptyState
            title="One of these laps has no stored telemetry"
            body="The lap time was recorded, but the telemetry blob is missing — usually because the bridge disconnected mid-lap, or the lap has aged out of your plan's retention window. Pick a different lap above."
          />
        </Panel>
      </div>
    );
  }

  const coachEnabled = can(user, "ai_coach_enabled");
  const engineer = coachEnabled ? await analyseLapForUser(user.id, rowA.id).catch(() => null) : null;

  const segments = rowA.track_id ? (getTrackGeometry(rowA.track_id)?.segments ?? []) : [];
  const siblings = await sessionLaps(rowA.session_id, user.id).catch(() => []);
  const validSiblings = siblings.filter((l) => l.validity === "valid" && l.lap_time_ms);
  const idealMs = buildIdeal(validSiblings);
  const bestActualMs = validSiblings.reduce<number | null>(
    (acc, l) => (acc === null || (l.lap_time_ms as number) < acc ? (l.lap_time_ms as number) : acc),
    null,
  );

  const summaryA: LapSummaryProps = {
    id: rowA.id,
    label: `Lap ${rowA.lap_number} · ${formatLapTime(rowA.lap_time_ms)}`,
    lapTimeMs: rowA.lap_time_ms,
    sector1Ms: rowA.sector_1_ms,
    sector2Ms: rowA.sector_2_ms,
    sector3Ms: rowA.sector_3_ms,
    valid: rowA.validity === "valid",
    tyreCompound: rowA.tyre_compound,
    topSpeedKph: rowA.top_speed_kph,
    encoded: encodeLap(telemetryA),
  };
  const summaryB: LapSummaryProps = {
    id: rowB.id,
    label: `Lap ${rowB.lap_number} · ${formatLapTime(rowB.lap_time_ms)}`,
    lapTimeMs: rowB.lap_time_ms,
    sector1Ms: rowB.sector_1_ms,
    sector2Ms: rowB.sector_2_ms,
    sector3Ms: rowB.sector_3_ms,
    valid: rowB.validity === "valid",
    tyreCompound: rowB.tyre_compound,
    topSpeedKph: rowB.top_speed_kph,
    encoded: encodeLap(telemetryB),
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <ComparePicker laps={pickerLaps} aId={aId} bId={bId} />
      <LapAnalysis
        lap={summaryA}
        reference={summaryB}
        trackId={rowA.track_id}
        trackName={rowA.track_name ?? rowA.track_id ?? "Unknown circuit"}
        segments={segments}
        insights={engineer?.insights ?? []}
        insightReasons={
          coachEnabled ? (engineer?.reasons ?? []) : ["Race engineer analysis is available on Pro."]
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
