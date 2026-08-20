/**
 * APEXLAB Race Engineer — session-level coaching.
 *
 * `insights.ts` answers "what went wrong on *this lap*". That is necessary but not
 * sufficient: a driver who is told fifteen different things across eight laps has been
 * given a list, not coaching. This module turns per-lap findings into a session brief that
 * answers the product's central question — *what should I do differently on my next lap?*
 *
 * The three judgements it makes, and why:
 *
 *   1. RECURRENCE OVER MAGNITUDE. A corner that costs 0.12 s on seven of eight laps is
 *      worth more attention than one that cost 0.4 s once. The first is a habit and is
 *      fixable; the second is probably a mistake the driver already knows about. Findings
 *      are therefore clustered by (segment, category) and scored on total recoverable time
 *      × how often they recur.
 *
 *   2. ONE FOCUS. The brief nominates exactly one thing for the next lap. Attention is the
 *      scarce resource in a car, not information.
 *
 *   3. STRENGTHS ARE REPORTED. Segments the driver takes at or better than their reference
 *      are named. Partly because it is true and useful, and partly because a coach that
 *      only ever lists faults stops being read.
 *
 * Like every other analysis path in APEXLAB, nothing here is generated: each item carries
 * the measurements it was derived from, and when the data cannot support a conclusion the
 * brief says so instead of producing filler.
 */

import type { LapTelemetry } from "../channels";
import type { TrackSegment } from "../catalog/geometry";
import { segmentDeltas, type SegmentDelta } from "./delta";
import {
  analyseLap,
  ENGINE_VERSION,
  type Evidence,
  type Insight,
  type InsightCategory,
} from "./insights";

export const COACH_VERSION = "race-engineer-coach/1.0.0";

/** Below this, a finding is noise rather than a habit. */
const MIN_OCCURRENCES = 2;
/** A cluster worth less than this over the whole session is not worth a driver's attention. */
const MIN_CLUSTER_MS = 60;
/** A segment must be driven at least this many times before recurrence means anything. */
const MIN_LAPS_FOR_RECURRENCE = 3;

export interface CoachLapInput {
  lapId: string;
  lapNumber: number;
  lapTimeMs: number | null;
  valid: boolean;
  telemetry: LapTelemetry | null;
}

export interface CoachInput {
  laps: readonly CoachLapInput[];
  segments: readonly TrackSegment[];
  /** The lap everything is measured against — normally the driver's best valid lap. */
  referenceLapId: string | null;
  trackName: string;
  /** Circuit benchmark, used only to describe where the driver stands. */
  referenceLapMs?: number | null;
}

export interface CoachFinding {
  id: string;
  segmentOrdinal: number;
  segmentLabel: string;
  category: InsightCategory;
  /** Number of laps this finding appeared on. */
  occurrences: number;
  lapsAnalysed: number;
  /** Mean time lost per occurrence, ms. */
  meanLossMs: number;
  /** Total time lost across the session, ms. */
  totalLossMs: number;
  /** Time available on a single lap if this is fixed — the mean, not the total. */
  recoverablePerLapMs: number;
  /** Ranking score: recoverable time weighted by how habitual the finding is. */
  priority: number;
  headline: string;
  instruction: string;
  windowM: readonly [number, number] | null;
  confidence: number;
  evidence: Evidence[];
  /** Laps this was measured on, so the UI can link to them. */
  lapIds: string[];
}

export interface CoachStrength {
  segmentOrdinal: number;
  segmentLabel: string;
  /** Mean time gained versus the reference lap, ms (positive = faster than reference). */
  meanGainMs: number;
  occurrences: number;
}

export type CoachTrend = "improving" | "flat" | "regressing" | "unknown";

export interface CoachingBrief {
  engineVersion: string;
  trackName: string;
  lapsAnalysed: number;
  validLaps: number;
  referenceLapId: string | null;
  referenceLapMs: number | null;
  /** Total measured time available across all findings, on a single lap. */
  totalRecoverableMs: number;
  /** The one thing to work on next. Null when nothing measurable stands out. */
  focus: CoachFinding | null;
  /** Everything else, ranked. Excludes the focus. */
  findings: CoachFinding[];
  strengths: CoachStrength[];
  trend: CoachTrend;
  trendDetail: string | null;
  /** Consistency of valid lap times, as a coefficient of variation. */
  lapTimeSpreadMs: number | null;
  headline: string;
  summary: string;
  insufficientData: boolean;
  reasons: string[];
}

