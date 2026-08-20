import "server-only";

/**
 * Race engineer service.
 *
 * Binds the pure analysis engine in `@apexlab/telemetry-core` to real stored laps:
 * loads telemetry, picks a reference, runs the analyser, optionally rephrases the prose,
 * caches the result in `ai_analysis`, and returns something the UI can render directly.
 *
 * Everything the user reads originates in the deterministic engine. The service adds
 * persistence, caching and entitlement checks — not conclusions.
 */

import {
  buildCoachingBrief,
  COACH_VERSION,
  ENGINE_VERSION,
  formatLapTime,
  getTrackGeometry,
  TRACKS_BY_ID,
  type CoachFinding,
  type CoachingBrief,
  type Insight,
  type LapTelemetry,
} from "@apexlab/telemetry-core";
import {
  getAiAnalysis,
  isDatabaseConfigured,
  lapById,
  loadLapTelemetry,
  personalBest,
  putAiAnalysis,
  recentSessions,
  sessionLaps,
  type LapRow,
} from "@apexlab/db";
import { getDemoSession } from "@apexlab/sim";

import { phrasingStatus, rephrase, toGroundingValues } from "./phrasing";

/** Combined version key: a change to either analyser invalidates the cache. */
export const RACE_ENGINEER_VERSION = `${ENGINE_VERSION}+${COACH_VERSION}`;

export interface CoachBriefView extends CoachingBrief {
  sessionId: string | null;
  trackId: string | null;
  /** Whether the wording was passed through the optional phrasing layer. */
  phrasing: { enabled: boolean; reason: string };
  cached: boolean;
  synthetic: boolean;
}

/* ------------------------------------------------------------- per lap -- */

export interface LapEngineerResult {
  lapId: string;
  insights: Insight[];
  reasons: string[];
  insufficientData: boolean;
  totalLossMs: number | null;
  engineVersion: string;
  cached: boolean;
}

/**
 * Analyse a single stored lap against the driver's own reference.
 *
 * Reference selection, in order of preference: the personal best on that circuit, then the
 * fastest other valid lap in the same session. Comparing a lap to a stranger's lap would be
 * a different product — every claim here is measured against the driver's own proven pace.
 */
export async function analyseLapForUser(
  userId: string,
  lapId: string,
  opts: { refresh?: boolean } = {},
): Promise<LapEngineerResult | null> {
  if (!isDatabaseConfigured()) return null;

  const lap = await lapById(lapId, userId).catch(() => null);
  if (!lap) return null;

  if (!opts.refresh) {
    const cached = await getAiAnalysis("lap", lapId, RACE_ENGINEER_VERSION, userId).catch(
      () => null,
    );
    if (cached) {
      return {
        lapId,
        insights: (cached.insights as Insight[]) ?? [],
        reasons: ((cached.evidence as { reasons?: string[] })?.reasons ?? []) as string[],
        insufficientData: cached.insufficient_data,
        totalLossMs:
          (cached.evidence as { totalLossMs?: number | null })?.totalLossMs ?? null,
        engineVersion: cached.engine_version,
        cached: true,
      };
    }
  }

  const { telemetry, reference, referenceLabel, sessionRecords } = await loadLapContext(
    userId,
    lap,
  );
  if (!telemetry) return null;

  const segments = lap.track_id ? (getTrackGeometry(lap.track_id)?.segments ?? []) : [];
  const { analyseLap } = await import("@apexlab/telemetry-core");
  const result = analyseLap({
    lap: telemetry,
    reference,
    segments,
    referenceLabel,
    sessionLapTimesMs: sessionRecords
      .filter((r) => r.valid && r.lapTimeMs !== null)
      .map((r) => r.lapTimeMs as number),
  });

  const insights = await maybeRephraseInsights(result.insights, lap.track_name ?? "this circuit");

  await putAiAnalysis({
    userId,
    kind: "lap",
    subjectId: lapId,
    engineVersion: RACE_ENGINEER_VERSION,
    headline: insights[0]?.headline ?? null,
    insights,
    evidence: { reasons: result.reasons, totalLossMs: result.totalLossMs },
    confidence: insights.length
      ? insights.reduce((a, i) => a + i.confidence, 0) / insights.length
      : 0,
    insufficientData: result.insufficientData,
  }).catch(() => null);

  return {
    lapId,
    insights,
    reasons: result.reasons,
    insufficientData: result.insufficientData,
    totalLossMs: result.totalLossMs,
    engineVersion: RACE_ENGINEER_VERSION,
    cached: false,
  };
}

