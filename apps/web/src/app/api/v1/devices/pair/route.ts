import { consumeRateLimit, createPairingCode } from "@apexlab/db";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** Ambiguity-free alphabet: no O/0, no I/1, so a code read aloud transcribes correctly. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_TTL_MS = 10 * 60_000;

const bodySchema = z.object({
  deviceName: z.string().trim().min(1).max(60).optional(),
  deviceKind: z.enum(["windows", "macos", "linux", "ios", "android", "other"]).optional(),
});

function generateCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

/**
 * POST /api/v1/devices/pair
 *
 * Issues a single-use pairing code. The code is what the user types into the bridge; it
 * is exchanged once for a device token and destroyed. The bridge never sees, and never
 * needs, account credentials.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  const allowed = await consumeRateLimit(`pair:create:${user.id}`, 10, 0.05).catch(() => true);
  if (!allowed) {
    return NextResponse.json(
      { error: "rate_limited", message: "Too many pairing codes requested. Wait a minute." },
      { status: 429 },
    );
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body", issues: parsed.error.issues }, { status: 400 });
  }

  const expiresAt = new Date(Date.now() + CODE_TTL_MS);

  // Retry on the vanishingly unlikely collision rather than returning an error.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    try {
      await createPairingCode({
        code,
        userId: user.id,
        deviceName: parsed.data.deviceName ?? null,
        deviceKind: parsed.data.deviceKind ?? null,
        expiresAt,
      });
      return NextResponse.json(
        { code, expiresAt: expiresAt.toISOString(), ttlSeconds: CODE_TTL_MS / 1000 },
        { headers: { "cache-control": "no-store" } },
      );
    } catch {
      // collision or transient failure — try again
    }
  }
  return NextResponse.json({ error: "internal" }, { status: 500 });
}
