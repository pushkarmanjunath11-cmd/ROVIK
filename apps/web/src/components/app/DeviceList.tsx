"use client";

import { Monitor } from "lucide-react";
import * as React from "react";

import { EmptyState } from "@/components/ui/feedback";
import { Badge, Button, StatusDot } from "@/components/ui/primitives";

export interface DeviceView {
  id: string;
  name: string;
  kind: string;
  status: string;
  bridgeVersion: string | null;
  udpPort: number | null;
  packetRateHz: number | null;
  online: boolean;
  lastSeenLabel: string;
  lastPacketLabel: string | null;
  hasLiveSession: boolean;
}

export function DeviceList({ devices }: { devices: DeviceView[] }) {
  if (devices.length === 0) {
    return (
      <EmptyState
        icon={<Monitor className="size-8" />}
        title="No devices yet"
        body="Generate a pairing code above and enter it in the APEXLAB Bridge. Once paired, the device appears here with its live connection state."
      />
    );
  }

  return (
    <ul className="divide-y divide-[var(--hairline)]">
      {devices.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <StatusDot state={d.hasLiveSession ? "live" : d.online ? "online" : "offline"} />
              <span className="truncate text-sm font-medium text-ink-50">{d.name}</span>
              <Badge tone="neutral">{d.kind}</Badge>
              {d.hasLiveSession ? <Badge tone="live">Receiving</Badge> : null}
            </div>
            <p className="tnum mt-1 text-xs text-ink-500">
              {d.online ? "Connected" : "Offline"} · last seen {d.lastSeenLabel}
              {d.lastPacketLabel ? ` · last packet ${d.lastPacketLabel}` : ""}
              {d.packetRateHz ? ` · ${d.packetRateHz.toFixed(0)}/s` : ""}
              {d.udpPort ? ` · UDP ${d.udpPort}` : ""}
              {d.bridgeVersion ? ` · bridge ${d.bridgeVersion}` : ""}
            </p>
          </div>
          <form action={`/api/v1/devices/${d.id}/revoke`} method="post">
            <Button type="submit" variant="danger" size="sm">
              Revoke
            </Button>
          </form>
        </li>
      ))}
    </ul>
  );
}
