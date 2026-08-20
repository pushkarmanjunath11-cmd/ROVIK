import {
  buildSectorIdeal,
  formatDelta,
  formatLapTime,
  formatSectorTime,
  TRACKS_BY_ID,
} from "@apexlab/telemetry-core";
import { DEMO_TRACK_IDS, getDemoSession } from "@apexlab/sim";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { CoachBrief } from "@/components/app/CoachBrief";
import { MarketingFooter, MarketingNav } from "@/components/marketing/chrome";
import { DemoBanner } from "@/components/ui/feedback";
import { DataTable, Panel, PanelBody, PanelHeader, Stat, Td, Th, Tr } from "@/components/ui/panel";
import { Badge } from "@/components/ui/primitives";
import { coachDemoSession } from "@/lib/ai/coach";

export const dynamic = "force-static";

export function generateStaticParams() {
  return DEMO_TRACK_IDS.map((trackId) => ({ trackId }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ trackId: string }>;
}): Promise<Metadata> {
  const { trackId } = await params;
  const track = TRACKS_BY_ID.get(trackId);
  return { title: `${track?.displayName ?? trackId} demo session` };
}

export default async function DemoSessionPage({
  params,
}: {
  params: Promise<{ trackId: string }>;
}) {
  const { trackId } = await params;
  const session = getDemoSession(trackId);
  const track = TRACKS_BY_ID.get(trackId);
  if (!session || !track) notFound();

  const best = session.laps.find((l) => l.id === session.bestLapId)!;
  // The demo runs the production race engineer, not a stub — a regression in the coach
  // shows up here immediately.
  const brief = coachDemoSession(trackId);
  const ideal = buildSectorIdeal(
    session.laps.map((l) => ({
      lapId: l.id,
      lapNumber: l.lapNumber,
      lapTimeMs: l.lapTimeMs,
      sector1Ms: l.sector1Ms,
      sector2Ms: l.sector2Ms,
      sector3Ms: l.sector3Ms,
      valid: l.valid,
    })),
  );

  return (
    <div className="min-h-dvh">
      <MarketingNav />
      <main id="main" className="mx-auto max-w-6xl px-5 py-12 lg:px-8">
        <DemoBanner />

        <div className="mt-8 flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="eyebrow">Time trial · F1 25</p>
            <h1 className="mt-2 text-4xl font-semibold tracking-tight text-ink-50">
              {track.displayName}
            </h1>
          </div>
          <div className="flex flex-wrap gap-8">
            <Stat label="Best lap" value={formatLapTime(best.lapTimeMs)} size="lg" tone="accent" />
            {ideal ? (
              <Stat
                label="Ideal lap"
                value={formatLapTime(ideal.idealMs)}
                size="lg"
                delta={{ value: formatDelta(-ideal.potentialMs), direction: "gain" }}
                hint="Best sectors, combined"
              />
            ) : null}
            <Stat label="Laps" value={session.laps.length} size="lg" />
          </div>
        </div>

        {ideal ? (
          <Panel className="mt-6">
            <PanelHeader
              eyebrow="Ideal lap"
              title="Composed from your own best sectors"
              action={
                <span className="tnum text-xs text-ink-500">
                  potential {formatDelta(-ideal.potentialMs)}
                </span>
              }
            />
            <PanelBody className="grid gap-4 sm:grid-cols-3">
              {ideal.sectors.map((s) => (
                <div key={s.sector} className="rounded-lg border border-[var(--hairline)] p-4">
                  <p className="eyebrow">Sector {s.sector}</p>
                  <p className="tnum mt-1 text-xl font-semibold text-ink-50">
                    {formatSectorTime(s.timeMs)}
                  </p>
                  <p className="mt-1 text-xs text-ink-500">from lap {s.lapNumber}</p>
                </div>
              ))}
            </PanelBody>
          </Panel>
        ) : null}

        {brief ? (
          <div className="mt-6">
            <CoachBrief brief={brief} lapHref={(lapId) => `/demo/lap/${lapId}`} />
          </div>
        ) : null}

        <Panel className="mt-6">
          <PanelHeader eyebrow="Session" title="All laps" />
          <PanelBody className="p-0">
            <DataTable>
              <thead>
                <tr>
                  <Th>Lap</Th>
                  <Th numeric>Time</Th>
                  <Th numeric>S1</Th>
                  <Th numeric>S2</Th>
                  <Th numeric>S3</Th>
                  <Th numeric>Top speed</Th>
                  <Th>Tyre</Th>
                  <Th numeric>vs best</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {session.laps.map((lap) => {
                  const delta = lap.lapTimeMs - best.lapTimeMs;
                  return (
                    <Tr key={lap.id} interactive>
                      <Td>
                        <span className="tnum text-ink-200">{lap.lapNumber}</span>
                        {lap.id === best.id ? (
                          <Badge tone="accent" className="ml-2">
                            Best
                          </Badge>
                        ) : null}
                        {!lap.valid ? (
                          <Badge tone="warn" className="ml-2">
                            Invalid
                          </Badge>
                        ) : null}
                      </Td>
                      <Td numeric className="font-medium text-ink-50">
                        {formatLapTime(lap.lapTimeMs)}
                      </Td>
                      <Td numeric>{formatSectorTime(lap.sector1Ms)}</Td>
                      <Td numeric>{formatSectorTime(lap.sector2Ms)}</Td>
                      <Td numeric>{formatSectorTime(lap.sector3Ms)}</Td>
                      <Td numeric>{lap.topSpeedKph}</Td>
                      <Td className="capitalize text-ink-400">{lap.tyreCompound}</Td>
                      <Td numeric className={delta > 0 ? "text-delta-loss" : "text-ink-500"}>
                        {delta === 0 ? "—" : formatDelta(delta)}
                      </Td>
                      <Td>
                        <Link
                          href={`/demo/lap/${lap.id}`}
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
          </PanelBody>
        </Panel>
      </main>
      <MarketingFooter />
    </div>
  );
}
