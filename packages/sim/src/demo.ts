/**
 * Demo Mode dataset.
 *
 * Generated on demand rather than shipped as a fixture: a lap takes a few milliseconds
 * to solve and would be ~220 KB as a blob, so generating beats bundling by a wide margin
 * and guarantees the demo always matches the current physics model.
 *
 * Every object returned from this module carries `synthetic: true`, and the UI is
 * required to label it. Demo telemetry is never written to the telemetry tables and never
 * appears on a leaderboard.
 */

import type { LapTelemetry } from "@apexlab/telemetry-core";

import { DRIVER_PRESETS, generateLap, type DriverProfile } from "./lapModel";

export const DEMO_TRACK_IDS = ["zandvoort", "monaco", "silverstone", "spa"] as const;
export type DemoTrackId = (typeof DEMO_TRACK_IDS)[number];

export interface DemoLap {
  id: string;
  lapNumber: number;
  lapTimeMs: number;
  sector1Ms: number;
  sector2Ms: number;
  sector3Ms: number;
  valid: boolean;
  topSpeedKph: number;
  tyreCompound: "soft" | "medium" | "hard";
  tyreAgeLaps: number;
  telemetry: LapTelemetry;
  synthetic: true;
}

export interface DemoSession {
  id: string;
  trackId: string;
  gameId: string;
  kind: "time_trial";
  startedAt: string;
  laps: DemoLap[];
  bestLapId: string;
  synthetic: true;
}

/** A session's worth of laps with a plausible learning curve and a couple of mistakes. */
const LAP_PLAN: { driver: keyof typeof DRIVER_PRESETS; valid: boolean }[] = [
  { driver: "learning", valid: true },
  { driver: "club", valid: true },
  { driver: "club", valid: false },
  { driver: "club", valid: true },
  { driver: "strong", valid: true },
  { driver: "strong", valid: true },
  { driver: "strong", valid: false },
  { driver: "reference", valid: true },
];

const cache = new Map<string, DemoSession>();

export function getDemoSession(trackId: string): DemoSession | null {
  const cached = cache.get(trackId);
  if (cached) return cached;

  const laps: DemoLap[] = [];
  let best: { id: string; ms: number } | null = null;

  for (let i = 0; i < LAP_PLAN.length; i++) {
    const plan = LAP_PLAN[i]!;
    const driver: DriverProfile = DRIVER_PRESETS[plan.driver]!;
    const gen = generateLap({
      trackId,
      driver,
      seed: hash(`${trackId}:${i}`),
      fuelKg: Math.max(3, 18 - i * 1.8),
      tyreWear: Math.min(0.7, i * 0.07),
      lapId: `demo-${trackId}-${i + 1}`,
    });
    if (!gen) return null;

    const lap: DemoLap = {
      id: `demo-${trackId}-${i + 1}`,
      lapNumber: i + 1,
      lapTimeMs: gen.lapTimeMs,
      sector1Ms: gen.sector1Ms,
      sector2Ms: gen.sector2Ms,
      sector3Ms: gen.sector3Ms,
      valid: plan.valid,
      topSpeedKph: gen.topSpeedKph,
      tyreCompound: i < 4 ? "medium" : "soft",
      tyreAgeLaps: i,
      telemetry: gen.telemetry,
      synthetic: true,
    };
    laps.push(lap);
    if (plan.valid && (!best || gen.lapTimeMs < best.ms)) {
      best = { id: lap.id, ms: gen.lapTimeMs };
    }
  }

  const session: DemoSession = {
    id: `demo-session-${trackId}`,
    trackId,
    gameId: "f1-25",
    kind: "time_trial",
    startedAt: new Date(Date.now() - 3600_000).toISOString(),
    laps,
    bestLapId: best?.id ?? laps[0]!.id,
    synthetic: true,
  };
  cache.set(trackId, session);
  return session;
}

export function getDemoLap(lapId: string): { lap: DemoLap; session: DemoSession } | null {
  const match = /^demo-([a-z-]+)-(\d+)$/.exec(lapId);
  if (!match) return null;
  const session = getDemoSession(match[1]!);
  if (!session) return null;
  const lap = session.laps.find((l) => l.id === lapId);
  return lap ? { lap, session } : null;
}

export function listDemoSessions(): DemoSession[] {
  return DEMO_TRACK_IDS.map((t) => getDemoSession(t)).filter((s): s is DemoSession => !!s);
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
