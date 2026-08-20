import { consumeRateLimit, customerForUser, linkStripeCustomer, planPriceById } from "@apexlab/db";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { isStripeConfigured, stripe } from "@/lib/billing/stripe";
import { requestOrigin } from "@/lib/http";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ priceId: z.string().min(1) });

/**
 * POST /api/v1/billing/checkout
 *
 * Creates a Stripe Checkout session for one of the catalogue's real prices — the price id
 * is looked up in `plan_prices` before it is ever handed to Stripe, so a request cannot
 * check out against a price APEXLAB does not itself list (ARCHITECTURE §9: no price is
 * hard-coded, and equally none is trusted from the client unchecked).
 */
export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  if (!isStripeConfigured()) {
    return NextResponse.json(
      {
        error: "billing_not_configured",
        message: "This deployment has no Stripe key configured, so subscriptions are unavailable.",
      },
      { status: 503 },
    );
  }

  const allowed = await consumeRateLimit(`billing:checkout:${user.id}`, 10, 0.1).catch(() => true);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const price = await planPriceById(parsed.data.priceId).catch(() => null);
  if (!price || !price.active) {
    return NextResponse.json(
      { error: "unknown_price", message: "That plan is not available." },
      { status: 400 },
    );
  }

  const origin = requestOrigin(request);

  let customerId: string | undefined;
  const existing = await customerForUser(user.id).catch(() => null);
  if (existing?.stripe_customer_id) {
    customerId = existing.stripe_customer_id;
  } else {
    const customer = await stripe().customers.create({
      email: user.email,
      metadata: { apexlabUserId: user.id },
    });
    await linkStripeCustomer({
      userId: user.id,
      stripeCustomerId: customer.id,
      billingEmail: user.email,
    });
    customerId = customer.id;
  }

  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ price: price.id, quantity: 1 }],
    success_url: `${origin}/settings/billing?checkout=success`,
    cancel_url: `${origin}/settings/billing?checkout=cancelled`,
    client_reference_id: user.id,
    subscription_data: { metadata: { apexlabUserId: user.id } },
  });

  if (!session.url) {
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
  return NextResponse.json({ url: session.url });
}