/* ----------------------------------------------------------- per session -- */

/**
 * Build the coaching brief for a stored session.
 *
 * Telemetry blobs are loaded for at most `MAX_LAPS` laps. Loading forty of them to produce
 * one paragraph would be a poor trade; the brief explicitly reports how many laps it looked
 * at so the number it quotes is never mistaken for the whole session.
 */
const MAX_LAPS = 12;

export async function coachSessionForUser(
  userId: string,
  sessionId: string,
  opts: { refresh?: boolean } = {},
): Promise<CoachBriefView | null> {
  if (!isDatabaseConfigured()) return null;

  if (!opts.refresh) {
    const cached = await getAiAnalysis("session", sessionId, RACE_ENGINEER_VERSION, userId).catch(
      () => null,
    );
    if (cached) {
      const brief = cached.evidence as unknown as CoachingBrief;
      if (brief?.engineVersion) {
        return {
          ...brief,
          sessionId,
          trackId: (cached.insights as { trackId?: string })?.trackId ?? null,
          phrasing: phrasingStatus(),
          cached: true,
          synthetic: false,
        };
      }
    }
  }

  const laps = await sessionLaps(sessionId, userId).catch(() => []);
  if (laps.length === 0) return null;

  const trackId = laps[0]?.track_id ?? null;
  const track = trackId ? TRACKS_BY_ID.get(trackId) : null;
  const segments = trackId ? (getTrackGeometry(trackId)?.segments ?? []) : [];

  // Prefer the fastest laps — those are the ones whose losses are worth chasing.
  const ordered = [...laps].sort((a, b) => (a.lap_time_ms ?? 1e9) - (b.lap_time_ms ?? 1e9));
  const chosen = ordered.slice(0, MAX_LAPS);
  const telemetry = await Promise.all(
    chosen.map((l) => loadLapTelemetry(l.id, userId).catch(() => null)),
  );
  const telemetryById = new Map(chosen.map((l, i) => [l.id, telemetry[i] ?? null]));

  const best = ordered.find((l) => l.validity === "valid" && l.lap_time_ms) ?? null;

  const brief = buildCoachingBrief({
    laps: laps.map((l) => ({
      lapId: l.id,
      lapNumber: l.lap_number,
      lapTimeMs: l.lap_time_ms,
      valid: l.validity === "valid",
      telemetry: telemetryById.get(l.id) ?? null,
    })),
    segments,
    referenceLapId: best?.id ?? null,
    trackName: track?.displayName ?? trackId ?? "this circuit",
    referenceLapMs: track?.referenceLapMs ?? null,
  });

  const phrased = await maybeRephraseBrief(brief);

  await putAiAnalysis({
    userId,
    kind: "session",
    subjectId: sessionId,
    engineVersion: RACE_ENGINEER_VERSION,
    headline: phrased.headline,
    insights: { trackId },
    evidence: phrased as unknown,
    confidence: phrased.focus?.confidence ?? 0,
    insufficientData: phrased.insufficientData,
  }).catch(() => null);

  return {
    ...phrased,
    sessionId,
    trackId,
    phrasing: phrasingStatus(),
    cached: false,
    synthetic: false,
  };
}

/** The brief for the user's most recent session — what the dashboard card shows. */
export async function latestCoachBrief(userId: string): Promise<CoachBriefView | null> {
  if (!isDatabaseConfigured()) return null;
  const sessions = await recentSessions(userId, 3).catch(() => []);
  for (const s of sessions) {
    const brief = await coachSessionForUser(userId, s.id).catch(() => null);
    if (brief && !brief.insufficientData) return brief;
  }
  return null;
}

/* -------------------------------------------------------------- demo -- */

/**
 * The same coach, on synthetic data.
 *
 * Demo Mode runs the production engine rather than a stub, which is what makes the demo
 * trustworthy — and means a regression in the coach shows up in the demo immediately.
 */
