/**
 * Synthetic lap generator.
 *
 * This is a forward/backward speed-profile solver over the circuit's curvature, not a
 * recording and not a random walk. It produces telemetry that obeys the same constraints
 * a real car does — cornering is limited by lateral grip, acceleration by power and
 * traction, braking by longitudinal grip — which matters because the analysis engine is
 * then exercised on data with realistic structure rather than noise.
 *
 * EVERYTHING PRODUCED HERE IS SYNTHETIC. It exists for Demo Mode, tests and local
 * development. It is labelled as synthetic everywhere it surfaces in the product and is
 * never mixed with recorded telemetry.
 */

import {
  getTrackGeometry,
  LAP_CHANNELS,
  TRACKS_BY_ID,
  type LapChannel,
  type LapTelemetry,
} from "@apexlab/telemetry-core";

// ---------------------------------------------------------------- car model --
/**
 * Grip in an F1 car is strongly speed-dependent: at 50 km/h the car has only mechanical
 * grip (~1.7 g), at 250 km/h downforce takes it past 4.5 g. Modelling that as a constant
 * — the obvious shortcut — produces hairpin speeds roughly double reality and makes every
 * derived corner metric wrong, so the model is:
 *
 *   a_lat(v)   = LAT_BASE + latK(aero) · v²
 *   a_brake(v) = BRAKE_BASE + brakeK(aero) · v²
 *   a_accel(v) = min(traction(v), P / (m·v)) − drag(v)
 *
 * Corner speed then solves v² = r · a_lat(v), i.e. v² = r·LAT_BASE / (1 − r·latK).
 * Where that denominator goes non-positive the corner is not grip-limited at all and the
 * car is only limited by top speed.
 */
const CAR = {
  massKg: 798,
  /** Mechanical-only lateral acceleration at standstill, m/s². */
  latBase: 19,
  /** Mechanical-only braking deceleration, m/s². */
  brakeBase: 23,
  /** Traction-limited longitudinal acceleration off a slow corner, m/s². */
  tractionBase: 14,
  /** Power at the wheels, watts. */
  powerW: 780_000,
  topSpeedMs: 96,
  maxRpm: 13_000,
  minRpm: 4_500,
  gears: 8,
  ersCapacityJ: 4_000_000,
};

/** Aero-dependent coefficients. `aero` is 0 (Monza) … 1 (Monaco). */
function aeroCoefficients(aero: number) {
  return {
    latK: 0.0034 + 0.0028 * aero,
    brakeK: 0.0032 + 0.0022 * aero,
    tractionK: 0.0015 + 0.0015 * aero,
    dragK: 0.8 + 0.85 * aero,
  };
}

export interface DriverProfile {
  /** 0 = novice, 1 = at the physical limit. Scales apex speed and commitment. */
  skill: number;
  /** Metres of extra braking distance the driver leaves, before per-corner variation. */
  brakeMarginM: number;
  /** Seconds of hesitation before full throttle at the exit. */
  throttleHesitationS: number;
  /** Lap-to-lap randomness. 0 = a metronome. */
  variability: number;
  /** Steering noise, higher for a controller than a wheel. */
  inputNoise: number;
}

export const DRIVER_PRESETS: Record<string, DriverProfile> = {
  reference: { skill: 0.985, brakeMarginM: 0, throttleHesitationS: 0.02, variability: 0.05, inputNoise: 0.004 },
  strong: { skill: 0.955, brakeMarginM: 4, throttleHesitationS: 0.1, variability: 0.25, inputNoise: 0.01 },
  club: { skill: 0.92, brakeMarginM: 11, throttleHesitationS: 0.24, variability: 0.5, inputNoise: 0.018 },
  learning: { skill: 0.87, brakeMarginM: 20, throttleHesitationS: 0.42, variability: 0.9, inputNoise: 0.03 },
};

/** Deterministic PRNG so a given seed always yields the same lap. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GenerateLapOptions {
  trackId: string;
  driver?: DriverProfile;
  seed?: number;
  /** Fuel load in kg at the start of the lap; heavier is slower. */
  fuelKg?: number;
  /** 0 = fresh, 1 = fully worn; scales available grip. */
  tyreWear?: number;
  wet?: boolean;
  lapId?: string;
}

