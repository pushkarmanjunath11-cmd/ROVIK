"use client";

/**
 * Canvas drawing primitives for the telemetry viewer.
 *
 * The performance rule that makes this fast: **never draw more segments than the canvas
 * has pixel columns.** A 7 km lap on a 1 200 px canvas is ~6 samples per column, so each
 * column is reduced to its min and max and drawn as a single vertical span. Rendering
 * cost is therefore bounded by canvas width, not by lap length, and a 7 000-point channel
 * costs exactly the same as a 70 000-point one.
 */

import {
  CHANNEL_META,
  type LapChannel,
  type LapTelemetry,
} from "@apexlab/telemetry-core";

export interface Series {
  id: string;
  label: string;
  color: string;
  lap: LapTelemetry;
  /** Dashed rendering for a reference lap. */
  dashed?: boolean;
}

export interface PlotBox {
  width: number;
  height: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
}

export const CHART_INK = {
  grid: "rgba(244,246,248,0.055)",
  gridStrong: "rgba(244,246,248,0.1)",
  axis: "rgba(244,246,248,0.35)",
  label: "#77808c",
  cursor: "rgba(233,162,39,0.85)",
  surface: "#0e1014",
} as const;

/** The validated categorical order. Never cycled; a fifth series is folded into "others". */
export const SERIES_COLORS = ["#c48417", "#5b93e8", "#22a96f", "#b36fdb"] as const;
export const DELTA_LOSS = "#e0526b";
export const DELTA_GAIN = "#21b5a6";

