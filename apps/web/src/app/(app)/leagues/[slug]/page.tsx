import { isLeagueMember, leagueBySlug, leagueStandings, listLeagueMembers } from "@apexlab/db";
import { formatRelativeTime } from "@apexlab/telemetry-core";
import { ChevronLeft, Lock } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { InviteCodeCard } from "@/components/app/LeagueInviteCode";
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

  const [members, standings] = await Promise.all([
    listLeagueMembers(league.id).catch(() => []),
    leagueStandings(league.id).catch(() => []),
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
                body="Points are calculated from race results, and APEXLAB does not yet classify sessions into league rounds automatically — that engine is not built. Once it is, results recorded here will populate this table for real; nothing here is invented in the meantime."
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
      </div>
    </div>
  );
}

function formatPointsSystem(points: Record<string, number>): string {
  return `P1=${points["1"] ?? 0} P2=${points["2"] ?? 0} P3=${points["3"] ?? 0}…`;
}