export interface GeneratedLap {
  telemetry: LapTelemetry;
  lapTimeMs: number;
  sector1Ms: number;
  sector2Ms: number;
  sector3Ms: number;
  topSpeedKph: number;
  trackId: string;
  /** Always true. Demo Mode surfaces this to the user. */
  synthetic: true;
}

export function generateLap(opts: GenerateLapOptions): GeneratedLap | null {
  const track = TRACKS_BY_ID.get(opts.trackId);
  const geo = getTrackGeometry(opts.trackId);
  if (!track || !geo) return null;

  const driver = opts.driver ?? DRIVER_PRESETS.strong!;
  const rnd = mulberry32(opts.seed ?? 1);
  const n = geo.lengthM;
  const ds = 1;

  const fuelKg = opts.fuelKg ?? 12;
  const wear = opts.tyreWear ?? 0.1;
  const wet = opts.wet ?? false;

  const gripScale = (wet ? 0.72 : 1) * (1 - wear * 0.12);
  const mass = CAR.massKg + fuelKg;
  const aero = aeroCoefficients(track.aeroLevel);

  const latBase = CAR.latBase * gripScale * (0.88 + 0.12 * driver.skill);
  const brakeBase = CAR.brakeBase * gripScale * (0.86 + 0.14 * driver.skill);
  const latAt = (v: number) => latBase + aero.latK * gripScale * v * v;
  const brakeAt = (v: number) => brakeBase + aero.brakeK * gripScale * v * v;
  const tractionAt = (v: number) =>
    (CAR.tractionBase + aero.tractionK * v * v) * gripScale;
  const dragAt = (v: number) => (aero.dragK * v * v) / mass;

  // --- 1. per-corner target speed from curvature ----------------------------
  const vLimit = new Float32Array(n);
  // Per-corner variation, so laps differ where a real driver's laps differ.
  const cornerNoise = new Map<number, number>();
  for (const seg of geo.segments) {
    cornerNoise.set(seg.ordinal, 1 - driver.variability * 0.012 * rnd());
  }
  const segAt = (i: number) => geo.segments.find((s) => i >= s.startM && i <= s.endM);

  for (let i = 0; i < n; i++) {
    const k = Math.abs(geo.curvature[i]!);
    if (k < 1e-6) {
      vLimit[i] = CAR.topSpeedMs;
    } else {
      const r = 1 / k;
      const seg = segAt(i);
      const noise = seg ? (cornerNoise.get(seg.ordinal) ?? 1) : 1;
      // v² = r·latBase / (1 − r·latK); a non-positive denominator means the corner is
      // flat out and only top speed limits it.
      const denom = 1 - r * aero.latK * gripScale;
      const vGrip =
        denom > 0.02 ? Math.sqrt((r * latBase) / denom) : CAR.topSpeedMs;
      vLimit[i] = Math.min(CAR.topSpeedMs, vGrip * driver.skill * noise);
    }
  }

  // Smooth the limit so a driver is not asked to change speed instantaneously at an
  // arc boundary — real corners have transitions. Kept short so tight corners survive.
  smooth(vLimit, 5);

  // --- 2. backward pass: braking ------------------------------------------
  const v = new Float32Array(n);
  v.set(vLimit);
  // Two wrapped passes so the start/finish line is handled continuously.
  for (let pass = 0; pass < 2; pass++) {
    for (let step = n - 1; step >= 0; step--) {
      const i = step;
      const j = (i + 1) % n;
      const decel = brakeAt(v[j]!);
      const cap = Math.sqrt(v[j]! * v[j]! + 2 * decel * ds);
      if (v[i]! > cap) v[i] = cap;
    }
  }

  // Driver braking margin: brake earlier than the limit by a per-corner amount.
  if (driver.brakeMarginM > 0) {
    const margin = new Float32Array(n);
    margin.set(v);
    for (let i = 0; i < n; i++) {
      const seg = segAt(i);
      const extra =
        driver.brakeMarginM * (0.6 + 0.8 * (seg ? (cornerNoise.get(seg.ordinal) ?? 1) : 1));
      const j = Math.min(n - 1, i + Math.round(extra));
      margin[i] = Math.min(margin[i]!, v[j]!);
    }
    v.set(margin);
  }

  // --- 3. forward pass: power and traction limited acceleration ------------
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const p = (i - 1 + n) % n;
      const vp = Math.max(1, v[p]!);
      const powerLimited = CAR.powerW / (mass * vp);
      const accel = Math.max(0.3, Math.min(tractionAt(vp), powerLimited) - dragAt(vp));
      const cap = Math.sqrt(vp * vp + 2 * accel * ds);
      if (v[i]! > cap) v[i] = cap;
    }
  }

  // --- 4. integrate time ---------------------------------------------------
  const t = new Float32Array(n);
  let acc = 0;
  for (let i = 1; i < n; i++) {
    const vm = Math.max(2, (v[i]! + v[i - 1]!) / 2);
    acc += (ds / vm) * 1000;
    t[i] = acc;
  }

  // --- 5. derive driver inputs from the solution ---------------------------
  const throttle = new Float32Array(n);
  const brake = new Float32Array(n);
  const gear = new Float32Array(n);
  const rpm = new Float32Array(n);
  const steer = new Float32Array(n);
  const drs = new Float32Array(n);
  const ers = new Float32Array(n);
  const fuel = new Float32Array(n);
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const z = new Float32Array(n);

  let ersJ = CAR.ersCapacityJ * 0.85;
  const hesitationM = driver.throttleHesitationS * 30; // ~30 m/s at a typical exit

  for (let i = 0; i < n; i++) {
    const p = (i - 1 + n) % n;
    const dv = v[i]! - v[p]!;
    const a = (dv * ((v[i]! + v[p]!) / 2)) / ds; // m/s²

    if (a >= 0) {
      const vp = Math.max(1, v[p]!);
      const available = Math.max(
        0.3,
        Math.min(tractionAt(vp), CAR.powerW / (mass * vp)) - dragAt(vp),
      );
      throttle[i] = Math.min(1, Math.max(0, a / available));
      brake[i] = 0;
    } else {
      brake[i] = Math.min(1, Math.max(0, -a / brakeAt(Math.max(1, v[p]!))));
      throttle[i] = 0;
    }

    // Coasting on the approach to a corner where neither pedal is needed.
    if (throttle[i]! < 0.04 && brake[i]! < 0.04) {
      throttle[i] = 0;
      brake[i] = 0;
    }

    const k = geo.curvature[i]!;
    steer[i] = clamp(-1, 1, k * 55 + (rnd() - 0.5) * driver.inputNoise * 2);

    const speedKph = v[i]! * 3.6;
    const g = gearFor(speedKph);
    gear[i] = g;
    rpm[i] = rpmFor(speedKph, g);

    // DRS: only on the longest straights, above 250 km/h, and not while braking.
    const seg = segAt(i);
    drs[i] =
      seg?.kind === "straight" && seg.endM - seg.startM > 400 && speedKph > 250 && brake[i]! === 0
        ? 1
        : 0;

    // ERS: deploy under power, harvest under braking.
    const dtS = i > 0 ? (t[i]! - t[p]!) / 1000 : 0;
    if (throttle[i]! > 0.8 && ersJ > 0) ersJ -= 120_000 * dtS;
    else if (brake[i]! > 0.2) ersJ = Math.min(CAR.ersCapacityJ, ersJ + 180_000 * dtS);
    ers[i] = Math.max(0, ersJ);

    fuel[i] = fuelKg * (1 - (i / n) * 0.03);
    x[i] = geo.x[i]!;
    y[i] = geo.y[i]!;
    z[i] = 0;
  }

  // Throttle hesitation on corner exit.
  //
  // A driver does not step from zero to full throttle at the apex; they feed it in, and a
  // less confident driver feeds it in more slowly. Modelled as a smooth ramp applied after
  // every local minimum of speed, rather than as per-sample noise — noise would produce a
  // sawtooth trace that looks nothing like a real throttle channel and would poison the
  // analysis engine's throttle-reapplication metric.
  if (hesitationM > 1) {
    const ramp = Math.round(hesitationM);
    for (let i = 0; i < n; i++) {
      const prev = v[(i - 1 + n) % n]!;
      const next = v[(i + 1) % n]!;
      const isApex = v[i]! <= prev && v[i]! <= next && v[i]! < CAR.topSpeedMs * 0.8;
      if (!isApex) continue;
      for (let k = 0; k < ramp; k++) {
        const j = (i + k) % n;
        const f = k / ramp;
        const eased = f * f * (3 - 2 * f);
        throttle[j] = Math.min(throttle[j]!, 0.3 + 0.7 * eased);
      }
    }
  }

  smooth(throttle, 4);
  smooth(brake, 3);
  smooth(steer, 5);

  // Smoothing bleeds a little throttle into the first metres of a braking zone and vice
  // versa. A short overlap during a pedal transition is realistic; a large one is not, so
  // the smaller pedal is damped wherever both are meaningfully applied.
  for (let i = 0; i < n; i++) {
    if (throttle[i]! > 0.12 && brake[i]! > 0.12) {
      if (throttle[i]! >= brake[i]!) brake[i] = brake[i]! * 0.5;
      else throttle[i] = throttle[i]! * 0.5;
    }
  }

  const [s1m, s2m] = [
    Math.round(track.lengthM * track.sector1Pct),
    Math.round(track.lengthM * track.sector2Pct),
  ];
  const lapTimeMs = Math.round(t[n - 1]!);
  const sector1Ms = Math.round(t[Math.min(n - 1, s1m)]!);
  const sector2Ms = Math.round(t[Math.min(n - 1, s2m)]!) - sector1Ms;
  const sector3Ms = lapTimeMs - sector1Ms - sector2Ms;

  const channels: Partial<Record<LapChannel, Float32Array>> = {
    t,
    speed: mapArray(v, (ms) => ms * 3.6),
    throttle,
    brake,
    steer,
    gear,
    rpm,
    drs,
    ersStore: ers,
    fuel,
    x,
    y,
    z,
  };
  // Guard against a channel being added to LAP_CHANNELS without the generator learning it.
  for (const ch of LAP_CHANNELS) {
    if (!channels[ch]) channels[ch] = new Float32Array(n).fill(NaN);
  }

  let topKph = 0;
  for (let i = 0; i < n; i++) topKph = Math.max(topKph, v[i]! * 3.6);

  return {
    telemetry: {
      lapId: opts.lapId ?? "",
      gridStepM: 1,
      sampleCount: n,
      channels,
      lengthM: n - 1,
    },
    lapTimeMs,
    sector1Ms,
    sector2Ms,
    sector3Ms,
    topSpeedKph: Math.round(topKph),
    trackId: opts.trackId,
    synthetic: true,
  };
}

function gearFor(kph: number): number {
  if (kph < 60) return 1;
  if (kph < 95) return 2;
  if (kph < 130) return 3;
  if (kph < 170) return 4;
  if (kph < 210) return 5;
  if (kph < 250) return 6;
  if (kph < 290) return 7;
  return 8;
}

function rpmFor(kph: number, gear: number): number {
  const band = [0, 60, 95, 130, 170, 210, 250, 290, 340];
  const lo = band[gear - 1] ?? 0;
  const hi = band[gear] ?? 340;
  const f = Math.max(0, Math.min(1, (kph - lo) / Math.max(1, hi - lo)));
  return Math.round(CAR.minRpm + (CAR.maxRpm - CAR.minRpm) * (0.55 + 0.45 * f));
}

function clamp(lo: number, hi: number, v: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function mapArray(src: Float32Array, fn: (v: number) => number): Float32Array {
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = fn(src[i]!);
  return out;
}

/** Circular box blur — the lap is a loop, so the filter must wrap. */
function smooth(arr: Float32Array, radius: number): void {
  if (radius < 1) return;
  const n = arr.length;
  const copy = Float32Array.from(arr);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += copy[(i + k + n) % n]!;
    arr[i] = sum / (radius * 2 + 1);
  }
}
