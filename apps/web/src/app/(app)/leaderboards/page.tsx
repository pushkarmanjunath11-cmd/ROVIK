import { formatLapTime, formatSectorTime, MAPPED_TRACK_IDS, TRACKS_BY_ID } from "@apexlab/telemetry-core";
import { leaderboard } from "@apexlab/db";
import type { Metadata } from "next";

import { LeaderboardFilterBar } from "@/components/app/LeaderboardFilterBar";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/primitives";
import { DataTable, Panel, PanelBody, PanelHeader, Td, Th, Tr } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Leaderboards" };
export const dynamic = "force-dynamic";

const GAME_ID = "f1-25"; // the only title APEXLAB parses today — see telemetry-f1

export default async function LeaderboardsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  const params = await searchParams;

  const track = params.track && TRACKS_BY_ID.has(params.track) ? params.track : MAPPED_TRACK_IDS[0]!;
  const platform = params.platform ?? "any";
  const input = params.input ?? "any";
  const assists = params.assists ?? "any";
  const scope = params.scope === "friends" ? "friends" : "global";

  const rows = await leaderboard({
    gameId: GAME_ID,
    trackId: track,
    platform: platform === "any" ? null : platform,
    inputDevice: input === "any" ? null : input,
    assistsOff: assists === "off",
    scope,
    viewerId: user.id,
    limit: 100,
  }).catch(() => null);

  const trackDef = TRACKS_BY_ID.get(track);
  const leaderMs = rows?.[0]?.lap_time_ms ?? null;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <header className="pb-2">
        <p className="eyebrow">Leaderboards</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink-50">
          {trackDef?.displayName ?? track}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-400">
          Only <strong className="text-ink-200">Verified</strong> laps appear here — ones that
          passed server-side plausibility checks with full telemetry present. A lap the bridge
          could not verify still counts for you, just not for the ladder (ARCHITECTURE §3.6).
        </p>
      </header>

      <LeaderboardFilterBar
        tracks={MAPPED_TRACK_IDS.map((id) => ({ id, displayName: TRACKS_BY_ID.get(id)?.displayName ?? id }))}
        values={{ track, platform, input, assists, scope }}
      />

      <Panel>
        <PanelHeader
          eyebrow={scope === "friends" ? "Friends" : "Global"}
          title={`${rows?.length ?? 0} verified lap${rows?.length === 1 ? "" : "s"}`}
        />
        <PanelBody className="p-0">
          {rows === null ? (
            <EmptyState
              title="Leaderboards need a database"
              body="This deployment has no database configured, so there is nothing to rank yet. See /setup."
            />
          ) : rows.length === 0 ? (
            <EmptyState
              title={scope === "friends" ? "None of your friends have set a time here yet" : "No verified laps here yet"}
              body="Be the first — drive a valid lap on this circuit and, once it passes verification, it will appear on this board."
            />
          ) : (
            <DataTable>
              <thead>
                <tr>
                  <Th numeric>Rank</Th>
                  <Th>Driver</Th>
                  <Th numeric>Time</Th>
                  <Th numeric>S1</Th>
                  <Th numeric>S2</Th>
                  <Th numeric>S3</Th>
                  <Th numeric>Delta</Th>
                  <Th>Platform</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const mine = r.user_id === user.id;
                  return (
                    <Tr key={r.lap_id} className={cn(mine && "bg-amber-500/[0.06]")}>
                      <Td numeric className="text-ink-500">
                        {r.position}
                      </Td>
                      <Td>
                        <span className={cn("text-ink-100", mine && "font-semibold text-amber-300")}>
                          {r.display_name}
                        </span>
                        {mine ? (
                          <Badge tone="accent" className="ml-2">
                            You
                          </Badge>
                        ) : null}
                      </Td>
                      <Td numeric className="font-medium text-ink-50">
                        {formatLapTime(r.lap_time_ms)}
                      </Td>
                      <Td numeric>{formatSectorTime(r.sector_1_ms)}</Td>
                      <Td numeric>{formatSectorTime(r.sector_2_ms)}</Td>
                      <Td numeric>{formatSectorTime(r.sector_3_ms)}</Td>
                      <Td numeric className="text-ink-500">
                        {leaderMs === null || r.lap_time_ms === leaderMs
                          ? "—"
                          : `+${((r.lap_time_ms - leaderMs) / 1000).toFixed(3)}`}
                      </Td>
                      <Td className="capitalize text-ink-400">{r.platform ?? "—"}</Td>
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
