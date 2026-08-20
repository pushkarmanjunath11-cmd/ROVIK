import { consumeRateLimit } from "@apexlab/db";
import { NextResponse } from "next/server";
import { z } from "zod";

import { analyseLapForUser } from "@/lib/ai/coach";
import { can, getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  lapId: z.string().uuid(),
  refresh: z.boolean().optional(),
});

/**
 * POST /api/v1/ai/analyze-lap
 *
 * Runs the race engineer over one stored lap. Gated on the `ai_coach_enabled` entitlement
 * rather than a plan name, so plans can be renamed or repriced without touching code.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  if (!can(user, "ai_coach_enabled")) {
    return NextResponse.json(
      {
        error: "upgrade_required",
        entitlement: "ai_coach_enabled",
        message: "Race engineer analysis is part of Pro. Your laps are still being recorded.",
      },
      { status: 402 },
    );
  }

  const allowed = await consumeRateLimit(`ai:lap:${user.id}`, 30, 0.2).catch(() => true);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body", issues: parsed.error.issues }, { status: 400 });
  }

  const result = await analyseLapForUser(user.id, parsed.data.lapId, {
    refresh: parsed.data.refresh ?? false,
  });
  if (!result) {
    return NextResponse.json(
      {
        error: "not_analysable",
        message:
          "That lap could not be analysed. It either does not exist, is not yours, or has no stored telemetry.",
      },
      { status: 404 },
    );
  }
  return NextResponse.json(result, { headers: { "cache-control": "private, max-age=30" } });
}
