"use client";

/**
 * Checkout and portal buttons. Both API routes return `{ url }` for a Stripe-hosted page
 * rather than redirecting server-side — the click needs to stay a client-initiated
 * navigation so Stripe's own back button and browser history behave normally.
 */

import * as React from "react";

import { Button } from "@/components/ui/primitives";

async function goTo(path: string, body?: unknown): Promise<void> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.url) {
    alert(data?.message ?? "Could not start that. Try again.");
    return;
  }
  window.location.href = data.url;
}

export function UpgradeButton({ priceId, label }: { priceId: string; label: string }) {
  const [pending, setPending] = React.useState(false);
  return (
    <Button
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await goTo("/api/v1/billing/checkout", { priceId });
        setPending(false);
      }}
    >
      {pending ? "Redirecting…" : label}
    </Button>
  );
}

export function ManageSubscriptionButton() {
  const [pending, setPending] = React.useState(false);
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await goTo("/api/v1/billing/portal");
        setPending(false);
      }}
    >
      {pending ? "Redirecting…" : "Manage subscription"}
    </Button>
  );
}
