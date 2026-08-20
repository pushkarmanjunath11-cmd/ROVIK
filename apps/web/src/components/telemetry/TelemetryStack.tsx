"use client";

/**
 * The telemetry viewer.
 *
 * A vertical stack of canvas panels sharing one distance axis, one viewport and one
 * cursor. Panels redraw imperatively from a subscription to the view store, so scrubbing
 * never triggers a React render of the chart bodies — only the small numeric readouts
 * re-render, and those are cheap.
 *
 * Interaction (documented for the keyboard path too, because a telemetry viewer that is
 * mouse-only is unusable for anyone doing serious analysis):
 *   • move pointer      scrub the cursor
 *   • wheel             zoom about the pointer
 *   • drag              pan
 *   • ← / →             step the cursor one metre, shift for 25
 *   • 0                 reset zoom
 */

import {
  CHANNEL_META,
  formatDelta,
  formatGear,
  type LapChannel,
  type LapTelemetry,
} from "@apexlab/telemetry-core";
import * as React from "react";

import {
  CHART_INK,
  drawChannel,
  drawCursor,
  drawDelta,
  drawGrid,
  drawHighlight,
  resolveDomain,
  type PlotBox,
  type Series,
} from "@/lib/telemetry/draw";
import { TelemetryViewStore } from "@/lib/telemetry/viewStore";
import { cn } from "@/lib/utils";

const PAD: Omit<PlotBox, "width" | "height"> = {
  padLeft: 46,
  padRight: 12,
  padTop: 10,
  padBottom: 6,
};

export function useTelemetryView(lengthM: number): TelemetryViewStore {
  const ref = React.useRef<TelemetryViewStore | null>(null);
  if (!ref.current) ref.current = new TelemetryViewStore(lengthM);
  React.useEffect(() => {
    ref.current?.setLength(lengthM);
  }, [lengthM]);
  return ref.current;
}

export function useViewSnapshot(store: TelemetryViewStore) {
  return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

/* ------------------------------------------------------------------ panel -- */

interface PanelProps {
  store: TelemetryViewStore;
  series: readonly Series[];
  channel: LapChannel;
  height?: number;
  highlight?: readonly [number, number] | null;
  fill?: boolean;
}

function formatterFor(channel: LapChannel): (v: number) => string {
  const meta = CHANNEL_META[channel];
  if (channel === "throttle" || channel === "brake") return (v) => `${Math.round(v * 100)}`;
  if (channel === "ersStore") return (v) => `${Math.round((v / 4_000_000) * 100)}`;
  if (channel === "gear") return (v) => formatGear(Math.round(v));
  if (channel === "drs") return (v) => (v > 0.5 ? "on" : "off");
  return (v) => v.toFixed(meta.decimals);
}

export function ChannelPanel({
  store,
  series,
  channel,
  height = 96,
  highlight = null,
  fill = false,
}: PanelProps) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const sizeRef = React.useRef({ w: 0, h: height });

  const redraw = React.useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { w, h } = sizeRef.current;
    if (w <= 0) return;
    const ctx = setup(canvas, w, h);
    if (!ctx) return;

    const snap = store.getSnapshot();
    const box: PlotBox = { width: w, height: h, ...PAD };
    const domain = resolveDomain(channel, series, snap.viewport.startM, snap.viewport.endM);

    drawHighlight(ctx, box, highlight, snap.viewport.startM, snap.viewport.endM);
    drawGrid(ctx, box, domain, 2, formatterFor(channel));
    for (const s of series) {
      drawChannel(ctx, box, s, channel, domain, snap.viewport.startM, snap.viewport.endM, {
        fill: fill && series.length === 1,
      });
    }
    drawCursor(ctx, box, snap.cursorM, snap.viewport.startM, snap.viewport.endM);
  }, [channel, fill, highlight, series, store]);

  React.useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      sizeRef.current = { w: rect.width, h: height };
      redraw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [height, redraw]);

  React.useEffect(() => {
    redraw();
    return store.subscribe(redraw);
  }, [redraw, store]);

  return (
    <div
      ref={wrapRef}
      className="relative"
      style={{ height }}
      onPointerMove={(e) => handlePointerMove(e, store, wrapRef.current)}
      onPointerLeave={() => store.setCursor(null)}
      onWheel={(e) => handleWheel(e, store, wrapRef.current)}
      onPointerDown={(e) => handleDrag(e, store, wrapRef.current)}
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <span className="pointer-events-none absolute left-[52px] top-1.5 font-mono text-[0.625rem] uppercase tracking-wider text-ink-600">
        {CHANNEL_META[channel].label}
        {CHANNEL_META[channel].unit ? ` · ${CHANNEL_META[channel].unit}` : ""}
      </span>
    </div>
  );
}

