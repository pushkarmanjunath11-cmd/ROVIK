import { listUserLeagues } from "@apexlab/db";
import { Users } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";

import { CreateLeagueCard, JoinLeagueCard } from "@/components/app/LeagueForms";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/primitives";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Leagues" };
export const dynamic = "force-dynamic";

export default async function LeaguesPage() {
  const user = await requireUser();
  const leagues = await listUserLeagues(user.id).catch(() => []);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <header className="pb-2">
        <p className="eyebrow">Leagues</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink-50">Your leagues</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-400">
          A private group with an invite code, a member list and a standings table. Round
          scheduling and automatic points from race results are not built yet — see each
          league&apos;s Standings panel for what that means today.
        </p>
      </header>

      <Panel>
        <PanelHeader eyebrow="Member of" title={`${leagues.length} league${leagues.length === 1 ? "" : "s"}`} />
        <PanelBody className="p-0">
          {leagues.length === 0 ? (
            <EmptyState
              icon={<Users className="size-8" />}
              title="You're not in a league yet"
              body="Create one and share the invite code, or join one with a code someone gave you."
            />
          ) : (
            <ul className="divide-y divide-[var(--hairline)]">
              {leagues.map((l) => (
                <li key={l.id}>
                  <Link
                    href={`/leagues/${l.slug}`}
                    className="flex flex-wrap items-center gap-3 px-5 py-4 transition-colors hover:bg-graphite-850"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink-50">{l.name}</span>
                      <span className="block text-xs text-ink-500">
                        {l.member_count ?? 0} member{l.member_count === 1 ? "" : "s"}
                      </span>
                    </span>
                    {l.role === "owner" ? <Badge tone="accent">Owner</Badge> : null}
                    {l.is_public ? <Badge tone="neutral">Public</Badge> : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </PanelBody>
      </Panel>

      <div className="grid gap-4 sm:grid-cols-2">
        <CreateLeagueCard />
        <JoinLeagueCard />
      </div>
    </div>
  );
}
