"use client";

/**
 * Lap A / Lap B picker for /compare.
 *
 * `LapAnalysis`'s own `referencePicker` slot only swaps what a fixed "your lap" is
 * compared against; /compare needs both sides adjustable, so this renders as its own bar
 * above the analysis view instead of using that slot. Selecting a lap navigates via the
 * URL (`?a=…&b=…`) rather than local state, so a comparison is a link someone can share or
 * come back to.
 */

import { useRouter } from "next/navigation";
import * as React from "react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/overlay";
import { Panel } from "@/components/ui/panel";

export interface ComparePickerLap {
  id: string;
  label: string;
}

export function ComparePicker({
  laps,
  aId,
  bId,
}: {
  laps: ComparePickerLap[];
  aId: string;
  bId: string;
}) {
  const router = useRouter();

  const navigate = (next: { a?: string; b?: string }) => {
    const params = new URLSearchParams({ a: next.a ?? aId, b: next.b ?? bId });
    router.push(`/compare?${params.toString()}`);
  };

  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-3 p-4">
        <LapSelect label="Lap A" laps={laps} value={aId} onChange={(v) => navigate({ a: v })} />
        <span className="text-xs text-ink-600">vs</span>
        <LapSelect label="Lap B" laps={laps} value={bId} onChange={(v) => navigate({ b: v })} />
      </div>
    </Panel>
  );
}

function LapSelect({
  label,
  laps,
  value,
  onChange,
}: {
  label: string;
  laps: ComparePickerLap[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-ink-500">
      {label}
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {laps.map((l) => (
            <SelectItem key={l.id} value={l.id}>
              {l.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}