export function DeltaPanel({
  store,
  values,
  gridStepM,
  height = 110,
  highlight = null,
  referenceLabel,
}: {
  store: TelemetryViewStore;
  values: Float32Array;
  gridStepM: number;
  height?: number;
  highlight?: readonly [number, number] | null;
  referenceLabel: string;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const sizeRef = React.useRef({ w: 0, h: height });

  const redraw = React.useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { w, h } = sizeRef.current;
    if (w <= 0) return;
    const ctx = setup(canvas, w, h);
    if (!ctx) return;
    const snap = store.getSnapshot();
    const box: PlotBox = { width: w, height: h, ...PAD };

    // Domain spans the actual range and always includes zero. A symmetric ±max domain
    // would squash a one-sided delta into a solid block against one edge.
    let min = 0;
    let max = 0;
    for (let i = 0; i < values.length; i++) {
      const v = values[i]!;
      if (Number.isNaN(v)) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const pad = Math.max(80, (max - min) * 0.12);
    const domain: [number, number] = [min - pad, max + pad];

    drawHighlight(ctx, box, highlight, snap.viewport.startM, snap.viewport.endM);
    drawGrid(ctx, box, domain, 2, (v) => (v / 1000).toFixed(2));
    drawDelta(ctx, box, values, gridStepM, domain, snap.viewport.startM, snap.viewport.endM);
    drawCursor(ctx, box, snap.cursorM, snap.viewport.startM, snap.viewport.endM);
  }, [gridStepM, highlight, store, values]);

  React.useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      sizeRef.current = { w: rect.width, h: height };
      redraw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [height, redraw]);

  React.useEffect(() => {
    redraw();
    return store.subscribe(redraw);
  }, [redraw, store]);

  return (
    <div
      ref={wrapRef}
      className="relative"
      style={{ height }}
      onPointerMove={(e) => handlePointerMove(e, store, wrapRef.current)}
      onPointerLeave={() => store.setCursor(null)}
      onWheel={(e) => handleWheel(e, store, wrapRef.current)}
      onPointerDown={(e) => handleDrag(e, store, wrapRef.current)}
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <span className="pointer-events-none absolute left-[52px] top-1.5 font-mono text-[0.625rem] uppercase tracking-wider text-ink-600">
        Delta vs {referenceLabel} · s
      </span>
      <span className="pointer-events-none absolute right-3 top-1.5 flex gap-3 font-mono text-[0.625rem] text-ink-600">
        <span className="flex items-center gap-1">
          <span aria-hidden className="inline-block size-2 rounded-sm bg-delta-loss/70" />
          losing
        </span>
        <span className="flex items-center gap-1">
          <span aria-hidden className="inline-block size-2 rounded-sm bg-delta-gain/70" />
          gaining
        </span>
      </span>
    </div>
  );
}

/* -------------------------------------------------------------- distance -- */

