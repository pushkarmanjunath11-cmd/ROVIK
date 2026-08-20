/**
 * The APEXLAB Race Engineer — deterministic core.
 *
 * This module produces every coaching statement the product makes. It is *not* a
 * language model. Each rule measures a specific quantity, compares it against the
 * driver's own reference lap (or a physical bound), and emits an `Insight` that carries
 * the numbers it used. Downstream, an LLM may rephrase an insight for tone, but it is
 * handed the measurements and is never asked to derive them — so the product cannot
 * invent telemetry. See ARCHITECTURE §3.5.
 *
 * When the data cannot support a rule, the rule stays silent and the reason is recorded.
 * If nothing survives, the caller renders "Not enough telemetry data to make a reliable
 * recommendation." rather than padding with generic advice.
 */

import { channelAt, indexAtDistance, type LapTelemetry } from "../channels";
import type { TrackSegment } from "../catalog/geometry";
import { segmentDeltas, type SegmentDelta } from "./delta";

export const ENGINE_VERSION = "race-engineer/1.0.0";

export type InsightSeverity = "info" | "opportunity" | "warning";
export type InsightCategory =
  | "braking"
  | "cornering"
  | "throttle"
  | "line"
  | "consistency"
  | "energy"
  | "tyres";

export interface Evidence {
  metric: string;
  you: number;
  reference: number | null;
  unit: string;
  /** Distance window on the lap the measurement came from. */
  atM?: readonly [number, number];
}

export interface Insight {
  id: string;
  severity: InsightSeverity;
  category: InsightCategory;
  headline: string;
  detail: string;
  segmentLabel: string | null;
  windowM: readonly [number, number] | null;
  /** Time this insight, if acted on, is measured to be worth. */
  potentialGainMs: number | null;
  confidence: number;
  evidence: Evidence[];
}

export interface InsightResult {
  insights: Insight[];
  insufficientData: boolean;
  reasons: string[];
  engineVersion: string;
  /** Total measured loss against the reference, ms. */
  totalLossMs: number | null;
}

const MS = (ms: number) => `${(ms / 1000).toFixed(2)}s`;

/** Thresholds are deliberately conservative: a quiet engineer is a trusted engineer. */
const T = {
  segmentLossMs: 30, // ignore corners closer than this
  brakePointM: 6, // metres of braking-point difference worth mentioning
  minSpeedKph: 2.5,
  throttleDelayMs: 80,
  coastingPct: 0.12,
  wheelspinSteer: 0.25,
  lapTimeSpreadPct: 0.012,
};

export interface LapInsightInput {
  lap: LapTelemetry;
  reference: LapTelemetry | null;
  segments: readonly TrackSegment[];
  referenceLabel?: string;
  /** Other valid laps in the session, for consistency observations. */
  sessionLapTimesMs?: readonly number[];
}

