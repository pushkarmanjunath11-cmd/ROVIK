import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Tailwind-aware class joiner used by every component in the design system. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Clamp helper used by charts and meters. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Stable id for SSR-safe gradient/mask references. */
export function slugId(prefix: string, key: string): string {
  return `${prefix}-${key.replace(/[^a-zA-Z0-9]/g, "")}`;
}
