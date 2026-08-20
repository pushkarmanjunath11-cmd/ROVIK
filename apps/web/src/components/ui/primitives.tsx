"use client";

/**
 * APEXLAB design system — primitives.
 *
 * Hand-built rather than pulled from a component library, so the visual language is
 * owned end to end. Every component is a thin wrapper over a native element with a
 * variant table; nothing here manages state it does not need to.
 */

import { Slot } from "@radix-ui/react-slot";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "@/lib/utils";

/* ----------------------------------------------------------------- Button -- */

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-[background-color,border-color,color,box-shadow,transform] duration-150 disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 active:translate-y-px",
  {
    variants: {
      variant: {
        primary:
          "bg-amber-500 text-graphite-950 hover:bg-amber-400 shadow-[0_1px_0_0_rgba(255,255,255,0.18)_inset,0_8px_24px_-12px_rgba(233,162,39,0.9)]",
        secondary:
          "bg-graphite-750 text-ink-50 border border-[var(--hairline-strong)] hover:bg-graphite-700",
        ghost: "text-ink-400 hover:text-ink-50 hover:bg-graphite-800",
        outline:
          "border border-[var(--hairline-strong)] text-ink-200 hover:border-amber-500/60 hover:text-ink-50",
        danger: "bg-signal-critical/15 text-signal-critical border border-signal-critical/40 hover:bg-signal-critical/25",
        link: "text-amber-400 underline-offset-4 hover:underline p-0 h-auto",
      },
      size: {
        sm: "h-8 px-3 text-[0.8125rem] [&_svg]:size-3.5",
        md: "h-10 px-4 text-sm [&_svg]:size-4",
        lg: "h-12 px-6 text-[0.9375rem] [&_svg]:size-4",
        icon: "h-9 w-9 [&_svg]:size-4",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
    );
  },
);
Button.displayName = "Button";

/* ------------------------------------------------------------------ Badge -- */

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[0.6875rem] font-medium tracking-wide",
  {
    variants: {
      tone: {
        neutral: "border-[var(--hairline-strong)] bg-graphite-800 text-ink-400",
        accent: "border-amber-500/35 bg-amber-500/10 text-amber-300",
        good: "border-signal-good/35 bg-signal-good/10 text-signal-good",
        warn: "border-signal-warn/35 bg-signal-warn/10 text-signal-warn",
        critical: "border-signal-critical/35 bg-signal-critical/10 text-signal-critical",
        live: "border-signal-live/40 bg-signal-live/10 text-signal-live",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

/** A pulsing dot used for connection state. Never colour-alone: always paired with text. */
export function StatusDot({
  state,
  className,
}: {
  state: "live" | "online" | "offline" | "warning";
  className?: string;
}) {
  const tone =
    state === "live" || state === "online"
      ? "bg-signal-live"
      : state === "warning"
        ? "bg-signal-warn"
        : "bg-ink-600";
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-1.5 rounded-full",
        tone,
        state === "live" && "animate-live-dot",
        className,
      )}
    />
  );
}

/* ------------------------------------------------------------------ Input -- */

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "flex h-10 w-full rounded-md border border-[var(--hairline-strong)] bg-graphite-900 px-3 py-2 text-sm text-ink-50",
        "placeholder:text-ink-600 transition-colors",
        "focus-visible:border-amber-500/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-500/40",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "aria-[invalid=true]:border-signal-critical/70",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "flex min-h-24 w-full rounded-md border border-[var(--hairline-strong)] bg-graphite-900 px-3 py-2 text-sm text-ink-50",
      "placeholder:text-ink-600 focus-visible:border-amber-500/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-500/40",
      className,
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export function Label({
  className,
  children,
  hint,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement> & { hint?: string }) {
  return (
    <label className={cn("flex flex-col gap-1.5", className)} {...props}>
      <span className="text-xs font-medium text-ink-400">{children}</span>
      {hint ? <span className="text-[0.6875rem] text-ink-600">{hint}</span> : null}
    </label>
  );
}

export function FieldError({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-xs text-signal-critical">
      {children}
    </p>
  );
}

/* ----------------------------------------------------------------- Switch -- */

export function Switch({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        "peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors",
        "data-[state=checked]:bg-amber-500 data-[state=unchecked]:bg-graphite-600",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-4 rounded-full bg-graphite-950 shadow transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0.5" />
    </SwitchPrimitive.Root>
  );
}

/* -------------------------------------------------------------- Structure -- */

export function Separator({ className }: { className?: string }) {
  return <div role="separator" className={cn("h-px w-full bg-[var(--hairline)]", className)} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-md", className)} />;
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border border-[var(--hairline-strong)] bg-graphite-800 px-1.5 py-0.5 font-mono text-[0.625rem] text-ink-400">
      {children}
    </kbd>
  );
}