/** Human phrasing for each category, used when a cluster is summarised. */
const CATEGORY_LABEL: Record<InsightCategory, string> = {
  braking: "braking",
  cornering: "mid-corner speed",
  throttle: "throttle application",
  line: "line",
  consistency: "consistency",
  energy: "energy deployment",
  tyres: "traction",
};

/**
 * Concrete instructions. Deliberately imperative and specific: "brake five metres later
 * each lap until the entry stops improving" is actionable in a car; "improve your braking"
 * is not.
 */
function instructionFor(category: InsightCategory, segment: string, evidence: Evidence[]): string {
  const find = (metric: string) => evidence.find((e) => e.metric === metric);
  switch (category) {
    case "braking": {
      const bp = find("Braking point");
      if (bp && bp.reference !== null) {
        const diff = bp.you - bp.reference;
        return diff < 0
          ? `Next lap, move your braking marker at ${segment} ${Math.min(10, Math.abs(diff)).toFixed(0)} m later — one marker at a time — and check the minimum speed does not drop as a result. If it does, you have gone past the limit and should give one back.`
          : `You are already braking deep into ${segment}. The loss is on the way out, so work on releasing the brake earlier and letting the car run wider rather than going deeper still.`;
      }
      return `Work on the braking phase at ${segment}: get the pressure on hard and early, then bleed it off progressively rather than releasing it all at once.`;
    }
    case "cornering": {
      const ms = find("Minimum speed");
      const gap = ms && ms.reference !== null ? Math.abs(ms.you - ms.reference) : null;
      return gap
        ? `Carry ${gap.toFixed(1)} km/h more through ${segment}. Release the brake a fraction earlier and take a wider entry so the car is not being asked to slow and turn at the same time.`
        : `Carry more minimum speed through ${segment} by releasing the brake earlier on entry.`;
    }
    case "throttle": {
      const t = find("Apex to full throttle");
      const gap = t && t.reference !== null ? (t.you - t.reference) / 1000 : null;
      return gap
        ? `Get to full throttle ${gap.toFixed(2)} s earlier out of ${segment}. That normally means rotating the car earlier — sacrifice a little entry speed to square the corner off and commit sooner.`
        : `Commit to the throttle earlier out of ${segment}; the deficit multiplies for the length of the straight that follows.`;
    }
    case "tyres":
      return `Feed the throttle in more progressively at ${segment}. You are asking the rear tyres for full power while the car is still turning, which costs you in the corner and again later in the stint.`;
    case "consistency":
      return `Pick one braking marker per corner and hit it every lap, even if it is a conservative one. Repeatability first, then move the marker.`;
    case "energy":
      return `Review where your energy is being deployed — it is going in somewhere it is not paying back.`;
    case "line":
    default:
      return `Your inputs at ${segment} match your reference but the time does not, which points at a different line. Try a wider entry and a later apex.`;
  }
}

