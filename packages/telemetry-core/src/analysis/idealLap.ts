/**
 * Ideal lap construction.
 *
 * Two resolutions:
 *   • sector ideal  — the classic "best S1 + best S2 + best S3"
 *   • segment ideal — best time through every corner and straight, which is a tighter
 *                     and more actionable bound because it points at individual corners
 *
 * Both only ever consider laps the game marked valid. An ideal lap built from invalid
 * laps is a lie, and this product does not tell those.
 */

import type { LapTelemetry } from "../channels";
import type { TrackSegment } from "../catalog/geometry";
import { segmentMetrics } from "./delta";

export interface LapSectorRecord {
  lapId: string;
  lapNumber: number;
  lapTimeMs: number | null;
  sector1Ms: number | null;
  sector2Ms: number | null;
  sector3Ms: number | null;
  valid: boolean;
}

export interface SectorIdeal {
  sectors: {
    sector: 1 | 2 | 3;
    timeMs: number;
    lapId: string;
    lapNumber: number;
  }[];
  idealMs: number;
  bestActualMs: number | null;
  /** How much time the driver has already shown they can find. */
  potentialMs: number;
  /** Number of valid laps the ideal was built from. */
  sampleLaps: number;
}

export function buildSectorIdeal(laps: readonly LapSectorRecord[]): SectorIdeal | null {
  const valid = laps.filter((l) => l.valid);
  if (valid.length === 0) return null;

  const pick = (n: 1 | 2 | 3) => {
    const key = (`sector${n}Ms`) as "sector1Ms" | "sector2Ms" | "sector3Ms";
    let best: LapSectorRecord | null = null;
    for (const l of valid) {
      const v = l[key];
      if (v === null || v <= 0) continue;
      if (!best || (best[key] as number) > v) best = l;
    }
    return best ? { sector: n, timeMs: best[key] as number, lapId: best.lapId, lapNumber: best.lapNumber } : null;
  };

  const s1 = pick(1);
  const s2 = pick(2);
  const s3 = pick(3);
  if (!s1 || !s2 || !s3) return null;

  const idealMs = s1.timeMs + s2.timeMs + s3.timeMs;
  const bestActualMs = valid.reduce<number | null>(
    (acc, l) => (l.lapTimeMs && (acc === null || l.lapTimeMs < acc) ? l.lapTimeMs : acc),
    null,
  );

  return {
    sectors: [s1, s2, s3],
    idealMs,
    bestActualMs,
    potentialMs: bestActualMs !== null ? bestActualMs - idealMs : 0,
    sampleLaps: valid.length,
  };
}

export interface SegmentIdealEntry {
  segmentOrdinal: number;
  label: string;
  kind: TrackSegment["kind"];
  bestTimeMs: number;
  bestLapId: string;
  /** Time this segment cost on the driver's own best lap. */
  onBestLapMs: number | null;
  lossMs: number;
}

export interface SegmentIdeal {
  entries: SegmentIdealEntry[];
  idealMs: number;
  bestActualMs: number | null;
  potentialMs: number;
  sampleLaps: number;
}

/**
 * Segment-resolution ideal lap. Requires the telemetry blob for each lap, so it is
 * computed on demand rather than stored.
 */
export function buildSegmentIdeal(
  laps: readonly { lapId: string; telemetry: LapTelemetry; lapTimeMs: number | null; valid: boolean }[],
  segments: readonly TrackSegment[],
  bestLapId?: string,
): SegmentIdeal | null {
  const valid = laps.filter((l) => l.valid);
  if (valid.length === 0) return null;

  const perLap = valid.map((l) => ({
    lapId: l.lapId,
    lapTimeMs: l.lapTimeMs,
    metrics: segmentMetrics(l.telemetry, segments),
  }));

  const bestOf = new Map<number, { timeMs: number; lapId: string }>();
  const onBest = new Map<number, number>();
  const referenceLapId =
    bestLapId ??
    valid.reduce<{ id: string; t: number } | null>(
      (acc, l) => (l.lapTimeMs && (!acc || l.lapTimeMs < acc.t) ? { id: l.lapId, t: l.lapTimeMs } : acc),
      null,
    )?.id;

  for (const l of perLap) {
    for (const m of l.metrics) {
      if (!Number.isFinite(m.timeMs) || m.timeMs <= 0) continue;
      const cur = bestOf.get(m.segmentOrdinal);
      if (!cur || m.timeMs < cur.timeMs) {
        bestOf.set(m.segmentOrdinal, { timeMs: m.timeMs, lapId: l.lapId });
      }
      if (l.lapId === referenceLapId) onBest.set(m.segmentOrdinal, m.timeMs);
    }
  }
  if (bestOf.size === 0) return null;

  const entries: SegmentIdealEntry[] = [];
  let idealMs = 0;
  for (const seg of segments) {
    const best = bestOf.get(seg.ordinal);
    if (!best) continue;
    idealMs += best.timeMs;
    const actual = onBest.get(seg.ordinal) ?? null;
    entries.push({
      segmentOrdinal: seg.ordinal,
      label: seg.label,
      kind: seg.kind,
      bestTimeMs: best.timeMs,
      bestLapId: best.lapId,
      onBestLapMs: actual,
      lossMs: actual !== null ? actual - best.timeMs : 0,
    });
  }

  const bestActualMs = valid.reduce<number | null>(
    (acc, l) => (l.lapTimeMs && (acc === null || l.lapTimeMs < acc) ? l.lapTimeMs : acc),
    null,
  );

  entries.sort((a, b) => b.lossMs - a.lossMs);

  return {
    entries,
    idealMs,
    bestActualMs,
    potentialMs: bestActualMs !== null ? bestActualMs - idealMs : 0,
    sampleLaps: valid.length,
  };
}
