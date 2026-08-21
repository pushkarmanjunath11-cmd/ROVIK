"use client";

import { useActionState } from "react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/overlay";
import { Button } from "@/components/ui/primitives";
import { createRoundAction, type LeagueFormState } from "@/lib/leagues/actions";

const initial: LeagueFormState = { error: null };

export function ScheduleRoundForm({
  leagueSlug,
  tracks,
}: {
  leagueSlug: string;
  tracks: { id: string; displayName: string }[];
}) {
  const [state, action, pending] = useActionState(createRoundAction, initial);

  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="slug" value={leagueSlug} />
      <label className="flex flex-col gap-1.5 text-xs text-ink-500">
        Circuit
        <Select name="trackId">
          <SelectTrigger aria-label="Circuit">
            <SelectValue placeholder="Choose a track" />
          </SelectTrigger>
          <SelectContent>
            {tracks.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.displayName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Scheduling…" : "Schedule round"}
      </Button>
      {state.error ? <p className="text-xs text-signal-critical">{state.error}</p> : null}
      {state.fieldErrors?.trackId ? (
        <p className="text-xs text-signal-critical">{state.fieldErrors.trackId}</p>
      ) : null}
    </form>
  );
}
