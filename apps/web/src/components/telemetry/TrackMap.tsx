"use client";

/**
 * Track map.
 *
 * The centreline is derived from the game's own world-position telemetry when it is
 * present, and falls back to the circuit's geometry model otherwise. No licensed circuit
 * artwork is used anywhere in APEXLAB.
 *
 * Colour encodings, each chosen for the job it does:
 *   speed   sequential — one hue (amber), dark → light, monotonic lightness
 *   inputs  status     — three reserved states with a legend, never colour-alone
 *   delta   diverging  — two hues plus a neutral midpoint at zero
 */

import {
  getTrackGeometry,
  type LapTelemetry,
} from "@apexlab/telemetry-core";
import * as React from "react";

import { DELTA_GAIN, DELTA_LOSS } from "@/lib/telemetry/draw";
import { TelemetryViewStore } from "@/lib/telemetry/viewStore";
import { useViewSnapshot } from "./TelemetryStack";
import { cn } from "@/lib/utils";

export type MapMode = "speed" | "inputs" | "delta";

/** Sequential amber ramp: slow (dark) → fast (light). One hue, monotonic lightness. */
const SPEED_RAMP = ["#4a3208", "#7a5210", "#a87215", "#d0951d", "#efb94e", "#f9e3ae"] as const;

interface Point {
  x: number;
  y: number;
}

function centreline(lap: LapTelemetry, trackId: string | null): Point[] | null {
  const xs = lap.channels.x;
  const ys = lap.channels.y;
  if (xs && ys) {
    const pts: Point[] = [];
    let valid = 0;
    for (let i = 0; i < lap.sampleCount; i++) {
      const x = xs[i]!;
      const y = ys[i]!;
      if (Number.isNaN(x) || Number.isNaN(y)) {
        pts.push(pts[pts.length - 1] ?? { x: 0, y: 0 });
      } else {
        pts.push({ x, y });
        valid++;
      }
    }
    if (valid > lap.sampleCount * 0.5) return pts;
  }
  if (!trackId) return null;
  const geo = getTrackGeometry(trackId);
  if (!geo) return null;
  const pts: Point[] = [];
  for (let i = 0; i < lap.sampleCount; i++) {
    const j = Math.min(geo.x.length - 1, Math.round((i / lap.sampleCount) * geo.x.length));
    pts.push({ x: geo.x[j]!, y: geo.y[j]! });
  }
  return pts;
}

export function TrackMap({
  lap,
  trackId,
  store,
  mode = "speed",
  deltaValues,
  highlight,
  className,
  onModeChange,
}: {
  lap: LapTelemetry;
  trackId: string | null;
  store: TelemetryViewStore;
  mode?: MapMode;
  deltaValues?: Float32Array | null;
  highlight?: readonly [number, number] | null;
  className?: string;
  onModeChange?: (m: MapMode) => void;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const sizeRef = React.useRef({ w: 0, h: 0 });
  const points = React.useMemo(() => centreline(lap, trackId), [lap, trackId]);

  const redraw = React.useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !points) return;
    const { w, h } = sizeRef.current;
    if (w <= 0 || h <= 0) return;

    const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // fit
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = 26;
    const scale = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxY - minY || 1));
    const ox = (w - (maxX - minX) * scale) / 2 - minX * scale;
    const oy = (h - (maxY - minY) * scale) / 2 + maxY * scale;
    const toPx = (p: Point) => ({ x: p.x * scale + ox, y: oy - p.y * scale });

    // base track ribbon
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(244,246,248,0.07)";
    ctx.lineWidth = 11;
    ctx.beginPath();
    points.forEach((p, i) => {
      const q = toPx(p);
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    });
    ctx.closePath();
    ctx.stroke();

    // coloured overlay, one short segment at a time
    const speed = lap.channels.speed;
    const throttle = lap.channels.throttle;
    const brake = lap.channels.brake;
    let vMin = Infinity, vMax = -Infinity;
    if (speed) {
      for (let i = 0; i < lap.sampleCount; i++) {
        const v = speed[i]!;
        if (Number.isNaN(v)) continue;
        if (v < vMin) vMin = v;
        if (v > vMax) vMax = v;
      }
    }
    let dMax = 1;
    if (deltaValues) {
      for (let i = 0; i < deltaValues.length; i++) {
        const v = Math.abs(deltaValues[i]!);
        if (!Number.isNaN(v) && v > dMax) dMax = v;
      }
    }

    const step = Math.max(1, Math.floor(points.length / 900));
    ctx.lineWidth = 5;
    for (let i = 0; i + step < points.length; i += step) {
      const a = toPx(points[i]!);
      const b = toPx(points[i + step]!);
      ctx.strokeStyle = colourAt(i);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // highlighted segment
    if (highlight) {
      const i0 = Math.max(0, Math.round(highlight[0] / lap.gridStepM));
      const i1 = Math.min(points.length - 1, Math.round(highlight[1] / lap.gridStepM));
      ctx.strokeStyle = "#e9a227";
      ctx.lineWidth = 8;
      ctx.beginPath();
      for (let i = i0; i <= i1; i++) {
        const q = toPx(points[i]!);
        if (i === i0) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
      }
      ctx.stroke();
    }

    // start/finish line
    const s = toPx(points[0]!);
    ctx.fillStyle = "rgba(244,246,248,0.75)";
    ctx.fillRect(s.x - 1.5, s.y - 8, 3, 16);

    // cursor
    const snap = store.getSnapshot();
    if (snap.cursorM !== null) {
      const idx = Math.max(0, Math.min(points.length - 1, Math.round(snap.cursorM / lap.gridStepM)));
      const c = toPx(points[idx]!);
      ctx.beginPath();
      ctx.arc(c.x, c.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = "#0e1014";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#e9a227";
      ctx.stroke();
    }

    function colourAt(i: number): string {
      if (mode === "inputs") {
        const th = throttle?.[i] ?? NaN;
        const br = brake?.[i] ?? NaN;
        if (!Number.isNaN(br) && br > 0.08) return DELTA_LOSS;
        if (!Number.isNaN(th) && th > 0.98) return DELTA_GAIN;
        return "#77808c";
      }
      if (mode === "delta" && deltaValues) {
        const v = deltaValues[i];
        if (v === undefined || Number.isNaN(v)) return "#5a626d";
        const f = Math.max(-1, Math.min(1, v / dMax));
        if (Math.abs(f) < 0.06) return "#5a626d";
        return f > 0 ? DELTA_LOSS : DELTA_GAIN;
      }
      if (!speed) return "#77808c";
      const v = speed[i];
      if (v === undefined || Number.isNaN(v)) return "#5a626d";
      const f = (v - vMin) / Math.max(1, vMax - vMin);
      const idx = Math.min(SPEED_RAMP.length - 1, Math.floor(f * SPEED_RAMP.length));
      return SPEED_RAMP[idx]!;
    }
  }, [deltaValues, highlight, lap, mode, points, store]);

  React.useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      sizeRef.current = { w: rect.width, h: rect.height };
      redraw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [redraw]);

  React.useEffect(() => {
    redraw();
    return store.subscribe(redraw);
  }, [redraw, store]);

  if (!points) {
    return (
      <div className={cn("grid place-items-center rounded-lg bg-graphite-900 p-8 text-center", className)}>
        <p className="max-w-xs text-sm text-ink-500">
          No track map for this circuit yet. Position telemetry was not recorded and APEXLAB
          has no geometry for it, so the racing line cannot be drawn.
        </p>
      </div>
    );
  }

  return (
    <div className={cn("relative", className)}>
      <div ref={wrapRef} className="h-full w-full">
        <canvas
          ref={canvasRef}
          className="h-full w-full"
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const px = e.clientX - rect.left;
            const py = e.clientY - rect.top;
            const nearest = nearestIndex(points, px, py, rect.width, rect.height);
            if (nearest !== null) store.setCursor(nearest * lap.gridStepM);
          }}
          onPointerLeave={() => store.setCursor(null)}
        />
      </div>
      <MapLegend mode={mode} onModeChange={onModeChange} hasDelta={!!deltaValues} />
    </div>
  );
}

