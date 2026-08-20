import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";

const db = vi.hoisted(() => ({
  claimStripeEvent: vi.fn(async () => true),
  linkStripeCustomer: vi.fn(async () => {}),
  createNotification: vi.fn(async () => {}),
  planPriceById: vi.fn(async () => null as { id: string; plan_id: string; active: boolean } | null),
  recordPayment: vi.fn(async () => {}),
  upsertSubscription: vi.fn(async () => {}),
  userIdForStripeCustomer: vi.fn(async () => null as { user_id: string } | null),
}));

vi.mock("@apexlab/db", () => db);

const WEBHOOK_SECRET = "whsec_test_secret";

// Real HMAC signing via the SDK's own test helper — this exercises the actual signature
// verification path in the route, not a stand-in for it.
function sign(payload: string): string {
  return Stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
}

function request(payload: unknown, opts: { signature?: string; noSignature?: boolean } = {}): Request {
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (!opts.noSignature) headers["stripe-signature"] = opts.signature ?? sign(body);
  return new Request("http://localhost/api/v1/billing/webhook", {
    method: "POST",
    headers,
    body,
  });
}

function stripeEvent(type: string, object: unknown, id = `evt_${Math.random().toString(36).slice(2)}`) {
  return { id, type, data: { object }, api_version: "2024-06-20", object: "event" };
}

describe("POST /api/v1/billing/webhook", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fake");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", WEBHOOK_SECRET);
    for (const fn of Object.values(db)) fn.mockClear();
    db.claimStripeEvent.mockResolvedValue(true);
    db.userIdForStripeCustomer.mockResolvedValue(null);
    db.planPriceById.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("rejects a request with no stripe-signature header", async () => {
    const { POST } = await import("./route");
    const res = await POST(request(stripeEvent("checkout.session.completed", {}), { noSignature: true }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("missing_signature");
  });

  it("rejects a request with an invalid signature", async () => {
    const { POST } = await import("./route");
    const payload = JSON.stringify(stripeEvent("checkout.session.completed", {}));
    const res = await POST(request(JSON.parse(payload), { signature: "t=1,v1=deadbeef" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("invalid_signature");
    // A bad signature must never reach the idempotency gate or any handler.
    expect(db.claimStripeEvent).not.toHaveBeenCalled();
  });

  it("accepts a validly signed event and acknowledges an unhandled type without processing it", async () => {
    const { POST } = await import("./route");
    const res = await POST(request(stripeEvent("payment_intent.succeeded", {})));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ received: true, handled: false });
    expect(db.claimStripeEvent).not.toHaveBeenCalled();
  });

  it("skips reprocessing a duplicate event id without touching any handler", async () => {
    db.claimStripeEvent.mockResolvedValue(false);
    const { POST } = await import("./route");
    const res = await POST(
      request(
        stripeEvent("customer.subscription.updated", {
          id: "sub_1",
          customer: "cus_1",
          status: "active",
          items: { data: [{ price: { id: "price_1" } }] },
        }),
      ),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ received: true, deduped: true });
    expect(db.userIdForStripeCustomer).not.toHaveBeenCalled();
    expect(db.upsertSubscription).not.toHaveBeenCalled();
  });

  it("links the customer on checkout.session.completed", async () => {
    const { POST } = await import("./route");
    const res = await POST(
      request(
        stripeEvent("checkout.session.completed", {
          client_reference_id: "user_123",
          customer: "cus_abc",
          customer_email: "driver@example.com",
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(db.linkStripeCustomer).toHaveBeenCalledWith({
      userId: "user_123",
      stripeCustomerId: "cus_abc",
      billingEmail: "driver@example.com",
    });
  });

  it("does not write a subscription for a price outside the plan catalogue", async () => {
    db.userIdForStripeCustomer.mockResolvedValue({ user_id: "user_123" });
    db.planPriceById.mockResolvedValue(null); // not a real catalogue price
    const { POST } = await import("./route");
    const res = await POST(
      request(
        stripeEvent("customer.subscription.updated", {
          id: "sub_1",
          customer: "cus_1",
          status: "active",
          items: { data: [{ price: { id: "price_unknown" } }] },
          current_period_start: 1000,
          current_period_end: 2000,
          cancel_at_period_end: false,
          canceled_at: null,
          trial_end: null,
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(db.upsertSubscription).not.toHaveBeenCalled();
  });

  it("upserts a subscription for a known price against a known customer", async () => {
    db.userIdForStripeCustomer.mockResolvedValue({ user_id: "user_123" });
    db.planPriceById.mockResolvedValue({ id: "price_1", plan_id: "pro", active: true });
    const { POST } = await import("./route");
    const res = await POST(
      request(
        stripeEvent("customer.subscription.created", {
          id: "sub_1",
          customer: "cus_1",
          status: "trialing",
          items: { data: [{ price: { id: "price_1" } }] },
          current_period_start: 1_700_000_000,
          current_period_end: 1_702_000_000,
          cancel_at_period_end: false,
          canceled_at: null,
          trial_end: 1_701_000_000,
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(db.upsertSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "sub_1",
        userId: "user_123",
        planId: "pro",
        priceId: "price_1",
        status: "trialing",
      }),
    );
  });
});
