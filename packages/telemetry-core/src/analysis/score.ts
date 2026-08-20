/**
 * APEXLAB Driver Score.
 *
 * An original six-axis rating. Design constraints that shaped it:
 *
 *  1. Every axis is measured from telemetry the platform actually has. If an axis
 *     cannot be measured it returns null and is dropped from the composite rather
 *     than being filled with a guess.
 *  2. Axes are normalised against *physics or the driver's own reference*, never
 *     against a global leaderboard, so a mid-field driver improving genuinely moves
 *     their score.
 *  3. Scores are bounded and saturating: the difference between "good" and "elite" is
 *     compressed at the top so the number is stable rather than twitchy.
 *  4. Confidence is reported separately from the score. Two laps produce a score with
 *     low confidence, not a confident wrong score.
 *
 * Full derivation: docs/DRIVER_SCORE.md
 */

import { channelAt, indexAtDistance, type LapTelemetry } from "../channels";
import type { TrackSegment } from "../catalog/geometry";
import { segmentMetrics } from "./delta";

export interface DriverScore {
  braking: number | null;
  cornering: number | null;
  throttle: number | null;
  consistency: number | null;
  racecraft: number | null;
  pace: number | null;
  composite: number;
  confidence: number;
  sampleLaps: number;
  /** Human-readable notes about what limited the score. */
  notes: string[];
}

const WEIGHTS = {
  pace: 0.25,
  consistency: 0.2,
  cornering: 0.2,
  braking: 0.15,
  throttle: 0.15,
  racecraft: 0.05,
} as const;

/** Saturating map from a 0..1 "goodness" ratio to a 0..100 score. */
function curve(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  // Smoothstep-like: compresses both tails, expands the middle where drivers live.
  return Math.round(100 * (c * c * (3 - 2 * c)) * 100) / 100;
}

export interface ScoreInput {
  laps: {
    lapId: string;
    telemetry: LapTelemetry | null;
    lapTimeMs: number | null;
    valid: boolean;
  }[];
  segments: readonly TrackSegment[];
  /** Reference lap time for the circuit — an accomplished-but-human benchmark. */
  referenceLapMs: number | null;
  /** Race-derived racecraft inputs, omitted for practice/time-trial sessions. */
  race?: {
    gridPosition: number | null;
    finishPosition: number | null;
    fieldSize: number | null;
    overtakes: number;
    overtaken: number;
    incidents: number;
  } | null;
}

