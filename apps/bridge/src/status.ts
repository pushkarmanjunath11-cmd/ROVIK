/**
 * Single-line terminal status, honest about what is and is not happening
 * (ARCHITECTURE §3.2/§3.7 — never a bare "ERROR").
 */

export interface StatusState {
  connection: "connecting" | "connected" | "reconnecting" | "closed" | "fatal";
  connectionDetail: string | null;
  udp: "listening" | "detected" | "error";
  game: string | null;
  packetsReceived: number;
  packetRateHz: number;
}

export function formatStatusLine(s: StatusState): string {
  const conn =
    s.connection === "connected"
      ? "● connected"
      : s.connection === "connecting"
        ? "○ connecting…"
        : s.connection === "reconnecting"
          ? `○ reconnecting${s.connectionDetail ? ` (${s.connectionDetail})` : ""}`
          : s.connection === "fatal"
            ? `✖ stopped: ${s.connectionDetail ?? "unknown error"}`
            : "○ closed";

  const udp =
    s.udp === "error"
      ? "UDP: error"
      : s.game
        ? `${s.game} detected`
        : "listening — no telemetry yet";

  return `${conn}  ·  ${udp}  ·  ${s.packetsReceived} packets  ·  ${s.packetRateHz.toFixed(0)} pkt/s`;
}

/** Rewrites the current terminal line in place; falls back to plain logs when not a TTY. */
export function renderStatus(s: StatusState): void {
  const line = formatStatusLine(s);
  if (process.stdout.isTTY) {
    process.stdout.write(`\r\x1b[K  ${line}`);
  } else {
    console.log(line);
  }
}
