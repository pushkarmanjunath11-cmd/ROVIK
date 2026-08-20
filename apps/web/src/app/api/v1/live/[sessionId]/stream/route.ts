import type { LiveFramePayload } from "@apexlab/telemetry-core";

import { getCurrentUser } from "@/lib/auth/session";
import { telemetryHub } from "@/lib/telemetry/hub";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/v1/live/:sessionId/stream
 *
 * Server-sent events, not a WebSocket. The browser only ever consumes live telemetry, so
 * a bidirectional socket buys nothing and costs proxy compatibility and reconnection
 * logic — EventSource reconnects on its own.
 *
 * Frames are coalesced to ~15 Hz. The bridge sends at up to 60 Hz, but no human reads a
 * number changing 60 times a second, and sending every frame would quadruple the bytes
 * for no perceptible gain.
 */
const EMIT_INTERVAL_MS = 66;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ sessionId: string }> },
): Promise<Response> {
  const { sessionId } = await params;
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });

  const state = telemetryHub.getState(sessionId, user.id);
  if (!state) {
    return new Response("No live session with that id, or it is not visible to you.", {
      status: 404,
    });
  }

  const encoder = new TextEncoder();
  let latest: LiveFramePayload | null = state.frame;
  let unsubscribe: (() => void) | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          cleanup();
        }
      };

      write("session", {
        sessionId: state.sessionId,
        trackId: state.trackId,
        gameId: state.gameId,
        kind: state.kind,
        bestLapMs: state.bestLapMs,
        lapCount: state.lapCount,
        startedAt: state.startedAt,
      });

      unsubscribe = telemetryHub.subscribe(sessionId, (payload) => {
        latest = payload;
      });

      timer = setInterval(() => {
        if (!latest) return;
        write("frame", latest);
        latest = null;
      }, EMIT_INTERVAL_MS);

      // Comment frames keep intermediaries from closing an idle connection.
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keep-alive\n\n"));
        } catch {
          cleanup();
        }
      }, 20_000);
    },
    cancel() {
      cleanup();
    },
  });

  function cleanup(): void {
    unsubscribe?.();
    unsubscribe = null;
    if (timer) clearInterval(timer);
    if (heartbeat) clearInterval(heartbeat);
    timer = null;
    heartbeat = null;
  }

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
