import { formatLapTime, formatRelativeTime, TRACKS_BY_ID } from "@apexlab/telemetry-core";
import { recentSessions } from "@apexlab/db";
import { Lock } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";

import { CoachBrief } from "@/components/app/CoachBrief";
import { EmptyState } from "@/components/ui/feedback";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Badge, Button } from "@/components/ui/primitives";
import { coachSessionForUser } from "@/lib/ai/coach";
import { can, requireUser } from "@/lib/auth/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Race engineer" };
export const dynamic = "force-dynamic";

export default async function CoachPage({
  searchParams,
}: {
  searchParams: Promise<{ session?: string }>;
}) {
  const user = await requireUser();
  const { session: requested } = await searchParams;
  const sessions = await recentSessions(user.id, 20).catch(() => []);

  if (!can(user, "ai_coach_enabled")) {
    return (
      <div className="mx-auto max-w-3xl">
        <Panel>
          <EmptyState
            icon={<Lock className="size-8" />}
            title="The race engineer is part of Pro"
            body="Your telemetry is still being recorded in full — nothing is lost while you decide. Upgrading turns on corner-by-corner coaching, lap comparison, the ideal lap and setup analysis."
            action={
              <Button asChild>
                <Link href="/settings/billing">See plans</Link>
              </Button>
            }
          />
        </Panel>
      </div>
    );
  }

  if (sessions.length === 0) {
    return (
      <div className="mx-auto max-w-3xl">
        <Panel>
          <EmptyState
            title="No sessions yet"
            body="The race engineer works from your recorded laps. Connect a device, drive a session, and the brief appears here."
            action={
              <Button asChild variant="outline">
                <Link href="/settings/devices">Connect a device</Link>
              </Button>
            }
          />
        </Panel>
      </div>
    );
  }

  const activeId = requested ?? sessions[0]!.id;
  const brief = await coachSessionForUser(user.id, activeId).catch(() => null);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <header className="pb-2">
        <p className="eyebrow">Race engineer</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink-50">AI Coach</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-400">
          Every statement below is computed from your telemetry and carries the measurements
          behind it. Where the data cannot support a conclusion, APEXLAB says so rather than
          filling the space.
        </p>
      </header>

      <Panel>
        <PanelHeader eyebrow="Sessions" title="Choose a session" />
        <PanelBody className="p-0">
          <ul className="divide-y divide-[var(--hairline)]">
            {sessions.map((s) => {
              const track = s.track_id ? TRACKS_BY_ID.get(s.track_id) : null;
              const active = s.id === activeId;
              return (
                <li key={s.id}>
                  <Link
                    href={`/coach?session=${s.id}`}
                    className={cn(
                      "flex flex-wrap items-center gap-3 px-5 py-3 transition-colors hover:bg-graphite-850",
                      active && "bg-graphite-800",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink-50">
                        {track?.displayName ?? s.track_id ?? "Unknown circuit"}
                      </span>
                      <span className="block text-xs text-ink-500">
                        {s.kind.replace("_", " ")} · {s.lap_count} laps ·{" "}
                        {formatRelativeTime(s.started_at)}
                      </span>
                    </span>
                    <span className="tnum text-sm text-ink-300">
                      {formatLapTime(s.best_lap_ms)}
                    </span>
                    {active ? <Badge tone="accent">Viewing</Badge> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </PanelBody>
      </Panel>

      {brief ? (
        <CoachBrief brief={brief} lapHref={(lapId) => `/laps/${lapId}`} />
      ) : (
        <Panel>
          <EmptyState
            title="That session could not be analysed"
            body="It has no laps with stored telemetry. Sessions recorded before a device was fully paired can look like this."
          />
        </Panel>
      )}
    </div>
  );
}
