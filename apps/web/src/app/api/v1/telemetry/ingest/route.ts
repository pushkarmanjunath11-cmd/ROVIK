import { consumeRateLimit } from "@apexlab/db";
import { NextResponse } from "next/server";
import { gunzipSync } from "node:zlib";

import { telemetryHub } from "@/lib/telemetry/hub";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 1_000_000;

/**
 * POST /api/v1/telemetry/ingest
 *
 * HTTP batch fallback for the WebSocket path (ARCHITECTURE §3.3). The bridge uses this
 * when it is running with `--transport=batch`, or when a proxy between it and the server
 * will not carry a long-lived socket. Latency degrades from ~50 ms to ~700 ms; nothing
 * else about the pipeline changes, because the payload is the identical binary frame
 * batch the socket carries.
 *
 * Authentication is the same device token, presented as a bearer credential.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const auth = request.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) {
    return NextResponse.json({ error: "missing_device_token" }, { status: 401 });
  }

  const device = await telemetryHub.authenticate(token);
  if (!device) {
    return NextResponse.json(
      { error: "invalid_token", message: "This device token is not valid or has been revoked." },
      { status: 401 },
    );
  }

  const allowed = await consumeRateLimit(`ingest:${device.device_id}`, 120, 4).catch(() => true);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.byteLength === 0 || raw.byteLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "invalid_body_size" }, { status: 413 });
  }

  let bytes = raw;
  if (request.headers.get("content-encoding") === "gzip") {
    try {
      bytes = new Uint8Array(gunzipSync(Buffer.from(raw)));
    } catch {
      return NextResponse.json({ error: "bad_gzip" }, { status: 400 });
    }
  }

  const session = telemetryHub.sessionForDevice(device.device_id);
  if (!session) {
    return NextResponse.json(
      {
        error: "no_open_session",
        message:
          "This device has no open session. Send session_start over the socket, or restart the bridge.",
      },
      { status: 409 },
    );
  }

  telemetryHub.ingestFrames(device.device_id, bytes);
  return NextResponse.json({ ok: true, sessionId: session.sessionId }, { status: 202 });
}
