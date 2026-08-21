/**
 * Bridge ⇄ server wire protocol.
 *
 * Shared by `@apexlab/bridge` and the ingest endpoint so the two cannot drift. Control
 * messages are JSON; telemetry frames are sent as a compact binary payload because at
 * 60 Hz the JSON overhead is the dominant cost.
 *
 * Frame binary layout (little-endian), 1 + 4 + N*4 bytes:
 *   0  u8    message type (0x01 = frame batch)
 *   1  u16   frame count
 *   3  u8    channel count
 *   4  ...   channel ids (u8 each, index into WIRE_CHANNELS)
 *   ...      per frame: f32 per channel, in the declared order
 */

export const WIRE_VERSION = 1;

export const WIRE_CHANNELS = [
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
  "ersStore",
  "fuel",
  "x",
  "y",
  "z",
  "sector",
  "position",
  "flags",
] as const;

export type WireChannel = (typeof WIRE_CHANNELS)[number];

export const WIRE_MSG_FRAMES = 0x01;

/** Bit positions inside the packed `flags` float. */
export const FLAG_BITS = {
  inPit: 1,
  offTrack: 2,
  lapInvalidated: 4,
  drsAllowed: 8,
  paused: 16,
} as const;

// --------------------------------------------------------- control messages --

export type BridgeToServer =
  | {
      type: "hello";
      wireVersion: number;
      bridgeVersion: string;
      deviceToken: string;
      os: string;
      udpPort: number;
    }
  | { type: "session_start"; sessionUid: string; descriptor: unknown }
  | { type: "session_end"; sessionUid: string }
  | {
      type: "lap_complete";
      sessionUid: string;
      lapNumber: number;
      completion: unknown;
      /** base64 of the packed lap blob (see codec.ts), gzip applied by the transport. */
      telemetry: string | null;
    }
  | { type: "race_result"; sessionUid: string; result: unknown }
  | { type: "heartbeat"; packetRateHz: number; framesSent: number; droppedFrames: number }
  | { type: "log"; level: "info" | "warn" | "error"; message: string };

export type ServerToBridge =
  | { type: "welcome"; deviceId: string; userId: string; displayName: string; rotatedToken?: string }
  | { type: "error"; code: BridgeErrorCode; message: string; fatal: boolean }
  | { type: "ack"; of: string }
  | { type: "config"; sampleRateHz: number; sendWorldPosition: boolean }
  | { type: "ping" };

export type BridgeErrorCode =
  | "invalid_token"
  | "token_revoked"
  | "wire_version_mismatch"
  | "rate_limited"
  | "unsupported_game"
  | "storage_quota_exceeded"
  | "internal";

// ------------------------------------------------------------ frame packing --

export interface WireFrame {
  values: Float32Array; // length === channels.length
}

export function packFrames(
  channels: readonly WireChannel[],
  frames: readonly Float32Array[],
): Uint8Array {
  const c = channels.length;
  const header = 4 + c;
  const buf = new ArrayBuffer(header + frames.length * c * 4);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);

  dv.setUint8(0, WIRE_MSG_FRAMES);
  dv.setUint16(1, frames.length, true);
  dv.setUint8(3, c);
  for (let i = 0; i < c; i++) u8[4 + i] = WIRE_CHANNELS.indexOf(channels[i]!);

  let off = header;
  for (const f of frames) {
    for (let i = 0; i < c; i++) {
      dv.setFloat32(off, f[i] ?? NaN, true);
      off += 4;
    }
  }
  return u8;
}

export interface UnpackedFrames {
  channels: WireChannel[];
  frames: Float32Array[];
}

export function unpackFrames(bytes: Uint8Array): UnpackedFrames {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint8(0) !== WIRE_MSG_FRAMES) throw new Error("apexlab: unknown wire message");
  const count = dv.getUint16(1, true);
  const c = dv.getUint8(3);
  const channels: WireChannel[] = [];
  for (let i = 0; i < c; i++) {
    const idx = bytes[4 + i]!;
    const ch = WIRE_CHANNELS[idx];
    if (!ch) throw new Error(`apexlab: unknown wire channel id ${idx}`);
    channels.push(ch);
  }
  let off = 4 + c;
  const frames: Float32Array[] = [];
  for (let f = 0; f < count; f++) {
    const values = new Float32Array(c);
    for (let i = 0; i < c; i++) {
      values[i] = dv.getFloat32(off, true);
      off += 4;
    }
    frames.push(values);
  }
  return { channels, frames };
}

export function packFlags(flags: {
  inPit: boolean;
  offTrack: boolean;
  lapInvalidated: boolean;
  drsAllowed: boolean;
  paused: boolean;
}): number {
  let v = 0;
  if (flags.inPit) v |= FLAG_BITS.inPit;
  if (flags.offTrack) v |= FLAG_BITS.offTrack;
  if (flags.lapInvalidated) v |= FLAG_BITS.lapInvalidated;
  if (flags.drsAllowed) v |= FLAG_BITS.drsAllowed;
  if (flags.paused) v |= FLAG_BITS.paused;
  return v;
}

export function unpackFlags(v: number) {
  return {
    inPit: (v & FLAG_BITS.inPit) !== 0,
    offTrack: (v & FLAG_BITS.offTrack) !== 0,
    lapInvalidated: (v & FLAG_BITS.lapInvalidated) !== 0,
    drsAllowed: (v & FLAG_BITS.drsAllowed) !== 0,
    paused: (v & FLAG_BITS.paused) !== 0,
  };
}

/** What the browser receives over SSE during a live session. */
export interface LiveFramePayload {
  sessionId: string;
  t: number;
  lap: number | null;
  distance: number | null;
  lapDistancePct: number | null;
  speed: number | null;
  throttle: number | null;
  brake: number | null;
  gear: number | null;
  rpm: number | null;
  drs: boolean | null;
  steer: number | null;
  sector: 1 | 2 | 3 | null;
  position: number | null;
  currentLapMs: number | null;
  bestLapMs: number | null;
  deltaMs: number | null;
}
