import { describe, expect, it } from "vitest";

import { TelemetryResolver } from "./resolvers";
import type { ResolvedLap } from "./resolvers";
import type { LapCompletion, ParsedPacket, RaceResultData } from "./types";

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

describe("TelemetryResolver — lap completion", () => {
  const completion: LapCompletion = {
    lapNumber: 1,
    lapTimeMs: 76_333,
    sector1Ms: 25_000,
    sector2Ms: 26_000,
    sector3Ms: 25_333,
    validity: "valid",
    tyreCompound: "soft",
    tyreAgeLaps: 1,
  };

  /**
   * Reproduces a real bug found by running the full stack against a live database: the
   * F1 adapter reports the new lap number and the explicit completion on the *same*
   * packet. The frame-merge's "distance reset" fallback used to fire first on that same
   * packet, emptying lapFrames before the explicit completion below it ran — so every
   * lap landed in the DB as "unverified" with null sector times, discarding validity and
   * sector data the game actually reported.
   */
  it("uses the explicit completion, not the null fallback, when both arrive on the lap-transition packet", () => {
    const completed: ResolvedLap[] = [];
    const resolver = new TelemetryResolver(
      { onLapComplete: (lap) => completed.push(lap) },
      { minFramesPerLap: 2 },
    );

    resolver.ingest({ kind: "0", sessionUid: "session-1", frame: { t: 0, lap: 1 } });
    resolver.ingest({ kind: "0", sessionUid: "session-1", frame: { t: 100, lap: 1 } });
    // Same packet: frame reports lap 2 AND carries the explicit completion for lap 1.
    resolver.ingest({
      kind: "0",
      sessionUid: "session-1",
      frame: { t: 200, lap: 2 },
      lapCompleted: completion,
    });

    expect(completed).toHaveLength(1);
    expect(completed[0]!.completion).toEqual(completion);
    expect(completed[0]!.completion.validity).toBe("valid");
    expect(completed[0]!.completion.sector1Ms).toBe(25_000);
  });

  it("still cuts the lap on a bare distance reset when no explicit completion arrives", () => {
    const completed: ResolvedLap[] = [];
    const resolver = new TelemetryResolver(
      { onLapComplete: (lap) => completed.push(lap) },
      { minFramesPerLap: 2 },
    );

    resolver.ingest({ kind: "0", sessionUid: "session-1", frame: { t: 0, lap: 1 } });
    resolver.ingest({ kind: "0", sessionUid: "session-1", frame: { t: 100, lap: 1 } });
    resolver.ingest({ kind: "0", sessionUid: "session-1", frame: { t: 200, lap: 2 } });

    expect(completed).toHaveLength(1);
    expect(completed[0]!.completion.validity).toBe("unverified");
    expect(completed[0]!.completion.sector1Ms).toBeNull();
  });
});