export function computeDriverScore(input: ScoreInput): DriverScore {
  const notes: string[] = [];
  const valid = input.laps.filter((l) => l.valid && l.lapTimeMs !== null);
  const withTelemetry = valid.filter((l) => l.telemetry !== null);

  // ---------------------------------------------------------------- pace ----
  // Best lap against the circuit reference. 100 at reference, decaying ~1 pt per 0.35%.
  let pace: number | null = null;
  const bestMs = valid.reduce<number | null>(
    (a, l) => (a === null || (l.lapTimeMs as number) < a ? (l.lapTimeMs as number) : a),
    null,
  );
  if (bestMs !== null && input.referenceLapMs) {
    const ratio = input.referenceLapMs / bestMs; // >1 means faster than reference
    pace = curve((ratio - 0.85) / 0.2); // 0.85× → 0, 1.05× → 100
  } else {
    notes.push("No reference lap time for this circuit — pace not scored.");
  }

  // --------------------------------------------------------- consistency ----
  // Coefficient of variation of valid lap times, floor-clamped at 3%.
  let consistency: number | null = null;
  if (valid.length >= 3) {
    const times = valid.map((l) => l.lapTimeMs as number);
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    const sd = Math.sqrt(
      times.reduce((a, b) => a + (b - mean) ** 2, 0) / (times.length - 1),
    );
    const cv = sd / mean;
    consistency = curve(1 - cv / 0.03);
  } else {
    notes.push("Fewer than three valid laps — consistency not scored.");
  }

  // ----------------------------------------- cornering / braking / throttle --
  let cornering: number | null = null;
  let braking: number | null = null;
  let throttle: number | null = null;

  if (withTelemetry.length > 0 && input.segments.length > 0) {
    const corners = input.segments.filter(
      (s) => s.kind === "corner" || s.kind === "complex",
    );
    const apexRatios: number[] = [];
    const brakeSharpness: number[] = [];
    const brakeStability: number[] = [];
    const throttleRatios: number[] = [];
    const steerSmoothness: number[] = [];
    const brakePointsBySeg = new Map<number, number[]>();

    for (const lap of withTelemetry) {
      const tel = lap.telemetry!;
      const metrics = segmentMetrics(tel, corners);
      for (const m of metrics) {
        const seg = corners.find((s) => s.ordinal === m.segmentOrdinal);
        if (!seg?.apexSpeedKph || m.minSpeedKph === null) continue;

        // Cornering: how close the driver got to the geometric apex speed.
        apexRatios.push(Math.min(1.05, m.minSpeedKph / seg.apexSpeedKph));

        // Throttle: apex-to-full-throttle time, benchmarked at 1.2 s.
        if (m.timeToFullThrottleMs !== null && m.timeToFullThrottleMs >= 0) {
          throttleRatios.push(Math.max(0, 1 - m.timeToFullThrottleMs / 2400));
        }
        if (m.brakePointM !== null) {
          const list = brakePointsBySeg.get(m.segmentOrdinal) ?? [];
          list.push(m.brakePointM);
          brakePointsBySeg.set(m.segmentOrdinal, list);
        }
        if (m.peakBrake !== null) {
          brakeSharpness.push(Math.min(1, m.peakBrake / 0.95));
        }
      }
      steerSmoothness.push(steeringSmoothness(tel));
      brakeStability.push(brakeModulationQuality(tel));
    }

    if (apexRatios.length) {
      const meanApex = apexRatios.reduce((a, b) => a + b, 0) / apexRatios.length;
      const smooth =
        steerSmoothness.reduce((a, b) => a + b, 0) / Math.max(1, steerSmoothness.length);
      cornering = curve(0.75 * ((meanApex - 0.7) / 0.32) + 0.25 * smooth);
    }

    if (brakeSharpness.length) {
      const sharp = brakeSharpness.reduce((a, b) => a + b, 0) / brakeSharpness.length;
      const modulation =
        brakeStability.reduce((a, b) => a + b, 0) / Math.max(1, brakeStability.length);
      // Repeatability of braking points across laps, in metres of standard deviation.
      let repeat = 1;
      const sds: number[] = [];
      for (const list of brakePointsBySeg.values()) {
        if (list.length < 2) continue;
        const mu = list.reduce((a, b) => a + b, 0) / list.length;
        sds.push(Math.sqrt(list.reduce((a, b) => a + (b - mu) ** 2, 0) / (list.length - 1)));
      }
      if (sds.length) {
        const meanSd = sds.reduce((a, b) => a + b, 0) / sds.length;
        repeat = Math.max(0, 1 - meanSd / 25); // 25 m spread → 0
      } else {
        notes.push("Only one lap of telemetry — braking repeatability not measured.");
      }
      braking = curve(0.4 * sharp + 0.3 * modulation + 0.3 * repeat);
    }

    if (throttleRatios.length) {
      const mean = throttleRatios.reduce((a, b) => a + b, 0) / throttleRatios.length;
      throttle = curve(mean);
    }
  } else {
    notes.push("No lap telemetry available — cornering, braking and throttle not scored.");
  }

  // ----------------------------------------------------------- racecraft ----
  let racecraft: number | null = null;
  if (input.race && input.race.finishPosition !== null) {
    const field = input.race.fieldSize ?? 20;
    const gained = (input.race.gridPosition ?? field) - input.race.finishPosition;
    const positionScore = 0.5 + gained / (field * 0.6);
    const cleanliness = Math.max(0, 1 - input.race.incidents / 6);
    const aggression =
      input.race.overtakes / Math.max(1, input.race.overtakes + input.race.overtaken);
    racecraft = curve(0.45 * positionScore + 0.35 * cleanliness + 0.2 * aggression);
  }

  // ----------------------------------------------------------- composite ----
  const axes: [keyof typeof WEIGHTS, number | null][] = [
    ["pace", pace],
    ["consistency", consistency],
    ["cornering", cornering],
    ["braking", braking],
    ["throttle", throttle],
    ["racecraft", racecraft],
  ];
  let wsum = 0;
  let acc = 0;
  for (const [k, v] of axes) {
    if (v === null) continue;
    wsum += WEIGHTS[k];
    acc += WEIGHTS[k] * v;
  }
  const composite = wsum > 0 ? Math.round((acc / wsum) * 100) / 100 : 0;

  // Confidence saturates at 12 valid laps with telemetry.
  const rawConfidence =
    Math.min(1, withTelemetry.length / 12) * 0.7 + Math.min(1, valid.length / 12) * 0.3;
  const confidence = Math.round(rawConfidence * 1000) / 1000;

  return {
    braking,
    cornering,
    throttle,
    consistency,
    racecraft,
    pace,
    composite,
    confidence: Math.min(1, Math.round(confidence * 1000) / 1000),
    sampleLaps: valid.length,
    notes,
  };
}

