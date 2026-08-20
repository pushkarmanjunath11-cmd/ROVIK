import { formatDelta, formatLapTime, formatRelativeTime, formatSectorTime } from "@apexlab/telemetry-core";
import { recentLaps } from "@apexlab/db";
import Link from "next/link";
import type { Metadata } from "next";

import { EmptyState } from "@/components/ui/feedback";
import { DataTable, Panel, PanelBody, PanelHeader, Td, Th, Tr } from "@/components/ui/panel";
import { Badge, Button } from "@/components/ui/primitives";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Laps" };
export const dynamic = "force-dynamic";

export default async function LapsPage() {
  const user = await requireUser();
  const laps = await recentLaps(user.id, 200).catch(() => []);

  // Best valid lap per circuit, so the delta column compares like with like.
  const bestByTrack = new Map<string, number>();
  for (const l of laps) {
    if (l.validity !== "valid" || !l.lap_time_ms || !l.track_id) continue;
    const current = bestByTrack.get(l.track_id);
    if (current === undefined || l.lap_time_ms < current) bestByTrack.set(l.track_id, l.lap_time_ms);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <header className="pb-2">
        <p className="eyebrow">History</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink-50">Laps</h1>
        <p className="mt-2 text-sm text-ink-400">
          Every lap APEXLAB has recorded for you. Delta is measured against your own best on
          that circuit.
        </p>
      </header>

      <Panel>
        <PanelHeader eyebrow="All laps" title={`${laps.length} recorded`} />
        <PanelBody className="p-0">
          {laps.length === 0 ? (
            <EmptyState
              title="No laps recorded yet"
              body="Once a paired device sends telemetry, every completed lap lands here automatically."
              action={
                <Button asChild variant="outline">
                  <Link href="/settings/devices">Connect a device</Link>
                </Button>
              }
            />
          ) : (
            <DataTable>
              <thead>
                <tr>
                  <Th>Circuit</Th>
                  <Th numeric>Lap</Th>
                  <Th numeric>Time</Th>
                  <Th numeric>S1</Th>
                  <Th numeric>S2</Th>
                  <Th numeric>S3</Th>
                  <Th numeric>Δ best</Th>
                  <Th>Status</Th>
                  <Th numeric>When</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {laps.map((lap) => {
                  const best = lap.track_id ? bestByTrack.get(lap.track_id) : undefined;
                  const delta =
                    best !== undefined && lap.lap_time_ms ? lap.lap_time_ms - best : null;
                  return (
                    <Tr key={lap.id} interactive>
                      <Td>{lap.track_name ?? lap.track_id ?? "Unknown"}</Td>
                      <Td numeric className="text-ink-500">
                        {lap.lap_number}
                      </Td>
                      <Td numeric className="font-medium text-ink-50">
                        {formatLapTime(lap.lap_time_ms)}
                      </Td>
                      <Td numeric>{formatSectorTime(lap.sector_1_ms)}</Td>
                      <Td numeric>{formatSectorTime(lap.sector_2_ms)}</Td>
                      <Td numeric>{formatSectorTime(lap.sector_3_ms)}</Td>
                      <Td
                        numeric
                        className={
                          delta === null
                            ? "text-ink-600"
                            : delta > 0
                              ? "text-delta-loss"
                              : "text-delta-gain"
                        }
                      >
                        {delta === null ? "—" : delta === 0 ? "best" : formatDelta(delta)}
                      </Td>
                      <Td>
                        {lap.validity === "valid" ? (
                          lap.verified ? (
                            <Badge tone="good">Verified</Badge>
                          ) : (
                            <Badge tone="neutral">Valid</Badge>
                          )
                        ) : (
                          <Badge tone="warn">{lap.validity.replace("_", " ")}</Badge>
                        )}
                      </Td>
                      <Td numeric className="text-ink-500">
                        {formatRelativeTime(lap.created_at)}
                      </Td>
                      <Td>
                        <Link
                          href={`/laps/${lap.id}`}
                          className="text-xs text-amber-400 underline-offset-4 hover:underline"
                        >
                          Analyse
                        </Link>
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </DataTable>
          )}
        </PanelBody>
      </Panel>
    </div>
  );
}
