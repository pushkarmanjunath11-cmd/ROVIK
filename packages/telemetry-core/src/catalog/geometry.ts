/**
 * Track geometry model.
 *
 * A circuit is described as a chain of straights and constant-radius arcs. From that
 * single description APEXLAB derives everything it needs:
 *
 *   • the centreline polyline, for the track map
 *   • corner start / apex / exit distances, for segment-level loss attribution
 *   • a physically-motivated apex speed (v = sqrt(a_lat · r)), for the simulator
 *
 * The builder normalises two things so hand-written definitions stay easy to author:
 *   1. straight lengths are scaled so the lap totals the circuit's real length
 *   2. arc angles are nudged so the heading closes to exactly 360°, then any residual
 *      position error is removed linearly along the lap
 *
 * These are first-party approximations of circuit layouts, not surveyed data. They are
 * accurate enough for corner indexing and for generating clearly-labelled demo laps.
 */

export interface StraightElement {
  type: "straight";
  length: number;
  label?: string;
}

export interface ArcElement {
  type: "arc";
  radius: number;
  /** Degrees. Positive turns right, negative turns left. */
  angle: number;
  label: string;
  /** Optional grouping, e.g. a chicane made of two arcs. */
  group?: string;
  banking?: number;
}

export type PathElement = StraightElement | ArcElement;

export interface TrackSegment {
  ordinal: number;
  label: string;
  kind: "corner" | "straight" | "chicane" | "complex";
  startM: number;
  endM: number;
  apexM: number | null;
  radius: number | null;
  /** Physically plausible apex speed in km/h for a modern F1 car. */
  apexSpeedKph: number | null;
  sector: 1 | 2 | 3;
}

export interface TrackGeometry {
  /** Centreline points, one per metre of lap distance. */
  x: Float32Array;
  y: Float32Array;
  /** Heading in radians at each metre. */
  heading: Float32Array;
  /** Signed curvature (1/radius, positive = right) at each metre. */
  curvature: Float32Array;
  lengthM: number;
  segments: TrackSegment[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

/** Peak sustained lateral acceleration of a modern F1 car, m/s². ~4.6 g. */
export const LATERAL_G = 45.0;
/** Speed a corner of this radius can be taken at, km/h, capped at car top speed. */
export function apexSpeedFor(radius: number): number {
  const ms = Math.sqrt(LATERAL_G * radius);
  return Math.min(340, ms * 3.6);
}

export interface BuildOptions {
  lengthM: number;
  sector1Pct?: number;
  sector2Pct?: number;
  /** +1 clockwise, -1 anticlockwise. */
  direction?: 1 | -1;
}

export function buildTrackGeometry(
  path: readonly PathElement[],
  opts: BuildOptions,
): TrackGeometry {
  const direction = opts.direction ?? 1;
  const s1 = opts.sector1Pct ?? 0.33;
  const s2 = opts.sector2Pct ?? 0.66;

  // --- 1. scale straights so the lap totals the real circuit length ----------
  const arcLen = (a: ArcElement) => (a.radius * Math.abs(a.angle) * Math.PI) / 180;
  let arcTotal = 0;
  let straightTotal = 0;
  for (const el of path) {
    if (el.type === "arc") arcTotal += arcLen(el);
    else straightTotal += el.length;
  }
  const straightScale =
    straightTotal > 0 ? Math.max(0.05, (opts.lengthM - arcTotal) / straightTotal) : 1;

  // --- 2. nudge angles so heading closes to a full turn ----------------------
  let angleTotal = 0;
  let absTotal = 0;
  for (const el of path) {
    if (el.type === "arc") {
      angleTotal += el.angle;
      absTotal += Math.abs(el.angle);
    }
  }
  const residual = 360 * direction - angleTotal;
  const angleAdjust = absTotal > 0 ? residual / absTotal : 0;

  // --- 3. walk the path one metre at a time ---------------------------------
  const n = Math.round(opts.lengthM) + 1;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const heading = new Float32Array(n);
  const curvature = new Float32Array(n);
  const segments: TrackSegment[] = [];

  let px = 0;
  let py = 0;
  let th = 0; // radians, 0 = +Y (north)
  let d = 0;
  let ordinal = 0;

  const sectorFor = (dist: number): 1 | 2 | 3 =>
    dist < opts.lengthM * s1 ? 1 : dist < opts.lengthM * s2 ? 2 : 3;

  const emit = (upto: number, kappa: number) => {
    while (d < upto && d <= opts.lengthM) {
      const i = Math.round(d);
      if (i < n) {
        x[i] = px;
        y[i] = py;
        heading[i] = th;
        curvature[i] = kappa;
      }
      px += Math.sin(th);
      py += Math.cos(th);
      th += kappa;
      d += 1;
    }
  };

  for (const el of path) {
    const start = d;
    if (el.type === "straight") {
      const len = el.length * straightScale;
      emit(start + len, 0);
      if (len > 120) {
        segments.push({
          ordinal: ordinal++,
          label: el.label ?? "",
          kind: "straight",
          startM: Math.round(start),
          endM: Math.round(Math.min(d, opts.lengthM)),
          apexM: null,
          radius: null,
          apexSpeedKph: null,
          sector: sectorFor(start),
        });
      }
    } else {
      const angle = el.angle + Math.abs(el.angle) * angleAdjust;
      const len = (el.radius * Math.abs(angle) * Math.PI) / 180;
      const kappa = (Math.sign(angle) * 1) / el.radius;
      emit(start + len, kappa);
      segments.push({
        ordinal: ordinal++,
        label: el.label,
        kind: el.group ? "complex" : "corner",
        startM: Math.round(start),
        endM: Math.round(Math.min(d, opts.lengthM)),
        apexM: Math.round(Math.min(start + len / 2, opts.lengthM)),
        radius: el.radius,
        apexSpeedKph: Math.round(apexSpeedFor(el.radius)),
        sector: sectorFor(start),
      });
    }
  }
  // pad any remainder
  emit(opts.lengthM + 1, 0);

  // Name unlabelled straights after the corner they lead into. "Run to Tarzanbocht"
  // reads far better in a loss-attribution table than "Straight 7".
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (seg.kind !== "straight" || seg.label) continue;
    let next: TrackSegment | undefined;
    for (let j = i + 1; j < segments.length; j++) {
      if (segments[j]!.kind !== "straight") {
        next = segments[j];
        break;
      }
    }
    next ??= segments.find((s) => s.kind !== "straight");
    seg.label = next ? `Run to ${next.label}` : "Straight";
  }

  // --- 4. remove residual position error linearly along the lap -------------
  const ex = x[0]! - x[n - 1]!;
  const ey = y[0]! - y[n - 1]!;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    x[i] = x[i]! + ex * f;
    y[i] = y[i]! + ey * f;
  }

  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, x[i]!);
    maxX = Math.max(maxX, x[i]!);
    minY = Math.min(minY, y[i]!);
    maxY = Math.max(maxY, y[i]!);
  }

  return {
    x,
    y,
    heading,
    curvature,
    lengthM: opts.lengthM,
    segments,
    bounds: { minX, maxX, minY, maxY },
  };
}
