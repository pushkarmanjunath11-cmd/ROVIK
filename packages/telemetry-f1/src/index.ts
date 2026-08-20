/**
 * @apexlab/telemetry-f1 — F1 23/24/25 UDP adapter.
 *
 * Registering the adapter is all the rest of the platform needs to support the title.
 */
export * from "./spec";
export * from "./reader";
export * from "./packets";
export * from "./adapter";
export * from "./writer";

import { registerAdapter } from "@apexlab/telemetry-core";
import { F1Adapter } from "./adapter";

let registered = false;

/** Idempotent — safe to call from both the server and the bridge. */
export function registerF1Adapters(): void {
  if (registered) return;
  registerAdapter(new F1Adapter({ gameId: "f1-25" }));
  registered = true;
}
