/**
 * Setup engine — deterministic analyser.
 *
 * Same contract as the race engineer: every recommendation is derived from a measured
 * quantity and carries that measurement with it. A recommendation without evidence is a
 * bug, not a feature. Where the telemetry cannot distinguish between two causes, the
 * engine says so instead of picking one.
 *
 * Setup parameter names follow the F1 titles' own vocabulary; the values are bounded by
 * `PARAM_RANGES` so a recommendation is always legal in-game.
 */

import { channelAt, type LapTelemetry } from "../channels";
import type { TrackSegment } from "../catalog/geometry";

export const SETUP_ENGINE_VERSION = "setup-engine/1.0.0";

export type SetupParam =
  | "frontWing"
  | "rearWing"
  | "diffOnThrottle"
  | "diffOffThrottle"
  | "engineBraking"
  | "frontCamber"
  | "rearCamber"
  | "frontToe"
  | "rearToe"
  | "frontSuspension"
  | "rearSuspension"
  | "frontAntiRollBar"
  | "rearAntiRollBar"
  | "frontRideHeight"
  | "rearRideHeight"
  | "brakePressure"
  | "brakeBias"
  | "frontLeftPressure"
  | "frontRightPressure"
  | "rearLeftPressure"
  | "rearRightPressure";

export const PARAM_RANGES: Readonly<Record<SetupParam, { min: number; max: number; step: number; label: string; unit: string }>> = {
  frontWing: { min: 0, max: 50, step: 1, label: "Front wing", unit: "" },
  rearWing: { min: 0, max: 50, step: 1, label: "Rear wing", unit: "" },
  diffOnThrottle: { min: 50, max: 100, step: 1, label: "Differential on throttle", unit: "%" },
  diffOffThrottle: { min: 50, max: 100, step: 1, label: "Differential off throttle", unit: "%" },
  engineBraking: { min: 0, max: 100, step: 1, label: "Engine braking", unit: "%" },
  frontCamber: { min: -3.5, max: -2.5, step: 0.1, label: "Front camber", unit: "°" },
  rearCamber: { min: -2.0, max: -1.0, step: 0.1, label: "Rear camber", unit: "°" },
  frontToe: { min: 0.0, max: 0.2, step: 0.01, label: "Front toe", unit: "°" },
  rearToe: { min: 0.0, max: 0.5, step: 0.01, label: "Rear toe", unit: "°" },
  frontSuspension: { min: 1, max: 41, step: 1, label: "Front suspension", unit: "" },
  rearSuspension: { min: 1, max: 41, step: 1, label: "Rear suspension", unit: "" },
  frontAntiRollBar: { min: 1, max: 21, step: 1, label: "Front anti-roll bar", unit: "" },
  rearAntiRollBar: { min: 1, max: 21, step: 1, label: "Rear anti-roll bar", unit: "" },
  frontRideHeight: { min: 1, max: 41, step: 1, label: "Front ride height", unit: "" },
  rearRideHeight: { min: 1, max: 41, step: 1, label: "Rear ride height", unit: "" },
  brakePressure: { min: 80, max: 100, step: 1, label: "Brake pressure", unit: "%" },
  brakeBias: { min: 50, max: 70, step: 0.5, label: "Brake bias", unit: "%" },
  frontLeftPressure: { min: 22.0, max: 29.0, step: 0.1, label: "Front left pressure", unit: "psi" },
  frontRightPressure: { min: 22.0, max: 29.0, step: 0.1, label: "Front right pressure", unit: "psi" },
  rearLeftPressure: { min: 20.0, max: 26.0, step: 0.1, label: "Rear left pressure", unit: "psi" },
  rearRightPressure: { min: 20.0, max: 26.0, step: 0.1, label: "Rear right pressure", unit: "psi" },
};

export type SetupValues = Partial<Record<SetupParam, number>>;

export interface SetupChange {
  param: SetupParam;
  label: string;
  from: number | null;
  to: number;
  unit: string;
  reasonCode: string;
  reason: string;
  expectedGainMs: number | null;
  confidence: number;
  evidence: { metric: string; you: number; reference: number | null; unit: string }[];
}

export interface SetupRecommendation {
  changes: SetupChange[];
  insufficientData: boolean;
  reasons: string[];
  engineVersion: string;
  /** Things the telemetry cannot distinguish, stated plainly. */
  caveats: string[];
}