function MapLegend({
  mode,
  onModeChange,
  hasDelta,
}: {
  mode: MapMode;
  onModeChange?: (m: MapMode) => void;
  hasDelta: boolean;
}) {
  const modes: { id: MapMode; label: string }[] = [
    { id: "speed", label: "Speed" },
    { id: "inputs", label: "Inputs" },
    ...(hasDelta ? [{ id: "delta" as const, label: "Delta" }] : []),
  ];
  return (
    <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3 text-[0.625rem] text-ink-500">
        {mode === "speed" ? (
          <>
            <span>Slow</span>
            <span aria-hidden className="flex h-1.5 w-24 overflow-hidden rounded-full">
              {SPEED_RAMP.map((c) => (
                <span key={c} className="h-full flex-1" style={{ background: c }} />
              ))}
            </span>
            <span>Fast</span>
          </>
        ) : mode === "inputs" ? (
          <>
            <LegendSwatch colour={DELTA_LOSS} label="Braking" />
            <LegendSwatch colour="#77808c" label="Coasting / partial" />
            <LegendSwatch colour={DELTA_GAIN} label="Full throttle" />
          </>
        ) : (
          <>
            <LegendSwatch colour={DELTA_GAIN} label="Gaining" />
            <LegendSwatch colour="#5a626d" label="Level" />
            <LegendSwatch colour={DELTA_LOSS} label="Losing" />
          </>
        )}
      </div>
      {onModeChange ? (
        <div className="flex gap-1 rounded-md border border-[var(--hairline)] bg-graphite-900/80 p-0.5 backdrop-blur">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onModeChange(m.id)}
              className={cn(
                "rounded px-2 py-1 text-[0.625rem] font-medium transition-colors",
                mode === m.id ? "bg-graphite-700 text-ink-50" : "text-ink-500 hover:text-ink-200",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function LegendSwatch({ colour, label }: { colour: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: colour }} />
      {label}
    </span>
  );
}

/**
 * Nearest point on the racing line to the pointer. Sampled rather than exhaustive: the
 * line has thousands of points and the answer only needs to be pixel-accurate.
 */
function nearestIndex(
  points: readonly Point[],
  px: number,
  py: number,
  w: number,
  h: number,
): number | null {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = 26;
  const scale = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxY - minY || 1));
  const ox = (w - (maxX - minX) * scale) / 2 - minX * scale;
  const oy = (h - (maxY - minY) * scale) / 2 + maxY * scale;

  let best = -1;
  let bestD = Infinity;
  const step = Math.max(1, Math.floor(points.length / 1200));
  for (let i = 0; i < points.length; i += step) {
    const p = points[i]!;
    const dx = p.x * scale + ox - px;
    const dy = oy - p.y * scale - py;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return bestD < 40 * 40 ? best : null;
}
