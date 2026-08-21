import { describe, expect, it } from "vitest";

import { TelemetryResolver } from "./resolvers";
import type { ParsedPacket, RaceResultData } from "./types";

/**
 * Scoped to the resolver behaviour added alongside the race-classification feature —
 * resolvers.ts otherwise has no dedicated test file, and backfilling full coverage for
 * pre-existing session/lap resolution is a separate task from what this change touches.
 */
describe("TelemetryResolver — race results", () => {
  const raceResult: RaceResultData = {
    position: 2,
    gridPosition: 1,
    numLaps: 30,
    points: 18,
    numPitStops: 1,
    resultStatus: "finished",
    bestLapTimeMs: 71_600,
    totalRaceTimeSec: 2103,
    penaltiesTimeSec: 0,
    fastestLapInField: false,
    fieldSize: 20,
  };

  it("forwards a race result to onRaceResult with the session's uid", () => {
    let received: { result: RaceResultData; sessionUid: string } | null = null;
    const resolver = new TelemetryResolver({
      onRaceResult: (result, sessionUid) => {
        received = { result, sessionUid };
      },
    });

    const packet: ParsedPacket = { kind: "8", sessionUid: "session-1", raceResult };
    resolver.ingest(packet);

    expect(received).not.toBeNull();
    expect(received!.sessionUid).toBe("session-1");
    expect(received!.result).toEqual(raceResult);
  });

  it("does not fire onRaceResult for a packet that carries no race result", () => {
    let fired = false;
    const resolver = new TelemetryResolver({ onRaceResult: () => (fired = true) });
    resolver.ingest({ kind: "0", sessionUid: "session-1" });
    expect(fired).toBe(false);
  });

  it("does not throw when onRaceResult is not supplied", () => {
    const resolver = new TelemetryResolver({});
    expect(() => resolver.ingest({ kind: "8", sessionUid: "session-1", raceResult })).not.toThrow();
  });
});
