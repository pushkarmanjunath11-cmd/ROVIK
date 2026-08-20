/**
 * The bridge's half of the wire protocol in `packages/telemetry-core/src/wire.ts`.
 *
 * Owns exactly one WebSocket to `/ws/telemetry`, the `hello` handshake, and reconnection.
 * A bridge that does not authenticate promptly is dropped by the server (§ server.ts), and
 * a bridge whose token is rejected must stop and say why rather than spin silently — the
 * device token is opaque and rotates on every reconnect (ARCHITECTURE §5), so a stale
 * token is expected after e.g. revoking the device from Settings.
 */

import { WebSocket } from "ws";

import { BRIDGE_VERSION, WIRE_VERSION, saveCredential, type StoredCredential } from "./config";
import type { BridgeToServer, ServerToBridge } from "@apexlab/telemetry-core";

export type ConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "closed"
  | "fatal";

export interface WsClientOptions {
  server: string;
  credential: StoredCredential;
  udpPort: number;
  onState?: (state: ConnectionState, detail?: string) => void;
  onMessage?: (msg: ServerToBridge) => void;
}

const RECONNECT_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

/** ws:// stays ws://; wss:// stays wss:// — the server URL is already in wire form. */
function wireUrl(serverUrl: string): string {
  const base = serverUrl.replace(/\/+$/, "");
  return `${base}/ws/telemetry`;
}

export class BridgeWsClient {
  private ws: WebSocket | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  private helloAcked = false;
  private credential: StoredCredential;

  constructor(private readonly opts: WsClientOptions) {
    this.credential = opts.credential;
  }

  connect(): void {
    this.stopped = false;
    this.open();
  }

  close(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close(1000, "bridge shutting down");
    this.ws = null;
  }

  get connected(): boolean {
    return this.helloAcked && this.ws?.readyState === WebSocket.OPEN;
  }

  send(msg: BridgeToServer): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  sendFrames(bytes: Uint8Array): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(bytes, { binary: true });
  }

  private open(): void {
    this.opts.onState?.(this.reconnectAttempt === 0 ? "connecting" : "reconnecting");
    const ws = new WebSocket(wireUrl(this.opts.server));
    this.ws = ws;
    this.helloAcked = false;

    ws.on("open", () => {
      this.send({
        type: "hello",
        wireVersion: WIRE_VERSION,
        bridgeVersion: BRIDGE_VERSION,
        deviceToken: this.credential.deviceToken,
        os: process.platform,
        udpPort: this.opts.udpPort,
      });
    });

    ws.on("message", (raw, isBinary) => {
      if (isBinary) return; // the bridge never receives binary frames, only sends them
      let msg: ServerToBridge;
      try {
        msg = JSON.parse(String(raw)) as ServerToBridge;
      } catch {
        return;
      }
      this.handleMessage(msg);
    });

    ws.on("close", (code, reasonBuf) => {
      const reason = reasonBuf.toString() || `code ${code}`;
      if (this.stopped) {
        this.opts.onState?.("closed", reason);
        return;
      }
      // 4xxx close codes are the server's `fail()` path in server.ts — fatal by convention.
      if (code >= 4000 && code < 4100 && code !== 4000) {
        this.opts.onState?.("fatal", reason);
        return;
      }
      this.scheduleReconnect(reason);
    });

    ws.on("error", (err) => {
      // 'close' always follows 'error' on a WebSocket, so reconnection is scheduled there.
      this.opts.onState?.("reconnecting", err.message);
    });
  }

  private handleMessage(msg: ServerToBridge): void {
    this.opts.onMessage?.(msg);
    switch (msg.type) {
      case "welcome":
        this.helloAcked = true;
        this.reconnectAttempt = 0;
        if (msg.rotatedToken) {
          this.credential = { ...this.credential, deviceToken: msg.rotatedToken };
          saveCredential(this.credential);
        }
        this.opts.onState?.("connected", msg.displayName);
        break;
      case "error":
        if (msg.fatal) this.opts.onState?.("fatal", msg.message);
        break;
      case "ping":
      case "ack":
      case "config":
        break;
    }
  }

  private scheduleReconnect(reason: string): void {
    this.opts.onState?.("reconnecting", reason);
    const delay = RECONNECT_DELAYS_MS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)]!;
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      if (!this.stopped) this.open();
    }, delay);
  }
}
