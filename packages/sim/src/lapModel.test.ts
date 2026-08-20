import { describe, expect, it } from "vitest";

import {
  channelAt,
  getTrackGeometry,
  packLap,
  resampleLap,
  segmentDeltas,
  summariseLap,
  TRACKS_BY_ID,
  unpackLap,
  verifyLap,
  deltaTrace,
  buildSectorIdeal,
  computeDriverScore,
  analyseLap,
  MAPPED_TRACK_IDS,
} from "@apexlab/telemetry-core";

import { DRIVER_PRESETS, generateLap } from "./lapModel";
import { getDemoSession } from "./demo";

describe("lap generation obeys the physics it claims to model", () => {
  for (const trackId of MAPPED_TRACK_IDS) {
    it(`${trackId}: produces a plausible lap`, () => {
      const track = TRACKS_BY_ID.get(trackId)!;
      const lap = generateLap({ trackId, driver: DRIVER_PRESETS.reference, seed: 7 })!;
      expect(lap).toBeTruthy();

      // Within 15% of a real-world benchmark. Layouts are approximations, so this is a
      // sanity bound rather than a claim of accuracy.
      expect(lap.lapTimeMs).toBeGreaterThan(track.referenceLapMs * 0.85);
      expect(lap.lapTimeMs).toBeLessThan(track.referenceLapMs * 1.15);

      expect(lap.sector1Ms + lap.sector2Ms + lap.sector3Ms).toBe(lap.lapTimeMs);
      expect(lap.topSpeedKph).toBeGreaterThan(240);
      expect(lap.topSpeedKph).toBeLessThan(370);
    });
  }

  it("never exceeds physically possible longitudinal acceleration", () => {
    const lap = generateLap({ trackId: "zandvoort", seed: 3 })!;
    const speed = lap.telemetry.channels.speed!;
    const t = lap.telemetry.channels.t!;
    let maxAccel = 0;
    for (let i = 1; i < lap.telemetry.sampleCount; i++) {
      const dv = (speed[i]! - speed[i - 1]!) / 3.6;
      const dt = (t[i]! - t[i - 1]!) / 1000;
      if (dt > 0) maxAccel = Math.max(maxAccel, Math.abs(dv / dt));
    }
    expect(maxAccel).toBeLessThan(70);
  });

  it("keeps the minimum corner speed in a believable range", () => {
    const lap = generateLap({ trackId: "monaco", seed: 3 })!;
    const speed = lap.telemetry.channels.speed!;
    let min = Infinity;
    for (let i = 0; i < speed.length; i++) min = Math.min(min, speed[i]!);
    // The Grand Hotel hairpin is the slowest corner in the sport.
    expect(min).toBeGreaterThan(35);
    expect(min).toBeLessThan(80);
  });

  it("keeps pedal overlap to brief, small transitions", () => {
    const lap = generateLap({ trackId: "spa", seed: 11 })!;
    let overlapping = 0;
    for (let i = 0; i < lap.telemetry.sampleCount; i++) {
      const th = channelAt(lap.telemetry, "throttle", i) ?? 0;
      const br = channelAt(lap.telemetry, "brake", i) ?? 0;
      expect(Math.min(th, br)).toBeLessThan(0.3);
      if (th > 0.1 && br > 0.1) overlapping++;
    }
    expect(overlapping / lap.telemetry.sampleCount).toBeLessThan(0.05);
  });

  it("is deterministic for a given seed", () => {
    const a = generateLap({ trackId: "silverstone", seed: 99 })!;
    const b = generateLap({ trackId: "silverstone", seed: 99 })!;
    expect(a.lapTimeMs).toBe(b.lapTimeMs);
  });

  it("makes a better driver faster", () => {
    const ref = generateLap({ trackId: "zandvoort", driver: DRIVER_PRESETS.reference, seed: 5 })!;
    const learner = generateLap({ trackId: "zandvoort", driver: DRIVER_PRESETS.learning, seed: 5 })!;
    expect(ref.lapTimeMs).toBeLessThan(learner.lapTimeMs);
  });

  it("is slower on a heavy fuel load", () => {
    const light = generateLap({ trackId: "monza", seed: 5, fuelKg: 2 })!;
    const heavy = generateLap({ trackId: "monza", seed: 5, fuelKg: 100 })!;
    expect(heavy.lapTimeMs).toBeGreaterThan(light.lapTimeMs);
  });

  it("is slower in the wet", () => {
    const dry = generateLap({ trackId: "spa", seed: 5 })!;
    const wet = generateLap({ trackId: "spa", seed: 5, wet: true })!;
    expect(wet.lapTimeMs).toBeGreaterThan(dry.lapTimeMs * 1.05);
  });
});

