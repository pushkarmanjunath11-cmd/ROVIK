import {
  claimStripeEvent,
  createNotification,
  linkStripeCustomer,
  planPriceById,
  recordPayment,
  upsertSubscription,
  userIdForStripeCustomer,
} from "@apexlab/db";
import { NextResponse } from "next/server";
import type Stripe from "stripe";

import { isStripeConfigured, stripe } from "@/lib/billing/stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HANDLED_EVENTS = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_failed",
  "invoice.paid",
  "customer.subscription.trial_will_end",
]);

/**
 * POST /api/v1/billing/webhook
 *
 * Every write here is signature-verified and idempotent (ARCHITECTURE §9). Stripe retries
 * on anything but a 2xx, so a handler that has already run for a given event id must be a
 * cheap no-op rather than an error — `claimStripeEvent` is the gate for that.
 */
export async function POST(request: Request): Promise<NextResponse> {
  if (!isStripeConfigured() || !process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "billing_not_configured" }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "missing_signature" }, { status: 400 });
  }

  const rawBody = await request.text();
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    // A bad signature is either an attacker or a misconfigured secret — either way, reject
    // rather than trust an unverified payload.
    return NextResponse.json(
      { error: "invalid_signature", message: (err as Error).message },
      { status: 400 },
    );
  }

  if (!HANDLED_EVENTS.has(event.type)) {
    // Acknowledged but not processed — Stripe sends many event types APEXLAB has no
    // opinion on yet; a 2xx here just means "received", not "handled".
    return NextResponse.json({ received: true, handled: false });
  }

  const isNew = await claimStripeEvent({ id: event.id, type: event.type, payload: event }).catch(
    () => false,
  );
  if (!isNew) {
    return NextResponse.json({ received: true, deduped: true });
  }

  try {
    await handleEvent(event);
  } catch (err) {
    console.error("[apexlab] stripe webhook handler failed", event.type, err);
    return NextResponse.json({ error: "handler_failed" }, { status: 500 });
  }

  return NextResponse.json({ received: true, handled: true });
}

async function handleEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = session.client_reference_id;
      const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
      if (userId && customerId) {
        await linkStripeCustomer({ userId, stripeCustomerId: customerId, billingEmail: session.customer_email ?? null });
      }
      break;
    }

    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription;
      const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
      const owner = await userIdForStripeCustomer(customerId);
      if (!owner) {
        console.error("[apexlab] stripe webhook: unknown customer", customerId);
        break;
      }
      const priceId = sub.items.data[0]?.price.id ?? null;
      const price = priceId ? await planPriceById(priceId) : null;
      if (!price) {
        console.error("[apexlab] stripe webhook: subscription references an unknown price", priceId);
        break;
      }
      await upsertSubscription({
        id: sub.id,
        userId: owner.user_id,
        planId: price.plan_id,
        priceId: price.id,
        status: sub.status,
        currentPeriodStart: toDate(sub.current_period_start),
        currentPeriodEnd: toDate(sub.current_period_end),
        cancelAtPeriodEnd: sub.cancel_at_period_end,
        canceledAt: toDate(sub.canceled_at),
        trialEnd: toDate(sub.trial_end),
      });
      break;
    }

    case "invoice.paid":
    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
      if (!customerId) break;
      const owner = await userIdForStripeCustomer(customerId);
      if (!owner) break;
      const subscriptionId = invoiceSubscriptionId(invoice);
      await recordPayment({
        id: invoice.id ?? `invoice_${event.id}`,
        userId: owner.user_id,
        subscriptionId,
        amount: event.type === "invoice.paid" ? invoice.amount_paid : invoice.amount_due,
        currency: invoice.currency,
        status: event.type === "invoice.paid" ? "paid" : "failed",
        hostedInvoiceUrl: invoice.hosted_invoice_url ?? null,
        failureReason: event.type === "invoice.payment_failed" ? "Payment method declined or expired." : null,
        paidAt: event.type === "invoice.paid" ? toDate(invoice.status_transitions?.paid_at ?? null) : null,
      });
      break;
    }

    case "customer.subscription.trial_will_end": {
      const sub = event.data.object as Stripe.Subscription;
      const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
      const owner = await userIdForStripeCustomer(customerId);
      if (!owner) break;
      await createNotification({
        userId: owner.user_id,
        kind: "trial_ending",
        title: "Your trial ends soon",
        body: "Add a payment method in Settings → Subscription to keep Pro features after your trial ends.",
        link: "/settings/billing",
      });
      break;
    }
  }
}

function toDate(unixSeconds: number | null | undefined): Date | null {
  return unixSeconds ? new Date(unixSeconds * 1000) : null;
}

/** Stripe's TS types lag the API for `invoice.subscription`; narrow it defensively. */
function invoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const sub = (invoice as unknown as { subscription: string | { id: string } | null }).subscription;
  if (!sub) return null;
  return typeof sub === "string" ? sub : sub.id;
}
