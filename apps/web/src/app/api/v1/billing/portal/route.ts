import { customerForUser } from "@apexlab/db";
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/session";
import { isStripeConfigured, stripe } from "@/lib/billing/stripe";
import { requestOrigin } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/billing/portal
 *
 * Hands the driver to Stripe's own hosted portal to change plan, update a card or cancel —
 * APEXLAB never touches card details itself (ARCHITECTURE §5 applies the same "never see
 * the credential" principle here as it does to device pairing).
 */
export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  if (!isStripeConfigured()) {
    return NextResponse.json(
      { error: "billing_not_configured", message: "This deployment has no Stripe key configured." },
      { status: 503 },
    );
  }

  const customer = await customerForUser(user.id).catch(() => null);
  if (!customer?.stripe_customer_id) {
    return NextResponse.json(
      { error: "no_customer", message: "No billing account yet — subscribe to a plan first." },
      { status: 400 },
    );
  }

  const origin = requestOrigin(request);
  const session = await stripe().billingPortal.sessions.create({
    customer: customer.stripe_customer_id,
    return_url: `${origin}/settings/billing`,
  });

  return NextResponse.json({ url: session.url });
}
