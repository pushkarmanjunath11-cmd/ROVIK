/**
 * APEXLAB design system — surfaces and data display.
 *
 * `Panel` is the one container in the product. Everything sits in one, and panels do
 * not nest more than one level deep — a rule that keeps the interface reading as an
 * instrument cluster rather than a stack of boxes.
 */

import * as React from "react";

import { cn } from "@/lib/utils";

export function Panel({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <section
      className={cn(
        "relative rounded-xl border border-[var(--hairline)] bg-graphite-850",
        className,
      )}
      {...props}
    >
      {children}
    </section>
  );
}

export function PanelHeader({
  title,
  eyebrow,
  action,
  className,
}: {
  title: React.ReactNode;
  eyebrow?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex items-start justify-between gap-4 border-b border-[var(--hairline)] px-5 py-4",
        className,
      )}
    >
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow mb-1">{eyebrow}</p> : null}
        <h2 className="truncate text-sm font-semibold text-ink-50">{title}</h2>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}

export function PanelBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-5", className)} {...props} />;
}

export function PanelFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "border-t border-[var(--hairline)] px-5 py-3 text-xs text-ink-500",
        className,
      )}
      {...props}
    />
  );
}

/* --------------------------------------------------------------- Stat tile -- */

/**
 * A single number with its label. Per the visualisation guidance, a lone value is
 * better as a stat tile than as a chart — most of this product's headline numbers are
 * exactly that.
 */
export function Stat({
  label,
  value,
  unit,
  delta,
  hint,
  size = "md",
  tone = "default",
  className,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  /** Signed change; positive is rendered as a loss because in racing, more time is worse. */
  delta?: { value: React.ReactNode; direction: "gain" | "loss" | "flat" } | null;
  hint?: string;
  size?: "sm" | "md" | "lg" | "hero";
  tone?: "default" | "accent";
  className?: string;
}) {
  const sizes = {
    sm: "text-lg",
    md: "text-2xl",
    lg: "text-[2rem] leading-none",
    hero: "text-[3.25rem] leading-[0.95]",
  } as const;

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <span className="eyebrow">{label}</span>
      <span className="flex items-baseline gap-1.5">
        <span
          className={cn(
            "tnum font-semibold tracking-tight",
            sizes[size],
            tone === "accent" ? "text-amber-400" : "text-ink-50",
          )}
        >
          {value}
        </span>
        {unit ? <span className="text-xs text-ink-500">{unit}</span> : null}
        {delta ? (
          <span
            className={cn(
              "tnum ml-1 text-xs font-medium",
              delta.direction === "gain" && "text-delta-gain",
              delta.direction === "loss" && "text-delta-loss",
              delta.direction === "flat" && "text-ink-500",
            )}
          >
            {delta.value}
          </span>
        ) : null}
      </span>
      {hint ? <span className="text-[0.6875rem] text-ink-600">{hint}</span> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Meter -- */

/**
 * Horizontal meter used for the six driver-score axes. Value is always written next to
 * the bar — the bar is a comparison aid, not the only way to read the number.
 */
export function Meter({
  label,
  value,
  max = 100,
  hint,
  unavailable,
}: {
  label: string;
  value: number | null;
  max?: number;
  hint?: string;
  unavailable?: string;
}) {
  const pct = value === null ? 0 : Math.max(0, Math.min(1, value / max));
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-ink-400">{label}</span>
        <span className="tnum text-xs font-medium text-ink-50">
          {value === null ? <span className="text-ink-600">—</span> : value.toFixed(0)}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-graphite-750">
        {value === null ? null : (
          <div
            className="h-full rounded-full bg-amber-500 transition-[width] duration-500 [transition-timing-function:var(--ease-out-expo)]"
            style={{ width: `${pct * 100}%` }}
          />
        )}
      </div>
      {value === null && unavailable ? (
        <span className="text-[0.6875rem] text-ink-600">{unavailable}</span>
      ) : hint ? (
        <span className="text-[0.6875rem] text-ink-600">{hint}</span>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Table -- */

export function DataTable({
  className,
  ...props
}: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full overflow-x-auto">
      <table className={cn("w-full border-collapse text-sm", className)} {...props} />
    </div>
  );
}

export function Th({
  className,
  numeric,
  ...props
}: React.ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <th
      scope="col"
      className={cn(
        "border-b border-[var(--hairline)] px-3 py-2.5 text-[0.6875rem] font-medium uppercase tracking-[0.12em] text-ink-500",
        numeric ? "text-right" : "text-left",
        className,
      )}
      {...props}
    />
  );
}

export function Td({
  className,
  numeric,
  ...props
}: React.TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <td
      className={cn(
        "border-b border-[var(--hairline)] px-3 py-2.5 text-ink-200",
        numeric && "tnum text-right",
        className,
      )}
      {...props}
    />
  );
}

export function Tr({
  className,
  interactive,
  ...props
}: React.HTMLAttributes<HTMLTableRowElement> & { interactive?: boolean }) {
  return (
    <tr
      className={cn(interactive && "cursor-pointer transition-colors hover:bg-graphite-800", className)}
      {...props}
    />
  );
}
