/**
 * APEXLAB brand mark.
 *
 * The glyph is an apex: two racing-line tangents meeting at a point, with the clipping
 * point marked. Drawn as inline SVG so it inherits colour and scales to any size without
 * a raster asset. Nothing here derives from any existing motorsport or software brand.
 */

import { cn } from "@/lib/utils";

export function ApexGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden
      className={cn("size-6", className)}
    >
      {/* the racing line: in, apex, out */}
      <path
        d="M3 27C3 27 8.5 21 14 13.5C16.2 10.5 17.6 7.5 18.4 5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.45"
      />
      <path
        d="M18.4 5C19.2 7.5 20.6 10.5 22.8 13.5C28.3 21 29 27 29 27"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.45"
      />
      {/* the apex itself */}
      <circle cx="18.4" cy="5" r="2.6" fill="currentColor" />
      {/* the kerb */}
      <path d="M4 29H28" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.2" />
    </svg>
  );
}

export function Wordmark({
  className,
  showGlyph = true,
  size = "md",
}: {
  className?: string;
  showGlyph?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const text = {
    sm: "text-sm",
    md: "text-base",
    lg: "text-xl",
  }[size];
  const glyph = { sm: "size-4", md: "size-5", lg: "size-7" }[size];

  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      {showGlyph ? <ApexGlyph className={cn(glyph, "text-amber-500")} /> : null}
      <span
        className={cn(
          "font-semibold uppercase tracking-[0.16em] text-ink-50",
          text,
        )}
      >
        Apex<span className="text-amber-500">lab</span>
      </span>
    </span>
  );
}
