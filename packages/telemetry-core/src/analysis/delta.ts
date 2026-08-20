/**
 * Lap-versus-lap maths.
 *
 * Every function here is pure and operates on distance-gridded laps, so a comparison is
 * an array walk rather than a join. Shared by the server, the web UI and (later) mobile.
 */

import {
  channelAt,
  indexAtDistance,
  type LapTelemetry,
} from "../channels";
import type { TrackSegment } from "../catalog/geometry";

export interface DeltaTrace {
  /** Cumulative time difference in ms at each grid index: positive = lap A is slower. */
  values: Float32Array;
  gridStepM: number;
  /** Final delta, i.e. lap time difference. */
  totalMs: number;
  /** Largest single loss and gain, with the distance at which they occur. */
  worstLossM: number;
  bestGainM: number;
}

function commonGrid(a: LapTelemetry, b: LapTelemetry): number {
  if (Math.abs(a.gridStepM - b.gridStepM) > 1e-6) {
    throw new Error("apexlab: laps are on different distance grids");
  }
  return Math.min(a.sampleCount, b.sampleCount);
}

export function deltaTrace(a: LapTelemetry, b: LapTelemetry): DeltaTrace {
  const n = commonGrid(a, b);
  const ta = a.channels.t;
  const tb = b.channels.t;
  if (!ta || !tb) throw new Error("apexlab: laps must carry a time channel");

  const values = new Float32Array(n);
  let worstLossM = 0;
  let bestGainM = 0;
  let worst = -Infinity;
  let best = Infinity;

  for (let i = 0; i < n; i++) {
    const d = ta[i]! - tb[i]!;
    values[i] = d;
    if (d > worst) {
      worst = d;
      worstLossM = i * a.gridStepM;
    }
    if (d < best) {
      best = d;
      bestGainM = i * a.gridStepM;
    }
  }
  return {
    values,
    gridStepM: a.gridStepM,
    totalMs: values[n - 1] ?? 0,
    worstLossM,
    bestGainM,
  };
}

export interface SegmentMetrics {
  segmentOrdinal: number;
  label: string;
  kind: TrackSegment["kind"];
  sector: 1 | 2 | 3;
  startM: number;
  endM: number;
  timeMs: number;
  entrySpeedKph: number | null;
  minSpeedKph: number | null;
  exitSpeedKph: number | null;
  /** Distance at which brake first exceeded 5% within (or just before) the segment. */
  brakePointM: number | null;
  peakBrake: number | null;
  /** Distance at which throttle first reached ≥99% after the apex. */
  fullThrottleM: number | null;
  /** ms from apex to full throttle. */
  timeToFullThrottleMs: number | null;
  peakSteer: number | null;
  gearAtApex: number | null;
}

const BRAKE_ON = 0.05;
const THROTTLE_FULL = 0.99;
/** How far before a corner we look for the braking point. */
const BRAKE_LOOKBACK_M = 220;

export function segmentMetrics(
  lap: LapTelemetry,
  segments: readonly TrackSegment[],
): SegmentMetrics[] {
  const out: SegmentMetrics[] = [];
  const t = lap.channels.t;

  for (const seg of segments) {
    const i0 = indexAtDistance(lap, seg.startM);
    const i1 = indexAtDistance(lap, seg.endM);
    if (i1 <= i0) continue;

    let minSpeed = Infinity;
    let peakBrake = 0;
    let peakSteer = 0;
    for (let i = i0; i <= i1; i++) {
      const s = channelAt(lap, "speed", i);
      if (s !== null && s < minSpeed) minSpeed = s;
      const br = channelAt(lap, "brake", i);
      if (br !== null && br > peakBrake) peakBrake = br;
      const st = channelAt(lap, "steer", i);
      if (st !== null && Math.abs(st) > Math.abs(peakSteer)) peakSteer = st;
    }

    // Braking point: first sample in the approach where brake crosses the threshold.
    let brakePointM: number | null = null;
    const lookback = indexAtDistance(lap, Math.max(0, seg.startM - BRAKE_LOOKBACK_M));
    for (let i = lookback; i <= i1; i++) {
      const br = channelAt(lap, "brake", i);
      if (br !== null && br > BRAKE_ON) {
        brakePointM = i * lap.gridStepM;
        break;
      }
    }

    // Throttle reapplication: first ≥99% after the apex (or after the slowest point).
    const apexIdx =
      seg.apexM !== null ? indexAtDistance(lap, seg.apexM) : Math.floor((i0 + i1) / 2);
    let fullThrottleM: number | null = null;
    const searchEnd = Math.min(lap.sampleCount - 1, i1 + indexAtDistance(lap, 250));
    for (let i = apexIdx; i <= searchEnd; i++) {
      const th = channelAt(lap, "throttle", i);
      if (th !== null && th >= THROTTLE_FULL) {
        fullThrottleM = i * lap.gridStepM;
        break;
      }
    }
    const timeToFullThrottleMs =
      fullThrottleM !== null && t
        ? (t[indexAtDistance(lap, fullThrottleM)] ?? NaN) - (t[apexIdx] ?? NaN)
        : null;

    out.push({
      segmentOrdinal: seg.ordinal,
      label: seg.label,
      kind: seg.kind,
      sector: seg.sector,
      startM: seg.startM,
      endM: seg.endM,
      timeMs: t ? (t[i1] ?? 0) - (t[i0] ?? 0) : 0,
      entrySpeedKph: channelAt(lap, "speed", i0),
      minSpeedKph: Number.isFinite(minSpeed) ? minSpeed : null,
      exitSpeedKph: channelAt(lap, "speed", i1),
      brakePointM,
      peakBrake: peakBrake > 0 ? peakBrake : null,
      fullThrottleM,
      timeToFullThrottleMs:
        timeToFullThrottleMs !== null && Number.isFinite(timeToFullThrottleMs)
          ? timeToFullThrottleMs
          : null,
      peakSteer: peakSteer !== 0 ? peakSteer : null,
      gearAtApex: channelAt(lap, "gear", apexIdx),
    });
  }
  return out;
}

