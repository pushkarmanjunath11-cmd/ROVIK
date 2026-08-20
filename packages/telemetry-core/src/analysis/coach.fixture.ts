/**
 * Test fixture: deterministic laps with a known, deliberate difference.
 *
 * Deliberately *not* built on `@apexlab/sim` — that package depends on this one, and a
 * test fixture that reaches back across a dependency edge is a trap waiting to spring.
 * More importantly, the coach's tests need laps whose differences are known exactly, so
 * this builds a compact speed profile directly: corners are taken at their geometric apex
 * speed scaled by a skill factor, and a braking margin makes the slower driver brake
 * earlier at every corner.
 *
 * This file is only imported by tests. It ships in the package because it is the
 * canonical way to construct a lap for testing, and every future analyser will want it.
 */

import type { LapChannel, LapTelemetry } from "../channels";
import { getTrackGeometry } from "../catalog/tracks";

export interface FixtureLap {
  telemetry: LapTelemetry;
  lapTimeMs: number;
}

export interface FixtureOptions {
  trackId?: string;
  /** 1 = at the geometric limit; lower means slower through every corner. */
  skill?: number;
  /** Metres of extra braking distance the driver leaves at each corner. */
  brakeMarginM?: number;
  /** Metres after the apex before full throttle is reached. */
  throttleDelayM?: number;
}

const CRUISE_MS = 86; // ~310 km/h
const ACCEL = 9;
const DECEL = 34;

export function buildFixtureLap(opts: FixtureOptions = {}): FixtureLap {
  const geo = getTrackGeometry(opts.trackId ?? "zandvoort")!;
  const skill = opts.skill ?? 1;
  const brakeMargin = Math.round(opts.brakeMarginM ?? 0);
  const throttleDelay = Math.round(opts.throttleDelayM ?? 0);

  const n = geo.lengthM;
  const limit = new Float32Array(n).fill(CRUISE_MS);

  for (const seg of geo.segments) {
    if (seg.kind === "straight" || !seg.apexSpeedKph) continue;
    const target = (seg.apexSpeedKph / 3.6) * skill;
    for (let i = seg.startM; i <= Math.min(n - 1, seg.endM); i++) {
      limit[i] = Math.min(limit[i]!, target);
    }
  }

  // Braking margin: pull the limit backwards so the driver slows earlier.
  if (brakeMargin > 0) {
    const shifted = Float32Array.from(limit);
    for (let i = 0; i < n; i++) {
      shifted[i] = Math.min(shifted[i]!, limit[Math.min(n - 1, i + brakeMargin)]!);
    }
    limit.set(shifted);
  }

  const v = Float32Array.from(limit);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const j = (i + 1) % n;
      v[i] = Math.min(v[i]!, Math.sqrt(v[j]! * v[j]! + 2 * DECEL));
    }
    for (let i = 0; i < n; i++) {
      const p = (i - 1 + n) % n;
      v[i] = Math.min(v[i]!, Math.sqrt(v[p]! * v[p]! + 2 * ACCEL));
    }
  }

  const t = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    t[i] = t[i - 1]! + (1 / Math.max(5, (v[i]! + v[i - 1]!) / 2)) * 1000;
  }

  const speed = new Float32Array(n);
  const throttle = new Float32Array(n);
  const brake = new Float32Array(n);
  const steer = new Float32Array(n);
  const gear = new Float32Array(n);
  const rpm = new Float32Array(n);
  const drs = new Float32Array(n);
  const x = new Float32Array(n);
  const y = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const p = (i - 1 + n) % n;
    speed[i] = v[i]! * 3.6;
    const dv = v[i]! - v[p]!;
    if (dv >= 0) {
      throttle[i] = Math.min(1, dv / (ACCEL / Math.max(1, v[p]!)) || 1);
      brake[i] = 0;
    } else {
      brake[i] = Math.min(1, -dv / (DECEL / Math.max(1, v[p]!)) || 1);
      throttle[i] = 0;
    }
    steer[i] = Math.max(-1, Math.min(1, geo.curvature[i]! * 55));
    gear[i] = Math.max(1, Math.min(8, Math.ceil(speed[i]! / 45)));
    rpm[i] = 6000 + (speed[i]! / 340) * 6500;
    drs[i] = 0;
    x[i] = geo.x[i]!;
    y[i] = geo.y[i]!;
  }

  // Throttle reapplication delay after each corner's slowest point. This is the signal the
  // engineer's throttle rule measures, so the fixture has to produce it explicitly.
  if (throttleDelay > 0) {
    for (const seg of geo.segments) {
      if (seg.kind === "straight" || seg.apexM === null) continue;
      for (let k = 0; k < throttleDelay; k++) {
        const i = Math.min(n - 1, seg.apexM + k);
        throttle[i] = Math.min(throttle[i]!, 0.45);
      }
    }
  }

  const channels: Partial<Record<LapChannel, Float32Array>> = {
    t,
    speed,
    throttle,
    brake,
    steer,
    gear,
    rpm,
    drs,
    x,
    y,
  };

  return {
    telemetry: {
      lapId: "",
      gridStepM: 1,
      sampleCount: n,
      channels,
      lengthM: n - 1,
    },
    lapTimeMs: Math.round(t[n - 1]!),
  };
}

export interface CoachFixture {
  fast: FixtureLap;
  slow: FixtureLap;
  slower: FixtureLap;
}

/** Three laps with a monotonic, deliberate performance gap between them. */
export function generateCoachFixture(trackId = "zandvoort"): CoachFixture {
  return {
    fast: buildFixtureLap({ trackId, skill: 1, brakeMarginM: 0, throttleDelayM: 0 }),
    slow: buildFixtureLap({ trackId, skill: 0.94, brakeMarginM: 18, throttleDelayM: 30 }),
    slower: buildFixtureLap({ trackId, skill: 0.9, brakeMarginM: 30, throttleDelayM: 55 }),
  };
}
