#!/usr/bin/env tsx
/**
 * APEXLAB Bridge — the local companion described in ARCHITECTURE §3.1/§3.3.
 *
 *   GAME → UDP (LAN) → this process → WSS → APEXLAB → live dashboard
 *
 * Runs on a Windows/macOS/Linux machine on the same network as the game (a console cannot
 * run this itself). Listens for UDP telemetry, fingerprints the game, and forwards
 * normalised frames and completed laps to the paired APEXLAB account over a WebSocket.
 */

import type { ResolvedSession, TelemetryFrame } from "@apexlab/telemetry-core";

import { buildFrameBatch } from "./frameBatch";
import { deviceKind, loadCredential, parseArgs, saveCredential, usage, type StoredCredential } from "./config";
import { encodeLapBlob } from "./lapBlob";
import { claimPairingCode, PairingError } from "./pairing";
import { renderStatus, type StatusState } from "./status";
import { UdpIngest, type IngestStatus } from "./udpIngest";
import { BridgeWsClient, type ConnectionState } from "./wsClient";

const FRAME_FLUSH_MS = 250;
const HEARTBEAT_MS = 10_000;

async function resolveCredential(args: ReturnType<typeof parseArgs>): Promise<StoredCredential> {
  if (args.pair) {
    console.log(`Claiming pairing code ${args.pair}…`);
    try {
      const claimed = await claimPairingCode({
        server: args.server,
        code: args.pair,
        deviceName: args.deviceName,
        deviceKind: deviceKind(),
        udpPort: args.udpPort,
      });
      const credential: StoredCredential = {
        deviceId: claimed.deviceId,
        deviceToken: claimed.deviceToken,
        displayName: claimed.displayName,
        server: args.server,
      };
      saveCredential(credential);
      console.log(`Paired as "${claimed.displayName}". Credential saved to ~/.apexlab/bridge.json\n`);
      return credential;
    } catch (err) {
      if (err instanceof PairingError) {
        console.error(`\nPairing failed: ${err.message}`);
        process.exit(1);
      }
      throw err;
    }
  }

  const stored = loadCredential();
  if (!stored) {
    console.log(usage());
    console.error(
      "No paired device found. Generate a pairing code from Settings → Devices in APEXLAB, then run:\n" +
        "  apexlab-bridge --pair <CODE>\n",
    );
    process.exit(1);
  }
  return stored;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(usage());
    return;
  }

  const credential = await resolveCredential(args);

  let sessionUid: string | null = null;
  let frameBuffer: TelemetryFrame[] = [];
  let framesSent = 0;
  let packetsReceived = 0;
  let packetsInWindow = 0;
  let packetRateHz = 0;

  const status: StatusState = {
    connection: "connecting",
    connectionDetail: null,
    udp: "listening",
    game: null,
    packetsReceived: 0,
    packetRateHz: 0,
  };

  const ws = new BridgeWsClient({
    server: credential.server || args.server,
    credential,
    udpPort: args.udpPort,
    onState: (state: ConnectionState, detail) => {
      status.connection = state;
      status.connectionDetail = detail ?? null;
      renderStatus(status);
      if (state === "fatal") {
        process.stdout.write("\n");
        console.error(`\nBridge stopped: ${detail ?? "the server rejected this device."}`);
        ingest.stop();
        process.exit(1);
      }
    },
  });

  let latestSession: ResolvedSession | null = null;
  let sessionStartSent = false;
  let sessionStartTimer: NodeJS.Timeout | null = null;
  function sendSessionStartOnce(): void {
    if (sessionStartTimer) clearTimeout(sessionStartTimer);
    if (sessionStartSent || !latestSession) return;
    sessionStartSent = true;
    ws.send({
      type: "session_start",
      sessionUid: latestSession.sessionUid,
      descriptor: latestSession.descriptor,
    });
  }

  const ingest = new UdpIngest({
    port: args.udpPort,
    onPacket: () => {
      packetsReceived += 1;
      packetsInWindow += 1;
      status.packetsReceived = packetsReceived;
    },
    onStatus: (s: IngestStatus) => {
      if (s.state === "listening") status.udp = "listening";
      if (s.state === "detected") {
        status.udp = "detected";
        status.game = s.game;
      }
      if (s.state === "error") {
        console.error(`\nUDP socket error: ${s.message}`);
      }
      renderStatus(status);
    },
    events: {
      // The game's very first packet rarely carries session-scope facts (game, track,
      // weather) — those live in the SESSION packet, which the game sends only every 30th
      // tick (see @apexlab/sim's udpSender). The wire protocol has exactly one message for
      // announcing a session and the server opens a database row from it, so sending it on
      // the first packet would permanently record gameId "unknown" / trackId null, and
      // there is no follow-up message to correct it. So: wait for the descriptor to
      // actually resolve (or 1.5s, whichever first) before sending `session_start` once.
      onSessionStart(s) {
        sessionUid = s.sessionUid;
        frameBuffer = [];
        latestSession = s;
        sessionStartSent = false;
        if (sessionStartTimer) clearTimeout(sessionStartTimer);
        sessionStartTimer = setTimeout(sendSessionStartOnce, 1_500);
      },
      onSessionUpdate(s) {
        latestSession = s;
        if (!sessionStartSent && s.descriptor.gameId !== "unknown") sendSessionStartOnce();
      },
      onFrame(f) {
        frameBuffer.push(f);
      },
      onLapComplete(lap) {
        if (!sessionUid) return;
        ws.send({
          type: "lap_complete",
          sessionUid,
          lapNumber: lap.lapNumber,
          completion: lap.completion,
          telemetry: lap.telemetry ? encodeLapBlob(lap.telemetry) : null,
        });
      },
      onSessionEnd(uid) {
        ws.send({ type: "session_end", sessionUid: uid });
        sessionUid = null;
      },
      onRaceResult(result) {
        if (!sessionUid) return;
        ws.send({ type: "race_result", sessionUid, result });
      },
    },
  });

  const flushTimer = setInterval(() => {
    if (frameBuffer.length === 0) return;
    const batch = buildFrameBatch(frameBuffer);
    ws.sendFrames(batch);
    framesSent += frameBuffer.length;
    frameBuffer = [];
  }, FRAME_FLUSH_MS);

  const heartbeatTimer = setInterval(() => {
    packetRateHz = packetsInWindow / (HEARTBEAT_MS / 1000);
    packetsInWindow = 0;
    status.packetRateHz = packetRateHz;
    if (ws.connected) {
      ws.send({ type: "heartbeat", packetRateHz, framesSent, droppedFrames: 0 });
    }
    renderStatus(status);
  }, HEARTBEAT_MS);

  const statusTimer = setInterval(() => renderStatus(status), 1_000);

  console.log(`APEXLAB Bridge — paired as "${credential.displayName}"`);
  console.log(`Listening for UDP telemetry on 0.0.0.0:${args.udpPort}`);
  console.log(`Forwarding to ${credential.server || args.server}\n`);

  ingest.start();
  ws.connect();

  const shutdown = () => {
    console.log("\n\nShutting down.");
    clearInterval(flushTimer);
    clearInterval(heartbeatTimer);
    clearInterval(statusTimer);
    ingest.stop();
    ws.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
