"use client";

/**
 * Create / join forms for /leagues. Same `useActionState` shape as `AuthForm` — one
 * pending form, field-level errors, a single top-level error for anything else.
 */

import { useActionState } from "react";

import { createLeagueAction, joinLeagueAction, type LeagueFormState } from "@/lib/leagues/actions";
import { Button, FieldError, Input, Label, Switch, Textarea } from "@/components/ui/primitives";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";

const initial: LeagueFormState = { error: null };

export function CreateLeagueCard() {
  const [state, action, pending] = useActionState(createLeagueAction, initial);

  return (
    <Panel>
      <PanelHeader eyebrow="Start one" title="Create a league" />
      <PanelBody>
        <form action={action} className="space-y-4">
          <div>
            <Label htmlFor="name">League name</Label>
            <Input id="name" name="name" placeholder="Friday Night GP" required maxLength={60} />
            <FieldError>{state.fieldErrors?.name}</FieldError>
          </div>
          <div>
            <Label htmlFor="description" hint="Optional">
              Description
            </Label>
            <Textarea id="description" name="description" rows={2} maxLength={300} />
          </div>
          <label className="flex items-center gap-3 text-sm text-ink-300">
            <Switch name="isPublic" />
            Public — anyone can find and view this league without an invite code
          </label>
          {state.error ? (
            <p role="alert" className="rounded-md border border-signal-critical/30 bg-signal-critical/10 px-3 py-2 text-sm text-signal-critical">
              {state.error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Creating…" : "Create league"}
          </Button>
        </form>
      </PanelBody>
    </Panel>
  );
}

export function JoinLeagueCard() {
  const [state, action, pending] = useActionState(joinLeagueAction, initial);

  return (
    <Panel>
      <PanelHeader eyebrow="Have a code" title="Join a league" />
      <PanelBody>
        <form action={action} className="space-y-4">
          <div>
            <Label htmlFor="inviteCode">Invite code</Label>
            <Input
              id="inviteCode"
              name="inviteCode"
              placeholder="ABCD1234"
              required
              maxLength={10}
              className="font-mono uppercase tracking-widest"
            />
            <FieldError>{state.fieldErrors?.inviteCode}</FieldError>
          </div>
          {state.error ? (
            <p role="alert" className="rounded-md border border-signal-critical/30 bg-signal-critical/10 px-3 py-2 text-sm text-signal-critical">
              {state.error}
            </p>
          ) : null}
          <Button type="submit" variant="outline" disabled={pending} className="w-full">
            {pending ? "Joining…" : "Join league"}
          </Button>
        </form>
      </PanelBody>
    </Panel>
  );
}
