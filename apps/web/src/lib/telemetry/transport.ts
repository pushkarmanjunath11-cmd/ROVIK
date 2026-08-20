import { packLap, unpackLap, type LapTelemetry } from "@apexlab/telemetry-core";

/**
 * Lap transport between server and client.
 *
 * A lap is thirteen Float32Arrays; sending it as JSON would be roughly 8× larger and
 * would cost a parse of ~90 000 numbers on the main thread. Instead the same binary
 * format used for storage is base64'd into the RSC payload and decoded once into typed
 * arrays the canvas renderer can use directly.
 */
export function encodeLap(lap: LapTelemetry): string {
  const bytes = packLap(lap);
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

export function decodeLap(encoded: string, lapId = ""): LapTelemetry {
  let bytes: Uint8Array;
  if (typeof Buffer !== "undefined") {
    bytes = new Uint8Array(Buffer.from(encoded, "base64"));
  } else {
    const binary = atob(encoded);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  }
  return unpackLap(bytes, lapId);
}

export function encodeFloats(values: Float32Array): string {
  const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

export function decodeFloats(encoded: string): Float32Array {
  let bytes: Uint8Array;
  if (typeof Buffer !== "undefined") {
    bytes = new Uint8Array(Buffer.from(encoded, "base64"));
  } else {
    const binary = atob(encoded);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  }
  // The base64 decode may not be 4-byte aligned in its backing buffer.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Float32Array(copy.buffer);
}