export function setupCanvas(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
): CanvasRenderingContext2D | null {
  const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(cssWidth * dpr));
  const h = Math.max(1, Math.round(cssHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  return ctx;
}

/** Visible y range for a channel across every series, honouring fixed domains. */
export function resolveDomain(
  channel: LapChannel,
  series: readonly Series[],
  startM: number,
  endM: number,
): [number, number] {
  const meta = CHANNEL_META[channel];
  if (meta.domain) return [meta.domain[0], meta.domain[1]];

  let min = Infinity;
  let max = -Infinity;
  for (const s of series) {
    const arr = s.lap.channels[channel];
    if (!arr) continue;
    const i0 = Math.max(0, Math.floor(startM / s.lap.gridStepM));
    const i1 = Math.min(s.lap.sampleCount - 1, Math.ceil(endM / s.lap.gridStepM));
    for (let i = i0; i <= i1; i++) {
      const v = arr[i]!;
      if (Number.isNaN(v)) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (max - min < 1e-6) return [min - 1, max + 1];
  const pad = (max - min) * 0.08;
  return [min - pad, max + pad];
}

export function drawGrid(
  ctx: CanvasRenderingContext2D,
  box: PlotBox,
  domain: readonly [number, number],
  ticks = 3,
  formatValue: (v: number) => string = (v) => v.toFixed(0),
): void {
  const { padLeft, padRight, padTop, padBottom, width, height } = box;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  ctx.save();
  ctx.strokeStyle = CHART_INK.grid;
  ctx.lineWidth = 1;
  ctx.font = "10px var(--font-mono, ui-monospace), ui-monospace, monospace";
  ctx.fillStyle = CHART_INK.label;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  for (let i = 0; i <= ticks; i++) {
    const f = i / ticks;
    const y = Math.round(padTop + plotH * f) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotW, y);
    ctx.stroke();
    const value = domain[1] - (domain[1] - domain[0]) * f;
    ctx.fillText(formatValue(value), padLeft - 6, y);
  }
  ctx.restore();
}

/**
 * Draw one channel of one series with min/max decimation.
 * `step` channels (gear, DRS) are drawn as a staircase because interpolating them is
 * meaningless.
 */
export function drawChannel(
  ctx: CanvasRenderingContext2D,
  box: PlotBox,
  series: Series,
  channel: LapChannel,
  domain: readonly [number, number],
  startM: number,
  endM: number,
  opts: { fill?: boolean; lineWidth?: number } = {},
): void {
  const arr = series.lap.channels[channel];
  if (!arr) return;

  const { padLeft, padRight, padTop, padBottom, width, height } = box;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  if (plotW <= 0 || plotH <= 0) return;

  const [d0, d1] = domain;
  const span = d1 - d0 || 1;
  const toY = (v: number) => padTop + plotH * (1 - (v - d0) / span);
  const grid = series.lap.gridStepM;
  const metresPerPx = (endM - startM) / plotW;
  const isStep = CHANNEL_META[channel].step;

  ctx.save();
  ctx.beginPath();
  ctx.rect(padLeft, padTop, plotW, plotH);
  ctx.clip();

  ctx.strokeStyle = series.color;
  ctx.lineWidth = opts.lineWidth ?? 2;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (series.dashed) ctx.setLineDash([5, 4]);

  // Upper envelope forward, lower envelope back — one closed path covering min and max
  // in every pixel column.
  const upper: [number, number][] = [];
  const lower: [number, number][] = [];

  for (let px = 0; px <= plotW; px++) {
    const m0 = startM + px * metresPerPx;
    const m1 = m0 + metresPerPx;
    let i0 = Math.floor(m0 / grid);
    let i1 = Math.ceil(m1 / grid);
    i0 = Math.max(0, i0);
    i1 = Math.min(series.lap.sampleCount - 1, i1);
    if (i1 < i0) continue;

    let min = Infinity;
    let max = -Infinity;
    for (let i = i0; i <= i1; i++) {
      const v = arr[i]!;
      if (Number.isNaN(v)) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (!Number.isFinite(min)) continue;
    const x = padLeft + px;
    upper.push([x, toY(max)]);
    lower.push([x, toY(min)]);
  }
  if (upper.length === 0) {
    ctx.restore();
    return;
  }

  const trace = (points: [number, number][], reverse = false) => {
    const list = reverse ? [...points].reverse() : points;
    for (let i = 0; i < list.length; i++) {
      const [x, y] = list[i]!;
      if (i === 0) ctx.lineTo(x, y);
      else if (isStep) {
        ctx.lineTo(x, list[i - 1]![1]);
        ctx.lineTo(x, y);
      } else ctx.lineTo(x, y);
    }
  };

  if (opts.fill) {
    ctx.beginPath();
    ctx.moveTo(upper[0]![0], toY(Math.max(d0, 0)));
    trace(upper);
    ctx.lineTo(upper[upper.length - 1]![0], toY(Math.max(d0, 0)));
    ctx.closePath();
    ctx.fillStyle = `${series.color}22`;
    ctx.fill();
  }

  ctx.beginPath();
  ctx.moveTo(upper[0]![0], upper[0]![1]);
  trace(upper);
  trace(lower, true);
  ctx.stroke();
  ctx.restore();
}

/**
 * Delta trace: a diverging fill around zero. Warm above the line (losing time), cool
 * below (gaining). Two hues plus a neutral zero line — never a rainbow.
 */
export function drawDelta(
  ctx: CanvasRenderingContext2D,
  box: PlotBox,
  values: Float32Array,
  gridStepM: number,
  domain: readonly [number, number],
  startM: number,
  endM: number,
): void {
  const { padLeft, padRight, padTop, padBottom, width, height } = box;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  if (plotW <= 0 || plotH <= 0) return;

  const [d0, d1] = domain;
  const span = d1 - d0 || 1;
  const toY = (v: number) => padTop + plotH * (1 - (v - d0) / span);
  const zeroY = toY(0);
  const metresPerPx = (endM - startM) / plotW;

  ctx.save();
  ctx.beginPath();
  ctx.rect(padLeft, padTop, plotW, plotH);
  ctx.clip();

  for (let px = 0; px <= plotW; px++) {
    const m = startM + px * metresPerPx;
    const i = Math.round(m / gridStepM);
    if (i < 0 || i >= values.length) continue;
    const v = values[i]!;
    if (Number.isNaN(v)) continue;
    const y = toY(v);
    ctx.fillStyle = v > 0 ? `${DELTA_LOSS}55` : `${DELTA_GAIN}55`;
    ctx.fillRect(padLeft + px, Math.min(zeroY, y), 1, Math.abs(y - zeroY));
  }

  // The trace itself, drawn on top so the boundary is crisp.
  ctx.beginPath();
  let started = false;
  for (let px = 0; px <= plotW; px++) {
    const m = startM + px * metresPerPx;
    const i = Math.round(m / gridStepM);
    if (i < 0 || i >= values.length) continue;
    const v = values[i]!;
    if (Number.isNaN(v)) continue;
    const x = padLeft + px;
    const y = toY(v);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = "rgba(244,246,248,0.75)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(padLeft, Math.round(zeroY) + 0.5);
  ctx.lineTo(padLeft + plotW, Math.round(zeroY) + 0.5);
  ctx.strokeStyle = CHART_INK.gridStrong;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

export function drawCursor(
  ctx: CanvasRenderingContext2D,
  box: PlotBox,
  cursorM: number | null,
  startM: number,
  endM: number,
): void {
  if (cursorM === null) return;
  const { padLeft, padRight, padTop, padBottom, width, height } = box;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  if (cursorM < startM || cursorM > endM) return;

  const x = Math.round(padLeft + ((cursorM - startM) / (endM - startM)) * plotW) + 0.5;
  ctx.save();
  ctx.strokeStyle = CHART_INK.cursor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, padTop);
  ctx.lineTo(x, padTop + plotH);
  ctx.stroke();
  ctx.restore();
}

/** Shade the distance range of a segment, used to highlight a corner under discussion. */
export function drawHighlight(
  ctx: CanvasRenderingContext2D,
  box: PlotBox,
  range: readonly [number, number] | null,
  startM: number,
  endM: number,
): void {
  if (!range) return;
  const { padLeft, padRight, padTop, padBottom, width, height } = box;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const x0 = padLeft + ((range[0] - startM) / (endM - startM)) * plotW;
  const x1 = padLeft + ((range[1] - startM) / (endM - startM)) * plotW;
  ctx.save();
  ctx.fillStyle = "rgba(233,162,39,0.09)";
  ctx.fillRect(Math.max(padLeft, x0), padTop, Math.min(plotW, x1 - x0), plotH);
  ctx.restore();
}
