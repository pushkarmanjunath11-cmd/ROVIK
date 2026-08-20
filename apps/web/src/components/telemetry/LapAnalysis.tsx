"use client";

/**
 * The lap analysis view.
 *
 * Used unchanged by Demo Mode and by real recorded laps — the only difference is where
 * the props come from, which is deliberate: the demo cannot drift from the product.
 */

import {
  deltaTrace,
  formatDelta,
  formatLapTime,
  formatPercent,
  formatSectorTime,
  PLOTTABLE_CHANNELS,
  segmentDeltas,
  summariseLap,
  type Insight,
  type LapChannel,
  type TrackSegment,
} from "@apexlab/telemetry-core";
import { Gauge, Info } from "lucide-react";
import * as React from "react";

import { SERIES_COLORS, type Series } from "@/lib/telemetry/draw";
import { decodeLap } from "@/lib/telemetry/transport";
import { cn } from "@/lib/utils";
import { InsufficientData, SyntheticBadge } from "@/components/ui/feedback";
import { Badge, Button, Separator } from "@/components/ui/primitives";
import { DataTable, Panel, PanelBody, PanelHeader, Stat, Td, Th, Tr } from "@/components/ui/panel";
import { Tooltip } from "@/components/ui/overlay";
import {
  ChannelPanel,
  CursorReadout,
  DeltaPanel,
  DeltaReadout,
  DistanceAxis,
  useTelemetryView,
} from "./TelemetryStack";
import { TrackMap, type MapMode } from "./TrackMap";

export interface LapSummaryProps {
  id: string;
  label: string;
  lapTimeMs: number | null;
  sector1Ms: number | null;
  sector2Ms: number | null;
  sector3Ms: number | null;
  valid: boolean;
  tyreCompound: string;
  topSpeedKph: number | null;
  encoded: string;
}

export interface LapAnalysisProps {
  lap: LapSummaryProps;
  reference: LapSummaryProps | null;
  trackId: string | null;
  trackName: string;
  segments: TrackSegment[];
  insights: Insight[];
  insightReasons: string[];
  insufficientData: boolean;
  idealMs: number | null;
  /** Best valid lap in the same session, for the ideal-lap potential figure. */
  bestActualMs: number | null;
  synthetic?: boolean;
  /** Rendered above the header — used by Demo Mode for its banner. */
  banner?: React.ReactNode;
  /** Control to swap the reference lap, supplied by the page. */
  referencePicker?: React.ReactNode;
}

