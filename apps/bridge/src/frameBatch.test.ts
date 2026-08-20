import { describe, expect, it } from "vitest";

import { EMPTY_FLAGS, unpackFrames, type TelemetryFrame } from "@apexlab/telemetry-core";
import { buildFrameBatch, LIVE_WIRE_CHANNELS } from "./frameBatch";

function frame(overrides: Partial<TelemetryFrame> = {}): TelemetryFrame {
  return {
    t: 0,
    lap: 1,
    distance: 100,
    lapDistancePct: 0.1,
    speed: 250,
    throttle: 1,
    brake: 0,
    steer: 0.1,
    gear: 6,
    rpm: 11000,
    drs: true,
    ersMode: null,
    ersStoreJoules: null,
    ersDeployedThisLap: null,
    fuelKg: null,
    fuelRemainingLaps: null,
    tyreCompound: null,
    tyreAgeLaps: null,
    tyreTempC: null,
    tyreWearPct: null,
    brakeTempC: null,
    worldPos: [10, 20, 30],
    yaw: null,
    sector: 2,
    trackPosition: 1,
    weather: null,
    airTempC: null,
    trackTempC: null,
    flags: { ...EMPTY_FLAGS, inPit: true },
    ...overrides,
  };
}

describe("buildFrameBatch", () => {
  it("round-trips every declared channel through pack/unpack", () => {
    const frames = [frame({ t: 0 }), frame({ t: 33, speed: 251 }), frame({ t: 66, speed: 252 })];
    const bytes = buildFrameBatch(frames);
    const decoded = unpackFrames(bytes);

    expect(decoded.channels).toEqual(LIVE_WIRE_CHANNELS);
    expect(decoded.frames).toHaveLength(3);

    const iSpeed = decoded.channels.indexOf("speed");
    expect(decoded.frames[0]![iSpeed]).toBeCloseTo(250, 3);
    expect(decoded.frames[1]![iSpeed]).toBeCloseTo(251, 3);
    expect(decoded.frames[2]![iSpeed]).toBeCloseTo(252, 3);
  });

  it("encodes booleans and flags as measured numbers, not invented ones", () => {
    const bytes = buildFrameBatch([frame({ drs: true, flags: { ...EMPTY_FLAGS, inPit: true } })]);
    const decoded = unpackFrames(bytes);
    const iDrs = decoded.channels.indexOf("drs");
    const iFlags = decoded.channels.indexOf("flags");
    expect(decoded.frames[0]![iDrs]).toBe(1);
    expect(decoded.frames[0]![iFlags]).toBe(1); // FLAG_BITS.inPit
  });

  it("encodes an absent channel value as NaN rather than zero", () => {
    const bytes = buildFrameBatch([frame({ rpm: null })]);
    const decoded = unpackFrames(bytes);
    const iRpm = decoded.channels.indexOf("rpm");
    expect(Number.isNaN(decoded.frames[0]![iRpm])).toBe(true);
  });

  it("supports an arbitrary channel subset", () => {
    const bytes = buildFrameBatch([frame()], ["t", "speed"]);
    const decoded = unpackFrames(bytes);
    expect(decoded.channels).toEqual(["t", "speed"]);
  });

  it("produces an empty-but-valid batch for zero frames", () => {
    const bytes = buildFrameBatch([]);
    const decoded = unpackFrames(bytes);
    expect(decoded.frames).toHaveLength(0);
  });
});
