/**
 * CLI arguments and the on-disk device credential.
 *
 * The bridge never sees account credentials (ARCHITECTURE §5) — the only secret it ever
 * holds is a device token scoped to `telemetry:write`, obtained by pairing and rotated on
 * every reconnect. It is stored outside the repo, in the user's home directory, so it
 * survives a `git clone` / reinstall and is never accidentally committed.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join } from "node:path";

export const BRIDGE_VERSION = "0.1.0";
export const WIRE_VERSION = 1;

export interface BridgeArgs {
  /** Base URL of the APEXLAB server, e.g. https://app.apexlab.example. */
  server: string;
  /** UDP port to listen for game telemetry on. */
  udpPort: number;
  /** Pairing code to claim a fresh device token before starting. */
  pair: string | null;
  deviceName: string;
  help: boolean;
}

function defaultDeviceName(): string {
  return `${platform() === "win32" ? "Windows" : platform() === "darwin" ? "macOS" : "Linux"} bridge`;
}

export function parseArgs(argv: string[]): BridgeArgs {
  const out: BridgeArgs = {
    server: process.env.APEXLAB_SERVER ?? "ws://localhost:3000",
    udpPort: 20777,
    pair: null,
    deviceName: defaultDeviceName(),
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i]!;
    if (raw === "--help" || raw === "-h") {
      out.help = true;
      continue;
    }
    const [key, inline] = raw.replace(/^--/, "").split("=");
    const value = inline ?? argv[++i];
    if (value === undefined) continue;
    switch (key) {
      case "server":
        out.server = value;
        break;
      case "udp-port":
        out.udpPort = Number(value);
        break;
      case "pair":
        out.pair = value.trim().toUpperCase();
        break;
      case "device-name":
        out.deviceName = value;
        break;
      default:
        break;
    }
  }
  return out;
}

export function usage(): string {
  return `
APEXLAB Bridge — forwards game telemetry from this LAN to your APEXLAB account.

  apexlab-bridge --pair ABCD1234        Claim a pairing code (from Settings → Devices)
  apexlab-bridge                        Run using the previously paired device

  --server <url>       APEXLAB server, ws:// or wss://    (default ws://localhost:3000)
  --udp-port <n>       UDP port to listen on               (default 20777)
  --pair <code>        8-character pairing code
  --device-name <name> Label shown in Settings → Devices    (default "${defaultDeviceName()}")

Point your game's Telemetry Settings → UDP IP Address at the machine running this bridge,
port ${20777}, and start a session. Run this command on Windows/macOS/Linux — consoles cannot
run a bridge themselves and must send to a PC on the same network (ARCHITECTURE §3.1).
`;
}

export type DeviceKind = "windows" | "macos" | "linux" | "ios" | "android" | "other";

export function deviceKind(): DeviceKind {
  const p = platform();
  if (p === "win32") return "windows";
  if (p === "darwin") return "macos";
  if (p === "linux") return "linux";
  return "other";
}

interface StoredCredential {
  deviceId: string;
  deviceToken: string;
  displayName: string;
  server: string;
}

function credentialPath(): string {
  return join(homedir(), ".apexlab", "bridge.json");
}

export function loadCredential(): StoredCredential | null {
  try {
    const raw = readFileSync(credentialPath(), "utf-8");
    const parsed = JSON.parse(raw) as Partial<StoredCredential>;
    if (!parsed.deviceId || !parsed.deviceToken) return null;
    return parsed as StoredCredential;
  } catch {
    return null;
  }
}

export function saveCredential(cred: StoredCredential): void {
  const dir = join(homedir(), ".apexlab");
  mkdirSync(dir, { recursive: true });
  writeFileSync(credentialPath(), JSON.stringify(cred, null, 2), {
    encoding: "utf-8",
    mode: 0o600,
  });
}

export type { StoredCredential };
