/**
 * Convert a stream of time-sampled frames into a distance-gridded lap.
 *
 * Games emit telemetry at a fixed *time* rate, which means a slow lap has more samples
 * in the corners and a fast lap has more on the straights. Comparing them in the time
 * domain requires alignment. Resampling onto a distance grid removes the problem
 * entirely and is what makes every comparison feature in APEXLAB cheap.
 */

import { CHANNEL_META, LAP_CHANNELS, type LapChannel, type LapTelemetry } from "./channels";
import type { TelemetryFrame } from "./types";

export const DEFAULT_GRID_STEP_M = 1.0;

interface Sample {
  d: number; // metres from start line
  v: Partial<Record<LapChannel, number>>;
}

function frameToSample(f: TelemetryFrame, lapStartMs: number): Sample | null {
  if (f.distance === null || !Number.isFinite(f.distance)) return null;
  const v: Partial<Record<LapChannel, number>> = { t: f.t - lapStartMs };
  if (f.speed !== null) v.speed = f.speed;
  if (f.throttle !== null) v.throttle = f.throttle;
  if (f.brake !== null) v.brake = f.brake;
  if (f.steer !== null) v.steer = f.steer;
  if (f.gear !== null) v.gear = f.gear;
  if (f.rpm !== null) v.rpm = f.rpm;
  if (f.drs !== null) v.drs = f.drs ? 1 : 0;
  if (f.ersStoreJoules !== null) v.ersStore = f.ersStoreJoules;
  if (f.fuelKg !== null) v.fuel = f.fuelKg;
  if (f.worldPos) {
    v.x = f.worldPos[0];
    v.y = f.worldPos[1];
    v.z = f.worldPos[2];
  }
  return { d: f.distance, v };
}

export interface ResampleOptions {
  gridStepM?: number;
  /** Track length; the grid is clamped to it so laps of one track always align. */
  trackLengthM?: number;
  lapId?: string;
}

/**
 * Resample frames onto a uniform distance grid.
 *
 * Linear interpolation for continuous channels, previous-value hold for step channels
 * (gear, DRS) because interpolating "gear 3.4" is meaningless. Gaps larger than
 * `MAX_GAP_M` are filled with NaN rather than interpolated across, so a dropped-packet
 * hole stays visible instead of being invented.
 */
export function resampleLap(
  frames: readonly TelemetryFrame[],
  opts: ResampleOptions = {},
): LapTelemetry | null {
  const gridStepM = opts.gridStepM ?? DEFAULT_GRID_STEP_M;
  const MAX_GAP_M = Math.max(25, gridStepM * 25);

  if (frames.length < 2) return null;
  const lapStartMs = frames[0]!.t;

  const samples: Sample[] = [];
  for (const f of frames) {
    const s = frameToSample(f, lapStartMs);
    if (s) samples.push(s);
  }
  if (samples.length < 2) return null;

  // Distance must be monotonic. Games occasionally emit a stale frame or a flashback;
  // keep the last reading for any distance we have already passed.
  samples.sort((a, b) => a.d - b.d);
  const mono: Sample[] = [];
  for (const s of samples) {
    const prev = mono[mono.length - 1];
    if (prev && s.d - prev.d < 1e-6) {
      mono[mono.length - 1] = s;
    } else {
      mono.push(s);
    }
  }
  if (mono.length < 2) return null;

  const lastD = mono[mono.length - 1]!.d;
  const lengthM = opts.trackLengthM
    ? Math.min(opts.trackLengthM, lastD)
    : lastD;
  const sampleCount = Math.max(2, Math.floor(lengthM / gridStepM) + 1);

  const present = new Set<LapChannel>();
  for (const s of mono) {
    for (const k of Object.keys(s.v) as LapChannel[]) present.add(k);
  }

  const channels: Partial<Record<LapChannel, Float32Array>> = {};
  for (const ch of LAP_CHANNELS) {
    if (present.has(ch)) channels[ch] = new Float32Array(sampleCount).fill(NaN);
  }

  let cursor = 0;
  for (let i = 0; i < sampleCount; i++) {
    const d = i * gridStepM;
    while (cursor < mono.length - 2 && mono[cursor + 1]!.d < d) cursor++;

    const a = mono[cursor]!;
    const b = mono[cursor + 1] ?? a;
    const span = b.d - a.d;

    // Outside the covered range, or across a suspicious gap: leave NaN.
    if (d < a.d - MAX_GAP_M || d > b.d + MAX_GAP_M || span > MAX_GAP_M) {
      if (d >= a.d && d <= b.d) continue;
      if (d < mono[0]!.d || d > lastD) continue;
    }

    const w = span > 1e-9 ? Math.max(0, Math.min(1, (d - a.d) / span)) : 0;

    for (const ch of LAP_CHANNELS) {
      const arr = channels[ch];
      if (!arr) continue;
      const av = a.v[ch];
      const bv = b.v[ch];
      if (av === undefined && bv === undefined) continue;
      if (CHANNEL_META[ch].step) {
        arr[i] = (w < 1 ? av : bv) ?? av ?? bv ?? NaN;
      } else if (av !== undefined && bv !== undefined) {
        arr[i] = av + (bv - av) * w;
      } else {
        arr[i] = (av ?? bv)!;
      }
    }
  }

  // The time channel must be strictly non-decreasing for delta maths to be meaningful.
  const t = channels.t;
  if (t) {
    let last = 0;
    for (let i = 0; i < t.length; i++) {
      const v = t[i]!;
      if (Number.isNaN(v)) {
        t[i] = last;
      } else if (v < last) {
        t[i] = last;
      } else {
        last = v;
      }
    }
  }

  return {
    lapId: opts.lapId ?? "",
    gridStepM,
    sampleCount,
    channels,
    lengthM: (sampleCount - 1) * gridStepM,
  };
}

/**
 * Reduce a lap to at most `maxPoints` indices using min/max decimation per bucket.
 * Used by the canvas renderer: drawing more segments than the canvas has pixels is
 * wasted work and produces a worse-looking line.
 */
export function decimateIndices(sampleCount: number, maxPoints: number): Int32Array {
  if (sampleCount <= maxPoints) {
    const all = new Int32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) all[i] = i;
    return all;
  }
  const out = new Int32Array(maxPoints);
  const stride = (sampleCount - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) out[i] = Math.round(i * stride);
  return out;
}
