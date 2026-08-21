/**
 * APEXLAB application server.
 *
 * Next.js on its own cannot own the HTTP `upgrade` event, and a telemetry platform needs
 * a persistent socket from the bridge. So the app boots through this small Node server:
 * normal requests are delegated to Next unchanged, and `/ws/telemetry` is handled here.
 *
 * This is still a single application and a single deploy — see docs/ARCHITECTURE.md §3.3
 * for why, and for the HTTP-batch fallback used on platforms where a long-lived socket is
 * not available.
 */

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { parse } from "node:url";

import next from "next";
import { WebSocketServer, type WebSocket } from "ws";

import { telemetryHub } from "./src/lib/telemetry/hub";
import type { BridgeToServer, ServerToBridge } from "@apexlab/telemetry-core";
import type { DeviceAuth } from "@apexlab/db";

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOST ?? "0.0.0.0";
const port = Number(process.env.PORT ?? 3000);
const WIRE_VERSION = 1;

/** A bridge that sends nothing for this long is disconnected and its session closed. */
const IDLE_TIMEOUT_MS = 45_000;
const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;

interface Connection {
  ws: WebSocket;
  auth: DeviceAuth;
  lastSeen: number;
  framesReceived: number;
}

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

await app.prepare();

const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  // Security headers applied at the edge of the process so they cover every response,
  // including static assets and the streaming SSE endpoint.
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (!dev) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  handle(req, res, parse(req.url ?? "/", true)).catch((err) => {
    console.error("[apexlab] request failed", err);
    res.statusCode = 500;
    res.end("Internal Server Error");
  });
});

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
const connections = new Set<Connection>();

server.on("upgrade", (req, socket, head) => {
  const { pathname } = parse(req.url ?? "/", true);
  if (pathname !== "/ws/telemetry") {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    void onBridgeConnection(ws);
  });
});

async function onBridgeConnection(ws: WebSocket): Promise<void> {
  let conn: Connection | null = null;

  const send = (msg: ServerToBridge) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  };

  const fail = (code: ServerToBridge extends { code: infer C } ? C : never, message: string) => {
    send({ type: "error", code, message, fatal: true } as ServerToBridge);
    ws.close(4001, message);
  };

  // A bridge that does not authenticate promptly is dropped.
  const helloTimer = setTimeout(() => {
    if (!conn) ws.close(4008, "hello timeout");
  }, 10_000);

  ws.on("message", (raw, isBinary) => {
    void (async () => {
      try {
        if (isBinary) {
          if (!conn) return;
          conn.lastSeen = Date.now();
          conn.framesReceived += 1;
          telemetryHub.ingestFrames(conn.auth.device_id, new Uint8Array(raw as Buffer));
          return;
        }

        const msg = JSON.parse(String(raw)) as BridgeToServer;

        if (msg.type === "hello") {
          clearTimeout(helloTimer);
          if (msg.wireVersion !== WIRE_VERSION) {
            fail(
              "wire_version_mismatch" as never,
              `This server speaks wire version ${WIRE_VERSION}; the bridge speaks ${msg.wireVersion}. Update the APEXLAB Bridge.`,
            );
            return;
          }
          const auth = await telemetryHub.authenticate(msg.deviceToken);
          if (!auth) {
            fail("invalid_token" as never, "This device token is not valid or has been revoked.");
            return;
          }
          conn = { ws, auth, lastSeen: Date.now(), framesReceived: 0 };
          connections.add(conn);

          // Rotate on every successful connect: a token captured from disk or from a log
          // is useless the moment the real bridge reconnects.
          const rotated = await telemetryHub.rotate(auth);
          send({
            type: "welcome",
            deviceId: auth.device_id,
            userId: auth.user_id,
            displayName: auth.display_name ?? "Driver",
            ...(rotated ? { rotatedToken: rotated } : {}),
          });
          send({ type: "config", sampleRateHz: 30, sendWorldPosition: true });
          console.log(`[apexlab] bridge connected · device ${auth.device_id}`);
          return;
        }

        if (!conn) return;
        conn.lastSeen = Date.now();

        switch (msg.type) {
          case "session_start": {
            const d = (msg.descriptor ?? {}) as Record<string, unknown>;
            const sessionId = await telemetryHub.startSession({
              auth: conn.auth,
              gameId: String(d.gameId ?? "f1-25"),
              gameVersion: (d.gameVersion as string | null) ?? null,
              platform: (d.platform as string | null) ?? null,
              trackId: (d.trackId as string | null) ?? null,
              carId: (d.carId as string | null) ?? null,
              kind: String(d.kind ?? "unknown"),
              weather: String(d.weather ?? "unknown"),
              airTempC: (d.airTempC as number | null) ?? null,
              trackTempC: (d.trackTempC as number | null) ?? null,
              assists: d.assists ?? {},
              inputDevice: String(d.inputDevice ?? "unknown"),
              visibility: "private",
            });
            send({ type: "ack", of: `session_start:${sessionId}` });
            break;
          }

          case "lap_complete": {
            const blob = msg.telemetry ? Buffer.from(msg.telemetry, "base64") : null;
            const result = await telemetryHub.completeLap({
              deviceId: conn.auth.device_id,
              completion: msg.completion as never,
              telemetryBlob: blob ? new Uint8Array(blob) : null,
            });
            if (result) {
              send({ type: "ack", of: `lap:${result.lapId}` });
              if (!result.verified && result.failures.length) {
                console.warn(
                  `[apexlab] lap ${result.lapId} stored but not verified: ${result.failures.join(", ")}`,
                );
              }
            }
            break;
          }

          case "race_result":
            await telemetryHub.completeRace({
              deviceId: conn.auth.device_id,
              result: msg.result as never,
            });
            send({ type: "ack", of: "race_result" });
            break;

          case "session_end":
            await telemetryHub.endSession(conn.auth.device_id);
            send({ type: "ack", of: "session_end" });
            break;

          case "heartbeat":
            send({ type: "ping" });
            break;

          case "log":
            if (msg.level === "error") console.error(`[bridge] ${msg.message}`);
            break;
        }
      } catch (err) {
        console.error("[apexlab] bridge message failed", err);
      }
    })();
  });

  ws.on("close", () => {
    clearTimeout(helloTimer);
    if (conn) {
      connections.delete(conn);
      void telemetryHub.endSession(conn.auth.device_id);
      console.log(`[apexlab] bridge disconnected · device ${conn.auth.device_id}`);
    }
  });

  ws.on("error", (err) => console.error("[apexlab] bridge socket error", err));
}

// Reap sockets whose bridge has gone away without closing cleanly (laptop lid, Wi-Fi drop).
const reaper = setInterval(() => {
  const now = Date.now();
  for (const c of connections) {
    if (now - c.lastSeen > IDLE_TIMEOUT_MS) {
      c.ws.close(4000, "idle");
      connections.delete(c);
      void telemetryHub.endSession(c.auth.device_id);
    }
  }
}, 15_000);

server.listen(port, hostname, () => {
  console.log(`  APEXLAB ready on http://${hostname}:${port}`);
  console.log(`  Telemetry socket: ws://${hostname}:${port}/ws/telemetry`);
  if (!process.env.DATABASE_URL) {
    console.log("  No DATABASE_URL — running in Demo Mode. Visit /setup for instructions.");
  }
});

function shutdown(signal: string): void {
  console.log(`\n  ${signal} — shutting down.`);
  clearInterval(reaper);
  for (const c of connections) c.ws.close(1001, "server shutting down");
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5_000).unref();
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
