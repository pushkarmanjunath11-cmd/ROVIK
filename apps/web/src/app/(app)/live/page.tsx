import { listDevices, liveSessionFor } from "@apexlab/db";
import { Cable, Radio } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";

import { LiveSessionView } from "@/components/app/LiveSessionView";
import { EmptyState } from "@/components/ui/feedback";
import { Panel } from "@/components/ui/panel";
import { Button } from "@/components/ui/primitives";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Live" };
export const dynamic = "force-dynamic";

const ONLINE_WINDOW_MS = 90_000;

export default async function LivePage() {
  const user = await requireUser();
  const live = await liveSessionFor(user.id).catch(() => null);

  if (live) {
    return <LiveSessionView sessionId={live.id} />;
  }

  const devices = await listDevices(user.id).catch(() => []);
  const now = Date.now();
  const onlineDevice = devices.find(
    (d) => d.last_seen_at && now - new Date(d.last_seen_at).getTime() < ONLINE_WINDOW_MS,
  );

  return (
    <div className="mx-auto max-w-3xl">
      <Panel>
        {devices.length === 0 ? (
          <EmptyState
            icon={<Cable className="size-8" />}
            title="No device connected"
            body="A live session needs the APEXLAB Bridge running on a machine on the same network as your game, forwarding telemetry. Pair one from Settings → Devices, then start a session."
            action={
              <Button asChild>
                <Link href="/settings/devices">Connect a device</Link>
              </Button>
            }
          />
        ) : !onlineDevice ? (
          <EmptyState
            icon={<Cable className="size-8" />}
            title="Your device is not sending telemetry"
            body={`"${devices[0]!.name}" has not been heard from recently. Check that the bridge is still running and that the game's UDP telemetry is pointed at it — Settings → Devices shows exactly when it was last seen.`}
            action={
              <Button asChild variant="outline">
                <Link href="/settings/devices">Check device status</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<Radio className="size-8" />}
            title="Device connected — no live session yet"
            body="The bridge is online but no session is open. Start a session in the game (practice, qualifying, race or time trial) and this page will pick it up automatically."
          />
        )}
      </Panel>
    </div>
  );
}