export function analyseLap(input: LapInsightInput): InsightResult {
  const reasons: string[] = [];
  const insights: Insight[] = [];
  const { lap, reference, segments } = input;
  const refLabel = input.referenceLabel ?? "your reference lap";

  if (!lap.channels.t) {
    return fail(["The lap has no time channel, so no comparison is possible."]);
  }
  if (segments.length === 0) {
    reasons.push("No corner map exists for this circuit yet, so corner-level analysis is unavailable.");
  }

  // ------------------------------------------------ single-lap observations --
  const coasting = coastingFraction(lap);
  if (coasting !== null && coasting > T.coastingPct) {
    insights.push({
      id: "coasting",
      severity: "opportunity",
      category: "throttle",
      headline: `You are coasting for ${(coasting * 100).toFixed(0)}% of the lap`,
      detail:
        "Neither throttle nor brake is applied for a meaningful share of the lap. Coasting is almost always time on the table — either brake later and harder, or get back to power sooner.",
      segmentLabel: null,
      windowM: null,
      potentialGainMs: null,
      confidence: 0.8,
      evidence: [
        { metric: "Coasting share of lap", you: coasting, reference: T.coastingPct, unit: "fraction" },
      ],
    });
  }

  const spin = wheelspinCandidates(lap, segments);
  for (const s of spin) {
    insights.push(s);
  }

  // -------------------------------------------------- reference comparison ---
  let totalLossMs: number | null = null;
  if (!reference) {
    reasons.push(
      "No reference lap was available to compare against. Set a valid lap on this circuit and the corner-by-corner breakdown unlocks.",
    );
  } else if (Math.abs(reference.gridStepM - lap.gridStepM) > 1e-6) {
    reasons.push("The reference lap is stored on a different distance grid and cannot be compared.");
  } else if (segments.length > 0) {
    const deltas = segmentDeltas(lap, reference, segments);
    totalLossMs = deltas.reduce((a, d) => a + d.deltaMs, 0);

    const losses = deltas
      .filter((d) => d.deltaMs > T.segmentLossMs)
      .sort((a, b) => b.deltaMs - a.deltaMs);

    if (losses.length === 0) {
      insights.push({
        id: "matching-reference",
        severity: "info",
        category: "line",
        headline: `No corner on this lap costs more than ${T.segmentLossMs} ms against ${refLabel}`,
        detail:
          "Your loss is spread thinly rather than concentrated. At this point, consistency and tyre/energy management are worth more than chasing individual corners.",
        segmentLabel: null,
        windowM: null,
        potentialGainMs: null,
        confidence: 0.7,
        evidence: [{ metric: "Total delta", you: totalLossMs, reference: 0, unit: "ms" }],
      });
    }

    // Corners first: a straight that costs time is almost always a consequence of the
    // corner before it, so leading with straights would send the driver to the wrong place.
    const corners = losses.filter((d) => d.kind !== "straight");
    const straights = losses.filter((d) => d.kind === "straight");
    for (const d of corners.slice(0, 4)) insights.push(...explainSegment(d, refLabel));
    for (const d of straights.slice(0, 1)) insights.push(...explainSegment(d, refLabel));

    // Sector-level summary.
    const bySector = new Map<number, number>();
    for (const d of deltas) bySector.set(d.sector, (bySector.get(d.sector) ?? 0) + d.deltaMs);
    const worstSector = [...bySector.entries()].sort((a, b) => b[1] - a[1])[0];
    if (worstSector && worstSector[1] > T.segmentLossMs * 2) {
      const contributors = losses
        .filter((l) => l.sector === worstSector[0])
        .slice(0, 2)
        .map((l) => l.label);
      insights.unshift({
        id: `sector-${worstSector[0]}`,
        severity: "opportunity",
        category: "line",
        headline: `You are losing ${MS(worstSector[1])} in Sector ${worstSector[0]}`,
        detail: contributors.length
          ? `Most of the loss comes from ${contributors.join(" and ")}.`
          : "The loss is distributed across the sector rather than concentrated in one corner.",
        segmentLabel: null,
        windowM: null,
        potentialGainMs: worstSector[1],
        confidence: 0.85,
        evidence: [
          { metric: `Sector ${worstSector[0]} delta`, you: worstSector[1], reference: 0, unit: "ms" },
        ],
      });
    }
  }

  // ------------------------------------------------------------ consistency --
  const times = input.sessionLapTimesMs ?? [];
  if (times.length >= 4) {
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    const sd = Math.sqrt(times.reduce((a, b) => a + (b - mean) ** 2, 0) / (times.length - 1));
    const cv = sd / mean;
    if (cv > T.lapTimeSpreadPct) {
      insights.push({
        id: "consistency",
        severity: "opportunity",
        category: "consistency",
        headline: `Your lap times vary by ±${MS(sd)} across this session`,
        detail:
          "A spread this wide usually means braking points are moving rather than pace being absent. Your best lap already proves the pace exists — repeating it is the next gain.",
        segmentLabel: null,
        windowM: null,
        potentialGainMs: Math.round(mean - Math.min(...times)),
        confidence: 0.75,
        evidence: [
          { metric: "Lap time standard deviation", you: sd, reference: mean * T.lapTimeSpreadPct, unit: "ms" },
          { metric: "Valid laps analysed", you: times.length, reference: null, unit: "laps" },
        ],
      });
    }
  } else if (times.length > 0) {
    reasons.push("Fewer than four valid laps in this session, so consistency was not assessed.");
  }

  const insufficient = insights.length === 0;
  // A race engineer who says eight things is heard; one who says twenty is muted.
  const ranked = insights.sort(bySeverityThenGain).slice(0, 8);
  return {
    insights: ranked,
    insufficientData: insufficient,
    reasons,
    engineVersion: ENGINE_VERSION,
    totalLossMs,
  };

  function fail(rs: string[]): InsightResult {
    return {
      insights: [],
      insufficientData: true,
      reasons: rs,
      engineVersion: ENGINE_VERSION,
      totalLossMs: null,
    };
  }
}

