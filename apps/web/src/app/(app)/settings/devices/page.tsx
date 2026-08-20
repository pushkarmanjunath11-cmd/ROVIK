import { listDevices } from "@apexlab/db";
import { formatAgo } from "@apexlab/telemetry-core";
import type { Metadata } from "next";

import { DeviceList } from "@/components/app/DeviceList";
import { PairDeviceCard } from "@/components/app/PairDevice";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Devices" };
export const dynamic = "force-dynamic";

const ONLINE_WINDOW_MS = 90_000;

export default async function DevicesPage() {
  const user = await requireUser();
  const devices = await listDevices(user.id).catch(() => []);
  const now = Date.now();

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <header className="pb-2">
        <p className="eyebrow">Settings</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink-50">Devices</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-400">
          A device is a machine running the APEXLAB Bridge. It listens for the telemetry your
          game broadcasts and forwards it to your account. Consoles cannot run software, so
          for PlayStation and Xbox the bridge runs on another machine on the same network and
          the game is pointed at it.
        </p>
      </header>

      <PairDeviceCard />

      <Panel>
        <PanelHeader
          eyebrow="Connected"
          title={`${devices.length} device${devices.length === 1 ? "" : "s"}`}
        />
        <PanelBody className="p-0">
          <DeviceList
            devices={devices.map((d) => ({
              id: d.id,
              name: d.name,
              kind: d.kind,
              status: d.status,
              bridgeVersion: d.bridge_version,
              udpPort: d.udp_port,
              packetRateHz: d.packet_rate_hz,
              online: !!d.last_seen_at && now - new Date(d.last_seen_at).getTime() < ONLINE_WINDOW_MS,
              lastSeenLabel: d.last_seen_at
                ? formatAgo(now - new Date(d.last_seen_at).getTime())
                : "never",
              lastPacketLabel: d.last_packet_at
                ? formatAgo(now - new Date(d.last_packet_at).getTime())
                : null,
              hasLiveSession: !!d.current_session_id,
            }))}
          />
        </PanelBody>
      </Panel>
    </div>
  );
}