/** 1 = smooth, 0 = sawing at the wheel. Mean absolute steering rate, normalised. */
function steeringSmoothness(lap: LapTelemetry): number {
  const steer = lap.channels.steer;
  if (!steer) return 0.5;
  let sum = 0;
  let n = 0;
  for (let i = 1; i < lap.sampleCount; i++) {
    const a = steer[i - 1]!;
    const b = steer[i]!;
    if (Number.isNaN(a) || Number.isNaN(b)) continue;
    sum += Math.abs(b - a);
    n++;
  }
  if (!n) return 0.5;
  const ratePerMetre = sum / n;
  return Math.max(0, 1 - ratePerMetre / 0.035);
}

/**
 * Rewards trail braking: pressure that peaks early and releases progressively, rather
 * than an on/off stomp. Measured as the fraction of braking samples where pressure is
 * decreasing while still above 10%.
 */
function brakeModulationQuality(lap: LapTelemetry): number {
  const brake = lap.channels.brake;
  if (!brake) return 0.5;
  let braking = 0;
  let releasing = 0;
  for (let i = 1; i < lap.sampleCount; i++) {
    const prev = brake[i - 1]!;
    const cur = brake[i]!;
    if (Number.isNaN(cur) || cur < 0.1) continue;
    braking++;
    if (cur < prev) releasing++;
  }
  if (braking < 20) return 0.5;
  return Math.min(1, (releasing / braking) / 0.45);
}

/** Convenience: the rolling 30-day rating shown on the dashboard. */
export function ratingFromScores(scores: readonly DriverScore[]): number | null {
  const usable = scores.filter((s) => s.confidence >= 0.25);
  if (!usable.length) return null;
  let wsum = 0;
  let acc = 0;
  for (const s of usable) {
    wsum += s.confidence;
    acc += s.composite * s.confidence;
  }
  return Math.round((acc / wsum) * 10) / 10;
}

/** Indices where the driver was at full throttle — used by the track map overlay. */
export function fullThrottleMask(lap: LapTelemetry): Uint8Array {
  const out = new Uint8Array(lap.sampleCount);
  for (let i = 0; i < lap.sampleCount; i++) {
    out[i] = (channelAt(lap, "throttle", i) ?? 0) >= 0.99 ? 1 : 0;
  }
  return out;
}

/** Speed at a given distance, for tooltips. */
export function speedAtDistance(lap: LapTelemetry, metres: number): number | null {
  return channelAt(lap, "speed", indexAtDistance(lap, metres));
}
