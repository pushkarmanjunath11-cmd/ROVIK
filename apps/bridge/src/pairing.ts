/**
 * Pairing-code claim.
 *
 * The bridge exchanges a short-lived, single-use pairing code (issued from
 * Settings → Devices, typed in by the user) for a long-lived device token, by calling the
 * same `/api/v1/devices/pair/claim` endpoint the rest of the platform uses. This is the
 * only HTTP the bridge ever makes to APEXLAB; everything else is the WSS telemetry socket.
 */

import { BRIDGE_VERSION, WIRE_VERSION, type DeviceKind } from "./config";

export interface ClaimResult {
  deviceId: string;
  deviceToken: string;
  displayName: string;
  wireVersion: number;
}

export class PairingError extends Error {}

/** ws:// → http://, wss:// → https://; leaves an already-http(s) URL untouched. */
export function toHttpBase(serverUrl: string): string {
  return serverUrl.replace(/^ws:\/\//, "http://").replace(/^wss:\/\//, "https://");
}

export async function claimPairingCode(input: {
  server: string;
  code: string;
  deviceName: string;
  deviceKind: DeviceKind;
  udpPort: number;
}): Promise<ClaimResult> {
  const url = `${toHttpBase(input.server)}/api/v1/devices/pair/claim`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: input.code.trim().toUpperCase(),
        deviceName: input.deviceName,
        deviceKind: input.deviceKind,
        bridgeVersion: BRIDGE_VERSION,
        osVersion: process.version,
        udpPort: input.udpPort,
      }),
    });
  } catch (err) {
    throw new PairingError(
      `Could not reach ${url} — check --server and that APEXLAB is running. (${(err as Error).message})`,
    );
  }

  const body = (await response.json().catch(() => null)) as
    | (ClaimResult & { error?: string; message?: string })
    | null;

  if (!response.ok || !body || !body.deviceToken) {
    const message = body?.message ?? `Pairing failed with HTTP ${response.status}.`;
    throw new PairingError(message);
  }
  if (body.wireVersion !== WIRE_VERSION) {
    throw new PairingError(
      `Server speaks wire version ${body.wireVersion}; this bridge speaks ${WIRE_VERSION}. Update the bridge.`,
    );
  }

  return {
    deviceId: body.deviceId,
    deviceToken: body.deviceToken,
    displayName: body.displayName,
    wireVersion: body.wireVersion,
  };
}