export interface SegmentDelta {
  segmentOrdinal: number;
  label: string;
  kind: TrackSegment["kind"];
  sector: 1 | 2 | 3;
  startM: number;
  endM: number;
  /** Positive = lap A lost time here. */
  deltaMs: number;
  a: SegmentMetrics;
  b: SegmentMetrics;
  brakePointDeltaM: number | null;
  minSpeedDeltaKph: number | null;
  throttleDelayMs: number | null;
}

/** Time lost or gained inside each segment, plus the driving-input differences. */
export function segmentDeltas(
  a: LapTelemetry,
  b: LapTelemetry,
  segments: readonly TrackSegment[],
): SegmentDelta[] {
  const ma = segmentMetrics(a, segments);
  const mb = segmentMetrics(b, segments);
  const byOrdinal = new Map(mb.map((m) => [m.segmentOrdinal, m]));

  const out: SegmentDelta[] = [];
  for (const sa of ma) {
    const sb = byOrdinal.get(sa.segmentOrdinal);
    if (!sb) continue;
    out.push({
      segmentOrdinal: sa.segmentOrdinal,
      label: sa.label,
      kind: sa.kind,
      sector: sa.sector,
      startM: sa.startM,
      endM: sa.endM,
      deltaMs: sa.timeMs - sb.timeMs,
      a: sa,
      b: sb,
      brakePointDeltaM:
        sa.brakePointM !== null && sb.brakePointM !== null
          ? sa.brakePointM - sb.brakePointM
          : null,
      minSpeedDeltaKph:
        sa.minSpeedKph !== null && sb.minSpeedKph !== null
          ? sa.minSpeedKph - sb.minSpeedKph
          : null,
      throttleDelayMs:
        sa.timeToFullThrottleMs !== null && sb.timeToFullThrottleMs !== null
          ? sa.timeToFullThrottleMs - sb.timeToFullThrottleMs
          : null,
    });
  }
  return out;
}

export interface LapSummary {
  lapTimeMs: number | null;
  topSpeedKph: number | null;
  avgSpeedKph: number | null;
  fullThrottlePct: number | null;
  brakingPct: number | null;
  coastingPct: number | null;
  gearChanges: number;
  drsDistanceM: number;
  sampleCount: number;
}

/** Aggregate stats stored on the `laps` row at close time. */
export function summariseLap(lap: LapTelemetry): LapSummary {
  const n = lap.sampleCount;
  const t = lap.channels.t;
  let top = 0;
  let speedSum = 0;
  let speedN = 0;
  let full = 0;
  let braking = 0;
  let coasting = 0;
  let inputN = 0;
  let gearChanges = 0;
  let lastGear: number | null = null;
  let drsM = 0;

  for (let i = 0; i < n; i++) {
    const s = channelAt(lap, "speed", i);
    if (s !== null) {
      if (s > top) top = s;
      speedSum += s;
      speedN++;
    }
    const th = channelAt(lap, "throttle", i);
    const br = channelAt(lap, "brake", i);
    if (th !== null || br !== null) {
      inputN++;
      if ((th ?? 0) >= THROTTLE_FULL) full++;
      else if ((br ?? 0) > BRAKE_ON) braking++;
      else if ((th ?? 0) < 0.05) coasting++;
    }
    const g = channelAt(lap, "gear", i);
    if (g !== null) {
      if (lastGear !== null && g !== lastGear) gearChanges++;
      lastGear = g;
    }
    if (channelAt(lap, "drs", i) === 1) drsM += lap.gridStepM;
  }

  return {
    lapTimeMs: t ? (t[n - 1] ?? null) : null,
    topSpeedKph: top || null,
    avgSpeedKph: speedN ? speedSum / speedN : null,
    fullThrottlePct: inputN ? full / inputN : null,
    brakingPct: inputN ? braking / inputN : null,
    coastingPct: inputN ? coasting / inputN : null,
    gearChanges,
    drsDistanceM: drsM,
    sampleCount: n,
  };
}
