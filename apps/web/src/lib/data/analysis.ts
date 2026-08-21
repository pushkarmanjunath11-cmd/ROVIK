import "server-only";

import {
  analyseLap,
  buildSectorIdeal,
  getTrackGeometry,
  TRACKS_BY_ID,
  type LapSectorRecord,
  type LapTelemetry,
  type TrackSegment,
} from "@rovik/telemetry-core";

import { encodeLap } from "@/lib/telemetry/transport";
import type { LapAnalysisProps, LapSummaryProps } from "@/components/telemetry/LapAnalysis";

export interface AnalysisLapInput {
  id: string;
  label: string;
  lapTimeMs: number | null;
  sector1Ms: number | null;
  sector2Ms: number | null;
  sector3Ms: number | null;
  valid: boolean;
  tyreCompound: string;
  topSpeedKph: number | null;
  telemetry: LapTelemetry;
}

/**
 * Assembles everything the analysis view needs.
 *
 * Runs on the server so the client never has to re-derive insights, and so the same
 * function serves Demo Mode and recorded laps — the demo therefore exercises the exact
 * production analysis path rather than a parallel one.
 */
export function buildLapAnalysis(input: {
  lap: AnalysisLapInput;
  reference: AnalysisLapInput | null;
  trackId: string | null;
  sessionLaps: LapSectorRecord[];
  synthetic?: boolean;
}): LapAnalysisProps {
  const track = input.trackId ? TRACKS_BY_ID.get(input.trackId) : null;
  const geo = input.trackId ? getTrackGeometry(input.trackId) : null;
  const segments: TrackSegment[] = geo?.segments ?? [];

  const analysis = analyseLap({
    lap: input.lap.telemetry,
    reference: input.reference?.telemetry ?? null,
    segments,
    referenceLabel: input.reference?.label,
    sessionLapTimesMs: input.sessionLaps
      .filter((l) => l.valid && l.lapTimeMs !== null)
      .map((l) => l.lapTimeMs as number),
  });

  const ideal = buildSectorIdeal(input.sessionLaps);

  return {
    lap: toSummary(input.lap),
    reference: input.reference ? toSummary(input.reference) : null,
    trackId: input.trackId,
    trackName: track?.displayName ?? "Unknown circuit",
    segments,
    insights: analysis.insights,
    insightReasons: analysis.reasons,
    insufficientData: analysis.insufficientData,
    idealMs: ideal?.idealMs ?? null,
    bestActualMs: ideal?.bestActualMs ?? null,
    synthetic: input.synthetic ?? false,
  };
}

function toSummary(lap: AnalysisLapInput): LapSummaryProps {
  return {
    id: lap.id,
    label: lap.label,
    lapTimeMs: lap.lapTimeMs,
    sector1Ms: lap.sector1Ms,
    sector2Ms: lap.sector2Ms,
    sector3Ms: lap.sector3Ms,
    valid: lap.valid,
    tyreCompound: lap.tyreCompound,
    topSpeedKph: lap.topSpeedKph,
    encoded: encodeLap(lap.telemetry),
  };
}