function bySeverityThenGain(a: Insight, b: Insight): number {
  const rank = { warning: 0, opportunity: 1, info: 2 } as const;
  if (rank[a.severity] !== rank[b.severity]) return rank[a.severity] - rank[b.severity];
  return (b.potentialGainMs ?? 0) - (a.potentialGainMs ?? 0);
}

/** Turn one lost corner into the specific reason it was lost. */
function explainSegment(d: SegmentDelta, refLabel: string): Insight[] {
  const out: Insight[] = [];
  const window = [d.startM, d.endM] as const;

  // Braking points, apex speed and throttle reapplication are corner concepts. Applying
  // them to a straight produces advice like "brake earlier into the main straight", which
  // is both wrong and a fast way to lose a driver's trust.
  if (d.kind === "straight") {
    const speedDelta =
      d.a.exitSpeedKph !== null && d.b.exitSpeedKph !== null
        ? d.a.exitSpeedKph - d.b.exitSpeedKph
        : null;
    out.push({
      id: `straight-${d.segmentOrdinal}`,
      severity: "info",
      category: "line",
      headline: `${d.label} costs you ${MS(d.deltaMs)}`,
      detail:
        speedDelta !== null && speedDelta < -2
          ? `You arrive at the end of it ${Math.abs(speedDelta).toFixed(1)} km/h slower. Straight-line deficit almost always originates at the corner before it — fix the exit and this disappears with it.`
          : "Your terminal speed matches, so this is carried in from the preceding corner rather than lost on the straight itself.",
      segmentLabel: d.label,
      windowM: window,
      potentialGainMs: Math.round(d.deltaMs),
      confidence: 0.7,
      evidence: [
        { metric: "Segment time", you: d.a.timeMs, reference: d.b.timeMs, unit: "ms", atM: window },
        ...(speedDelta !== null
          ? [{ metric: "Speed at exit", you: d.a.exitSpeedKph!, reference: d.b.exitSpeedKph!, unit: "km/h", atM: window }]
          : []),
      ],
    });
    return out;
  }

  if (d.brakePointDeltaM !== null && Math.abs(d.brakePointDeltaM) > T.brakePointM) {
    const early = d.brakePointDeltaM < 0;
    out.push({
      id: `brake-point-${d.segmentOrdinal}`,
      severity: "opportunity",
      category: "braking",
      headline: `You brake ${Math.abs(d.brakePointDeltaM).toFixed(0)} m ${early ? "earlier" : "later"} than ${refLabel} into ${d.label}`,
      detail: early
        ? `Braking ${Math.abs(d.brakePointDeltaM).toFixed(0)} m early costs you the whole difference on entry. Move your marker progressively — 5 m at a time — and watch that the minimum speed does not fall as a result.`
        : `You are carrying the braking ${d.brakePointDeltaM.toFixed(0)} m deeper, which is gaining you entry time, but check the exit: this corner still costs ${MS(d.deltaMs)} overall.`,
      segmentLabel: d.label,
      windowM: window,
      potentialGainMs: Math.round(d.deltaMs),
      confidence: 0.85,
      evidence: [
        { metric: "Braking point", you: d.a.brakePointM!, reference: d.b.brakePointM!, unit: "m", atM: window },
        { metric: "Segment time", you: d.a.timeMs, reference: d.b.timeMs, unit: "ms", atM: window },
      ],
    });
  }

  if (d.minSpeedDeltaKph !== null && d.minSpeedDeltaKph < -T.minSpeedKph) {
    out.push({
      id: `apex-speed-${d.segmentOrdinal}`,
      severity: "opportunity",
      category: "cornering",
      headline: `Your minimum speed is ${Math.abs(d.minSpeedDeltaKph).toFixed(1)} km/h lower through ${d.label}`,
      detail:
        "Losing minimum speed compounds down the following straight, so this corner is usually worth more than the delta inside it suggests. Try releasing the brake earlier and carrying the speed in on a wider entry.",
      segmentLabel: d.label,
      windowM: window,
      potentialGainMs: Math.round(d.deltaMs),
      confidence: 0.9,
      evidence: [
        { metric: "Minimum speed", you: d.a.minSpeedKph!, reference: d.b.minSpeedKph!, unit: "km/h", atM: window },
      ],
    });
  }

  if (d.throttleDelayMs !== null && d.throttleDelayMs > T.throttleDelayMs) {
    out.push({
      id: `throttle-${d.segmentOrdinal}`,
      severity: "opportunity",
      category: "throttle",
      headline: `You reach 100% throttle ${MS(d.throttleDelayMs)} later out of ${d.label}`,
      detail:
        "Late full throttle on exit is the most expensive mistake available, because the deficit multiplies for the length of the following straight. Work on getting the car rotated earlier so you can commit sooner.",
      segmentLabel: d.label,
      windowM: window,
      potentialGainMs: Math.round(d.deltaMs),
      confidence: 0.88,
      evidence: [
        {
          metric: "Apex to full throttle",
          you: d.a.timeToFullThrottleMs!,
          reference: d.b.timeToFullThrottleMs!,
          unit: "ms",
          atM: window,
        },
      ],
    });
  }

  if (out.length === 0) {
    out.push({
      id: `segment-${d.segmentOrdinal}`,
      severity: "info",
      category: "line",
      headline: `${d.label} costs you ${MS(d.deltaMs)}`,
      detail:
        "No single input difference explains this one — braking point, apex speed and throttle timing all match your reference. That usually means a different line through the corner.",
      segmentLabel: d.label,
      windowM: window,
      potentialGainMs: Math.round(d.deltaMs),
      confidence: 0.55,
      evidence: [
        { metric: "Segment time", you: d.a.timeMs, reference: d.b.timeMs, unit: "ms", atM: window },
      ],
    });
  }
  return out;
}

