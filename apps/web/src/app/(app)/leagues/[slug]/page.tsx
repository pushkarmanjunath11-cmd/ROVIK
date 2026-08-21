import {
  isLeagueMember,
  leagueBySlug,
  leagueStandings,
  listLeagueMembers,
  listLeagueRounds,
} from "@apexlab/db";
import { formatRelativeTime, MAPPED_TRACK_IDS, TRACKS_BY_ID } from "@apexlab/telemetry-core";
import { ChevronLeft, Lock } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { InviteCodeCard } from "@/components/app/LeagueInviteCode";
import { ScheduleRoundForm } from "@/components/app/ScheduleRoundForm";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/primitives";
import { DataTable, Panel, PanelBody, PanelHeader, Td, Th, Tr } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const league = await leagueBySlug(slug).catch(() => null);
  return { title: league?.name ?? "League" };
}

export default async function LeagueDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const user = await requireUser();

  const league = await leagueBySlug(slug).catch(() => null);
  if (!league) notFound();

  const isMember = await isLeagueMember(league.id, user.id).catch(() => false);
  if (!league.is_public && !isMember) {
    return (
      <div className="mx-auto max-w-3xl">
        <Panel>
          <EmptyState
            icon={<Lock className="size-8" />}
            title="This league is private"
            body="You need an invite code to view it. Ask the owner for one, then join from the Leagues page."
            action={
              <Link href="/leagues" className="text-sm text-amber-400 underline-offset-4 hover:underline">
                Back to leagues
              </Link>
            }
          />
        </Panel>
      </div>
    );
  }

  const [members, standings, rounds] = await Promise.all([
    listLeagueMembers(league.id).catch(() => []),
    leagueStandings(league.id).catch(() => []),
    listLeagueRounds(league.id).catch(() => []),
  ]);
  const track = league.game_id;
  const isOwner = league.owner_id === user.id;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Link
        href="/leagues"
        className="inline-flex items-center gap-1.5 text-sm text-ink-500 transition-colors hover:text-ink-200"
      >
        <ChevronLeft className="size-4" /> All leagues
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-ink-50">{league.name}</h1>
            {league.is_public ? <Badge tone="neutral">Public</Badge> : <Badge tone="neutral">Private</Badge>}
            {isOwner ? <Badge tone="accent">Owner</Badge> : null}
          </div>
          {league.description ? (
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-400">{league.description}</p>
          ) : null}
          <p className="mt-2 text-xs text-ink-600">
            {track.toUpperCase()} · {members.length} member{members.length === 1 ? "" : "s"} · created{" "}
            {formatRelativeTime(league.created_at)}
          </p>
        </div>
        {isMember ? <InviteCodeCard inviteCode={league.invite_code} isOwner={isOwner} /> : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Panel>
          <PanelHeader
            eyebrow="Season"
            title="Standings"
            action={<span className="text-xs text-ink-500">points: {formatPointsSystem(league.points_system)}</span>}
          />
          <PanelBody className="p-0">
            {standings.length === 0 ? (
              <EmptyState
                title="No standings yet"
                body={
                  rounds.length === 0
                    ? "Schedule a round below, then race that circuit with the bridge running — a member's own race is classified automatically against any round their league has scheduled on that track."
                    : "A round is scheduled, but no member has raced it yet. Standings update automatically once someone finishes a race there."
                }
              />
            ) : (
              <DataTable>
                <thead>
                  <tr>
                    <Th numeric>#</Th>
                    <Th>Driver</Th>
                    <Th numeric>Points</Th>
                    <Th numeric>Wins</Th>
                    <Th numeric>Podiums</Th>
                    <Th numeric>Poles</Th>
                    <Th numeric>Fastest laps</Th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map((s, i) => (
                    <Tr key={s.user_id} className={s.user_id === user.id ? "bg-amber-500/[0.06]" : undefined}>
                      <Td numeric className="text-ink-500">
                        {i + 1}
                      </Td>
                      <Td className="text-ink-100">{s.display_name}</Td>
                      <Td numeric className="font-medium text-ink-50">
                        {s.points}
                      </Td>
                      <Td numeric>{s.wins}</Td>
                      <Td numeric>{s.podiums}</Td>
                      <Td numeric>{s.poles}</Td>
                      <Td numeric>{s.fastest_laps}</Td>
                    </Tr>
                  ))}
                </tbody>
              </DataTable>
            )}
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader eyebrow="Roster" title="Members" />
          <PanelBody className="p-0">
            <ul className="divide-y divide-[var(--hairline)]">
              {members.map((m) => (
                <li key={m.user_id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <span className="text-sm text-ink-200">{m.display_name}</span>
                  <Badge tone={m.role === "owner" ? "accent" : "neutral"}>{m.role}</Badge>
                </li>
              ))}
            </ul>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader eyebrow="Season" title="Rounds" />
          <PanelBody className="space-y-4">
            {rounds.length === 0 ? (
              <p className="text-sm text-ink-500">No rounds scheduled yet.</p>
            ) : (
              <ul className="space-y-2">
                {rounds.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-ink-200">
                      <span className="tnum text-ink-500">R{r.ordinal}</span>{" "}
                      {TRACKS_BY_ID.get(r.track_id)?.displayName ?? r.track_id}
                    </span>
                    <Badge tone={r.completed ? "good" : "neutral"}>
                      {r.completed ? "Raced" : "Pending"}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
            {isOwner ? (
              <ScheduleRoundForm
                leagueSlug={league.slug}
                tracks={MAPPED_TRACK_IDS.map((id) => ({
                  id,
                  displayName: TRACKS_BY_ID.get(id)?.displayName ?? id,
                }))}
              />
            ) : null}
          </PanelBody>
        </Panel>
      </div>
    </div>
  );
}

function formatPointsSystem(points: Record<string, number>): string {
  return `P1=${points["1"] ?? 0} P2=${points["2"] ?? 0} P3=${points["3"] ?? 0}…`;
}
