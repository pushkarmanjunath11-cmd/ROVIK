"use client";

/**
 * Rolling speed/throttle/brake trace for the live view.
 *
 * Reads the history ring buffer straight out of a ref and redraws imperatively when
 * `version` changes — the same "canvas draw loop decoupled from React state" approach
 * `TelemetryStack`/`TrackMap` use for a completed lap, applied here to a live-growing
 * buffer instead of a fixed array (ARCHITECTURE §10).
 */

import * as React from "react";

import type { LiveHistorySample } from "@/lib/telemetry/useLiveSession";
import { cn } from "@/lib/utils";

const SPEED_COLOUR = "#5b93e8";
const THROTTLE_COLOUR = "#22a96f";
const BRAKE_COLOUR = "#e2513f";

export function LiveTraceCanvas({
  historyRef,
  version,
  className,
}: {
  historyRef: React.RefObject<LiveHistorySample[]>;
  version: number;
  className?: string;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const sizeRef = React.useRef({ w: 0, h: 0 });

  const redraw = React.useCallback(() => {
    const canvas = canvasRef.current;
    const { w, h } = sizeRef.current;
    if (!canvas || w <= 0 || h <= 0) return;
    const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const history = historyRef.current;
    if (history.length < 2) {
      ctx.fillStyle = "rgba(244,246,248,0.35)";
      ctx.font = "12px sans-serif";
      ctx.fillText("Waiting for telemetry…", 10, h / 2);
      return;
    }

    const speedH = h * 0.62;
    const inputsH = h - speedH;

    // --- speed, autoscaled -------------------------------------------------
    let vMin = Infinity, vMax = -Infinity;
    for (const s of history) {
      if (s.speed === null) continue;
      if (s.speed < vMin) vMin = s.speed;
      if (s.speed > vMax) vMax = s.speed;
    }
    if (!Number.isFinite(vMin)) { vMin = 0; vMax = 1; }
    if (vMax - vMin < 10) vMax = vMin + 10;

    drawLine(ctx, history, w, speedH, 0, (s) => s.speed, vMin, vMax, SPEED_COLOUR);
    ctx.fillStyle = "rgba(244,246,248,0.4)";
    ctx.font = "10px sans-serif";
    ctx.fillText(`${Math.round(vMax)} km/h`, 6, 12);

    // --- throttle / brake, fixed 0..1 domain --------------------------------
    ctx.save();
    ctx.translate(0, speedH);
    drawLine(ctx, history, w, inputsH, 2, (s) => s.throttle, 0, 1, THROTTLE_COLOUR);
    drawLine(ctx, history, w, inputsH, 2, (s) => s.brake, 0, 1, BRAKE_COLOUR);
    ctx.restore();

    // divider
    ctx.strokeStyle = "rgba(244,246,248,0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, speedH);
    ctx.lineTo(w, speedH);
    ctx.stroke();
  }, [historyRef]);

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

  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` is the redraw trigger
  React.useEffect(() => {
    redraw();
  }, [redraw, version]);

  return (
    <div ref={wrapRef} className={cn("h-full w-full", className)}>
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  );
}

function drawLine(
  ctx: CanvasRenderingContext2D,
  history: readonly LiveHistorySample[],
  w: number,
  h: number,
  padTop: number,
  pick: (s: LiveHistorySample) => number | null,
  domainMin: number,
  domainMax: number,
  colour: string,
): void {
  const n = history.length;
  const usableH = h - padTop * 2;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < n; i++) {
    const v = pick(history[i]!);
    const x = (i / (n - 1)) * w;
    if (v === null || Number.isNaN(v)) {
      started = false;
      continue;
    }
    const f = (v - domainMin) / (domainMax - domainMin || 1);
    const y = padTop + usableH - Math.max(0, Math.min(1, f)) * usableH;
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
}
