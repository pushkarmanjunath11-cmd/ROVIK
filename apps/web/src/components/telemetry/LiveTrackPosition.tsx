"use client";

/**
 * Live position on the circuit outline.
 *
 * Unlike `TrackMap` (built for a completed, resampled lap with its own recorded x/y
 * trace), the live wire protocol does not carry world position — see
 * `apps/bridge/src/frameBatch.ts`'s `LIVE_WIRE_CHANNELS` and ARCHITECTURE §6. So this
 * draws the circuit's first-party geometry model as a static outline and places a marker
 * at `lapDistancePct` along it. No licensed circuit artwork, same as everywhere else.
 */

import { getTrackGeometry } from "@apexlab/telemetry-core";
import * as React from "react";

import { cn } from "@/lib/utils";

export function LiveTrackPosition({
  trackId,
  lapDistancePct,
  className,
}: {
  trackId: string | null;
  lapDistancePct: number | null;
  className?: string;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const sizeRef = React.useRef({ w: 0, h: 0 });
  const geo = React.useMemo(() => (trackId ? getTrackGeometry(trackId) : null), [trackId]);

  const redraw = React.useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !geo) return;
    const { w, h } = sizeRef.current;
    if (w <= 0 || h <= 0) return;

    const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const xs = geo.x;
    const ys = geo.y;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i]!, y = ys[i]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const pad = 22;
    const scale = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxY - minY || 1));
    const ox = (w - (maxX - minX) * scale) / 2 - minX * scale;
    const oy = (h - (maxY - minY) * scale) / 2 + maxY * scale;
    const toPx = (i: number) => ({ x: xs[i]! * scale + ox, y: oy - ys[i]! * scale });

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(244,246,248,0.14)";
    ctx.lineWidth = 9;
    ctx.beginPath();
    for (let i = 0; i < xs.length; i++) {
      const p = toPx(i);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.stroke();

    // start/finish
    const s = toPx(0);
    ctx.fillStyle = "rgba(244,246,248,0.75)";
    ctx.fillRect(s.x - 1.5, s.y - 7, 3, 14);

    if (lapDistancePct !== null && Number.isFinite(lapDistancePct)) {
      const idx = Math.max(0, Math.min(xs.length - 1, Math.round(lapDistancePct * xs.length)));
      const p = toPx(idx);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = "#0e1014";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#e9a227";
      ctx.stroke();
    }
  }, [geo, lapDistancePct]);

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
  }, [redraw]);

  if (!geo) {
    return (
      <div className={cn("grid place-items-center rounded-lg bg-graphite-900 p-6 text-center", className)}>
        <p className="max-w-xs text-sm text-ink-500">
          No geometry for this circuit yet, so a live position marker cannot be drawn.
        </p>
      </div>
    );
  }

  return (
    <div ref={wrapRef} className={cn("h-full w-full", className)}>
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  );
}