export function LapAnalysis(props: LapAnalysisProps) {
  const lap = React.useMemo(() => decodeLap(props.lap.encoded, props.lap.id), [props.lap]);
  const reference = React.useMemo(
    () => (props.reference ? decodeLap(props.reference.encoded, props.reference.id) : null),
    [props.reference],
  );

  const store = useTelemetryView(lap.lengthM);
  const [channels, setChannels] = React.useState<LapChannel[]>([
    "speed",
    "throttle",
    "brake",
    "gear",
  ]);
  const [mapMode, setMapMode] = React.useState<MapMode>("speed");
  const [highlight, setHighlight] = React.useState<readonly [number, number] | null>(null);

  const series = React.useMemo<Series[]>(() => {
    const out: Series[] = [
      { id: props.lap.id, label: props.lap.label, color: SERIES_COLORS[0], lap },
    ];
    if (reference && props.reference) {
      out.push({
        id: props.reference.id,
        label: props.reference.label,
        color: SERIES_COLORS[1],
        lap: reference,
        dashed: true,
      });
    }
    return out;
  }, [lap, props.lap.id, props.lap.label, props.reference, reference]);

  const delta = React.useMemo(
    () => (reference ? deltaTrace(lap, reference) : null),
    [lap, reference],
  );

  const segDeltas = React.useMemo(
    () => (reference && props.segments.length ? segmentDeltas(lap, reference, props.segments) : []),
    [lap, props.segments, reference],
  );

  const summary = React.useMemo(() => summariseLap(lap), [lap]);

  // Potential is measured against the driver's best actual lap, not against this lap —
  // it answers "how much is still on the table", which is a property of the session.
  const potential = React.useMemo(() => {
    if (props.idealMs === null || props.bestActualMs === null) return null;
    return props.bestActualMs - props.idealMs;
  }, [props.bestActualMs, props.idealMs]);

  return (
    <div className="space-y-4">
      {props.banner}

      {/* ---------------------------------------------------------- header -- */}
      <Panel>
        <div className="flex flex-wrap items-end justify-between gap-6 p-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="eyebrow">{props.trackName}</p>
              {props.synthetic ? <SyntheticBadge /> : null}
              {props.lap.valid ? (
                <Badge tone="good">Valid lap</Badge>
              ) : (
                <Badge tone="warn">Invalidated</Badge>
              )}
              <Badge tone="neutral">{props.lap.tyreCompound}</Badge>
            </div>
            <p className="tnum mt-2 text-[2.75rem] font-semibold leading-none tracking-tight text-ink-50">
              {formatLapTime(props.lap.lapTimeMs)}
            </p>
            <p className="mt-1.5 text-xs text-ink-500">{props.lap.label}</p>
          </div>

          <div className="flex flex-wrap items-end gap-8">
            {props.reference ? (
              <Stat
                label={`vs ${props.reference.label}`}
                value={formatDelta(
                  (props.lap.lapTimeMs ?? 0) - (props.reference.lapTimeMs ?? 0),
                )}
                size="lg"
                delta={null}
                tone={
                  (props.lap.lapTimeMs ?? 0) <= (props.reference.lapTimeMs ?? 0) ? "accent" : "default"
                }
              />
            ) : null}
            <Stat label="Top speed" value={summary.topSpeedKph?.toFixed(0) ?? "—"} unit="km/h" />
            <Stat
              label="Full throttle"
              value={formatPercent(summary.fullThrottlePct)}
              hint={`${formatPercent(summary.brakingPct)} braking`}
            />
            {potential !== null ? (
              <Stat
                label="Ideal lap"
                value={formatLapTime(props.idealMs)}
                delta={
                  potential > 0
                    ? { value: `${formatDelta(-potential)} available`, direction: "gain" }
                    : null
                }
                hint="Your best sectors, combined"
              />
            ) : null}
          </div>
        </div>
        {props.referencePicker ? (
          <div className="border-t border-[var(--hairline)] px-5 py-3">{props.referencePicker}</div>
        ) : null}
      </Panel>

      {/* ------------------------------------------------------ map + sectors */}
      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <Panel className="overflow-hidden">
          <PanelHeader eyebrow="Racing line" title="Track map" />
          <div className="h-[380px]">
            <TrackMap
              lap={lap}
              trackId={props.trackId}
              store={store}
              mode={mapMode}
              onModeChange={setMapMode}
              deltaValues={delta?.values ?? null}
              highlight={highlight}
              className="h-full w-full"
            />
          </div>
        </Panel>

        <Panel>
          <PanelHeader
            eyebrow="Sectors"
            title="Where the lap was won and lost"
            action={
              delta ? (
                <span className="tnum text-xs text-ink-500">
                  total {formatDelta(delta.totalMs)}
                </span>
              ) : null
            }
          />
          <PanelBody className="p-0">
            <DataTable>
              <thead>
                <tr>
                  <Th>Sector</Th>
                  <Th numeric>You</Th>
                  {props.reference ? <Th numeric>Reference</Th> : null}
                  {props.reference ? <Th numeric>Delta</Th> : null}
                </tr>
              </thead>
              <tbody>
                {([1, 2, 3] as const).map((n) => {
                  const key = `sector${n}Ms` as const;
                  const mine = props.lap[key];
                  const ref = props.reference?.[key] ?? null;
                  const d = mine !== null && ref !== null ? mine - ref : null;
                  return (
                    <Tr key={n}>
                      <Td>Sector {n}</Td>
                      <Td numeric>{formatSectorTime(mine)}</Td>
                      {props.reference ? <Td numeric className="text-ink-500">{formatSectorTime(ref)}</Td> : null}
                      {props.reference ? (
                        <Td
                          numeric
                          className={cn(
                            d === null ? "" : d > 0 ? "text-delta-loss" : "text-delta-gain",
                          )}
                        >
                          {d === null ? "—" : formatDelta(d)}
                        </Td>
                      ) : null}
                    </Tr>
                  );
                })}
              </tbody>
            </DataTable>
          </PanelBody>
        </Panel>
      </div>

      {/* ---------------------------------------------------- telemetry stack */}
      <Panel>
        <PanelHeader
          eyebrow="Telemetry"
          title="Channels"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <DeltaReadout
                store={store}
                values={delta?.values ?? new Float32Array()}
                gridStepM={lap.gridStepM}
              />
              <Button variant="ghost" size="sm" onClick={() => store.reset()}>
                Reset zoom
              </Button>
            </div>
          }
        />

        <div className="flex flex-wrap gap-1.5 border-b border-[var(--hairline)] px-5 py-3">
          {PLOTTABLE_CHANNELS.map((ch) => {
            const active = channels.includes(ch);
            return (
              <button
                key={ch}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  setChannels((prev) =>
                    prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch],
                  )
                }
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs transition-colors",
                  active
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                    : "border-[var(--hairline-strong)] text-ink-500 hover:text-ink-200",
                )}
              >
                {ch}
              </button>
            );
          })}
          <span className="ml-auto flex items-center gap-3 text-xs text-ink-500">
            {series.map((s) => (
              <span key={s.id} className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className={cn("inline-block h-0.5 w-4", s.dashed && "opacity-70")}
                  style={{
                    background: s.dashed
                      ? `repeating-linear-gradient(90deg, ${s.color} 0 4px, transparent 4px 7px)`
                      : s.color,
                  }}
                />
                {s.label}
              </span>
            ))}
          </span>
        </div>

        <div className="divide-y divide-[var(--hairline)]">
          {delta ? (
            <DeltaPanel
              store={store}
              values={delta.values}
              gridStepM={lap.gridStepM}
              highlight={highlight}
              referenceLabel={props.reference?.label ?? "reference"}
            />
          ) : null}
          {channels.map((ch) => (
            <ChannelPanel
              key={ch}
              store={store}
              series={series}
              channel={ch}
              highlight={highlight}
              fill={ch === "throttle" || ch === "brake"}
            />
          ))}
        </div>

        <div className="border-t border-[var(--hairline)] px-5 py-3">
          <DistanceAxis store={store} />
        </div>

        <div className="border-t border-[var(--hairline)] px-5 py-4">
          <CursorReadout
            store={store}
            series={series}
            channels={["speed", "throttle", "brake", "gear"]}
          />
        </div>

        <div className="border-t border-[var(--hairline)] px-5 py-2.5 text-[0.6875rem] text-ink-600">
          Scroll to zoom · drag to pan · hover to scrub. The cursor is shared by the map, every
          channel and the readouts.
        </div>
      </Panel>

      {/* ------------------------------------------------------- engineer -- */}
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Panel>
          <PanelHeader
            eyebrow="Race engineer"
            title="What the telemetry says"
            action={
              <Tooltip content="Every finding is computed from your telemetry and carries the measurements it used. Nothing here is generated text.">
                <span className="text-ink-600">
                  <Info className="size-4" />
                </span>
              </Tooltip>
            }
          />
          <PanelBody className="space-y-3">
            {props.insufficientData ? (
              <InsufficientData reasons={props.insightReasons} />
            ) : (
              <>
                {props.insights.map((insight) => (
                  <InsightCard
                    key={insight.id}
                    insight={insight}
                    onFocus={() => setHighlight(insight.windowM ?? null)}
                    onBlur={() => setHighlight(null)}
                  />
                ))}
                {props.insightReasons.length > 0 ? (
                  <p className="pt-1 text-[0.6875rem] leading-relaxed text-ink-600">
                    {props.insightReasons.join(" ")}
                  </p>
                ) : null}
              </>
            )}
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader eyebrow="Attribution" title="Time lost by corner" />
          <PanelBody className="p-0">
            {segDeltas.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-ink-500">
                Corner attribution needs a reference lap and a corner map for this circuit.
              </p>
            ) : (
              <DataTable>
                <thead>
                  <tr>
                    <Th>Segment</Th>
                    <Th numeric>Delta</Th>
                    <Th numeric>Min speed</Th>
                    <Th numeric>Brake point</Th>
                  </tr>
                </thead>
                <tbody>
                  {[...segDeltas]
                    .sort((a, b) => b.deltaMs - a.deltaMs)
                    .slice(0, 10)
                    .map((d) => (
                      <Tr
                        key={d.segmentOrdinal}
                        interactive
                        onMouseEnter={() => setHighlight([d.startM, d.endM])}
                        onMouseLeave={() => setHighlight(null)}
                      >
                        <Td>
                          <span className="text-ink-200">{d.label}</span>
                          <span className="ml-2 text-[0.6875rem] text-ink-600">S{d.sector}</span>
                        </Td>
                        <Td
                          numeric
                          className={d.deltaMs > 0 ? "text-delta-loss" : "text-delta-gain"}
                        >
                          {formatDelta(d.deltaMs)}
                        </Td>
                        <Td numeric className="text-ink-400">
                          {d.minSpeedDeltaKph === null
                            ? "—"
                            : `${d.minSpeedDeltaKph > 0 ? "+" : ""}${d.minSpeedDeltaKph.toFixed(1)}`}
                        </Td>
                        <Td numeric className="text-ink-400">
                          {d.brakePointDeltaM === null
                            ? "—"
                            : `${d.brakePointDeltaM > 0 ? "+" : ""}${d.brakePointDeltaM.toFixed(0)} m`}
                        </Td>
                      </Tr>
                    ))}
                </tbody>
              </DataTable>
            )}
          </PanelBody>
        </Panel>
      </div>
    </div>
  );
}

