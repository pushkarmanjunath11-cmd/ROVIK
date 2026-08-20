"use client";

/**
 * Lap-time progression.
 *
 * A low-density product chart, so Recharts rather than the canvas renderer — the
 * telemetry viewer's decimation machinery earns its complexity at 5 000 points, not at 40.
 *
 * Chart decisions, following the platform's visualisation rules:
 *  • one series, so no legend box — the panel title names it
 *  • single hue from the amber ramp; colour carries no extra meaning here
 *  • y-axis inverted, because a *lower* lap time is a *better* result and a line that
 *    goes down while you improve reads backwards to every driver who sees it
 *  • recessive grid, tabular numerals, crosshair tooltip
 */

import { formatLapTime } from "@apexlab/telemetry-core";
import * as React from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { EmptyState } from "@/components/ui/feedback";

export interface TrendPoint {
  at: string;
  lapTimeMs: number;
  trackId: string;
  trackName: string;
}

const AMBER = "#e9a227";

export function LapTimeTrend({ points }: { points: TrendPoint[] }) {
  const tracks = React.useMemo(
    () => [...new Set(points.map((p) => p.trackId))],
    [points],
  );
  const [trackId, setTrackId] = React.useState<string | null>(tracks[0] ?? null);
  const [range, setRange] = React.useState<7 | 30 | 0>(30);

  const filtered = React.useMemo(() => {
    const cutoff = range === 0 ? 0 : Date.now() - range * 86_400_000;
    return points
      .filter((p) => p.trackId === trackId && new Date(p.at).getTime() >= cutoff)
      .map((p, i) => ({ ...p, index: i + 1 }));
  }, [points, range, trackId]);

  if (points.length === 0) {
    return (
      <EmptyState
        title="No valid laps yet"
        body="Lap-time progression appears once you have valid laps on a circuit. Invalidated laps are excluded because a lap with a cut corner is not a data point about your pace."
      />
    );
  }

  const times = filtered.map((p) => p.lapTimeMs);
  const min = Math.min(...times);
  const max = Math.max(...times);
  const pad = Math.max(250, (max - min) * 0.15);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-lg border border-[var(--hairline)] bg-graphite-900 p-0.5">
          {([7, 30, 0] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                range === r ? "bg-graphite-750 text-ink-50" : "text-ink-500 hover:text-ink-200"
              }`}
            >
              {r === 0 ? "All" : `${r} days`}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          {tracks.map((t) => {
            const name = points.find((p) => p.trackId === t)?.trackName ?? t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setTrackId(t)}
                className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                  trackId === t
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                    : "border-[var(--hairline-strong)] text-ink-500 hover:text-ink-200"
                }`}
              >
                {name}
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length < 2 ? (
        <p className="py-12 text-center text-sm text-ink-500">
          Not enough laps in this window to plot a trend.
        </p>
      ) : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={filtered} margin={{ top: 8, right: 12, bottom: 4, left: 8 }}>
              <CartesianGrid stroke="rgba(244,246,248,0.055)" vertical={false} />
              <XAxis
                dataKey="index"
                tick={{ fill: "#5a626d", fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: "rgba(244,246,248,0.1)" }}
              />
              <YAxis
                domain={[min - pad, max + pad]}
                reversed
                tick={{ fill: "#5a626d", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={62}
                tickFormatter={(v: number) => formatLapTime(v)}
              />
              <Tooltip
                cursor={{ stroke: "rgba(233,162,39,0.5)" }}
                contentStyle={{
                  background: "#12151a",
                  border: "1px solid rgba(244,246,248,0.14)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
                labelStyle={{ color: "#77808c" }}
                formatter={(v: number) => [formatLapTime(v), "Lap time"]}
                labelFormatter={(l: number) => `Lap ${l}`}
              />
              <Line
                type="monotone"
                dataKey="lapTimeMs"
                stroke={AMBER}
                strokeWidth={2}
                dot={{ r: 3, fill: AMBER, strokeWidth: 0 }}
                activeDot={{ r: 5, fill: AMBER, stroke: "#0e1014", strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
