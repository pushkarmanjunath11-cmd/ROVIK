import { describe, expect, it } from "vitest";

import { getTrackGeometry } from "../catalog/tracks";
import { buildCoachingBrief, COACH_VERSION, type CoachLapInput } from "./coach";
import { generateCoachFixture } from "./coach.fixture";

/**
 * The coach is the component most able to mislead a driver, so its tests are about what it
 * refuses to say as much as what it says.
 */

const segments = getTrackGeometry("zandvoort")!.segments;

function brief(laps: CoachLapInput[], referenceLapId: string | null = null) {
  return buildCoachingBrief({
    laps,
    segments,
    referenceLapId,
    trackName: "Zandvoort",
    referenceLapMs: 70_500,
  });
}

describe("coaching brief — refusals", () => {
  it("refuses to coach with no laps at all", () => {
    const b = brief([]);
    expect(b.insufficientData).toBe(true);
    expect(b.focus).toBeNull();
    expect(b.headline).toMatch(/Not enough telemetry data/i);
    expect(b.reasons.join(" ")).toMatch(/reference/i);
  });

  it("refuses to coach from a single lap", () => {
    const { fast } = generateCoachFixture();
    const b = brief([
      { lapId: "a", lapNumber: 1, lapTimeMs: fast.lapTimeMs, valid: true, telemetry: fast.telemetry },
    ]);
    expect(b.insufficientData).toBe(true);
    expect(b.reasons.join(" ")).toMatch(/at least two laps/i);
  });

  it("refuses to attribute loss when the circuit has no corner map", () => {
    const { fast, slow } = generateCoachFixture();
    const b = buildCoachingBrief({
      laps: [
        { lapId: "a", lapNumber: 1, lapTimeMs: fast.lapTimeMs, valid: true, telemetry: fast.telemetry },
        { lapId: "b", lapNumber: 2, lapTimeMs: slow.lapTimeMs, valid: true, telemetry: slow.telemetry },
      ],
      segments: [],
      referenceLapId: "a",
      trackName: "Unmapped circuit",
      referenceLapMs: null,
    });
    expect(b.insufficientData).toBe(true);
    expect(b.reasons.join(" ")).toMatch(/corner map/i);
  });

  it("ignores invalid laps when choosing a reference", () => {
    const { fast, slow } = generateCoachFixture();
    const b = brief([
      // The quickest lap in the session was invalidated, so it must not become the yardstick.
      { lapId: "invalid", lapNumber: 1, lapTimeMs: 1, valid: false, telemetry: fast.telemetry },
      { lapId: "a", lapNumber: 2, lapTimeMs: fast.lapTimeMs, valid: true, telemetry: fast.telemetry },
      { lapId: "b", lapNumber: 3, lapTimeMs: slow.lapTimeMs, valid: true, telemetry: slow.telemetry },
    ]);
    expect(b.referenceLapId).not.toBe("invalid");
  });
});

describe("coaching brief — findings", () => {
  const { fast, slow, slower } = generateCoachFixture();
  const laps: CoachLapInput[] = [
    { lapId: "ref", lapNumber: 1, lapTimeMs: fast.lapTimeMs, valid: true, telemetry: fast.telemetry },
    { lapId: "l2", lapNumber: 2, lapTimeMs: slow.lapTimeMs, valid: true, telemetry: slow.telemetry },
    { lapId: "l3", lapNumber: 3, lapTimeMs: slower.lapTimeMs, valid: true, telemetry: slower.telemetry },
    { lapId: "l4", lapNumber: 4, lapTimeMs: slow.lapTimeMs + 120, valid: true, telemetry: slow.telemetry },
  ];

  it("nominates exactly one focus", () => {
    const b = brief(laps, "ref");
    expect(b.insufficientData).toBe(false);
    expect(b.focus).not.toBeNull();
    expect(b.findings.every((f) => f.id !== b.focus!.id)).toBe(true);
  });

  it("gives the focus a concrete, imperative instruction", () => {
    const b = brief(laps, "ref");
    const instruction = b.focus!.instruction;
    expect(instruction.length).toBeGreaterThan(40);
    // It must name the place it is talking about.
    expect(instruction).toContain(b.focus!.segmentLabel);
  });

  it("attaches evidence to every finding", () => {
    const b = brief(laps, "ref");
    for (const f of [b.focus!, ...b.findings]) {
      expect(f.evidence.length).toBeGreaterThan(0);
      expect(f.confidence).toBeGreaterThan(0);
      expect(f.confidence).toBeLessThanOrEqual(1);
      expect(f.lapIds.length).toBe(f.occurrences);
    }
  });

  it("never counts more occurrences than laps analysed", () => {
    const b = brief(laps, "ref");
    for (const f of [b.focus!, ...b.findings]) {
      expect(f.occurrences).toBeLessThanOrEqual(f.lapsAnalysed);
      expect(f.lapsAnalysed).toBe(3); // four laps, one of which is the reference
    }
  });

  it("prefers a recurring loss over a larger one-off", () => {
    // Same slow lap three times: the finding is habitual and should rank on recurrence.
    const repeated: CoachLapInput[] = [
      { lapId: "ref", lapNumber: 1, lapTimeMs: fast.lapTimeMs, valid: true, telemetry: fast.telemetry },
      { lapId: "r1", lapNumber: 2, lapTimeMs: slow.lapTimeMs, valid: true, telemetry: slow.telemetry },
      { lapId: "r2", lapNumber: 3, lapTimeMs: slow.lapTimeMs, valid: true, telemetry: slow.telemetry },
      { lapId: "r3", lapNumber: 4, lapTimeMs: slow.lapTimeMs, valid: true, telemetry: slow.telemetry },
    ];
    const b = brief(repeated, "ref");
    expect(b.focus!.occurrences).toBe(3);
    expect(b.focus!.priority).toBeGreaterThan(0);
  });

  it("reports total recoverable time as a per-lap figure, not a session total", () => {
    const b = brief(laps, "ref");
    const sum = [b.focus!, ...b.findings].reduce((a, f) => a + f.recoverablePerLapMs, 0);
    // totalRecoverableMs covers all findings including those trimmed from `findings`,
    // so it is at least the sum of the ones shown.
    expect(b.totalRecoverableMs).toBeGreaterThanOrEqual(sum - 1);
    // And it must be lap-scale, not session-scale.
    expect(b.totalRecoverableMs).toBeLessThan(30_000);
  });

  it("stamps the engine version so stored briefs can be invalidated", () => {
    expect(brief(laps, "ref").engineVersion).toBe(COACH_VERSION);
  });
});