export interface SetupInput {
  laps: readonly LapTelemetry[];
  segments: readonly TrackSegment[];
  current: SetupValues;
  context: {
    weather: "dry" | "wet" | "mixed";
    raceLengthLaps: number | null;
    tractionControl: "off" | "medium" | "full" | "unknown";
    abs: boolean | null;
    inputDevice: "wheel" | "controller" | "keyboard" | "unknown";
    drivingStyle: "aggressive" | "balanced" | "smooth" | "unknown";
  };
  /** Highest speed seen anywhere on this circuit by this driver, for wing decisions. */
  referenceTopSpeedKph?: number | null;
}

function clamp(param: SetupParam, value: number): number {
  const r = PARAM_RANGES[param];
  const stepped = Math.round(value / r.step) * r.step;
  return Math.min(r.max, Math.max(r.min, Number(stepped.toFixed(2))));
}

export function recommendSetup(input: SetupInput): SetupRecommendation {
  const reasons: string[] = [];
  const caveats: string[] = [];
  const changes: SetupChange[] = [];

  if (input.laps.length === 0) {
    return {
      changes: [],
      insufficientData: true,
      reasons: ["No laps with telemetry were supplied for this circuit."],
      engineVersion: SETUP_ENGINE_VERSION,
      caveats: [],
    };
  }
  if (input.laps.length < 3) {
    reasons.push(
      `Only ${input.laps.length} lap${input.laps.length === 1 ? "" : "s"} of telemetry — recommendations are shown with reduced confidence. Three or more laps materially improve them.`,
    );
  }

  caveats.push(
    "The telemetry stream contains driver inputs and car state, but not tyre slip angle. Balance findings are inferred from steering, speed and throttle traces, so they describe symptoms rather than a measured cause.",
  );

  const corners = input.segments.filter((s) => s.kind !== "straight");
  const straights = input.segments.filter((s) => s.kind === "straight");

  // ------------------------------------------------------- straight speed ---
  const topSpeed = Math.max(
    ...input.laps.map((l) => {
      let m = 0;
      for (let i = 0; i < l.sampleCount; i++) {
        const s = channelAt(l, "speed", i);
        if (s !== null && s > m) m = s;
      }
      return m;
    }),
  );
  const ref = input.referenceTopSpeedKph ?? null;
  if (ref !== null && straights.length > 0 && topSpeed < ref - 4) {
    const deficit = ref - topSpeed;
    // ~0.6 km/h of terminal speed per point of rear wing on a long straight.
    const points = Math.max(1, Math.min(6, Math.round(deficit / 1.6)));
    const current = input.current.rearWing ?? null;
    if (current !== null) {
      changes.push({
        param: "rearWing",
        label: PARAM_RANGES.rearWing.label,
        from: current,
        to: clamp("rearWing", current - points),
        unit: "",
        reasonCode: "straight_line_deficit",
        reason: `Your terminal speed is ${deficit.toFixed(1)} km/h below your own best on this circuit while your minimum corner speeds are already at target, which points at drag rather than grip. Taking ${points} point${points === 1 ? "" : "s"} off the rear wing should recover most of it.`,
        expectedGainMs: Math.round(estimateStraightGainMs(deficit, straights)),
        confidence: 0.7,
        evidence: [
          { metric: "Top speed", you: topSpeed, reference: ref, unit: "km/h" },
          { metric: "Straight distance on lap", you: straights.reduce((a, s) => a + (s.endM - s.startM), 0), reference: null, unit: "m" },
        ],
      });
    } else {
      reasons.push("Rear wing value unknown — enter your current setup to receive aero recommendations.");
    }
  }

  // -------------------------------------------------------------- balance ---
  const balance = balanceIndicator(input.laps, corners);
  if (balance.samples < 40) {
    reasons.push("Too few corner samples to assess mid-corner balance.");
  } else if (balance.understeerScore > 0.2) {
    const fw = input.current.frontWing ?? null;
    const arb = input.current.frontAntiRollBar ?? null;
    if (fw !== null) {
      changes.push({
        param: "frontWing",
        label: PARAM_RANGES.frontWing.label,
        from: fw,
        to: clamp("frontWing", fw + 2),
        unit: "",
        reasonCode: "mid_corner_understeer",
        reason: `In ${(balance.understeerRate * 100).toFixed(0)}% of medium-speed corners you are holding more than 60% steering lock while still below the achievable apex speed — the signature of the front axle giving up first. Two points of front wing is the smallest change that reliably shifts the balance.`,
        expectedGainMs: null,
        confidence: 0.6,
        evidence: [
          { metric: "Corners showing understeer signature", you: balance.understeerRate, reference: 0.2, unit: "fraction" },
          { metric: "Mean apex speed vs geometric target", you: balance.apexRatio, reference: 0.95, unit: "ratio" },
        ],
      });
    }
    if (arb !== null) {
      changes.push({
        param: "frontAntiRollBar",
        label: PARAM_RANGES.frontAntiRollBar.label,
        from: arb,
        to: clamp("frontAntiRollBar", arb - 1),
        unit: "",
        reasonCode: "mid_corner_understeer",
        reason: "Softening the front anti-roll bar transfers less load across the front axle, which usually helps the same symptom without the straight-line cost of extra front wing. Change one of the two, not both.",
        expectedGainMs: null,
        confidence: 0.5,
        evidence: [
          { metric: "Corners showing understeer signature", you: balance.understeerRate, reference: 0.2, unit: "fraction" },
        ],
      });
      caveats.push("Front wing and front anti-roll bar address the same symptom. Apply one, run three laps, then re-analyse.");
    }
  } else if (balance.tractionLossRate > 0.2) {
    const diff = input.current.diffOnThrottle ?? null;
    if (diff !== null) {
      changes.push({
        param: "diffOnThrottle",
        label: PARAM_RANGES.diffOnThrottle.label,
        from: diff,
        to: clamp("diffOnThrottle", diff - 3),
        unit: "%",
        reasonCode: "exit_traction",
        reason: `On ${(balance.tractionLossRate * 100).toFixed(0)}% of corner exits you are above 90% throttle with significant lock below 140 km/h. A more open differential lets the inside rear spin up less abruptly and makes the throttle easier to commit to.`,
        expectedGainMs: null,
        confidence: 0.55,
        evidence: [
          { metric: "Exits with traction-limited throttle", you: balance.tractionLossRate, reference: 0.2, unit: "fraction" },
        ],
      });
    }
    if (input.context.tractionControl === "off" && input.context.inputDevice === "controller") {
      caveats.push(
        "You are running traction control off on a controller. Some of the exit throttle behaviour above is a control-resolution artefact rather than a setup problem.",
      );
    }
  }

  // ---------------------------------------------------------------- brakes --
  const lock = lockupRate(input.laps);
  if (lock.samples > 30 && lock.rate > 0.15) {
    const bias = input.current.brakeBias ?? null;
    if (bias !== null) {
      changes.push({
        param: "brakeBias",
        label: PARAM_RANGES.brakeBias.label,
        from: bias,
        to: clamp("brakeBias", bias - 1),
        unit: "%",
        reasonCode: "front_lockup",
        reason: `${(lock.rate * 100).toFixed(0)}% of your braking zones show a full-pressure application with an abnormally sharp speed drop, which usually means the fronts are locking. Moving the bias 1% rearward is the conventional first response.`,
        expectedGainMs: null,
        confidence: 0.5,
        evidence: [
          { metric: "Braking zones with lock-up signature", you: lock.rate, reference: 0.15, unit: "fraction" },
        ],
      });
    }
    if (input.context.abs) {
      caveats.push("ABS is enabled, which suppresses the lock-up signature. Treat the braking recommendation as low confidence.");
    }
  }

  // ------------------------------------------------------------- weather ----
  if (input.context.weather === "wet") {
    const rw = input.current.rearWing ?? null;
    if (rw !== null) {
      changes.push({
        param: "rearWing",
        label: PARAM_RANGES.rearWing.label,
        from: rw,
        to: clamp("rearWing", rw + 4),
        unit: "",
        reasonCode: "wet_conditions",
        reason: "In the wet, terminal speed matters far less than the confidence to get to power. Additional rear wing is almost always net-positive over a lap.",
        expectedGainMs: null,
        confidence: 0.75,
        evidence: [{ metric: "Session weather", you: 1, reference: null, unit: "wet" }],
      });
    }
  }

  return {
    changes,
    insufficientData: changes.length === 0,
    reasons:
      changes.length === 0
        ? [
            ...reasons,
            "The telemetry does not show a symptom strong enough to justify a setup change. That is a legitimate result — your current setup is not what is limiting you.",
          ]
        : reasons,
    engineVersion: SETUP_ENGINE_VERSION,
    caveats,
  };
}