export function DistanceAxis({ store }: { store: TelemetryViewStore }) {
  const snap = useViewSnapshot(store);
  const ticks = React.useMemo(() => {
    const span = snap.viewport.endM - snap.viewport.startM;
    const step = niceStep(span / 6);
    const out: number[] = [];
    for (let m = Math.ceil(snap.viewport.startM / step) * step; m <= snap.viewport.endM; m += step) {
      out.push(m);
    }
    return out;
  }, [snap.viewport.startM, snap.viewport.endM]);

  return (
    <div className="relative h-6" style={{ paddingLeft: PAD.padLeft, paddingRight: PAD.padRight }}>
      <div className="relative h-full">
        {ticks.map((m) => {
          const f = (m - snap.viewport.startM) / (snap.viewport.endM - snap.viewport.startM);
          return (
            <span
              key={m}
              className="absolute top-0 -translate-x-1/2 font-mono text-[0.625rem] text-ink-600"
              style={{ left: `${f * 100}%` }}
            >
              {m >= 1000 ? `${(m / 1000).toFixed(1)}k` : m}
            </span>
          );
        })}
        <span className="absolute right-0 top-0 font-mono text-[0.625rem] text-ink-700">m</span>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- readout -- */

/** Live numeric values at the cursor. This is the only part that re-renders on scrub. */
export function CursorReadout({
  store,
  series,
  channels,
}: {
  store: TelemetryViewStore;
  series: readonly Series[];
  channels: readonly LapChannel[];
}) {
  const snap = useViewSnapshot(store);
  const cursorM = snap.cursorM;

  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
      {channels.map((ch) => (
        <div key={ch} className="flex flex-col">
          <span className="font-mono text-[0.625rem] uppercase tracking-wider text-ink-600">
            {CHANNEL_META[ch].label}
          </span>
          <span className="flex items-baseline gap-2">
            {series.map((s) => (
              <span key={s.id} className="tnum text-sm font-medium" style={{ color: s.color }}>
                {readValue(s.lap, ch, cursorM)}
              </span>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

export function DeltaReadout({
  store,
  values,
  gridStepM,
}: {
  store: TelemetryViewStore;
  values: Float32Array;
  gridStepM: number;
}) {
  const snap = useViewSnapshot(store);
  if (snap.cursorM === null) return null;
  const i = Math.round(snap.cursorM / gridStepM);
  const v = values[i];
  if (v === undefined || Number.isNaN(v)) return null;
  return (
    <span
      className={cn(
        "tnum text-sm font-semibold",
        v > 0 ? "text-delta-loss" : v < 0 ? "text-delta-gain" : "text-ink-400",
      )}
    >
      {formatDelta(v)}
    </span>
  );
}

/* ----------------------------------------------------------------- utils -- */

function readValue(lap: LapTelemetry, ch: LapChannel, cursorM: number | null): string {
  if (cursorM === null) return "—";
  const arr = lap.channels[ch];
  if (!arr) return "—";
  const i = Math.max(0, Math.min(lap.sampleCount - 1, Math.round(cursorM / lap.gridStepM)));
  const v = arr[i];
  if (v === undefined || Number.isNaN(v)) return "—";
  if (ch === "throttle" || ch === "brake") return `${Math.round(v * 100)}%`;
  if (ch === "gear") return formatGear(Math.round(v));
  if (ch === "drs") return v > 0.5 ? "OPEN" : "—";
  if (ch === "ersStore") return `${Math.round((v / 4_000_000) * 100)}%`;
  if (ch === "steer") return v.toFixed(2);
  return String(Math.round(v));
}

function setup(canvas: HTMLCanvasElement, w: number, h: number) {
  const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
  const pw = Math.max(1, Math.round(w * dpr));
  const ph = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = CHART_INK.surface;
  ctx.fillRect(0, 0, w, h);
  return ctx;
}

function distanceFromEvent(
  clientX: number,
  el: HTMLElement | null,
  store: TelemetryViewStore,
): number | null {
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  const plotW = rect.width - PAD.padLeft - PAD.padRight;
  const x = clientX - rect.left - PAD.padLeft;
  if (x < 0 || x > plotW) return null;
  const { startM, endM } = store.getSnapshot().viewport;
  return startM + (x / plotW) * (endM - startM);
}

function handlePointerMove(
  e: React.PointerEvent,
  store: TelemetryViewStore,
  el: HTMLElement | null,
): void {
  const m = distanceFromEvent(e.clientX, el, store);
  store.setCursor(m);
}

function handleWheel(e: React.WheelEvent, store: TelemetryViewStore, el: HTMLElement | null): void {
  const m = distanceFromEvent(e.clientX, el, store);
  if (m === null) return;
  store.zoomAt(m, e.deltaY > 0 ? 1.18 : 1 / 1.18);
}

function handleDrag(e: React.PointerEvent, store: TelemetryViewStore, el: HTMLElement | null): void {
  if (e.button !== 0 || !el) return;
  const rect = el.getBoundingClientRect();
  const plotW = rect.width - PAD.padLeft - PAD.padRight;
  const startX = e.clientX;
  const view = store.getSnapshot().viewport;
  const metresPerPx = (view.endM - view.startM) / plotW;
  let moved = false;

  const move = (ev: PointerEvent) => {
    const dx = ev.clientX - startX;
    if (Math.abs(dx) > 3) moved = true;
    if (!moved) return;
    store.setViewport({
      startM: view.startM - dx * metresPerPx,
      endM: view.endM - dx * metresPerPx,
    });
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

function niceStep(raw: number): number {
  const pow = Math.pow(10, Math.floor(Math.log10(Math.max(1, raw))));
  const n = raw / pow;
  const step = n >= 5 ? 5 : n >= 2 ? 2 : 1;
  return step * pow;
}
