import { describe, expect, it } from "vitest";

import { computeStandingDelta, isDnfStatus, type PointsSystem } from "./standings";
import type { RaceResultData } from "../types";

// Matches the actual default seeded in packages/db/migrations/0005_social.sql.
const F1_POINTS: PointsSystem = {
  "1": 25, "2": 18, "3": 15, "4": 12, "5": 10,
  "6": 8, "7": 6, "8": 4, "9": 2, "10": 1,
  fastestLap: 1,
};

function result(overrides: Partial<RaceResultData> = {}): RaceResultData {
  return {
    position: 5,
    gridPosition: 5,
    numLaps: 30,
    points: 0, // the game's own in-race points tally — unused by this module
    numPitStops: 1,
    resultStatus: "finished",
    bestLapTimeMs: 71_500,
    totalRaceTimeSec: 2100,
    penaltiesTimeSec: 0,
    fastestLapInField: false,
    fieldSize: 20,
    ...overrides,
  };
}

describe("isDnfStatus", () => {
  it("treats finished/active/invalid/inactive as not a DNF", () => {
    expect(isDnfStatus("finished")).toBe(false);
    expect(isDnfStatus("active")).toBe(false);
    expect(isDnfStatus("invalid")).toBe(false);
    expect(isDnfStatus("inactive")).toBe(false);
  });

  it("treats dnf/disqualified/retired/not_classified as a DNF", () => {
    expect(isDnfStatus("dnf")).toBe(true);
    expect(isDnfStatus("disqualified")).toBe(true);
    expect(isDnfStatus("retired")).toBe(true);
    expect(isDnfStatus("not_classified")).toBe(true);
  });
});

describe("computeStandingDelta", () => {
  it("awards points from the league's own points system by finishing position", () => {
    const delta = computeStandingDelta(result({ position: 3 }), F1_POINTS);
    expect(delta.points).toBe(15);
    expect(delta.podiums).toBe(1);
    expect(delta.wins).toBe(0);
  });

  it("awards zero points for a position the points system does not list", () => {
    const delta = computeStandingDelta(result({ position: 15 }), F1_POINTS);
    expect(delta.points).toBe(0);
  });

  it("counts a win only at position 1", () => {
    expect(computeStandingDelta(result({ position: 1 }), F1_POINTS).wins).toBe(1);
    expect(computeStandingDelta(result({ position: 2 }), F1_POINTS).wins).toBe(0);
  });

  it("counts a podium for positions 1 through 3", () => {
    for (const position of [1, 2, 3]) {
      expect(computeStandingDelta(result({ position }), F1_POINTS).podiums).toBe(1);
    }
    expect(computeStandingDelta(result({ position: 4 }), F1_POINTS).podiums).toBe(0);
  });

  it("counts a pole from grid position alone, independent of finishing position", () => {
    const delta = computeStandingDelta(result({ gridPosition: 1, position: 8 }), F1_POINTS);
    expect(delta.poles).toBe(1);
  });

  it("credits a pole even for a driver who did not finish — the pole was earned before the race", () => {
    const delta = computeStandingDelta(
      result({ gridPosition: 1, resultStatus: "dnf" }),
      F1_POINTS,
    );
    expect(delta.poles).toBe(1);
    expect(delta.dnfs).toBe(1);
  });

  it("adds the fastest-lap bonus on top of the position points, inside the top 10", () => {
    const delta = computeStandingDelta(
      result({ position: 6, fastestLapInField: true }),
      F1_POINTS,
    );
    expect(delta.points).toBe(8 + 1); // P6 (8) + fastest lap bonus (1)
    expect(delta.fastestLaps).toBe(1);
  });

  it("withholds the fastest-lap points bonus outside the top 10 — the real F1 rule", () => {
    const delta = computeStandingDelta(
      result({ position: 12, fastestLapInField: true }),
      F1_POINTS,
    );
    expect(delta.points).toBe(0); // no position points (outside the list) and no bonus
    // The counter still credits the achievement even though it earned no points — the
    // rule zeroes the point, not the fact that it happened.
    expect(delta.fastestLaps).toBe(1);
  });

  it("scores zero points for a DNF regardless of position or fastest lap", () => {
    const delta = computeStandingDelta(
      result({ position: 2, resultStatus: "disqualified", fastestLapInField: true }),
      F1_POINTS,
    );
    expect(delta.points).toBe(0);
    expect(delta.wins).toBe(0);
    expect(delta.podiums).toBe(0);
    expect(delta.dnfs).toBe(1);
  });

  it("respects a league's own non-standard points system rather than assuming F1's", () => {
    const customPoints: PointsSystem = { "1": 10, "2": 6, "3": 4 };
    const delta = computeStandingDelta(result({ position: 1, fastestLapInField: true }), customPoints);
    // No "fastestLap" key in this league's system — the bonus is simply absent, not
    // defaulted to F1's value.
    expect(delta.points).toBe(10);
  });
});