function InsightCard({
  insight,
  onFocus,
  onBlur,
}: {
  insight: Insight;
  onFocus: () => void;
  onBlur: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <div
      className="rounded-lg border border-[var(--hairline)] bg-graphite-900/60 p-4 transition-colors hover:border-[var(--hairline-strong)]"
      onMouseEnter={onFocus}
      onMouseLeave={onBlur}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={cn(
            "mt-1.5 size-2 shrink-0 rounded-full",
            insight.severity === "warning"
              ? "bg-signal-warn"
              : insight.severity === "opportunity"
                ? "bg-amber-500"
                : "bg-ink-600",
          )}
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink-50">{insight.headline}</p>
          <p className="mt-1 text-sm leading-relaxed text-ink-400">{insight.detail}</p>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-[0.6875rem] text-ink-600">
            {insight.potentialGainMs !== null ? (
              <span className="tnum">worth {formatDelta(insight.potentialGainMs, 2)}</span>
            ) : null}
            <span className="tnum">confidence {(insight.confidence * 100).toFixed(0)}%</span>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="text-amber-400 underline-offset-4 hover:underline"
            >
              {open ? "Hide evidence" : "Show evidence"}
            </button>
          </div>
          {open ? (
            <>
              <Separator className="my-3" />
              <dl className="grid gap-2 text-[0.6875rem]">
                {insight.evidence.map((e) => (
                  <div key={e.metric} className="flex items-baseline justify-between gap-4">
                    <dt className="text-ink-500">{e.metric}</dt>
                    <dd className="tnum text-ink-200">
                      {formatEvidence(e.you, e.unit)}
                      {e.reference !== null ? (
                        <span className="text-ink-600"> vs {formatEvidence(e.reference, e.unit)}</span>
                      ) : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function formatEvidence(value: number, unit: string): string {
  if (unit === "fraction") return `${(value * 100).toFixed(0)}%`;
  if (unit === "ms") return `${(value / 1000).toFixed(3)}s`;
  if (unit === "m") return `${value.toFixed(0)} m`;
  if (unit === "km/h") return `${value.toFixed(1)} km/h`;
  return `${value.toFixed(2)} ${unit}`.trim();
}

export function LapAnalysisSkeleton() {
  return (
    <div className="space-y-4">
      <div className="skeleton h-40 rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <div className="skeleton h-[440px] rounded-xl" />
        <div className="skeleton h-[440px] rounded-xl" />
      </div>
      <div className="skeleton h-96 rounded-xl" />
      <p className="flex items-center justify-center gap-2 text-xs text-ink-600">
        <Gauge className="size-3.5" /> Loading telemetry…
      </p>
    </div>
  );
}
