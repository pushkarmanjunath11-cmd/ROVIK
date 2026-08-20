/**
 * Packs a resampled lap for the `lap_complete` message. The wire transport carries the raw
 * `packLap` bytes base64-encoded — no gzip on this hop (the server applies that only when
 * it persists the blob to Postgres), matching what `apps/web/src/lib/telemetry/hub.ts`
 * decodes with a direct `unpackLap` call.
 */

import { packLap, type LapTelemetry } from "@apexlab/telemetry-core";

export function encodeLapBlob(lap: LapTelemetry): string {
  return Buffer.from(packLap(lap)).toString("base64");
}
