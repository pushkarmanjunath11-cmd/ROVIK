import { consumeRateLimit } from "@apexlab/db";
import { NextResponse } from "next/server";
import { z } from "zod";

import { coachSessionForUser } from "@/lib/ai/coach";
import { can, getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  sessionId: z.string().uuid(),
  refresh: z.boolean().optional(),
});

/**
 * POST /api/v1/ai/analyze-session
 *
 * Produces the session coaching brief: the recurring findings across the session, the one
 * thing to work on next, measured strengths, and the pace trend.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  if (!can(user, "ai_coach_enabled")) {
    return NextResponse.json(
      {
        error: "upgrade_required",
        entitlement: "ai_coach_enabled",
        message: "The race engineer is part of Pro.",
      },
      { status: 402 },
    );
  }

  const allowed = await consumeRateLimit(`ai:session:${user.id}`, 15, 0.1).catch(() => true);
  if (!allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body", issues: parsed.error.issues }, { status: 400 });
  }

  const brief = await coachSessionForUser(user.id, parsed.data.sessionId, {
    refresh: parsed.data.refresh ?? false,
  });
  if (!brief) {
    return NextResponse.json(
      { error: "not_found", message: "No session with that id, or it has no laps." },
      { status: 404 },
    );
  }
  return NextResponse.json(brief);
}