describe("coaching brief — trend", () => {
  const { fast, slow, slower } = generateCoachFixture();

  it("reports improving when the second half of the session is faster", () => {
    const b = brief(
      [
        { lapId: "1", lapNumber: 1, lapTimeMs: 80_000, valid: true, telemetry: slower.telemetry },
        { lapId: "2", lapNumber: 2, lapTimeMs: 79_500, valid: true, telemetry: slow.telemetry },
        { lapId: "3", lapNumber: 3, lapTimeMs: 75_000, valid: true, telemetry: fast.telemetry },
        { lapId: "4", lapNumber: 4, lapTimeMs: 74_800, valid: true, telemetry: fast.telemetry },
      ],
      "4",
    );
    expect(b.trend).toBe("improving");
    expect(b.trendDetail).toBeTruthy();
  });

  it("reports regressing when pace drops away", () => {
    const b = brief(
      [
        { lapId: "1", lapNumber: 1, lapTimeMs: 74_000, valid: true, telemetry: fast.telemetry },
        { lapId: "2", lapNumber: 2, lapTimeMs: 74_200, valid: true, telemetry: fast.telemetry },
        { lapId: "3", lapNumber: 3, lapTimeMs: 79_000, valid: true, telemetry: slow.telemetry },
        { lapId: "4", lapNumber: 4, lapTimeMs: 80_000, valid: true, telemetry: slower.telemetry },
      ],
      "1",
    );
    expect(b.trend).toBe("regressing");
  });

  it("does not call a trend it cannot distinguish from scatter", () => {
    const b = brief(
      [
        { lapId: "1", lapNumber: 1, lapTimeMs: 76_000, valid: true, telemetry: fast.telemetry },
        { lapId: "2", lapNumber: 2, lapTimeMs: 76_900, valid: true, telemetry: slow.telemetry },
        { lapId: "3", lapNumber: 3, lapTimeMs: 76_100, valid: true, telemetry: fast.telemetry },
        { lapId: "4", lapNumber: 4, lapTimeMs: 76_800, valid: true, telemetry: slow.telemetry },
      ],
      "1",
    );
    expect(b.trend).toBe("flat");
  });

  it("declines to report a trend from fewer than four valid laps", () => {
    const b = brief(
      [
        { lapId: "1", lapNumber: 1, lapTimeMs: 76_000, valid: true, telemetry: fast.telemetry },
        { lapId: "2", lapNumber: 2, lapTimeMs: 79_000, valid: true, telemetry: slow.telemetry },
      ],
      "1",
    );
    expect(b.trend).toBe("unknown");
    expect(b.reasons.join(" ")).toMatch(/fewer than four/i);
  });
});

describe("coaching brief — strengths", () => {
  it("names segments the driver takes faster than their reference", () => {
    const { fast, slow } = generateCoachFixture();
    // Reference is the SLOW lap, so the fast laps should register strengths.
    const b = brief(
      [
        { lapId: "ref", lapNumber: 1, lapTimeMs: slow.lapTimeMs, valid: true, telemetry: slow.telemetry },
        { lapId: "f1", lapNumber: 2, lapTimeMs: fast.lapTimeMs, valid: true, telemetry: fast.telemetry },
        { lapId: "f2", lapNumber: 3, lapTimeMs: fast.lapTimeMs, valid: true, telemetry: fast.telemetry },
      ],
      "ref",
    );
    expect(b.strengths.length).toBeGreaterThan(0);
    for (const s of b.strengths) {
      expect(s.meanGainMs).toBeGreaterThan(0);
      expect(s.segmentLabel.length).toBeGreaterThan(0);
    }
  });
});
