import "server-only";

import Stripe from "stripe";

/**
 * Stripe client, created lazily and only once `STRIPE_SECRET_KEY` is present. Every
 * caller checks `isStripeConfigured()` first and degrades honestly — same pattern as the
 * OAuth providers in AuthForm.tsx — rather than throwing from inside a request handler.
 */

let client: Stripe | null = null;

export function isStripeConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

export function stripe(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error("STRIPE_SECRET_KEY is not set. Check isStripeConfigured() before calling stripe().");
  }
  if (!client) {
    client = new Stripe(process.env.STRIPE_SECRET_KEY, { typescript: true });
  }
  return client;
}
