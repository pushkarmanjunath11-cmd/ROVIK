import { formatLapTime, TRACKS_BY_ID } from "@apexlab/telemetry-core";
import { listDemoSessions } from "@apexlab/sim";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";

import { MarketingFooter, MarketingNav } from "@/components/marketing/chrome";
import { DemoBanner } from "@/components/ui/feedback";
import { Panel } from "@/components/ui/panel";
import { Badge, Button } from "@/components/ui/primitives";

export const metadata: Metadata = {
  title: "Demo mode",
  description:
    "Explore APEXLAB on synthetic telemetry — the full analysis platform, no game required.",
};

export const dynamic = "force-static";

export default function DemoIndex() {
  const sessions = listDemoSessions();

  return (
    <div className="min-h-dvh">
      <MarketingNav />
      <main id="main" className="mx-auto max-w-6xl px-5 py-14 lg:px-8">
        <p className="eyebrow">Demo mode</p>
        <h1 className="mt-3 text-balance text-4xl font-semibold tracking-tight text-ink-50">
          The whole platform, on laps we generated for you
        </h1>
        <p className="mt-4 max-w-2xl text-pretty leading-relaxed text-ink-400">
          Each session below was produced by the APEXLAB lap simulator — a forward/backward
          speed-profile solver over the circuit&apos;s curvature, with realistic driver error
          layered on top. The analysis you see runs through exactly the same engine that
          analyses recorded telemetry.
        </p>

        <DemoBanner className="mt-8" />

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {sessions.map((session) => {
            const track = TRACKS_BY_ID.get(session.trackId);
            const best = session.laps.find((l) => l.id === session.bestLapId);
            const valid = session.laps.filter((l) => l.valid);
            return (
              <Panel key={session.id} className="p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="eyebrow">{track?.countryCode}</p>
                    <h2 className="mt-1 text-xl font-semibold text-ink-50">
                      {track?.displayName ?? session.trackId}
                    </h2>
                  </div>
                  <Badge tone="neutral">{session.laps.length} laps</Badge>
                </div>

                <dl className="mt-5 grid grid-cols-3 gap-4">
                  <div>
                    <dt className="eyebrow">Best</dt>
                    <dd className="tnum mt-1 text-lg font-semibold text-amber-400">
                      {formatLapTime(best?.lapTimeMs ?? null)}
                    </dd>
                  </div>
                  <div>
                    <dt className="eyebrow">Valid</dt>
                    <dd className="tnum mt-1 text-lg font-semibold text-ink-50">{valid.length}</dd>
                  </div>
                  <div>
                    <dt className="eyebrow">Length</dt>
                    <dd className="tnum mt-1 text-lg font-semibold text-ink-50">
                      {((track?.lengthM ?? 0) / 1000).toFixed(3)}
                      <span className="ml-1 text-xs text-ink-600">km</span>
                    </dd>
                  </div>
                </dl>

                <Button asChild className="mt-6 w-full" variant="outline">
                  <Link href={`/demo/${session.trackId}`}>
                    Open session <ArrowRight className="size-4" />
                  </Link>
                </Button>
              </Panel>
            );
          })}
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