function coastingFraction(lap: LapTelemetry): number | null {
  const th = lap.channels.throttle;
  const br = lap.channels.brake;
  if (!th || !br) return null;
  let coast = 0;
  let n = 0;
  for (let i = 0; i < lap.sampleCount; i++) {
    const t = th[i]!;
    const b = br[i]!;
    if (Number.isNaN(t) || Number.isNaN(b)) continue;
    n++;
    if (t < 0.05 && b < 0.05) coast++;
  }
  return n > 100 ? coast / n : null;
}

/**
 * Traction-limited throttle application: full throttle while still carrying significant
 * steering lock at low speed. This is inference from inputs, not a slip measurement, so
 * it is reported as a warning with explicit reasoning and modest confidence.
 */
function wheelspinCandidates(
  lap: LapTelemetry,
  segments: readonly TrackSegment[],
): Insight[] {
  const out: Insight[] = [];
  if (!lap.channels.throttle || !lap.channels.steer || !lap.channels.speed) return out;

  for (const seg of segments) {
    if (seg.kind === "straight") continue;
    const i0 = seg.apexM !== null ? indexAtDistance(lap, seg.apexM) : indexAtDistance(lap, seg.startM);
    const i1 = indexAtDistance(lap, seg.endM);
    let bad = 0;
    let total = 0;
    let worstThrottle = 0;
    let worstSteer = 0;
    for (let i = i0; i <= i1; i++) {
      const th = channelAt(lap, "throttle", i);
      const st = channelAt(lap, "steer", i);
      const sp = channelAt(lap, "speed", i);
      if (th === null || st === null || sp === null) continue;
      total++;
      if (th > 0.9 && Math.abs(st) > T.wheelspinSteer && sp < 140) {
        bad++;
        if (th > worstThrottle) {
          worstThrottle = th;
          worstSteer = Math.abs(st);
        }
      }
    }
    if (total > 20 && bad / total > 0.25) {
      out.push({
        id: `traction-${seg.ordinal}`,
        severity: "warning",
        category: "tyres",
        headline: `Excessive throttle while still turning at ${seg.label}`,
        detail: `For ${((bad / total) * 100).toFixed(0)}% of the exit you are above 90% throttle with more than ${(T.wheelspinSteer * 100).toFixed(0)}% steering lock below 140 km/h. That loads the rear tyres and, over a stint, costs more in degradation than the exit gains.`,
        segmentLabel: seg.label,
        windowM: [seg.apexM ?? seg.startM, seg.endM],
        potentialGainMs: null,
        confidence: 0.6,
        evidence: [
          { metric: "Peak throttle under lock", you: worstThrottle, reference: 0.9, unit: "fraction" },
          { metric: "Steering at that point", you: worstSteer, reference: T.wheelspinSteer, unit: "fraction" },
          { metric: "Share of exit affected", you: bad / total, reference: 0.25, unit: "fraction" },
        ],
      });
    }
  }
  return out;
}
