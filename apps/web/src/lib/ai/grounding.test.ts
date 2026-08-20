import { describe, expect, it } from "vitest";

import { checkClaims, checkGrounding, expandValue, guardPhrasing, type GroundingValue } from "./grounding";

describe("checkGrounding", () => {
  it("accepts a rephrasing that quotes only numbers present in the evidence", () => {
    const evidence: GroundingValue[] = [{ value: 213, unit: "ms" }];
    const report = checkGrounding("You lost 213 ms braking into the hairpin.", evidence);
    expect(report.grounded).toBe(true);
    expect(report.unsupported).toEqual([]);
  });

  it("rejects a number absent from the evidence", () => {
    const evidence: GroundingValue[] = [{ value: 213, unit: "ms" }];
    const report = checkGrounding("You lost 400 ms braking into the hairpin.", evidence);
    expect(report.grounded).toBe(false);
    expect(report.unsupported).toContain(400);
  });

  it("accepts rounding within tolerance", () => {
    // 0.213 s measurement legitimately rounds to "0.21" in prose.
    const evidence: GroundingValue[] = [{ value: 213, unit: "ms" }];
    const report = checkGrounding("You lost about 0.21 s braking into the hairpin.", evidence);
    expect(report.grounded).toBe(true);
  });

  it("rejects a value outside the rounding tolerance", () => {
    const evidence: GroundingValue[] = [{ value: 213, unit: "ms" }];
    const report = checkGrounding("You lost about 0.30 s braking into the hairpin.", evidence);
    expect(report.grounded).toBe(false);
    expect(report.unsupported.length).toBeGreaterThan(0);
  });

  it("allows small integers used as ordinals or counts without evidence", () => {
    const report = checkGrounding("Focus on turn 3, one marker at a time.", []);
    expect(report.grounded).toBe(true);
  });

  it("does not let a free integer smuggle in an unmeasured double-digit claim", () => {
    // 42 is well above the free-integer allowance and has no supporting evidence.
    const report = checkGrounding("You are 42 km/h slower at the apex.", []);
    expect(report.grounded).toBe(false);
    expect(report.unsupported).toContain(42);
  });
});

describe("checkClaims", () => {
  it("rejects a forbidden claim about data APEXLAB does not have", () => {
    const result = checkClaims("Your tyre pressures were too low through that sector.");
    expect(result.ok).toBe(false);
    expect(result.matched.length).toBeGreaterThan(0);
  });

  it("accepts prose that stays within measured telemetry", () => {
    const result = checkClaims("You braked 6 m later than your reference lap.");
    expect(result.ok).toBe(true);
    expect(result.matched).toEqual([]);
  });
});

describe("expandValue", () => {
  it("expands a millisecond value into seconds and rounded forms", () => {
    const expanded = expandValue({ value: 213, unit: "ms" });
    expect(expanded).toContain(213);
    expect(expanded).toContain(0.213);
  });

  it("expands a fraction value into its percentage form", () => {
    const expanded = expandValue({ value: 0.87, unit: "fraction" });
    expect(expanded).toContain(87);
  });
});

describe("guardPhrasing", () => {
  const evidence: GroundingValue[] = [{ value: 213, unit: "ms" }];
  const fallback = "You lost 0.21 s braking into the hairpin.";

  it("falls back on an empty response", () => {
    const result = guardPhrasing({ candidate: "   ", fallback, evidence });
    expect(result.accepted).toBe(false);
    expect(result.text).toBe(fallback);
    expect(result.reason).toBe("empty_response");
  });

  it("falls back on an over-long response", () => {
    const candidate = "You lost 0.21 s braking into the hairpin. ".repeat(20);
    const result = guardPhrasing({ candidate, fallback, evidence, maxLength: 100 });
    expect(result.accepted).toBe(false);
    expect(result.reason).toBe("too_long");
  });

  it("rejects a forbidden claim even when every number is grounded", () => {
    const candidate = "Your tyre pressures were too low, costing 213 ms in the hairpin.";
    const result = guardPhrasing({ candidate, fallback, evidence });
    expect(result.accepted).toBe(false);
    expect(result.text).toBe(fallback);
    expect(result.reason).toMatch(/^unsupported_claim:/);
  });

  it("rejects a candidate quoting an unsupported number", () => {
    const candidate = "You lost 900 ms braking into the hairpin.";
    const result = guardPhrasing({ candidate, fallback, evidence });
    expect(result.accepted).toBe(false);
    expect(result.text).toBe(fallback);
    expect(result.reason).toMatch(/^ungrounded_number:/);
  });

  it("accepts a grounded, claim-clean candidate", () => {
    const candidate = "You lost 213 ms braking into the hairpin — brake a touch later next time.";
    const result = guardPhrasing({ candidate, fallback, evidence });
    expect(result.accepted).toBe(true);
    expect(result.text).toBe(candidate);
    expect(result.reason).toBeNull();
  });
});
