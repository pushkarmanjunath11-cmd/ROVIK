import {
  computeDriverScore,
  formatDelta,
  formatLapTime,
  formatRelativeTime,
  getTrackGeometry,
  TRACKS_BY_ID,
} from "@apexlab/telemetry-core";
import {
  loadLapTelemetry,
  personalBest,
  recentLaps,
  recentSessions,
} from "@apexlab/db";
import { ArrowRight, Cable } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";

import { CoachCard } from "@/components/app/CoachBrief";
import { LapTimeTrend } from "@/components/app/LapTimeTrend";
import { EmptyState } from "@/components/ui/feedback";
import { DataTable, Meter, Panel, PanelBody, PanelFooter, PanelHeader, Stat, Td, Th, Tr } from "@/components/ui/panel";
import { Badge, Button } from "@/components/ui/primitives";
import { latestCoachBrief } from "@/lib/ai/coach";
import { can, requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireUser();
  const [laps, sessions] = await Promise.all([
    recentLaps(user.id, 40).catch(() => []),
    recentSessions(user.id, 6).catch(() => []),
  ]);

  const validLaps = laps.filter((l) => l.validity === "valid" && l.lap_time_ms);
  const latestSession = sessions[0] ?? null;
  const latestTrackId = latestSession?.track_id ?? validLaps[0]?.track_id ?? null;
  const track = latestTrackId ? TRACKS_BY_ID.get(latestTrackId) : null;

  const pb =
    latestTrackId && latestSession
      ? await personalBest(user.id, latestSession.game_id, latestTrackId).catch(() => null)
      : null;

  const sessionBest = validLaps
    .filter((l) => l.session_id === latestSession?.id)
    .reduce<number | null>(
      (a, l) => (a === null || (l.lap_time_ms as number) < a ? (l.lap_time_ms as number) : a),
      null,
    );

  // Driver score over whatever telemetry is on hand. Loading blobs for the last few laps
  // is cheap; loading them for the whole history would not be, so the dashboard score is
  // explicitly a recent-form number and is labelled as such.
  const scoreLaps = validLaps.slice(0, 8);
  const telemetry = await Promise.all(
    scoreLaps.map((l) => loadLapTelemetry(l.id, user.id).catch(() => null)),
  );
  const segments = latestTrackId ? (getTrackGeometry(latestTrackId)?.segments ?? []) : [];
  const score = computeDriverScore({
    laps: scoreLaps.map((l, i) => ({
      lapId: l.id,
      telemetry: telemetry[i] ?? null,
      lapTimeMs: l.lap_time_ms,
      valid: true,
    })),
    segments,
    referenceLapMs: track?.referenceLapMs ?? null,
  });

  // The engineer's brief is entitlement-gated, and is loaded defensively: a slow or
  // failing coach must never take the dashboard down with it.
  const coachBrief = can(user, "ai_coach_enabled")
    ? await latestCoachBrief(user.id).catch(() => null)
    : null;

  const greeting = timeGreeting();

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-6 pb-2">
        <div>
          <p className="eyebrow">{greeting}</p>
          <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-ink-50">
            {user.profile?.display_name ?? "Driver"}
          </h1>
        </div>
        <div className="flex flex-wrap items-end gap-8">
          <Stat
            label="Driver score"
            value={score.sampleLaps > 0 ? score.composite.toFixed(0) : "—"}
            size="lg"
            tone="accent"
            hint={
              score.sampleLaps > 0
                ? `${(score.confidence * 100).toFixed(0)}% confidence · last ${score.sampleLaps} laps`
                : "Record a few laps to get a score"
            }
          />
          {latestSession ? (
            <Stat
              label="Recent session"
              value={track?.displayName ?? latestSession.track_id ?? "Unknown"}
              size="sm"
              hint={formatRelativeTime(latestSession.started_at)}
            />
          ) : null}
          {sessionBest ? (
            <Stat label="Session best" value={formatLapTime(sessionBest)} size="sm" />
          ) : null}
          {pb ? (
            <Stat
              label="Personal best"
              value={formatLapTime(pb.lap_time_ms)}
              size="sm"
              delta={
                sessionBest
                  ? {
                      value: formatDelta(sessionBest - pb.lap_time_ms),
                      direction: sessionBest <= pb.lap_time_ms ? "gain" : "loss",
                    }
                  : null
              }
            />
          ) : null}
        </div>
      </header>

      {laps.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Cable className="size-8" />}
            title="No telemetry yet"
            body="Connect a device and drive a lap. APEXLAB starts analysing the moment the first packet arrives — there is nothing else to configure."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button asChild>
                  <Link href="/settings/devices">
                    Connect a device <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/demo">Explore demo mode</Link>
                </Button>
              </div>
            }
          />
        </Panel>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
            <Panel>
              <PanelHeader
                eyebrow="Recent laps"
                title="Your last laps"
                action={
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/laps">View all</Link>
                  </Button>
                }
              />
              <PanelBody className="p-0">
                <DataTable>
                  <thead>
                    <tr>
                      <Th>Track</Th>
                      <Th numeric>Lap</Th>
                      <Th numeric>Delta to PB</Th>
                      <Th>Status</Th>
                      <Th numeric>When</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {laps.slice(0, 8).map((lap) => (
                      <Tr key={lap.id} interactive>
                        <Td>
                          <Link href={`/laps/${lap.id}`} className="hover:text-amber-400">
                            {lap.track_name ?? lap.track_id ?? "Unknown"}
                          </Link>
                        </Td>
                        <Td numeric className="font-medium text-ink-50">
                          {formatLapTime(lap.lap_time_ms)}
                        </Td>
                        <Td
                          numeric
                          className={
                            pb && lap.lap_time_ms
                              ? lap.lap_time_ms > pb.lap_time_ms
                                ? "text-delta-loss"
                                : "text-delta-gain"
                              : "text-ink-600"
                          }
                        >
                          {pb && lap.lap_time_ms
                            ? formatDelta(lap.lap_time_ms - pb.lap_time_ms)
                            : "—"}
                        </Td>
                        <Td>
                          {lap.validity === "valid" ? (
                            <Badge tone="good">Valid</Badge>
                          ) : (
                            <Badge tone="warn">{lap.validity.replace("_", " ")}</Badge>
                          )}
                        </Td>
                        <Td numeric className="text-ink-500">
                          {formatRelativeTime(lap.created_at)}
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </DataTable>
              </PanelBody>
            </Panel>

            <Panel>
              <PanelHeader eyebrow="Performance" title="Driver score breakdown" />
              <PanelBody className="space-y-4">
                <Meter label="Braking" value={num(score.braking)} unavailable="Needs lap telemetry" />
                <Meter label="Cornering" value={num(score.cornering)} unavailable="Needs lap telemetry" />
                <Meter label="Throttle" value={num(score.throttle)} unavailable="Needs lap telemetry" />
                <Meter label="Consistency" value={num(score.consistency)} unavailable="Needs three valid laps" />
                <Meter label="Racecraft" value={num(score.racecraft)} unavailable="Race sessions only" />
                <Meter label="Pace" value={num(score.pace)} unavailable="No circuit benchmark yet" />
              </PanelBody>
              {score.notes.length > 0 ? (
                <PanelFooter>
                  <ul className="space-y-1">
                    {score.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </PanelFooter>
              ) : null}
            </Panel>
          </div>

          <CoachCard
            brief={coachBrief}
            href={coachBrief?.sessionId ? `/coach?session=${coachBrief.sessionId}` : "/coach"}
          />

          <Panel>
            <PanelHeader
              eyebrow="Progress"
              title="Lap time over your recent sessions"
              action={<span className="text-xs text-ink-600">Valid laps only</span>}
            />
            <PanelBody>
              <LapTimeTrend
                points={validLaps
                  .slice()
                  .reverse()
                  .map((l) => ({
                    at: new Date(l.created_at).toISOString(),
                    lapTimeMs: l.lap_time_ms as number,
                    trackId: l.track_id ?? "unknown",
                    trackName: l.track_name ?? l.track_id ?? "Unknown",
                  }))}
              />
            </PanelBody>
          </Panel>
        </>
      )}
    </div>
  );
}

function num(v: number | null): number | null {
  return v === null ? null : Number(v);
}

function timeGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning, driver";
  if (h < 18) return "Good afternoon, driver";
  return "Good evening, driver";
}
