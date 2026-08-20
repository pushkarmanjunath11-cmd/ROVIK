/**
 * @apexlab/sim — synthetic telemetry.
 *
 * The browser-safe entry point. `@apexlab/sim/udp` additionally pulls in node:dgram and
 * must only be imported from the bridge, the CLI or server-side code.
 */
export * from "./lapModel";
export * from "./demo";
