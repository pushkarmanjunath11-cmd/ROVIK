/**
 * League standings — points computation.
 *
 * Pure and DB-agnostic, same reasoning as score.ts and setup.ts: the arithmetic that
 * decides how many points a result is worth should be testable without a database, and
 * reusable if a mobile client ever needs to preview a standings update before it's synced.
 *
 * This module answers "what does this one result change", not "what are the standings" —
 * the caller adds the returned delta onto whatever the league's running totals already
 * are (see packages/db/src/queries.ts's applyStandingDelta, an atomic SQL increment).
 */

import type { RaceResultData, RaceResultStatus } from "../types";

/** A league's points_system JSONB column: {"1": 25, "2": 18, ..., "fastestLap": 1}. */
export type PointsSystem = Record<string, number>;

const DNF_STATUSES = new Set<RaceResultStatus>(["dnf", "disqualified", "retired", "not_classified"]);

export function isDnfStatus(status: RaceResultStatus): boolean {
  return DNF_STATUSES.has(status);
}

export interface StandingDelta {
  points: number;
  wins: number;
  podiums: number;
  poles: number;
  fastestLaps: number;
  dnfs: number;
}

/**
 * The real F1 rule: the fastest-lap bonus point only counts for a driver who finishes in
 * the top 10 — a back-marker circulating alone on fresh tyres late in a race is a common
 * source of an otherwise-meaningless fastest lap, and the sport does not reward it.
 */
const FASTEST_LAP_POSITION_CAP = 10;

export function computeStandingDelta(
  result: RaceResultData,
  pointsSystem: PointsSystem,
): StandingDelta {
  const dnf = isDnfStatus(result.resultStatus);

  let points = 0;
  if (!dnf) {
    points += pointsSystem[String(result.position)] ?? 0;
    if (result.fastestLapInField && result.position <= FASTEST_LAP_POSITION_CAP) {
      points += pointsSystem.fastestLap ?? 0;
    }
  }

  return {
    points,
    wins: !dnf && result.position === 1 ? 1 : 0,
    podiums: !dnf && result.position <= 3 ? 1 : 0,
    // Grid position is set on the formation lap regardless of how the race ends, so a
    // pole is a pole even if the driver later retires.
    poles: result.gridPosition === 1 ? 1 : 0,
    fastestLaps: result.fastestLapInField ? 1 : 0,
    dnfs: dnf ? 1 : 0,
  };
}
