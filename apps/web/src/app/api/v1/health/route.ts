import { health } from "@apexlab/db";
import { NextResponse } from "next/server";

import { telemetryHub } from "@/lib/telemetry/hub";

export const dynamic = "force-dynamic";

/**
 * Liveness and readiness in one endpoint.
 * Returns 200 when the process is serving, and reports database and ingest state in the
 * body so an orchestrator can decide for itself what "ready" means.
 */
export async function GET(): Promise<NextResponse> {
  const db = await health();
  return NextResponse.json(
    {
      status: db.configured && !db.reachable ? "degraded" : "ok",
      version: process.env.APEXLAB_VERSION ?? "dev",
      uptimeSeconds: Math.round(process.uptime()),
      database: db,
      ingest: telemetryHub.stats(),
      timestamp: new Date().toISOString(),
    },
    { status: 200, headers: { "cache-control": "no-store" } },
  );
}
