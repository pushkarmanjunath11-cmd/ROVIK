"use client";

/**
 * Leaderboard filter bar. Each filter is a URL search param, not local state — a filtered
 * leaderboard is a link worth sharing, same reasoning as the compare picker.
 *
 * Only filters backed by an enumerable, real value set are offered. There is no fixed list
 * of car ids in the catalogue (F1's team id maps to a car dynamically per season — see
 * `F1Adapter.resolveCar`), so a "car" dropdown would have to fake its options; it is left
 * out rather than populated with something that looks real but is not.
 */

import { useRouter } from "next/navigation";
import * as React from "react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/overlay";
import { Button } from "@/components/ui/primitives";

export interface LeaderboardFilterValues {
  track: string;
  platform: string;
  input: string;
  assists: string;
  scope: string;
}

export function LeaderboardFilterBar({
  tracks,
  values,
}: {
  tracks: { id: string; displayName: string }[];
  values: LeaderboardFilterValues;
}) {
  const router = useRouter();

  const navigate = (next: Partial<LeaderboardFilterValues>) => {
    const merged = { ...values, ...next };
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v && v !== "any") params.set(k, v);
    router.push(`/leaderboards?${params.toString()}`);
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <FilterSelect
        label="Track"
        value={values.track}
        onChange={(v) => navigate({ track: v })}
        options={tracks.map((t) => ({ value: t.id, label: t.displayName }))}
      />
      <FilterSelect
        label="Platform"
        value={values.platform}
        onChange={(v) => navigate({ platform: v })}
        options={[
          { value: "any", label: "Any platform" },
          { value: "pc", label: "PC" },
          { value: "playstation", label: "PlayStation" },
          { value: "xbox", label: "Xbox" },
        ]}
      />
      <FilterSelect
        label="Input"
        value={values.input}
        onChange={(v) => navigate({ input: v })}
        options={[
          { value: "any", label: "Any input" },
          { value: "wheel", label: "Wheel" },
          { value: "controller", label: "Controller" },
          { value: "keyboard", label: "Keyboard" },
        ]}
      />
      <FilterSelect
        label="Assists"
        value={values.assists}
        onChange={(v) => navigate({ assists: v })}
        options={[
          { value: "any", label: "Any assists" },
          { value: "off", label: "Traction control off" },
        ]}
      />
      <div className="ml-auto flex gap-1 rounded-md border border-[var(--hairline-strong)] p-0.5">
        {(["global", "friends"] as const).map((s) => (
          <Button
            key={s}
            type="button"
            variant={values.scope === s ? "secondary" : "ghost"}
            size="sm"
            onClick={() => navigate({ scope: s })}
          >
            {s === "global" ? "Global" : "Friends"}
          </Button>
        ))}
      </div>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
