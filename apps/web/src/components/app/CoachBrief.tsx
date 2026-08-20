"use client";

/**
 * Race engineer brief.
 *
 * Presentational only — every number and every sentence arrives already computed. The
 * component's job is to make the hierarchy obvious: one focus, then the ranked rest, then
 * what the driver is already doing well.
 */

import {
  formatDelta,
  formatLapTime,
  type CoachFinding,
  type CoachingBrief,
  type CoachStrength,
} from "@apexlab/telemetry-core";
import { ArrowRight, Info, Target, TrendingDown, TrendingUp, Minus } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { InsufficientData, SyntheticBadge } from "@/components/ui/feedback";
import { Panel, PanelBody, PanelFooter, PanelHeader, Stat } from "@/components/ui/panel";
import { Badge, Button, Separator } from "@/components/ui/primitives";
import { Tooltip } from "@/components/ui/overlay";
import { cn } from "@/lib/utils";

export interface CoachBriefViewModel extends CoachingBrief {
  sessionId: string | null;
  trackId: string | null;
  phrasing: { enabled: boolean; reason: string };
  cached: boolean;
  synthetic: boolean;
}

const CATEGORY_TONE: Record<string, string> = {
  braking: "text-data-2",
  cornering: "text-data-3",
  throttle: "text-amber-400",
  tyres: "text-signal-warn",
  line: "text-data-4",
  consistency: "text-ink-300",
  energy: "text-data-4",
};

export function CoachBrief({
  brief,
  lapHrefBase,
  compact = false,
}: {
  brief: CoachBriefViewModel;
  /** Base path a lap id is appended to, so findings can link to the evidence. */
  lapHrefBase?: string;
  compact?: boolean;
}) {
  const lapHref = lapHrefBase ? (lapId: string) => `${lapHrefBase}/${lapId}` : undefined;
  if (brief.insufficientData) {
    return (
      <Panel>
        <PanelHeader eyebrow="Race engineer" title="Nothing to report yet" />
        <PanelBody>
          <InsufficientData reasons={brief.reasons} />
        </PanelBody>
      </Panel>
    );
  }

  return (
    <div className={cn("space-y-4", compact && "space-y-3")}>
      <Panel>
        <PanelHeader
          eyebrow={`Race engineer · ${brief.trackName}`}
          title={brief.headline}
          action={
            <div className="flex items-center gap-2">
              {brief.synthetic ? <SyntheticBadge /> : null}
              <Tooltip content={brief.phrasing.reason}>
                <span className="text-ink-600">
                  <Info className="size-4" />
                </span>
              </Tooltip>
            </div>
          }
        />
        <PanelBody className="space-y-5">
          <p className="max-w-3xl text-sm leading-relaxed text-ink-400 text-pretty">
            {brief.summary}
          </p>

          <div className="flex flex-wrap items-end gap-8">
            <Stat
              label="Available per lap"
              value={formatDelta(-brief.totalRecoverableMs, 2)}
              size="lg"
              tone="accent"
              hint="Measured against your own best lap"
            />
            <Stat
              label="Reference"
              value={formatLapTime(brief.referenceLapMs)}
              size="sm"
              hint={`${brief.lapsAnalysed} lap${brief.lapsAnalysed === 1 ? "" : "s"} analysed`}
            />
            {brief.lapTimeSpreadMs !== null ? (
              <Stat
                label="Lap-to-lap spread"
                value={`±${(brief.lapTimeSpreadMs / 1000).toFixed(2)}`}
                unit="s"
                size="sm"
              />
            ) : null}
            <TrendChip trend={brief.trend} detail={brief.trendDetail} />
          </div>

          {brief.focus ? <FocusCard finding={brief.focus} lapHref={lapHref} /> : null}
        </PanelBody>

        {brief.reasons.length > 0 ? (
          <PanelFooter>
            <ul className="space-y-1">
              {brief.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </PanelFooter>
        ) : null}
      </Panel>

      {!compact && brief.findings.length > 0 ? (
        <Panel>
          <PanelHeader
            eyebrow="Also worth your time"
            title={`${brief.findings.length} further finding${brief.findings.length === 1 ? "" : "s"}`}
          />
          <PanelBody className="space-y-3">
            {brief.findings.map((f) => (
              <FindingRow key={f.id} finding={f} lapHref={lapHref} />
            ))}
          </PanelBody>
        </Panel>
      ) : null}

      {!compact && brief.strengths.length > 0 ? (
        <Panel>
          <PanelHeader
            eyebrow="Strengths"
            title="Where you are already ahead of your own reference"
          />
          <PanelBody className="grid gap-3 sm:grid-cols-3">
            {brief.strengths.map((s) => (
              <StrengthCard key={s.segmentOrdinal} strength={s} />
            ))}
          </PanelBody>
        </Panel>
      ) : null}
    </div>
  );
}

function FocusCard({
  finding,
  lapHref,
}: {
  finding: CoachFinding;
  lapHref?: (lapId: string) => string;
}) {
  return (
    <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-amber-500/15 text-amber-400">
          <Target className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="eyebrow text-amber-500/80">Next lap, focus on this</p>
          <h3 className="mt-1.5 text-base font-semibold text-ink-50">{finding.headline}</h3>
          <p className="mt-2 text-sm leading-relaxed text-ink-300 text-pretty">
            {finding.instruction}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.6875rem] text-ink-500">
            <span className="tnum">
              worth <span className="text-amber-300">{formatDelta(-finding.recoverablePerLapMs, 2)}</span> a lap
            </span>
            <span className="tnum">
              seen on {finding.occurrences} of {finding.lapsAnalysed} laps
            </span>
            <span className="tnum">confidence {(finding.confidence * 100).toFixed(0)}%</span>
            {lapHref && finding.lapIds[0] ? (
              <Button asChild variant="link" size="sm" className="text-[0.6875rem]">
                <Link href={lapHref(finding.lapIds[0])}>
                  See it on the telemetry <ArrowRight className="size-3" />
                </Link>
              </Button>
            ) : null}
          </div>

          <Evidence finding={finding} />
        </div>
      </div>
    </div>
  );
}

