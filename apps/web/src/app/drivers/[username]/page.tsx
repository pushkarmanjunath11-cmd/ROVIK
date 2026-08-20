import { getProfileByUsername, publicBestLaps, publicProfileStats } from "@apexlab/db";
import { formatLapTime, formatRelativeTime } from "@apexlab/telemetry-core";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { MarketingFooter, MarketingNav } from "@/components/marketing/chrome";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/primitives";
import { DataTable, Panel, PanelBody, PanelHeader, Stat, Td, Th, Tr } from "@/components/ui/panel";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const profile = await getProfileByUsername(username).catch(() => null);
  return { title: profile ? `${profile.display_name} · APEXLAB` : "Driver not found" };
}

/**
 * Public profile. Deliberately shows only what a driver has explicitly marked public:
 * laps with `visibility = 'public'`, nothing from a private or friends-only session.
 * Email is never exposed here or anywhere else outside the owner's own session.
 */
export default async function DriverProfilePage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const profile = await getProfileByUsername(username).catch(() => null);
  if (!profile) notFound();

  const [stats, bestLaps] = await Promise.all([
    publicProfileStats(profile.user_id).catch(() => null),
    publicBestLaps(profile.user_id, 30).catch(() => []),
  ]);

  return (
    <div className="min-h-dvh">
      <MarketingNav />
      <main id="main" className="mx-auto max-w-4xl px-5 py-12 lg:px-8">
        <div className="flex flex-wrap items-center gap-5">
          <Avatar name={profile.display_name} avatarUrl={profile.avatar_url} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ink-50">
              {profile.display_name}
            </h1>
            <p className="text-sm text-ink-500">
              @{profile.username}
              {profile.country_code ? ` · ${profile.country_code}` : ""}
              {stats ? ` · joined ${formatRelativeTime(stats.member_since)}` : ""}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-8">
          <Stat label="Public laps" value={stats?.public_lap_count ?? "0"} />
          <Stat label="Tracks driven" value={stats?.tracks_driven ?? "0"} />
          {profile.primary_platform ? <Stat label="Platform" value={capitalise(profile.primary_platform)} /> : null}
        </div>

        <Panel className="mt-8">
          <PanelHeader eyebrow="Personal bests" title="Best lap per circuit" />
          <PanelBody className="p-0">
            {bestLaps.length === 0 ? (
              <EmptyState
                title="No public laps yet"
                body={`${profile.display_name} hasn't marked any laps public. Laps are private by default — this page only ever shows what a driver has chosen to share.`}
              />
            ) : (
              <DataTable>
                <thead>
                  <tr>
                    <Th>Circuit</Th>
                    <Th numeric>Best lap</Th>
                    <Th>Recorded</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {bestLaps.map((l) => (
                    <Tr key={l.lap_id}>
                      <Td className="text-ink-100">{l.track_name ?? l.track_id}</Td>
                      <Td numeric className="font-medium text-ink-50">
                        {formatLapTime(l.lap_time_ms)}
                      </Td>
                      <Td className="text-ink-500">{formatRelativeTime(l.created_at)}</Td>
                      <Td>
                        {l.verified ? (
                          <Badge tone="good">Verified</Badge>
                        ) : (
                          <Badge tone="neutral">Reported</Badge>
                        )}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </DataTable>
            )}
          </PanelBody>
        </Panel>

        <p className="mt-6 text-center text-xs text-ink-600">
          Want a page like this?{" "}
          <Link href="/signup" className="text-amber-400 underline-offset-4 hover:underline">
            Create your own APEXLAB account
          </Link>
          .
        </p>
      </main>
      <MarketingFooter />
    </div>
  );
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function Avatar({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  if (avatarUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={avatarUrl} alt="" className="size-16 shrink-0 rounded-full object-cover" />;
  }
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <span className="grid size-16 shrink-0 place-items-center rounded-full bg-graphite-750 text-xl font-medium text-ink-300">
      {initials || "D"}
    </span>
  );
}
