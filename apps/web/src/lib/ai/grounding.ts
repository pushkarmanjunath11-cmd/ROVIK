/**
 * Grounding guard.
 *
 * APEXLAB may optionally use a language model to *rephrase* a finding. It is never used to
 * derive one. That distinction is only meaningful if it is enforced, so every piece of
 * generated prose passes through this module before a user sees it.
 *
 * The rule: a rephrased sentence may contain no quantity that is not already present in
 * the finding's evidence. Models are fluent and confident, and "you're braking 14 m early"
 * reads exactly as authoritative when the real number was 6 — so the check is mechanical
 * rather than a matter of prompt discipline.
 *
 * Numbers are compared after normalisation to a common unit, with a tolerance, because a
 * legitimate rephrasing may round 0.213 s to 0.21 s. Anything outside tolerance fails and
 * the deterministic sentence is used instead.
 *
 * This module is pure and has no dependency on any model provider, so it is unit-testable
 * without a network.
 */

export interface GroundingValue {
  /** The measured value, in its native unit. */
  value: number;
  unit: string;
}

export interface GroundingReport {
  grounded: boolean;
  /** Numbers found in the text that no evidence value can account for. */
  unsupported: number[];
  /** Every number found in the text. */
  found: number[];
}

/** How far a quoted number may sit from a measured one and still be a rounding of it. */
const RELATIVE_TOLERANCE = 0.06;
const ABSOLUTE_TOLERANCE = 0.06;

/**
 * Numbers a sentence may contain without evidence: small integers used as ordinals or
 * counts ("turn 3", "one marker at a time"). Anything above this must be measured.
 */
const FREE_INTEGERS = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

/**
 * Expand one measured value into every form it could legitimately be written as.
 * A 213 ms measurement may honestly appear as "213", "0.21" or "0.213"; a 0.87 fraction
 * may appear as "87".
 */
export function expandValue(v: GroundingValue): number[] {
  const out = new Set<number>([v.value]);
  switch (v.unit) {
    case "ms":
      out.add(v.value / 1000);
      out.add(Math.round(v.value));
      break;
    case "fraction":
      out.add(v.value * 100);
      break;
    case "s":
      out.add(v.value * 1000);
      break;
    case "m":
    case "km/h":
    case "ratio":
    default:
      break;
  }
  // Derived quantities a rephrasing may reasonably express: the absolute value, and the
  // value rounded to one and two decimals.
  for (const n of [...out]) {
    out.add(Math.abs(n));
    out.add(Number(n.toFixed(1)));
    out.add(Number(n.toFixed(2)));
    out.add(Math.round(n));
  }
  return [...out].filter((n) => Number.isFinite(n));
}

export function extractNumbers(text: string): number[] {
  const matches = text.match(/-?\d+(?:[.,]\d+)?/g) ?? [];
  return matches
    .map((m) => Number(m.replace(",", ".")))
    .filter((n) => Number.isFinite(n));
}

function isAccountedFor(candidate: number, allowed: readonly number[]): boolean {
  const abs = Math.abs(candidate);
  if (Number.isInteger(candidate) && FREE_INTEGERS.has(abs)) return true;
  for (const a of allowed) {
    const diff = Math.abs(abs - Math.abs(a));
    if (diff <= ABSOLUTE_TOLERANCE) return true;
    if (Math.abs(a) > 0 && diff / Math.abs(a) <= RELATIVE_TOLERANCE) return true;
  }
  return false;
}

/**
 * Check that every quantity in `text` is supported by `evidence`.
 * Also supplied are any values the caller itself computed (a segment delta, a lap time),
 * since those are equally measured and equally quotable.
 */
export function checkGrounding(
  text: string,
  evidence: readonly GroundingValue[],
): GroundingReport {
  const allowed = evidence.flatMap(expandValue);
  const found = extractNumbers(text);
  const unsupported = found.filter((n) => !isAccountedFor(n, allowed));
  return { grounded: unsupported.length === 0, unsupported, found };
}

/**
 * Additional content checks. A rephrasing must not introduce a claim about data APEXLAB
 * does not have — tyre slip angle, downforce, competitor behaviour and so on are outside
 * what the telemetry stream contains, and a confident sentence about them is a fabrication
 * even when it contains no numbers.
 */
const FORBIDDEN_CLAIMS = [
  /\bslip angle\b/i,
  /\btyre (?:pressure|temperature)s? (?:was|were|is|are)\b/i,
  /\bdownforce level\b/i,
  /\bthe (?:driver|car) ahead\b/i,
  /\byour (?:rival|opponent)\b/i,
  /\bwind\b/i,
  /\btrack temperature (?:was|is)\b/i,
];

export function checkClaims(text: string): { ok: boolean; matched: string[] } {
  const matched = FORBIDDEN_CLAIMS.filter((re) => re.test(text)).map((re) => re.source);
  return { ok: matched.length === 0, matched };
}

export interface GuardResult {
  accepted: boolean;
  text: string;
  reason: string | null;
}

/**
 * The single entry point used by the phrasing layer.
 * Returns the candidate only if it is both grounded and claim-clean; otherwise returns the
 * deterministic fallback and the reason it was rejected.
 */
export function guardPhrasing(input: {
  candidate: string;
  fallback: string;
  evidence: readonly GroundingValue[];
  maxLength?: number;
}): GuardResult {
  const candidate = input.candidate.trim();
  if (!candidate) {
    return { accepted: false, text: input.fallback, reason: "empty_response" };
  }
  if (candidate.length > (input.maxLength ?? 400)) {
    return { accepted: false, text: input.fallback, reason: "too_long" };
  }

  const claims = checkClaims(candidate);
  if (!claims.ok) {
    return { accepted: false, text: input.fallback, reason: `unsupported_claim:${claims.matched[0]}` };
  }

  const grounding = checkGrounding(candidate, input.evidence);
  if (!grounding.grounded) {
    return {
      accepted: false,
      text: input.fallback,
      reason: `ungrounded_number:${grounding.unsupported.join(",")}`,
    };
  }

  return { accepted: true, text: candidate, reason: null };
}