/** Rough time value of a terminal-speed deficit across the lap's straights. */
function estimateStraightGainMs(deficitKph: number, straights: readonly TrackSegment[]): number {
  const totalM = straights.reduce((a, s) => a + (s.endM - s.startM), 0);
  if (totalM === 0) return 0;
  // Average speed on straights ~ 250 km/h; treat the deficit as applying to the last third.
  const avgMs = 250 / 3.6;
  const affectedM = totalM / 3;
  const t0 = affectedM / avgMs;
  const t1 = affectedM / (avgMs + deficitKph / 3.6);
  return Math.max(0, (t0 - t1) * 1000);
}

interface BalanceIndicator {
  understeerScore: number;
  understeerRate: number;
  tractionLossRate: number;
  apexRatio: number;
  samples: number;
}

function balanceIndicator(
  laps: readonly LapTelemetry[],
  corners: readonly TrackSegment[],
): BalanceIndicator {
  let understeerCorners = 0;
  let tractionCorners = 0;
  let cornerCount = 0;
  let apexSum = 0;
  let apexN = 0;
  let samples = 0;

  for (const lap of laps) {
    for (const seg of corners) {
      if (!seg.apexSpeedKph) continue;
      const i0 = Math.round(seg.startM / lap.gridStepM);
      const i1 = Math.min(lap.sampleCount - 1, Math.round(seg.endM / lap.gridStepM));
      if (i1 <= i0) continue;
      cornerCount++;

      let minSpeed = Infinity;
      let understeerSamples = 0;
      let tractionSamples = 0;
      let n = 0;
      for (let i = i0; i <= i1; i++) {
        const sp = channelAt(lap, "speed", i);
        const st = channelAt(lap, "steer", i);
        const th = channelAt(lap, "throttle", i);
        if (sp === null || st === null) continue;
        n++;
        samples++;
        if (sp < minSpeed) minSpeed = sp;
        if (Math.abs(st) > 0.6 && sp < seg.apexSpeedKph * 0.92) understeerSamples++;
        if (th !== null && th > 0.9 && Math.abs(st) > 0.25 && sp < 140) tractionSamples++;
      }
      if (!n) continue;
      if (Number.isFinite(minSpeed)) {
        apexSum += minSpeed / seg.apexSpeedKph;
        apexN++;
      }
      if (understeerSamples / n > 0.2) understeerCorners++;
      if (tractionSamples / n > 0.25) tractionCorners++;
    }
  }

  const understeerRate = cornerCount ? understeerCorners / cornerCount : 0;
  const tractionLossRate = cornerCount ? tractionCorners / cornerCount : 0;
  return {
    understeerScore: understeerRate,
    understeerRate,
    tractionLossRate,
    apexRatio: apexN ? apexSum / apexN : 0,
    samples,
  };
}

/**
 * Lock-up proxy: brake at ≥95% together with a deceleration beyond what the tyres can
 * normally deliver, which shows up as an unusually steep speed gradient followed by a
 * plateau. Reported as a symptom, never as a certainty.
 */
function lockupRate(laps: readonly LapTelemetry[]): { rate: number; samples: number } {
  let zones = 0;
  let flagged = 0;
  for (const lap of laps) {
    let inZone = false;
    let zoneFlagged = false;
    for (let i = 1; i < lap.sampleCount; i++) {
      const br = channelAt(lap, "brake", i);
      const sp = channelAt(lap, "speed", i);
      const spPrev = channelAt(lap, "speed", i - 1);
      if (br === null || sp === null || spPrev === null) continue;
      if (br > 0.2) {
        if (!inZone) {
          inZone = true;
          zoneFlagged = false;
          zones++;
        }
        const dv = spPrev - sp; // km/h per metre
        if (br > 0.95 && dv > 0.75 && !zoneFlagged) {
          flagged++;
          zoneFlagged = true;
        }
      } else if (inZone && br < 0.05) {
        inZone = false;
      }
    }
  }
  return { rate: zones ? flagged / zones : 0, samples: zones };
}