export function buildCoachingBrief(input: CoachInput): CoachingBrief {
  const reasons: string[] = [];
  const validLaps = input.laps.filter((l) => l.valid && l.lapTimeMs !== null);
  const withTelemetry = validLaps.filter((l) => l.telemetry !== null);

  const reference =
    input.laps.find((l) => l.lapId === input.referenceLapId && l.telemetry) ??
    withTelemetry.reduce<CoachLapInput | null>(
      (best, l) =>
        best === null || (l.lapTimeMs as number) < (best.lapTimeMs as number) ? l : best,
      null,
    );

  const empty = (why: string[]): CoachingBrief => ({
    engineVersion: COACH_VERSION,
    trackName: input.trackName,
    lapsAnalysed: 0,
    validLaps: validLaps.length,
    referenceLapId: reference?.lapId ?? null,
    referenceLapMs: reference?.lapTimeMs ?? null,
    totalRecoverableMs: 0,
    focus: null,
    findings: [],
    strengths: [],
    trend: "unknown",
    trendDetail: null,
    lapTimeSpreadMs: null,
    headline: "Not enough telemetry data to make a reliable recommendation.",
    summary:
      "APEXLAB will not guess. Once there is enough data to measure a difference, the brief appears here with the numbers behind it.",
    insufficientData: true,
    reasons: why,
  });

  if (input.segments.length === 0) {
    reasons.push(
      "There is no corner map for this circuit yet, so time loss cannot be attributed to specific corners.",
    );
    return empty(reasons);
  }
  if (!reference?.telemetry) {
    reasons.push(
      "No valid lap with telemetry is available to use as a reference. Set one clean lap and the brief unlocks.",
    );
    return empty(reasons);
  }
  const comparable = withTelemetry.filter((l) => l.lapId !== reference.lapId);
  if (comparable.length === 0) {
    reasons.push(
      "Only one lap with telemetry was found. Corner-by-corner coaching needs at least two laps to compare.",
    );
    return empty(reasons);
  }

  /* ---------------------------------------------------- per-lap analysis -- */

  interface Occurrence {
    lapId: string;
    insight: Insight;
    delta: SegmentDelta | undefined;
  }
  const occurrences: Occurrence[] = [];
  const gains = new Map<number, { total: number; count: number; label: string }>();

  for (const lap of comparable) {
    const deltas = segmentDeltas(lap.telemetry!, reference.telemetry!, input.segments);
    const byOrdinal = new Map(deltas.map((d) => [d.segmentOrdinal, d]));

    const result = analyseLap({
      lap: lap.telemetry!,
      reference: reference.telemetry!,
      segments: input.segments,
      referenceLabel: "your reference lap",
    });

    for (const insight of result.insights) {
      const ordinal = ordinalFromInsightId(insight.id);
      if (ordinal === null) continue;
      occurrences.push({ lapId: lap.lapId, insight, delta: byOrdinal.get(ordinal) });
    }

    // A segment the driver takes faster than the reference lap is a strength, and only
    // counts when it is meaningfully faster rather than noise.
    for (const d of deltas) {
      if (d.deltaMs >= -25) continue;
      const g = gains.get(d.segmentOrdinal) ?? { total: 0, count: 0, label: d.label };
      g.total += -d.deltaMs;
      g.count += 1;
      gains.set(d.segmentOrdinal, g);
    }
  }

  /* ------------------------------------------------------- cluster them -- */

  const clusters = new Map<string, Occurrence[]>();
  for (const o of occurrences) {
    const ordinal = ordinalFromInsightId(o.insight.id);
    const key = `${o.insight.category}:${ordinal}`;
    const list = clusters.get(key) ?? [];
    list.push(o);
    clusters.set(key, list);
  }

  const lapsAnalysed = comparable.length;
  const findings: CoachFinding[] = [];

  for (const [key, list] of clusters) {
    const first = list[0]!;
    const ordinal = ordinalFromInsightId(first.insight.id) ?? -1;
    const losses = list.map((o) => Math.max(0, o.delta?.deltaMs ?? o.insight.potentialGainMs ?? 0));
    const totalLossMs = losses.reduce((a, b) => a + b, 0);
    const meanLossMs = totalLossMs / list.length;
    if (totalLossMs < MIN_CLUSTER_MS) continue;

    // Recurrence weight: a finding present on most laps is a habit; one that appears once
    // in a long session is discounted rather than dropped.
    const rate = list.length / lapsAnalysed;
    const habitual = lapsAnalysed >= MIN_LAPS_FOR_RECURRENCE && list.length >= MIN_OCCURRENCES;
    const priority = meanLossMs * (0.35 + 0.65 * rate) * (habitual ? 1.25 : 0.8);

    const segmentLabel = first.insight.segmentLabel ?? `Segment ${ordinal}`;
    findings.push({
      id: key,
      segmentOrdinal: ordinal,
      segmentLabel,
      category: first.insight.category,
      occurrences: list.length,
      lapsAnalysed,
      meanLossMs,
      totalLossMs,
      recoverablePerLapMs: meanLossMs,
      priority,
      headline: habitual
        ? `${segmentLabel}: ${CATEGORY_LABEL[first.insight.category]} costs you ${fmt(meanLossMs)} on ${list.length} of ${lapsAnalysed} laps`
        : `${segmentLabel}: ${CATEGORY_LABEL[first.insight.category]} cost you ${fmt(meanLossMs)}`,
      instruction: instructionFor(first.insight.category, segmentLabel, first.insight.evidence),
      windowM: first.insight.windowM,
      // Confidence rises with recurrence: the same measurement seen repeatedly is a
      // stronger claim than the same measurement seen once.
      confidence: Math.min(
        0.97,
        first.insight.confidence * (0.7 + 0.3 * Math.min(1, list.length / 4)),
      ),
      evidence: first.insight.evidence,
      lapIds: list.map((o) => o.lapId),
    });
  }

  findings.sort((a, b) => b.priority - a.priority);

  const strengths: CoachStrength[] = [...gains.entries()]
    .filter(([, g]) => g.count >= Math.max(2, Math.ceil(lapsAnalysed * 0.5)))
    .map(([ordinal, g]) => ({
      segmentOrdinal: ordinal,
      segmentLabel: g.label,
      meanGainMs: g.total / g.count,
      occurrences: g.count,
    }))
    .sort((a, b) => b.meanGainMs - a.meanGainMs)
    .slice(0, 3);

  /* -------------------------------------------------------------- trend -- */

  const times = validLaps
    .slice()
    .sort((a, b) => a.lapNumber - b.lapNumber)
    .map((l) => l.lapTimeMs as number);

  let trend: CoachTrend = "unknown";
  let trendDetail: string | null = null;
  let spread: number | null = null;

  if (times.length >= 4) {
    const half = Math.floor(times.length / 2);
    const firstHalf = times.slice(0, half);
    const secondHalf = times.slice(times.length - half);
    const meanA = firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length;
    const meanB = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;
    const change = meanB - meanA;
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    spread = Math.sqrt(times.reduce((a, b) => a + (b - mean) ** 2, 0) / (times.length - 1));

    // A change smaller than the session's own lap-to-lap scatter is not a trend.
    if (Math.abs(change) < spread * 0.5) {
      trend = "flat";
      trendDetail = `Your pace held steady across the session, within ±${fmt(spread)} lap to lap.`;
    } else if (change < 0) {
      trend = "improving";
      trendDetail = `You went ${fmt(Math.abs(change))} quicker across the session — the second half averaged ${fmt(Math.abs(change))} faster than the first.`;
    } else {
      trend = "regressing";
      trendDetail = `Your pace dropped off by ${fmt(change)} over the session. Tyre wear, fuel or concentration are the usual causes, in that order.`;
    }
  } else {
    reasons.push("Fewer than four valid laps, so no pace trend was calculated.");
  }

  const focus = findings[0] ?? null;
  const rest = findings.slice(1, 6);
  const totalRecoverableMs = findings.reduce((a, f) => a + f.recoverablePerLapMs, 0);

  const headline = focus
    ? `Work on ${focus.segmentLabel} — there is ${fmt(focus.recoverablePerLapMs)} a lap in it`
    : "Nothing on this session stands out as a repeatable loss";

  const summary = focus
    ? `Across ${lapsAnalysed} lap${lapsAnalysed === 1 ? "" : "s"} at ${input.trackName}, APEXLAB measured ${fmt(totalRecoverableMs)} a lap available against your own best. The largest single piece of it is ${CATEGORY_LABEL[focus.category]} at ${focus.segmentLabel}${focus.occurrences > 1 ? `, which appeared on ${focus.occurrences} of ${lapsAnalysed} laps` : ""}.`
    : `Across ${lapsAnalysed} lap${lapsAnalysed === 1 ? "" : "s"} at ${input.trackName}, no corner cost more than ${fmt(MIN_CLUSTER_MS)} consistently against your own best. At this point consistency and tyre management are worth more than chasing individual corners.`;

  return {
    engineVersion: COACH_VERSION,
    trackName: input.trackName,
    lapsAnalysed,
    validLaps: validLaps.length,
    referenceLapId: reference.lapId,
    referenceLapMs: reference.lapTimeMs,
    totalRecoverableMs,
    focus,
    findings: rest,
    strengths,
    trend,
    trendDetail,
    lapTimeSpreadMs: spread,
    headline,
    summary,
    insufficientData: findings.length === 0 && strengths.length === 0 && trend === "unknown",
    reasons,
  };
}

/** Insight ids are `<rule>-<segmentOrdinal>`; anything else is not segment-scoped. */
function ordinalFromInsightId(id: string): number | null {
  const m = /-(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
}

function fmt(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

/** Re-exported so callers can record which analyser version produced a stored brief. */
export { ENGINE_VERSION as INSIGHT_ENGINE_VERSION };