describe("storage codec", () => {
  it("round-trips a lap through pack/unpack without loss", () => {
    const lap = generateLap({ trackId: "zandvoort", seed: 2 })!;
    const packed = packLap(lap.telemetry);
    const restored = unpackLap(packed, "x");
    expect(restored.sampleCount).toBe(lap.telemetry.sampleCount);
    expect(restored.gridStepM).toBe(lap.telemetry.gridStepM);
    for (const key of ["speed", "throttle", "brake", "t"] as const) {
      const a = lap.telemetry.channels[key]!;
      const b = restored.channels[key]!;
      expect(b.length).toBe(a.length);
      for (let i = 0; i < a.length; i += 97) expect(b[i]).toBeCloseTo(a[i]!, 3);
    }
  });

  it("produces a blob small enough for the storage budget", () => {
    const lap = generateLap({ trackId: "spa", seed: 2 })!;
    const packed = packLap(lap.telemetry);
    // 7 km lap, 13 channels, 4 bytes: under 400 KB uncompressed.
    expect(packed.byteLength).toBeLessThan(400_000);
  });
});

describe("analysis pipeline on generated laps", () => {
  const segments = getTrackGeometry("zandvoort")!.segments;
  const fast = generateLap({ trackId: "zandvoort", driver: DRIVER_PRESETS.reference, seed: 21 })!;
  const slow = generateLap({ trackId: "zandvoort", driver: DRIVER_PRESETS.club, seed: 21 })!;

  it("delta trace ends at the lap time difference", () => {
    const d = deltaTrace(slow.telemetry, fast.telemetry);
    expect(d.totalMs).toBeCloseTo(slow.lapTimeMs - fast.lapTimeMs, -1);
    expect(d.values.length).toBe(Math.min(slow.telemetry.sampleCount, fast.telemetry.sampleCount));
  });

  it("segment deltas sum to roughly the lap delta", () => {
    const deltas = segmentDeltas(slow.telemetry, fast.telemetry, segments);
    const sum = deltas.reduce((a, d) => a + d.deltaMs, 0);
    expect(Math.abs(sum - (slow.lapTimeMs - fast.lapTimeMs))).toBeLessThan(
      (slow.lapTimeMs - fast.lapTimeMs) * 0.35 + 400,
    );
  });

  it("attributes loss to specific corners", () => {
    const deltas = segmentDeltas(slow.telemetry, fast.telemetry, segments);
    const worst = [...deltas].sort((a, b) => b.deltaMs - a.deltaMs)[0]!;
    expect(worst.deltaMs).toBeGreaterThan(0);
    expect(worst.label.length).toBeGreaterThan(0);
  });

  it("summarises a lap", () => {
    const s = summariseLap(fast.telemetry);
    expect(s.topSpeedKph).toBeGreaterThan(240);
    expect(s.fullThrottlePct).toBeGreaterThan(0.1);
    expect(s.gearChanges).toBeGreaterThan(5);
  });

  it("builds a sector ideal that is never slower than the best actual lap", () => {
    const session = getDemoSession("zandvoort")!;
    const ideal = buildSectorIdeal(
      session.laps.map((l) => ({
        lapId: l.id,
        lapNumber: l.lapNumber,
        lapTimeMs: l.lapTimeMs,
        sector1Ms: l.sector1Ms,
        sector2Ms: l.sector2Ms,
        sector3Ms: l.sector3Ms,
        valid: l.valid,
      })),
    )!;
    expect(ideal.idealMs).toBeLessThanOrEqual(ideal.bestActualMs!);
    expect(ideal.potentialMs).toBeGreaterThanOrEqual(0);
  });

  it("scores a driver and reports confidence", () => {
    const session = getDemoSession("zandvoort")!;
    const score = computeDriverScore({
      laps: session.laps.map((l) => ({
        lapId: l.id,
        telemetry: l.telemetry,
        lapTimeMs: l.lapTimeMs,
        valid: l.valid,
      })),
      segments,
      referenceLapMs: TRACKS_BY_ID.get("zandvoort")!.referenceLapMs,
    });
    expect(score.composite).toBeGreaterThan(0);
    expect(score.composite).toBeLessThanOrEqual(100);
    expect(score.confidence).toBeGreaterThan(0);
    expect(score.consistency).not.toBeNull();
  });

  it("produces grounded insights with evidence attached", () => {
    const result = analyseLap({
      lap: slow.telemetry,
      reference: fast.telemetry,
      segments,
      sessionLapTimesMs: [slow.lapTimeMs, fast.lapTimeMs, slow.lapTimeMs + 300, fast.lapTimeMs + 120],
    });
    expect(result.insufficientData).toBe(false);
    expect(result.insights.length).toBeGreaterThan(0);
    for (const insight of result.insights) {
      expect(insight.evidence.length).toBeGreaterThan(0);
      expect(insight.confidence).toBeGreaterThan(0);
    }
  });

  it("declares insufficient data rather than inventing advice", () => {
    const empty = resampleLap([]);
    expect(empty).toBeNull();
    const result = analyseLap({
      lap: fast.telemetry,
      reference: null,
      segments: [],
    });
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  it("verifies a generated lap as internally consistent", () => {
    const v = verifyLap(
      fast.telemetry,
      {
        lapNumber: 1,
        lapTimeMs: fast.lapTimeMs,
        sector1Ms: fast.sector1Ms,
        sector2Ms: fast.sector2Ms,
        sector3Ms: fast.sector3Ms,
        validity: "valid",
        tyreCompound: "medium",
        tyreAgeLaps: 1,
      },
      TRACKS_BY_ID.get("zandvoort")!.lengthM,
    );
    expect(v.failures).toEqual([]);
    expect(v.verified).toBe(true);
  });

  it("rejects a lap whose sectors do not sum to the lap time", () => {
    const v = verifyLap(
      fast.telemetry,
      {
        lapNumber: 1,
        lapTimeMs: 60_000,
        sector1Ms: 10_000,
        sector2Ms: 10_000,
        sector3_ms: 10_000,
        sector3Ms: 10_000,
        validity: "valid",
        tyreCompound: "medium",
        tyreAgeLaps: 1,
      } as never,
      TRACKS_BY_ID.get("zandvoort")!.lengthM,
    );
    expect(v.verified).toBe(false);
    expect(v.failures).toContain("sector_sum_mismatch");
  });
});

describe("demo mode dataset", () => {
  it("builds a session per demo circuit with a valid best lap", () => {
    for (const trackId of ["zandvoort", "monaco", "silverstone", "spa"]) {
      const session = getDemoSession(trackId)!;
      expect(session.synthetic).toBe(true);
      expect(session.laps.length).toBeGreaterThan(4);
      const best = session.laps.find((l) => l.id === session.bestLapId)!;
      expect(best.valid).toBe(true);
      for (const lap of session.laps.filter((l) => l.valid)) {
        expect(lap.lapTimeMs).toBeGreaterThanOrEqual(best.lapTimeMs);
      }
    }
  });

  it("is memoised, so repeated reads are cheap", () => {
    const a = getDemoSession("monaco");
    const b = getDemoSession("monaco");
    expect(a).toBe(b);
  });
});
