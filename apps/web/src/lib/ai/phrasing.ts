import "server-only";

/**
 * Optional LLM phrasing layer.
 *
 * What it does: takes a finding that has *already been computed and measured*, plus the
 * measurements themselves, and asks a model to say the same thing in a way that sounds
 * like an engineer on the radio rather than a report generator.
 *
 * What it explicitly cannot do:
 *   • derive a number — every quantity is supplied to it
 *   • introduce a claim about data the telemetry does not contain
 *   • be the reason a user sees anything at all — if it is disabled, unconfigured, slow,
 *     or produces something that fails the grounding guard, the deterministic sentence is
 *     shown and the product is no worse off
 *
 * It is off by default. Enabling it requires both the `llm_phrasing` feature flag and an
 * API key, and the result is still validated before display.
 */

import type { GroundingValue } from "./grounding";
import { guardPhrasing } from "./grounding";

export interface PhrasingRequest {
  /** The deterministic sentence. Used verbatim if anything goes wrong. */
  fallback: string;
  /** Short factual context the model may use — never invented by the model. */
  context: string;
  evidence: readonly GroundingValue[];
  /** Free-text description of each measurement, for the prompt. */
  evidenceLines: readonly string[];
}

export interface PhrasingResult {
  text: string;
  /** True when the model's output was used; false when the fallback was. */
  rephrased: boolean;
  reason: string | null;
  model: string | null;
  tokensUsed: number | null;
}

const SYSTEM_PROMPT = `You are a race engineer speaking to a driver who has just come in from a session.

You will be given a finding that has ALREADY been measured from telemetry, together with the exact measurements behind it. Your only job is to say that same finding in one or two short, natural sentences.

Absolute rules:
- Use ONLY the numbers you are given. Never compute, estimate, infer or introduce any other quantity.
- Never mention anything not present in the supplied measurements — no tyre slip, no downforce, no other drivers, no weather.
- Do not add encouragement, filler, or a sign-off.
- Do not use exclamation marks.
- Keep it under 45 words.
- If you cannot say it without adding information, repeat the supplied sentence unchanged.`;

function isEnabled(): boolean {
  return process.env.APEXLAB_LLM_PHRASING === "true" && !!process.env.ANTHROPIC_API_KEY;
}

export function phrasingStatus(): { enabled: boolean; reason: string } {
  if (process.env.APEXLAB_LLM_PHRASING !== "true") {
    return {
      enabled: false,
      reason:
        "LLM phrasing is off. Every sentence you see is generated deterministically from your telemetry.",
    };
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return {
      enabled: false,
      reason:
        "LLM phrasing is enabled but no API key is configured, so deterministic phrasing is being used.",
    };
  }
  return {
    enabled: true,
    reason:
      "An assistant rewrites the wording of findings that were already measured from your telemetry. Numbers are supplied to it and validated afterwards; it cannot introduce new ones.",
  };
}

/**
 * Rephrase a single finding. Never throws, never blocks longer than the timeout, and
 * always returns displayable text.
 */
export async function rephrase(req: PhrasingRequest): Promise<PhrasingResult> {
  if (!isEnabled()) {
    return { text: req.fallback, rephrased: false, reason: "disabled", model: null, tokensUsed: null };
  }

  const model = process.env.APEXLAB_LLM_MODEL ?? "claude-3-5-haiku-latest";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6_000);

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY as string,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 200,
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: [
              `Context: ${req.context}`,
              "",
              "Measurements:",
              ...req.evidenceLines.map((l) => `- ${l}`),
              "",
              `Finding to rephrase: ${req.fallback}`,
            ].join("\n"),
          },
        ],
      }),
    });

    if (!res.ok) {
      return {
        text: req.fallback,
        rephrased: false,
        reason: `http_${res.status}`,
        model,
        tokensUsed: null,
      };
    }

    const body = (await res.json()) as {
      content?: { type: string; text?: string }[];
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const candidate = body.content?.find((c) => c.type === "text")?.text ?? "";
    const tokensUsed =
      (body.usage?.input_tokens ?? 0) + (body.usage?.output_tokens ?? 0) || null;

    const guarded = guardPhrasing({
      candidate,
      fallback: req.fallback,
      evidence: req.evidence,
    });

    return {
      text: guarded.text,
      rephrased: guarded.accepted,
      reason: guarded.reason,
      model,
      tokensUsed,
    };
  } catch (err) {
    return {
      text: req.fallback,
      rephrased: false,
      reason: err instanceof Error && err.name === "AbortError" ? "timeout" : "request_failed",
      model,
      tokensUsed: null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

/** Convert an insight's evidence into the shapes the guard and the prompt need. */
export function toGroundingValues(
  evidence: readonly { metric: string; you: number; reference: number | null; unit: string }[],
): { values: GroundingValue[]; lines: string[] } {
  const values: GroundingValue[] = [];
  const lines: string[] = [];
  for (const e of evidence) {
    values.push({ value: e.you, unit: e.unit });
    if (e.reference !== null) {
      values.push({ value: e.reference, unit: e.unit });
      values.push({ value: e.you - e.reference, unit: e.unit });
      lines.push(
        `${e.metric}: you ${format(e.you, e.unit)}, reference ${format(e.reference, e.unit)} (difference ${format(e.you - e.reference, e.unit)})`,
      );
    } else {
      lines.push(`${e.metric}: ${format(e.you, e.unit)}`);
    }
  }
  return { values, lines };
}

function format(v: number, unit: string): string {
  if (unit === "fraction") return `${(v * 100).toFixed(0)}%`;
  if (unit === "ms") return `${(v / 1000).toFixed(3)}s`;
  if (unit === "m") return `${v.toFixed(0)} m`;
  if (unit === "km/h") return `${v.toFixed(1)} km/h`;
  return `${v.toFixed(2)} ${unit}`.trim();
}
