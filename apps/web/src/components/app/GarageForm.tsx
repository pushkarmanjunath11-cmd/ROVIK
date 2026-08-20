"use client";

/**
 * Setup workspace form.
 *
 * Field values come from `PARAM_RANGES` in the analyser rather than being hand-listed
 * here a second time — the min/max/step/unit the engine clamps recommendations to is the
 * same min/max/step/unit the input accepts, so the two can never drift apart.
 */

import { PARAM_RANGES, type SetupParam, type SetupRecommendation } from "@apexlab/telemetry-core";
import { useRouter } from "next/navigation";
import { useActionState } from "react";
import * as React from "react";

import { InsufficientData } from "@/components/ui/feedback";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Button, Input, Label, Separator } from "@/components/ui/primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/overlay";
import { analyseSetupAction, type SetupFormState } from "@/lib/setup/actions";

const GROUPS: { title: string; params: SetupParam[] }[] = [
  { title: "Aero", params: ["frontWing", "rearWing"] },
  { title: "Transmission", params: ["diffOnThrottle", "diffOffThrottle", "engineBraking"] },
  { title: "Geometry", params: ["frontCamber", "rearCamber", "frontToe", "rearToe"] },
  {
    title: "Suspension",
    params: [
      "frontSuspension",
      "rearSuspension",
      "frontAntiRollBar",
      "rearAntiRollBar",
      "frontRideHeight",
      "rearRideHeight",
    ],
  },
  { title: "Brakes", params: ["brakePressure", "brakeBias"] },
  {
    title: "Tyres",
    params: ["frontLeftPressure", "frontRightPressure", "rearLeftPressure", "rearRightPressure"],
  },
];

const initial: SetupFormState = { error: null, recommendation: null };

export function GarageForm({
  trackId,
  tracks,
  defaultValues,
}: {
  trackId: string;
  tracks: { id: string; displayName: string }[];
  defaultValues: Partial<Record<SetupParam, number>>;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(analyseSetupAction, initial);

  return (
    <div className="space-y-4">
      <Panel>
        <PanelHeader
          eyebrow="Circuit"
          title="Choose a track"
          action={
            <Select value={trackId} onValueChange={(v) => router.push(`/garage?track=${v}`)}>
              <SelectTrigger aria-label="Track">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {tracks.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.displayName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
      </Panel>

      <form action={action} className="space-y-4">
        <input type="hidden" name="trackId" value={trackId} />

        <Panel>
          <PanelHeader eyebrow="Context" title="Session" />
          <PanelBody className="flex flex-wrap gap-6">
            <div>
              <Label htmlFor="weather">Weather</Label>
              <select
                id="weather"
                name="weather"
                defaultValue="dry"
                className="h-9 rounded-md border border-[var(--hairline-strong)] bg-graphite-900 px-3 text-sm text-ink-200"
              >
                <option value="dry">Dry</option>
                <option value="wet">Wet</option>
                <option value="mixed">Mixed</option>
              </select>
            </div>
            <div>
              <Label htmlFor="drivingStyle">Driving style</Label>
              <select
                id="drivingStyle"
                name="drivingStyle"
                defaultValue="unknown"
                className="h-9 rounded-md border border-[var(--hairline-strong)] bg-graphite-900 px-3 text-sm text-ink-200"
              >
                <option value="unknown">Not sure</option>
                <option value="smooth">Smooth</option>
                <option value="balanced">Balanced</option>
                <option value="aggressive">Aggressive</option>
              </select>
            </div>
          </PanelBody>
        </Panel>

        {GROUPS.map((group) => (
          <Panel key={group.title}>
            <PanelHeader eyebrow="Current setup" title={group.title} />
            <PanelBody className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {group.params.map((param) => {
                const range = PARAM_RANGES[param];
                return (
                  <div key={param}>
                    <Label htmlFor={param} hint={range.unit || undefined}>
                      {range.label}
                    </Label>
                    <Input
                      id={param}
                      name={param}
                      type="number"
                      min={range.min}
                      max={range.max}
                      step={range.step}
                      defaultValue={defaultValues[param] ?? ""}
                      placeholder="—"
                    />
                  </div>
                );
              })}
            </PanelBody>
          </Panel>
        ))}

        {state.error ? (
          <p role="alert" className="rounded-md border border-signal-critical/30 bg-signal-critical/10 px-3 py-2 text-sm text-signal-critical">
            {state.error}
          </p>
        ) : null}

        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Analysing…" : "Save setup & get recommendations"}
        </Button>
      </form>

      {state.recommendation ? <RecommendationPanel recommendation={state.recommendation} /> : null}
    </div>
  );
}

function RecommendationPanel({ recommendation }: { recommendation: SetupRecommendation }) {
  return (
    <Panel>
      <PanelHeader eyebrow="Setup engine" title="Recommendations" />
      <PanelBody className="space-y-3">
        {recommendation.insufficientData ? (
          <InsufficientData reasons={recommendation.reasons} />
        ) : (
          <>
            {recommendation.changes.map((c) => (
              <ChangeCard key={c.param} change={c} />
            ))}
            {recommendation.reasons.length > 0 ? (
              <p className="text-xs leading-relaxed text-ink-600">{recommendation.reasons.join(" ")}</p>
            ) : null}
          </>
        )}
        {recommendation.caveats.length > 0 ? (
          <>
            <Separator />
            <ul className="space-y-1.5 text-xs leading-relaxed text-ink-500">
              {recommendation.caveats.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </>
        ) : null}
      </PanelBody>
    </Panel>
  );
}

function ChangeCard({ change }: { change: SetupRecommendation["changes"][number] }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="rounded-lg border border-[var(--hairline)] bg-graphite-900/60 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-ink-50">
          {change.label}: {change.from ?? "—"}
          {change.unit} → <span className="text-amber-300">{change.to}{change.unit}</span>
        </p>
        {change.expectedGainMs !== null ? (
          <span className="tnum text-xs text-amber-300">≈ {(change.expectedGainMs / 1000).toFixed(2)}s</span>
        ) : null}
      </div>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-400">{change.reason}</p>
      <div className="mt-2 flex items-center gap-3 text-[0.6875rem] text-ink-600">
        <span className="tnum">confidence {(change.confidence * 100).toFixed(0)}%</span>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="text-amber-400 underline-offset-4 hover:underline"
        >
          {open ? "Hide evidence" : "Show evidence"}
        </button>
      </div>
      {open ? (
        <dl className="mt-3 grid gap-1.5 border-t border-[var(--hairline)] pt-3 text-[0.6875rem]">
          {change.evidence.map((e) => (
            <div key={e.metric} className="flex items-baseline justify-between gap-4">
              <dt className="text-ink-500">{e.metric}</dt>
              <dd className="tnum text-ink-200">
                {e.you.toFixed(2)} {e.unit}
                {e.reference !== null ? (
                  <span className="text-ink-600"> vs {e.reference.toFixed(2)} {e.unit}</span>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}
