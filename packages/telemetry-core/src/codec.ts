/**
 * Binary codec for the per-lap columnar blob.
 *
 * Layout (little-endian):
 *   0  u32   magic 0x4C58_5041 ("APXL")
 *   4  u8    schema version
 *   5  u8    channel count
 *   6  u16   reserved
 *   8  f32   grid step, metres
 *   12 u32   sample count
 *   16 ...   channel table: u8 name length + ascii name, per channel
 *   ...      f32 arrays, one per channel, in table order
 *
 * Compression is applied by the caller (gzip on the server, DecompressionStream in the
 * browser) so this module stays dependency-free and isomorphic.
 */

import { LAP_CHANNELS, type LapChannel, type LapTelemetry } from "./channels";

const MAGIC = 0x4c585041;
export const BLOB_SCHEMA_VERSION = 1;

export function packLap(lap: LapTelemetry): Uint8Array {
  const keys = (Object.keys(lap.channels) as LapChannel[]).filter(
    (k) => LAP_CHANNELS.includes(k) && lap.channels[k],
  );
  let tableBytes = 0;
  for (const k of keys) tableBytes += 1 + k.length;

  const headerBytes = 16 + tableBytes;
  const padded = headerBytes + ((4 - (headerBytes % 4)) % 4);
  const total = padded + keys.length * lap.sampleCount * 4;

  const buf = new ArrayBuffer(total);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);

  dv.setUint32(0, MAGIC, true);
  dv.setUint8(4, BLOB_SCHEMA_VERSION);
  dv.setUint8(5, keys.length);
  dv.setUint16(6, 0, true);
  dv.setFloat32(8, lap.gridStepM, true);
  dv.setUint32(12, lap.sampleCount, true);

  let off = 16;
  for (const k of keys) {
    dv.setUint8(off, k.length);
    off += 1;
    for (let i = 0; i < k.length; i++) u8[off + i] = k.charCodeAt(i);
    off += k.length;
  }
  off = padded;

  for (const k of keys) {
    const src = lap.channels[k]!;
    const dst = new Float32Array(buf, off, lap.sampleCount);
    dst.set(src.subarray(0, lap.sampleCount));
    off += lap.sampleCount * 4;
  }
  return u8;
}

export function unpackLap(bytes: Uint8Array, lapId = ""): LapTelemetry {
  const buf =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer
      : bytes.slice().buffer;
  const dv = new DataView(buf);

  if (dv.getUint32(0, true) !== MAGIC) throw new Error("apexlab: not a lap blob");
  const version = dv.getUint8(4);
  if (version !== BLOB_SCHEMA_VERSION) {
    throw new Error(`apexlab: unsupported lap blob version ${version}`);
  }
  const channelCount = dv.getUint8(5);
  const gridStepM = dv.getFloat32(8, true);
  const sampleCount = dv.getUint32(12, true);

  let off = 16;
  const keys: LapChannel[] = [];
  const u8 = new Uint8Array(buf);
  for (let c = 0; c < channelCount; c++) {
    const len = dv.getUint8(off);
    off += 1;
    let name = "";
    for (let i = 0; i < len; i++) name += String.fromCharCode(u8[off + i]!);
    off += len;
    keys.push(name as LapChannel);
  }
  off = off + ((4 - (off % 4)) % 4);

  const channels: Partial<Record<LapChannel, Float32Array>> = {};
  for (const k of keys) {
    channels[k] = new Float32Array(buf.slice(off, off + sampleCount * 4));
    off += sampleCount * 4;
  }

  return {
    lapId,
    gridStepM,
    sampleCount,
    channels,
    lengthM: (sampleCount - 1) * gridStepM,
  };
}

/** Byte size a lap will occupy uncompressed — used for storage quota accounting. */
export function estimateLapBytes(lap: LapTelemetry): number {
  return Object.keys(lap.channels).length * lap.sampleCount * 4 + 64;
}