export function coachDemoSession(trackId: string): CoachBriefView | null {
  const session = getDemoSession(trackId);
  if (!session) return null;
  const track = TRACKS_BY_ID.get(trackId);
  const segments = getTrackGeometry(trackId)?.segments ?? [];

  const brief = buildCoachingBrief({
    laps: session.laps.map((l) => ({
      lapId: l.id,
      lapNumber: l.lapNumber,
      lapTimeMs: l.lapTimeMs,
      valid: l.valid,
      telemetry: l.telemetry,
    })),
    segments,
    referenceLapId: session.bestLapId,
    trackName: track?.displayName ?? trackId,
    referenceLapMs: track?.referenceLapMs ?? null,
  });

  return {
    ...brief,
    sessionId: session.id,
    trackId,
    phrasing: phrasingStatus(),
    cached: false,
    synthetic: true,
  };
}

/* ----------------------------------------------------------- internals -- */

async function loadLapContext(
  userId: string,
  lap: LapRow,
): Promise<{
  telemetry: LapTelemetry | null;
  reference: LapTelemetry | null;
  referenceLabel: string;
  sessionRecords: { lapTimeMs: number | null; valid: boolean }[];
}> {
  const telemetry = await loadLapTelemetry(lap.id, userId).catch(() => null);
  const siblings = await sessionLaps(lap.session_id, userId).catch(() => []);
  const sessionRecords = siblings.map((l) => ({
    lapTimeMs: l.lap_time_ms,
    valid: l.validity === "valid",
  }));

  let referenceId: string | null = null;
  let referenceLabel = "your reference lap";

  if (lap.track_id) {
    const pb = await personalBest(userId, lap.game_id, lap.track_id).catch(() => null);
    if (pb && pb.lap_id !== lap.id) {
      referenceId = pb.lap_id;
      referenceLabel = `your personal best · ${formatLapTime(pb.lap_time_ms)}`;
    }
  }
  if (!referenceId) {
    const bestOther = siblings
      .filter((l) => l.id !== lap.id && l.validity === "valid" && l.lap_time_ms)
      .sort((a, b) => (a.lap_time_ms ?? 0) - (b.lap_time_ms ?? 0))[0];
    if (bestOther) {
      referenceId = bestOther.id;
      referenceLabel = `session best · ${formatLapTime(bestOther.lap_time_ms)}`;
    }
  }

  const reference = referenceId
    ? await loadLapTelemetry(referenceId, userId).catch(() => null)
    : null;

  return { telemetry, reference, referenceLabel, sessionRecords };
}

/**
 * Run each insight's prose through the phrasing layer.
 *
 * Sequential rather than parallel and capped at three: this is a nice-to-have that must
 * never become the reason a page is slow, and a burst of parallel model calls on every
 * page view would be exactly that.
 */
async function maybeRephraseInsights(
  insights: Insight[],
  trackName: string,
): Promise<Insight[]> {
  if (!phrasingStatus().enabled || insights.length === 0) return insights;

  const out = [...insights];
  for (let i = 0; i < Math.min(3, out.length); i++) {
    const insight = out[i]!;
    const { values, lines } = toGroundingValues(insight.evidence);
    const result = await rephrase({
      fallback: insight.detail,
      context: `${trackName}, ${insight.segmentLabel ?? "the lap as a whole"}. Category: ${insight.category}.`,
      evidence: values,
      evidenceLines: lines,
    });
    out[i] = { ...insight, detail: result.text };
  }
  return out;
}

async function maybeRephraseBrief(brief: CoachingBrief): Promise<CoachingBrief> {
  if (!phrasingStatus().enabled || !brief.focus) return brief;
  const focus: CoachFinding = brief.focus;
  const { values, lines } = toGroundingValues(focus.evidence);
  const result = await rephrase({
    fallback: focus.instruction,
    context: `${brief.trackName}, ${focus.segmentLabel}. Seen on ${focus.occurrences} of ${focus.lapsAnalysed} laps.`,
    evidence: [
      ...values,
      { value: focus.recoverablePerLapMs, unit: "ms" },
      { value: focus.occurrences, unit: "ratio" },
      { value: focus.lapsAnalysed, unit: "ratio" },
    ],
    evidenceLines: [
      ...lines,
      `Time available per lap: ${(focus.recoverablePerLapMs / 1000).toFixed(2)}s`,
      `Occurrences: ${focus.occurrences} of ${focus.lapsAnalysed} laps`,
    ],
  });
  return { ...brief, focus: { ...focus, instruction: result.text } };
}