function FindingRow({
  finding,
  lapHref,
}: {
  finding: CoachFinding;
  lapHref?: (lapId: string) => string;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="rounded-lg border border-[var(--hairline)] bg-graphite-900/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink-50">{finding.headline}</p>
          <p className="mt-1 text-sm leading-relaxed text-ink-400">{finding.instruction}</p>
        </div>
        <Badge tone="neutral" className={cn("shrink-0", CATEGORY_TONE[finding.category])}>
          {finding.category}
        </Badge>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.6875rem] text-ink-600">
        <span className="tnum">worth {formatDelta(-finding.recoverablePerLapMs, 2)} a lap</span>
        <span className="tnum">
          {finding.occurrences}/{finding.lapsAnalysed} laps
        </span>
        <span className="tnum">confidence {(finding.confidence * 100).toFixed(0)}%</span>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="text-amber-400 underline-offset-4 hover:underline"
        >
          {open ? "Hide evidence" : "Show evidence"}
        </button>
        {lapHref && finding.lapIds[0] ? (
          <Link
            href={lapHref(finding.lapIds[0])}
            className="text-amber-400 underline-offset-4 hover:underline"
          >
            Open lap
          </Link>
        ) : null}
      </div>
      {open ? <Evidence finding={finding} /> : null}
    </div>
  );
}

function Evidence({ finding }: { finding: CoachFinding }) {
  if (finding.evidence.length === 0) return null;
  return (
    <>
      <Separator className="my-3" />
      <dl className="grid gap-1.5 text-[0.6875rem]">
        {finding.evidence.map((e) => (
          <div key={e.metric} className="flex items-baseline justify-between gap-4">
            <dt className="text-ink-500">{e.metric}</dt>
            <dd className="tnum text-ink-200">
              {fmt(e.you, e.unit)}
              {e.reference !== null ? (
                <span className="text-ink-600"> vs {fmt(e.reference, e.unit)}</span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function StrengthCard({ strength }: { strength: CoachStrength }) {
  return (
    <div className="rounded-lg border border-signal-good/25 bg-signal-good/[0.06] p-4">
      <p className="text-sm font-medium text-ink-50">{strength.segmentLabel}</p>
      <p className="tnum mt-1 text-lg font-semibold text-signal-good">
        {formatDelta(-strength.meanGainMs, 2)}
      </p>
      <p className="mt-1 text-[0.6875rem] text-ink-500">
        faster than your reference, on {strength.occurrences} laps
      </p>
    </div>
  );
}

function TrendChip({ trend, detail }: { trend: string; detail: string | null }) {
  if (trend === "unknown") return null;
  const Icon = trend === "improving" ? TrendingDown : trend === "regressing" ? TrendingUp : Minus;
  const tone =
    trend === "improving"
      ? "text-delta-gain"
      : trend === "regressing"
        ? "text-delta-loss"
        : "text-ink-400";
  return (
    <div className="flex flex-col gap-1">
      <span className="eyebrow">Pace trend</span>
      <span className={cn("flex items-center gap-1.5 text-sm font-medium", tone)}>
        <Icon className="size-4" />
        {trend === "improving" ? "Improving" : trend === "regressing" ? "Dropping off" : "Steady"}
      </span>
      {detail ? <span className="max-w-xs text-[0.6875rem] text-ink-600">{detail}</span> : null}
    </div>
  );
}

function fmt(v: number, unit: string): string {
  if (unit === "fraction") return `${(v * 100).toFixed(0)}%`;
  if (unit === "ms") return `${(v / 1000).toFixed(3)}s`;
  if (unit === "m") return `${v.toFixed(0)} m`;
  if (unit === "km/h") return `${v.toFixed(1)} km/h`;
  if (unit === "ratio") return v.toFixed(0);
  return `${v.toFixed(2)} ${unit}`.trim();
}

/** Condensed variant for the dashboard. */
export function CoachCard({
  brief,
  href,
}: {
  brief: CoachBriefViewModel | null;
  href: string;
}) {
  if (!brief || brief.insufficientData || !brief.focus) {
    return (
      <Panel>
        <PanelHeader eyebrow="Race engineer" title="AI Coach" />
        <PanelBody>
          <p className="text-sm leading-relaxed text-ink-400">
            Not enough telemetry data to make a reliable recommendation yet. Drive a few valid
            laps on one circuit and the engineer will have something measured to say.
          </p>
        </PanelBody>
      </Panel>
    );
  }

  const f = brief.focus;
  return (
    <Panel>
      <PanelHeader
        eyebrow={`Race engineer · ${brief.trackName}`}
        title="AI Coach"
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href={href}>Full brief</Link>
          </Button>
        }
      />
      <PanelBody className="space-y-3">
        <p className="text-sm font-medium text-ink-50">{f.headline}</p>
        <p className="text-sm leading-relaxed text-ink-400">{f.instruction}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[0.6875rem] text-ink-600">
          <span className="tnum">
            worth <span className="text-amber-300">{formatDelta(-f.recoverablePerLapMs, 2)}</span> a lap
          </span>
          <span className="tnum">
            {f.occurrences}/{f.lapsAnalysed} laps
          </span>
          <span className="tnum">confidence {(f.confidence * 100).toFixed(0)}%</span>
        </div>
      </PanelBody>
    </Panel>
  );
}
