/**
 * @apexlab/telemetry-core
 *
 * Game-agnostic telemetry types, storage codec, and the analysis engine.
 * Zero runtime dependencies — this package is consumed by the Next.js server, the
 * browser bundle, the bridge CLI and (later) the React Native app.
 */

export * from "./types";
export * from "./channels";
export * from "./codec";
export * from "./resample";
export * from "./registry";
export * from "./resolvers";
export * from "./wire";
export * from "./format";

export * from "./catalog/geometry";
export * from "./catalog/tracks";

export * from "./analysis/delta";
export * from "./analysis/idealLap";
export * from "./analysis/score";
export * from "./analysis/insights";
export * from "./analysis/coach";
export * from "./analysis/setup";
export * from "./analysis/standings";
