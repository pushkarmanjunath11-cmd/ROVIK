"use client";

/**
 * Live session dashboard — current lap, delta, best, sector and inputs updating as the
 * bridge forwards frames, plus honest connection diagnostics (ARCHITECTURE §3.7: never a
 * bare "ERROR", always what/why/how).
 */

import { formatDelta, formatGear, formatLapTime, formatSpeed, TRACKS_BY_ID } from "@apexlab/telemetry-core";
import { Gauge, Radio } from "lucide-react";
import * as React from "react";

import { LiveTraceCanvas } from "@/components/telemetry/LiveTraceCanvas";
import { LiveTrackPosition } from "@/components/telemetry/LiveTrackPosition";
import { ErrorState } from "@/components/ui/feedback";
import { Panel, PanelBody, PanelHeader, Stat } from "@/components/ui/panel";
import { Badge, StatusDot } from "@/components/ui/primitives";
import { useLiveSession } from "@/lib/telemetry/useLiveSession";
import { cn } from "@/lib/utils";

export function LiveSessionView({ sessionId }: { sessionId: string }) {
  const { connection, session, frame, frameCount, lastFrameAt, historyRef, historyVersion } =
    useLiveSession(sessionId);
  const [nowTick, setNowTick] = React.useState(() => Date.now());

  React.useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const track = session?.trackId ? TRACKS_BY_ID.get(session.trackId) : null;
  const silentMs = lastFrameAt ? nowTick - lastFrameAt : null;
  const stale = silentMs !== null && silentMs > 5_000;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="eyebrow flex items-center gap-2">
            <Radio className="size-3.5" /> Live session
          </p>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink-50">
            {track?.displayName ?? session?.trackId ?? "Unknown circuit"}
          </h1>
        </div>
        <ConnectionBadge connection={connection} stale={stale} />
      </div>

      {connection === "closed" ? (
        <ErrorState
          what="This live session ended."
          why="The bridge disconnected, or the session was closed from the game side (session end, or the device went offline)."
          how={
            <p>
              Check <a href="/settings/devices">Settings → Devices</a> for the device&apos;s
              connection state, or start a new session — this page will pick it up
              automatically once <a href="/dashboard">Dashboard</a> shows a live badge again.
            </p>
          }
        />
      ) : stale ? (
        <ErrorState
          what="No telemetry for a few seconds."
          why="The stream to your browser is still open, but no frames have arrived from the bridge recently — most often a pause, a menu screen, or the game briefly losing focus."
          how={<p>This will resume on its own once frames start arriving again. If it does not, check the bridge&apos;s terminal for its own connection status.</p>}
        />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Panel>
            <PanelBody className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              <Stat
                label="Current lap"
                value={formatLapTime(frame?.currentLapMs ?? null)}
                size="lg"
                tone="accent"
              />
              <Stat
                label="Delta vs best"
                value={formatDelta(frame?.deltaMs ?? null)}
                size="lg"
              />
              <Stat label="Best this session" value={formatLapTime(frame?.bestLapMs ?? session?.bestLapMs ?? null)} size="lg" />
              <Stat label="Sector" value={frame?.sector ?? "—"} size="lg" />
            </PanelBody>
          </Panel>

          <Panel>
            <PanelHeader eyebrow="Inputs" title="Speed · throttle · brake" />
            <PanelBody className="h-56 p-3">
              <LiveTraceCanvas historyRef={historyRef} version={historyVersion} />
            </PanelBody>
          </Panel>

          <Panel>
            <PanelBody className="grid grid-cols-2 gap-6 sm:grid-cols-5">
              <Stat label="Speed" value={formatSpeed(frame?.speed ?? null)} unit="km/h" size="md" />
              <Stat label="Gear" value={formatGear(frame?.gear ?? null)} size="md" />
              <Stat label="RPM" value={frame?.rpm ? Math.round(frame.rpm) : "—"} size="md" />
              <Stat label="Throttle" value={pct(frame?.throttle ?? null)} size="md" />
              <Stat label="Brake" value={pct(frame?.brake ?? null)} size="md" />
            </PanelBody>
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel className="h-64">
            <PanelHeader eyebrow="Position" title="On track" />
            <PanelBody className="h-[calc(100%-52px)] p-2">
              <LiveTrackPosition trackId={session?.trackId ?? null} lapDistancePct={frame?.lapDistancePct ?? null} />
            </PanelBody>
          </Panel>

          <Panel>
            <PanelHeader
              eyebrow="Diagnostics"
              title="Stream"
              action={<Gauge className="size-4 text-ink-600" />}
            />
            <PanelBody className="space-y-2 text-sm">
              <Row label="Frames received" value={String(frameCount)} />
              <Row label="Lap" value={session ? `${frame?.lap ?? "—"} of ${session.lapCount || "—"}` : "—"} />
              <Row label="Game" value={session?.gameId ?? "—"} />
              <Row label="Session type" value={session?.kind.replace("_", " ") ?? "—"} />
            </PanelBody>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function pct(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return "—";
  return `${Math.round(v * 100)}%`;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-ink-500">{label}</span>
      <span className="tnum text-ink-200">{value}</span>
    </div>
  );
}

function ConnectionBadge({
  connection,
  stale,
}: {
  connection: "connecting" | "open" | "reconnecting" | "closed";
  stale: boolean;
}) {
  if (connection === "open" && !stale) {
    return (
      <Badge tone="live">
        <StatusDot state="live" /> Telemetry live
      </Badge>
    );
  }
  if (connection === "open" && stale) {
    return (
      <Badge tone="warn">
        <StatusDot state="warning" /> No recent frames
      </Badge>
    );
  }
  if (connection === "closed") {
    return (
      <Badge tone="neutral">
        <StatusDot state="offline" /> Disconnected
      </Badge>
    );
  }
  return (
    <Badge tone="neutral" className={cn(connection === "reconnecting" && "animate-pulse")}>
      <StatusDot state="offline" /> {connection === "reconnecting" ? "Reconnecting…" : "Connecting…"}
    </Badge>
  );
}
