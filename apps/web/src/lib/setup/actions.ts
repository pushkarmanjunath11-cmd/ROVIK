"use server";

/**
 * Setup engine wiring: save the driver's current setup, then run the deterministic
 * analyser in `@apexlab/telemetry-core/analysis/setup` against their own recorded laps
 * on that circuit.
 *
 * The game exposes no way to read a driver's current setup over telemetry (the F1 UDP
 * spec's Car Setups packet is not implemented — see telemetry-f1/src/adapter.ts, which
 * only handles the packet kinds it actually needs) and no way to write one back
 * (ARCHITECTURE §3.7). So "current setup" is necessarily a value the driver types in, and
 * every analysis is anchored to the specific saved setup it was run against via
 * `base_setup_id`, rather than floating free of what was actually entered.
 */

import {
  isDatabaseConfigured,
  loadLapTelemetry,
  saveSetup,
  saveSetupRecommendation,
  validLapsForTrack,
} from "@apexlab/db";
import {
  getTrackGeometry,
  PARAM_RANGES,
  recommendSetup,
  type LapTelemetry,
  type SetupParam,
  type SetupRecommendation,
  type SetupValues,
} from "@apexlab/telemetry-core";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { can, requireUser } from "@/lib/auth/session";

const GAME_ID = "f1-25";
const MAX_LAPS = 10;

export interface SetupFormState {
  error: string | null;
  recommendation: SetupRecommendation | null;
}

const trackSchema = z.string().min(1);
const weatherSchema = z.enum(["dry", "wet", "mixed"]);
const drivingStyleSchema = z.enum(["aggressive", "balanced", "smooth", "unknown"]);

function parseValues(formData: FormData): SetupValues {
  const values: SetupValues = {};
  for (const param of Object.keys(PARAM_RANGES) as SetupParam[]) {
    const raw = formData.get(param);
    if (raw === null || raw === "") continue;
    const n = Number(raw);
    if (Number.isFinite(n)) values[param] = n;
  }
  return values;
}

export async function analyseSetupAction(
  _prev: SetupFormState,
  formData: FormData,
): Promise<SetupFormState> {
  const user = await requireUser();
  if (!isDatabaseConfigured()) {
    return { error: "No database is configured. See /setup.", recommendation: null };
  }
  if (!can(user, "setup_engine_enabled")) {
    return { error: "The setup engine is available on Pro and Elite.", recommendation: null };
  }

  const track = trackSchema.safeParse(formData.get("trackId"));
  if (!track.success) return { error: "Choose a circuit first.", recommendation: null };
  const trackId = track.data;

  const weather = weatherSchema.catch("dry").parse(formData.get("weather"));
  const drivingStyle = drivingStyleSchema.catch("unknown").parse(formData.get("drivingStyle"));
  const values = parseValues(formData);

  const segments = getTrackGeometry(trackId)?.segments ?? [];
  if (segments.length === 0) {
    return {
      error: "APEXLAB has no corner map for this circuit yet, so the setup engine cannot attribute anything to a segment.",
      recommendation: null,
    };
  }

  const lapRows = await validLapsForTrack(user.id, GAME_ID, trackId, MAX_LAPS).catch(() => []);
  const telemetry = (
    await Promise.all(lapRows.map((l) => loadLapTelemetry(l.id, user.id).catch(() => null)))
  ).filter((t): t is LapTelemetry => t !== null);

  let topSpeed = 0;
  for (const t of telemetry) {
    const speed = t.channels.speed;
    if (!speed) continue;
    for (let i = 0; i < t.sampleCount; i++) {
      const v = speed[i]!;
      if (!Number.isNaN(v) && v > topSpeed) topSpeed = v;
    }
  }

  const setupId = await saveSetup({
    userId: user.id,
    gameId: GAME_ID,
    trackId,
    name: `${new Date().toLocaleDateString()} setup`,
    values,
  }).catch(() => null);

  const recommendation = recommendSetup({
    laps: telemetry,
    segments,
    current: values,
    context: {
      weather,
      raceLengthLaps: null,
      tractionControl: "unknown",
      abs: null,
      inputDevice: "unknown",
      drivingStyle,
    },
    referenceTopSpeedKph: topSpeed || null,
  });

  await saveSetupRecommendation({
    userId: user.id,
    baseSetupId: setupId,
    trackId,
    inputs: { weather, drivingStyle, lapsAnalysed: telemetry.length },
    changes: recommendation.changes,
    confidence: recommendation.changes.length
      ? recommendation.changes.reduce((a, c) => a + c.confidence, 0) / recommendation.changes.length
      : 0,
    insufficientData: recommendation.insufficientData,
  }).catch(() => {});

  revalidatePath("/garage");
  return { error: null, recommendation };
}
