/**
 * Channel layout for the per-lap columnar blob.
 *
 * A lap is stored as N channels of Float32, each of `sampleCount` values, all sampled
 * on the SAME distance grid (index i == i * gridStepM metres from the start line).
 * Because two laps of different durations share a grid, comparing them is an array
 * operation with no alignment step. That is the whole trick — see ARCHITECTURE §3.4.
 *
 * NaN encodes "channel not available at this sample". Consumers must check.
 */

export const LAP_CHANNELS = [
  "t", // ms since lap start — the channel every delta calculation is built on
  "speed", // km/h
  "throttle", // 0..1
  "brake", // 0..1
  "steer", // -1..1
  "gear", // -1..8
  "rpm",
  "drs", // 0 | 1
  "ersStore", // joules
  "fuel", // kg
  "x", // world position, metres
  "y",
  "z",
] as const;

export type LapChannel = (typeof LAP_CHANNELS)[number];

export const CHANNEL_INDEX: Readonly<Record<LapChannel, number>> = Object.freeze(
  Object.fromEntries(LAP_CHANNELS.map((c, i) => [c, i])) as Record<LapChannel, number>,
);

export interface ChannelMeta {
  key: LapChannel;
  label: string;
  unit: string;
  /** Fixed axis domain, or null to autoscale. */
  domain: readonly [number, number] | null;
  decimals: number;
  /** Step-interpolate instead of linear (gear, drs). */
  step: boolean;
}

export const CHANNEL_META: Readonly<Record<LapChannel, ChannelMeta>> = Object.freeze({
  t: { key: "t", label: "Time", unit: "ms", domain: null, decimals: 0, step: false },
  speed: { key: "speed", label: "Speed", unit: "km/h", domain: [0, 360], decimals: 0, step: false },
  throttle: { key: "throttle", label: "Throttle", unit: "%", domain: [0, 1], decimals: 0, step: false },
  brake: { key: "brake", label: "Brake", unit: "%", domain: [0, 1], decimals: 0, step: false },
  steer: { key: "steer", label: "Steering", unit: "", domain: [-1, 1], decimals: 2, step: false },
  gear: { key: "gear", label: "Gear", unit: "", domain: [-1, 8], decimals: 0, step: true },
  rpm: { key: "rpm", label: "RPM", unit: "rpm", domain: [0, 15000], decimals: 0, step: false },
  drs: { key: "drs", label: "DRS", unit: "", domain: [0, 1], decimals: 0, step: true },
  ersStore: { key: "ersStore", label: "ERS", unit: "%", domain: [0, 4e6], decimals: 0, step: false },
  fuel: { key: "fuel", label: "Fuel", unit: "kg", domain: null, decimals: 2, step: false },
  x: { key: "x", label: "Pos X", unit: "m", domain: null, decimals: 1, step: false },
  y: { key: "y", label: "Pos Y", unit: "m", domain: null, decimals: 1, step: false },
  z: { key: "z", label: "Pos Z", unit: "m", domain: null, decimals: 1, step: false },
});

/** Channels a user can plot. Position channels feed the map, not the graph stack. */
export const PLOTTABLE_CHANNELS: readonly LapChannel[] = [
  "speed",
  "throttle",
  "brake",
  "gear",
  "steer",
  "rpm",
  "drs",
  "ersStore",
];

/** A lap resampled onto a distance grid. This is the unit of analysis. */
export interface LapTelemetry {
  lapId: string;
  gridStepM: number;
  sampleCount: number;
  /** Channel key → values, length === sampleCount. */
  channels: Partial<Record<LapChannel, Float32Array>>;
  /** Total lap distance covered by the grid. */
  lengthM: number;
}

export function channelAt(lap: LapTelemetry, ch: LapChannel, index: number): number | null {
  const arr = lap.channels[ch];
  if (!arr) return null;
  const v = arr[index];
  if (v === undefined || Number.isNaN(v)) return null;
  return v;
}

/** Distance in metres represented by sample `index`. */
export function distanceAt(lap: LapTelemetry, index: number): number {
  return index * lap.gridStepM;
}

/** Nearest sample index for a distance in metres, clamped into range. */
export function indexAtDistance(lap: LapTelemetry, metres: number): number {
  const i = Math.round(metres / lap.gridStepM);
  return Math.max(0, Math.min(lap.sampleCount - 1, i));
}
