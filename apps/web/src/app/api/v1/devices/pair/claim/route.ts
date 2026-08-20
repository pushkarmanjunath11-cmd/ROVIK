import { consumePairingCode, consumeRateLimit } from "@apexlab/db";
import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{8}$/),
  deviceName: z.string().trim().min(1).max(60),
  deviceKind: z.enum(["windows", "macos", "linux", "ios", "android", "other"]),
  bridgeVersion: z.string().max(40),
  osVersion: z.string().max(120).nullable().optional(),
  udpPort: z.number().int().min(1024).max(65535).nullable().optional(),
});

/**
 * POST /api/v1/devices/pair/claim
 *
 * Called by the bridge, unauthenticated, with a pairing code. Exchanges it for a device
 * token scoped to telemetry upload. The token is returned exactly once and only its
 * SHA-256 hash is stored, so a database dump cannot be replayed against the ingest socket.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";

  // Codes are 8 characters from a 32-symbol alphabet (~40 bits). The rate limit is what
  // makes guessing one impractical rather than merely unlikely.
  const allowed = await consumeRateLimit(`pair:claim:${ip}`, 12, 0.05).catch(() => true);
  if (!allowed) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: "Too many pairing attempts from this address. Wait a minute and try again.",
      },
      { status: 429 },
    );
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_body", message: "Pairing code must be 8 characters." },
      { status: 400 },
    );
  }

  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest();

  const paired = await consumePairingCode({
    code: parsed.data.code,
    tokenHash,
    deviceName: parsed.data.deviceName,
    deviceKind: parsed.data.deviceKind,
    bridgeVersion: parsed.data.bridgeVersion,
    osVersion: parsed.data.osVersion ?? null,
    udpPort: parsed.data.udpPort ?? null,
  }).catch(() => null);

  if (!paired) {
    return NextResponse.json(
      {
        error: "invalid_pairing_code",
        message:
          "That pairing code is not valid. Codes expire after 10 minutes and can only be used once — generate a new one from Settings → Devices.",
      },
      { status: 400 },
    );
  }

  return NextResponse.json(
    {
      deviceId: paired.deviceId,
      deviceToken: token,
      displayName: paired.displayName,
      wireVersion: 1,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
