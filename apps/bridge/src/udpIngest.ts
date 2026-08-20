/**
 * UDP telemetry listener.
 *
 * Binds the configured port and passively fingerprints whichever game adapter's header the
 * first well-formed packet matches (ARCHITECTURE §3.2 — this is fingerprinting, not network
 * scanning: the bridge never sends anything on this socket, only listens). Parsed packets
 * are fed into a `TelemetryResolver`, which turns them into session/frame/lap events.
 */

import { createSocket, type Socket } from "node:dgram";

import { detectAdapter, TelemetryResolver, type GameAdapter, type ResolverEvents } from "@apexlab/telemetry-core";
import { registerF1Adapters } from "@apexlab/telemetry-f1";

registerF1Adapters();

export type IngestStatus =
  | { state: "listening" }
  | { state: "detected"; game: string }
  | { state: "error"; message: string };

export interface UdpIngestOptions {
  port: number;
  events: ResolverEvents;
  onStatus?: (status: IngestStatus) => void;
  onPacket?: () => void;
}

export class UdpIngest {
  private socket: Socket | null = null;
  private adapter: GameAdapter | null = null;
  private readonly resolver: TelemetryResolver;
  private tickTimer: NodeJS.Timeout | null = null;

  constructor(private readonly opts: UdpIngestOptions) {
    this.resolver = new TelemetryResolver(opts.events, { idleTimeoutMs: 60_000 });
  }

  start(): void {
    const socket = createSocket("udp4");
    this.socket = socket;

    socket.on("message", (msg) => {
      this.opts.onPacket?.();
      this.handleDatagram(new Uint8Array(msg));
    });

    socket.on("error", (err) => {
      this.opts.onStatus?.({ state: "error", message: err.message });
    });

    socket.bind(this.opts.port, "0.0.0.0", () => {
      this.opts.onStatus?.({ state: "listening" });
    });

    this.tickTimer = setInterval(() => this.resolver.tick(), 5_000);
  }

  stop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.resolver.closeSession();
    this.socket?.close();
    this.socket = null;
  }

  private handleDatagram(buf: Uint8Array): void {
    if (!this.adapter) {
      const found = detectAdapter(buf);
      if (!found) return; // not a datagram any registered game adapter recognises
      this.adapter = found;
      this.opts.onStatus?.({ state: "detected", game: found.displayName });
    }

    let packet;
    try {
      packet = this.adapter.parse(buf);
    } catch {
      return; // a malformed datagram must never take the bridge down
    }
    if (!packet) return;
    this.resolver.ingest(packet);
  }
}
