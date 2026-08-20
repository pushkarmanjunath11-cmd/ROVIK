"use client";

/**
 * Landing-page hero visualisation.
 *
 * Not a video and not a mockup — it runs the real lap simulator from `@apexlab/sim` and
 * the real drawing code, so what a visitor sees on the marketing page is the product's
 * actual rendering path. The lap is synthetic and labelled as such.
 */

import { formatLapTime, getTrackGeometry, type LapTelemetry } from "@apexlab/telemetry-core";
import { DRIVER_PRESETS, generateLap } from "@apexlab/sim";
import * as React from "react";

const AMBER = "#e9a227";
const AMBER_DIM = "rgba(233,162,39,0.28)";

interface HeroLap {
  telemetry: LapTelemetry;
  lapTimeMs: number;
  reference: LapTelemetry;
  referenceMs: number;
  points: { x: number; y: number }[];
}

export function HeroTelemetry() {
  const [lap, setLap] = React.useState<HeroLap | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const [readout, setReadout] = React.useState({ speed: 0, gear: 1, throttle: 0, brake: 0, delta: 0 });

  // Build the lap off the critical path so first paint is not blocked by the solver.
  React.useEffect(() => {
    let cancelled = false;
    const build = () => {
      const hot = generateLap({ trackId: "zandvoort", driver: DRIVER_PRESETS.club, seed: 4 });
      const ref = generateLap({ trackId: "zandvoort", driver: DRIVER_PRESETS.reference, seed: 4 });
      const geo = getTrackGeometry("zandvoort");
      if (!hot || !ref || !geo || cancelled) return;
      const points: { x: number; y: number }[] = [];
      for (let i = 0; i < geo.x.length; i++) points.push({ x: geo.x[i]!, y: geo.y[i]! });
      setLap({
        telemetry: hot.telemetry,
        lapTimeMs: hot.lapTimeMs,
        reference: ref.telemetry,
        referenceMs: ref.lapTimeMs,
        points,
      });
    };
    const id = window.requestIdleCallback
      ? window.requestIdleCallback(build, { timeout: 800 })
      : window.setTimeout(build, 60);
    return () => {
      cancelled = true;
      if (window.cancelIdleCallback && typeof id === "number") window.cancelIdleCallback(id);
    };
  }, []);

  React.useEffect(() => {
    if (!lap) return;
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    let raf = 0;
    const startedAt = performance.now();
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const draw = (now: number) => {
      const rect = wrap.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const elapsed = reduceMotion ? lap.lapTimeMs * 0.42 : (now - startedAt) % (lap.lapTimeMs + 900);
      const t = lap.telemetry.channels.t!;
      let idx = 0;
      // binary search the distance index for the elapsed time
      let lo = 0;
      let hi = lap.telemetry.sampleCount - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (t[mid]! < elapsed) lo = mid + 1;
        else hi = mid;
      }
      idx = Math.min(lap.telemetry.sampleCount - 1, lo);

      const mapW = Math.min(w * 0.46, h * 1.15);
      drawMap(ctx, lap, idx, 0, 0, mapW, h);
      drawTrace(ctx, lap, idx, mapW + 18, 0, w - mapW - 18, h);

      const ch = lap.telemetry.channels;
      const refT = lap.reference.channels.t!;
      setReadout({
        speed: Math.round(ch.speed?.[idx] ?? 0),
        gear: Math.round(ch.gear?.[idx] ?? 1),
        throttle: Math.round((ch.throttle?.[idx] ?? 0) * 100),
        brake: Math.round((ch.brake?.[idx] ?? 0) * 100),
        delta: (t[idx] ?? 0) - (refT[Math.min(idx, lap.reference.sampleCount - 1)] ?? 0),
      });

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [lap]);

  return (
    <div className="relative">
      <div
        ref={wrapRef}
        className="relative h-[300px] w-full overflow-hidden rounded-xl border border-[var(--hairline)] bg-graphite-850 sm:h-[360px]"
      >
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden />
        {!lap ? (
          <div className="absolute inset-0 grid place-items-center">
            <span className="font-mono text-[0.6875rem] uppercase tracking-[0.2em] text-ink-600">
              Solving lap…
            </span>
          </div>
        ) : null}

        <div className="pointer-events-none absolute left-4 top-4 flex items-center gap-2">
          <span className="inline-block size-1.5 animate-live-dot rounded-full bg-signal-live" />
          <span className="font-mono text-[0.625rem] uppercase tracking-[0.2em] text-ink-500">
            Zandvoort · simulated lap
          </span>
        </div>

        <dl className="pointer-events-none absolute bottom-4 left-4 right-4 grid grid-cols-3 gap-3 sm:grid-cols-5">
          <Readout label="Speed" value={readout.speed} unit="km/h" />
          <Readout label="Gear" value={readout.gear} />
          <Readout label="Throttle" value={readout.throttle} unit="%" />
          <Readout label="Brake" value={readout.brake} unit="%" className="hidden sm:flex" />
          <Readout
            label="Delta"
            value={(readout.delta / 1000).toFixed(2)}
            tone={readout.delta > 0 ? "loss" : "gain"}
            className="hidden sm:flex"
          />
        </dl>
      </div>
      {lap ? (
        <p className="mt-3 text-center font-mono text-[0.6875rem] text-ink-600">
          {formatLapTime(lap.lapTimeMs)} vs benchmark {formatLapTime(lap.referenceMs)} — synthetic
          telemetry, generated in your browser by the same engine that analyses your laps.
        </p>
      ) : null}
    </div>
  );
}

function Readout({
  label,
  value,
  unit,
  tone,
  className,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  tone?: "gain" | "loss";
  className?: string;
}) {
  return (
    <div className={`flex flex-col ${className ?? ""}`}>
      <dt className="font-mono text-[0.5625rem] uppercase tracking-[0.16em] text-ink-600">{label}</dt>
      <dd
        className={`tnum text-lg font-semibold ${
          tone === "loss" ? "text-delta-loss" : tone === "gain" ? "text-delta-gain" : "text-ink-50"
        }`}
      >
        {value}
        {unit ? <span className="ml-0.5 text-[0.625rem] text-ink-600">{unit}</span> : null}
      </dd>
    </div>
  );
}

function drawMap(
  ctx: CanvasRenderingContext2D,
  lap: HeroLap,
  idx: number,
  ox: number,
  oy: number,
  w: number,
  h: number,
): void {
  const pts = lap.points;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = 46;
  const scale = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxY - minY || 1));
  const cx = ox + (w - (maxX - minX) * scale) / 2 - minX * scale;
  const cy = oy + (h - (maxY - minY) * scale) / 2 + maxY * scale;
  const toPx = (p: { x: number; y: number }) => ({ x: p.x * scale + cx, y: cy - p.y * scale });

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(244,246,248,0.09)";
  ctx.lineWidth = 8;
  ctx.beginPath();
  pts.forEach((p, i) => {
    const q = toPx(p);
    if (i === 0) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  });
  ctx.closePath();
  ctx.stroke();

  // amber tail behind the car
  const tail = 420;
  ctx.lineWidth = 3.5;
  for (let k = 0; k < tail; k += 4) {
    const i = (idx - k + pts.length) % pts.length;
    const j = (i + 4) % pts.length;
    const a = toPx(pts[i]!);
    const b = toPx(pts[j]!);
    ctx.strokeStyle = `rgba(233,162,39,${0.55 * (1 - k / tail)})`;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  const car = toPx(pts[idx % pts.length]!);
  ctx.beginPath();
  ctx.arc(car.x, car.y, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = AMBER;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(car.x, car.y, 12, 0, Math.PI * 2);
  ctx.strokeStyle = AMBER_DIM;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawTrace(
  ctx: CanvasRenderingContext2D,
  lap: HeroLap,
  idx: number,
  ox: number,
  oy: number,
  w: number,
  h: number,
): void {
  if (w < 60) return;
  const speed = lap.telemetry.channels.speed!;
  const throttle = lap.telemetry.channels.throttle!;
  const brake = lap.telemetry.channels.brake!;
  const n = lap.telemetry.sampleCount;

  const rows: { data: Float32Array; top: number; height: number; colour: string; max: number }[] = [
    { data: speed, top: oy + h * 0.1, height: h * 0.42, colour: AMBER, max: 340 },
    { data: throttle, top: oy + h * 0.56, height: h * 0.14, colour: "#22a96f", max: 1 },
    { data: brake, top: oy + h * 0.73, height: h * 0.14, colour: "#e0526b", max: 1 },
  ];

  for (const row of rows) {
    ctx.beginPath();
    for (let px = 0; px <= w; px++) {
      const i = Math.min(n - 1, Math.round((px / w) * n));
      const v = row.data[i]!;
      const y = row.top + row.height * (1 - Math.max(0, Math.min(1, v / row.max)));
      if (px === 0) ctx.moveTo(ox + px, y);
      else ctx.lineTo(ox + px, y);
    }
    ctx.strokeStyle = `${row.colour}55`;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // revealed portion up to the car
    const upto = Math.round((idx / n) * w);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, row.top - 2, upto, row.height + 4);
    ctx.clip();
    ctx.beginPath();
    for (let px = 0; px <= upto; px++) {
      const i = Math.min(n - 1, Math.round((px / w) * n));
      const v = row.data[i]!;
      const y = row.top + row.height * (1 - Math.max(0, Math.min(1, v / row.max)));
      if (px === 0) ctx.moveTo(ox + px, y);
      else ctx.lineTo(ox + px, y);
    }
    ctx.strokeStyle = row.colour;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  const x = ox + (idx / n) * w;
  ctx.beginPath();
  ctx.moveTo(x, oy + h * 0.06);
  ctx.lineTo(x, oy + h * 0.9);
  ctx.strokeStyle = "rgba(233,162,39,0.7)";
  ctx.lineWidth = 1;
  ctx.stroke();
}
