/**
 * Turns normalised `TelemetryFrame`s into the compact binary batches the wire protocol
 * carries to the server (`packages/telemetry-core/src/wire.ts`). Kept separate from the
 * UDP/session plumbing so the encoding itself is unit-testable without a socket.
 */

import {
  packFlags,
  packFrames,
  WIRE_CHANNELS,
  type TelemetryFrame,
  type WireChannel,
} from "@apexlab/telemetry-core";

/** Everything the live view needs; excludes lap-analysis-only channels like fuel/ERS. */
export const LIVE_WIRE_CHANNELS: readonly WireChannel[] = [
  "t",
  "lap",
  "distance",
  "speed",
  "throttle",
  "brake",
  "steer",
  "gear",
  "rpm",
  "drs",
  "sector",
  "position",
  "flags",
];

function frameToWireValues(f: TelemetryFrame, channels: readonly WireChannel[]): Float32Array {
  const out = new Float32Array(channels.length);
  for (let i = 0; i < channels.length; i++) {
    const ch = channels[i]!;
    out[i] = wireValue(f, ch);
  }
  return out;
}

function wireValue(f: TelemetryFrame, ch: WireChannel): number {
  switch (ch) {
    case "t":
      return f.t;
    case "lap":
      return f.lap ?? NaN;
    case "distance":
      return f.distance ?? NaN;
    case "speed":
      return f.speed ?? NaN;
    case "throttle":
      return f.throttle ?? NaN;
    case "brake":
      return f.brake ?? NaN;
    case "steer":
      return f.steer ?? NaN;
    case "gear":
      return f.gear ?? NaN;
    case "rpm":
      return f.rpm ?? NaN;
    case "drs":
      return f.drs ? 1 : 0;
    case "ersStore":
      return f.ersStoreJoules ?? NaN;
    case "fuel":
      return f.fuelKg ?? NaN;
    case "x":
      return f.worldPos?.[0] ?? NaN;
    case "y":
      return f.worldPos?.[1] ?? NaN;
    case "z":
      return f.worldPos?.[2] ?? NaN;
    case "sector":
      return f.sector ?? NaN;
    case "position":
      return f.trackPosition ?? NaN;
    case "flags":
      return packFlags(f.flags);
    default: {
      const exhaustive: never = ch;
      throw new Error(`apexlab/bridge: unhandled wire channel ${String(exhaustive)}`);
    }
  }
}

/** Encode a batch of frames for `ws.send(bytes, { binary: true })`. */
export function buildFrameBatch(
  frames: readonly TelemetryFrame[],
  channels: readonly WireChannel[] = LIVE_WIRE_CHANNELS,
): Uint8Array {
  const values = frames.map((f) => frameToWireValues(f, channels));
  return packFrames(channels, values);
}

export { WIRE_CHANNELS };
