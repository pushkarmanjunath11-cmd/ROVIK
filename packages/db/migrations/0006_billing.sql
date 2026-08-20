-- ============================================================================
-- APEXLAB 0006 — plans, entitlements, subscriptions, payments
--
-- No price, plan name or limit is hard-coded in application code. Feature gates
-- read `plan_entitlements`, never a plan slug.
-- ============================================================================

CREATE TYPE subscription_status AS ENUM (
  'trialing','active','past_due','canceled','incomplete','incomplete_expired','unpaid','paused'
);

CREATE TABLE plans (
  id           TEXT PRIMARY KEY,             -- 'free' | 'pro' | 'elite'
  name         TEXT NOT NULL,
  tagline      TEXT,
  sort_order   SMALLINT NOT NULL DEFAULT 0,
  is_public    BOOLEAN NOT NULL DEFAULT true,
  is_default   BOOLEAN NOT NULL DEFAULT false,
  stripe_product_id TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX plans_single_default ON plans ((is_default)) WHERE is_default;

-- Prices live only here, keyed by Stripe. Changing a price is a data change.
CREATE TABLE plan_prices (
  id              TEXT PRIMARY KEY,          -- Stripe price id
  plan_id         TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  currency        CHAR(3) NOT NULL,
  unit_amount     INTEGER NOT NULL,          -- minor units
  interval        TEXT NOT NULL CHECK (interval IN ('month','year')),
  interval_count  SMALLINT NOT NULL DEFAULT 1,
  trial_days      SMALLINT NOT NULL DEFAULT 0,
  active          BOOLEAN NOT NULL DEFAULT true
);

-- Typed entitlement rows. Application asks: entitlement(user,'ai_coach_enabled').
CREATE TABLE plan_entitlements (
  plan_id     TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,
  value_bool  BOOLEAN,
  value_int   BIGINT,
  value_text  TEXT,
  PRIMARY KEY (plan_id, key),
  CHECK (num_nonnulls(value_bool, value_int, value_text) = 1)
);

CREATE TABLE customers (
  user_id            UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  stripe_customer_id TEXT UNIQUE,
  billing_email      CITEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE subscriptions (
  id                     TEXT PRIMARY KEY,   -- Stripe subscription id
  user_id                UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id                TEXT NOT NULL REFERENCES plans(id),
  price_id               TEXT REFERENCES plan_prices(id),
  status                 subscription_status NOT NULL,
  current_period_start   TIMESTAMPTZ,
  current_period_end     TIMESTAMPTZ,
  cancel_at_period_end   BOOLEAN NOT NULL DEFAULT false,
  canceled_at            TIMESTAMPTZ,
  trial_end              TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX subscriptions_user_idx ON subscriptions (user_id, status);

CREATE TABLE payments (
  id             TEXT PRIMARY KEY,           -- Stripe invoice / payment intent id
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subscription_id TEXT REFERENCES subscriptions(id) ON DELETE SET NULL,
  amount         INTEGER NOT NULL,
  currency       CHAR(3) NOT NULL,
  status         TEXT NOT NULL,
  hosted_invoice_url TEXT,
  failure_reason TEXT,
  paid_at        TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX payments_user_idx ON payments (user_id, created_at DESC);

-- Webhook idempotency.
CREATE TABLE stripe_events (
  id           TEXT PRIMARY KEY,
  type         TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload      JSONB
);

-- Effective entitlements for a user: their active subscription's plan, else the default.
CREATE OR REPLACE VIEW user_entitlements AS
SELECT
  u.id AS user_id,
  COALESCE(active.plan_id, def.id) AS plan_id,
  e.key,
  e.value_bool,
  e.value_int,
  e.value_text
FROM users u
CROSS JOIN LATERAL (SELECT id FROM plans WHERE is_default LIMIT 1) def
LEFT JOIN LATERAL (
  SELECT s.plan_id FROM subscriptions s
  WHERE s.user_id = u.id AND s.status IN ('trialing','active','past_due')
  ORDER BY s.created_at DESC LIMIT 1
) active ON true
JOIN plan_entitlements e ON e.plan_id = COALESCE(active.plan_id, def.id);

-- --------------------------------------------------------------- usage -----
CREATE TABLE api_usage (
  day        DATE NOT NULL,
  user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
  route      TEXT NOT NULL,
  calls      INTEGER NOT NULL DEFAULT 0,
  errors     INTEGER NOT NULL DEFAULT 0,
  bytes_in   BIGINT NOT NULL DEFAULT 0,
  bytes_out  BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id, route)
);

CREATE TABLE storage_usage (
  user_id     UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  lap_blobs   BIGINT NOT NULL DEFAULT 0,
  lap_count   INTEGER NOT NULL DEFAULT 0,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
