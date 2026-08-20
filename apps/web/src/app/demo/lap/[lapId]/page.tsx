import { formatLapTime } from "@apexlab/telemetry-core";
import { DEMO_TRACK_IDS, getDemoLap, getDemoSession } from "@apexlab/sim";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { LapAnalysis } from "@/components/telemetry/LapAnalysis";
import { MarketingFooter, MarketingNav } from "@/components/marketing/chrome";
import { DemoBanner } from "@/components/ui/feedback";
import { buildLapAnalysis, type AnalysisLapInput } from "@/lib/data/analysis";

export const dynamic = "force-static";

export function generateStaticParams() {
  const out: { lapId: string }[] = [];
  for (const trackId of DEMO_TRACK_IDS) {
    const session = getDemoSession(trackId);
    for (const lap of session?.laps ?? []) out.push({ lapId: lap.id });
  }
  return out;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lapId: string }>;
}): Promise<Metadata> {
  const { lapId } = await params;
  const found = getDemoLap(lapId);
  return { title: found ? `Lap ${found.lap.lapNumber} · demo analysis` : "Demo lap" };
}

export default async function DemoLapPage({
  params,
}: {
  params: Promise<{ lapId: string }>;
}) {
  const { lapId } = await params;
  const found = getDemoLap(lapId);
  if (!found) notFound();

  const { lap, session } = found;
  const bestLap = session.laps.find((l) => l.id === session.bestLapId)!;
  const referenceLap = bestLap.id === lap.id
    ? session.laps.filter((l) => l.valid && l.id !== lap.id).sort((a, b) => a.lapTimeMs - b.lapTimeMs)[0] ?? null
    : bestLap;

  const toInput = (l: typeof lap, label: string): AnalysisLapInput => ({
    id: l.id,
    label,
    lapTimeMs: l.lapTimeMs,
    sector1Ms: l.sector1Ms,
    sector2Ms: l.sector2Ms,
    sector3Ms: l.sector3Ms,
    valid: l.valid,
    tyreCompound: l.tyreCompound,
    topSpeedKph: l.topSpeedKph,
    telemetry: l.telemetry,
  });

  const props = buildLapAnalysis({
    lap: toInput(lap, `Lap ${lap.lapNumber} · ${formatLapTime(lap.lapTimeMs)}`),
    reference: referenceLap
      ? toInput(
          referenceLap,
          referenceLap.id === bestLap.id
            ? `Session best · ${formatLapTime(referenceLap.lapTimeMs)}`
            : `Lap ${referenceLap.lapNumber} · ${formatLapTime(referenceLap.lapTimeMs)}`,
        )
      : null,
    trackId: session.trackId,
    sessionLaps: session.laps.map((l) => ({
      lapId: l.id,
      lapNumber: l.lapNumber,
      lapTimeMs: l.lapTimeMs,
      sector1Ms: l.sector1Ms,
      sector2Ms: l.sector2Ms,
      sector3Ms: l.sector3Ms,
      valid: l.valid,
    })),
    synthetic: true,
  });

  return (
    <div className="min-h-dvh">
      <MarketingNav />
      <main id="main" className="mx-auto max-w-7xl px-5 py-10 lg:px-8">
        <Link
          href={`/demo/${session.trackId}`}
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-500 transition-colors hover:text-ink-200"
        >
          <ChevronLeft className="size-4" /> Back to session
        </Link>
        <LapAnalysis {...props} banner={<DemoBanner />} />
      </main>
      <MarketingFooter />
    </div>
  );
}
