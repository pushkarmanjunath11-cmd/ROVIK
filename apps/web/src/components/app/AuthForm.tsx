"use client";

/**
 * Credential form for sign-in and sign-up.
 *
 * OAuth providers are rendered from the server-reported list of *configured* providers.
 * A button for a provider without credentials would be a dead end, and the product rule
 * is that a control either works or says why it doesn't — so unconfigured providers show
 * a disabled button with an explanatory tooltip rather than silently failing on click.
 */

import { useActionState } from "react";
import * as React from "react";

import { loginAction, signupAction, type FormState } from "@/lib/auth/actions";
import { Button, FieldError, Input, Label } from "@/components/ui/primitives";
import { Tooltip } from "@/components/ui/overlay";
import { cn } from "@/lib/utils";

const initial: FormState = { error: null };

export interface OAuthProvider {
  id: "google" | "apple" | "discord";
  label: string;
  configured: boolean;
}

export function AuthForm({
  mode,
  providers = [],
  className,
}: {
  mode: "login" | "signup";
  providers?: OAuthProvider[];
  className?: string;
}) {
  const [state, action, pending] = useActionState(
    mode === "login" ? loginAction : signupAction,
    initial,
  );

  return (
    <div className={cn("space-y-6", className)}>
      {providers.length > 0 ? (
        <>
          <div className="grid gap-2">
            {providers.map((p) =>
              p.configured ? (
                <Button key={p.id} asChild variant="secondary" size="lg">
                  <a href={`/api/v1/auth/oauth/${p.id}`}>Continue with {p.label}</a>
                </Button>
              ) : (
                <Tooltip
                  key={p.id}
                  content={`${p.label} sign-in is not configured on this deployment. Set the ${p.id.toUpperCase()}_CLIENT_ID and ${p.id.toUpperCase()}_CLIENT_SECRET environment variables to enable it.`}
                >
                  <span>
                    <Button variant="secondary" size="lg" disabled className="w-full">
                      Continue with {p.label}
                    </Button>
                  </span>
                </Tooltip>
              ),
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="h-px flex-1 bg-[var(--hairline)]" />
            <span className="text-[0.6875rem] uppercase tracking-widest text-ink-600">or</span>
            <span className="h-px flex-1 bg-[var(--hairline)]" />
          </div>
        </>
      ) : null}

      <form action={action} className="space-y-4">
        {mode === "signup" ? (
          <>
            <Label htmlFor="displayName">Name</Label>
            <Input id="displayName" name="displayName" autoComplete="name" required />
            <FieldError>{state.fieldErrors?.displayName}</FieldError>

            <Label htmlFor="username" hint="This is your public profile URL.">
              Username
            </Label>
            <Input id="username" name="username" autoComplete="username" required />
            <FieldError>{state.fieldErrors?.username}</FieldError>
          </>
        ) : null}

        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          aria-invalid={!!state.fieldErrors?.email}
        />
        <FieldError>{state.fieldErrors?.email}</FieldError>

        <Label
          htmlFor="password"
          hint={mode === "signup" ? "At least 10 characters." : undefined}
        >
          Password
        </Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          required
          aria-invalid={!!state.fieldErrors?.password}
        />
        <FieldError>{state.fieldErrors?.password}</FieldError>

        {state.error ? (
          <p role="alert" className="rounded-md border border-signal-critical/30 bg-signal-critical/10 px-3 py-2 text-sm text-signal-critical">
            {state.error}
          </p>
        ) : null}

        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending ? "Working…" : mode === "login" ? "Sign in" : "Create account"}
        </Button>
      </form>
    </div>
  );
}
