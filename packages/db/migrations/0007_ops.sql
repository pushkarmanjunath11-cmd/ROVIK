-- ============================================================================
-- APEXLAB 0007 — operations: error tracking, ingest metrics, admin views
-- ============================================================================

CREATE TABLE error_events (
  id           BIGSERIAL PRIMARY KEY,
  fingerprint  TEXT NOT NULL,
  level        TEXT NOT NULL CHECK (level IN ('warn','error','fatal')),
  source       TEXT NOT NULL,              -- 'web' | 'ingest' | 'bridge' | 'worker'
  message      TEXT NOT NULL,
  stack        TEXT,
  user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  device_id    UUID REFERENCES devices(id) ON DELETE SET NULL,
  context      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX error_events_fp_idx ON error_events (fingerprint, created_at DESC);

CREATE TABLE ingest_metrics (
  minute       TIMESTAMPTZ NOT NULL,
  device_id    UUID REFERENCES devices(id) ON DELETE CASCADE,
  packets      INTEGER NOT NULL DEFAULT 0,
  frames       INTEGER NOT NULL DEFAULT 0,
  bytes        BIGINT  NOT NULL DEFAULT 0,
  dropped      INTEGER NOT NULL DEFAULT 0,
  rejected     INTEGER NOT NULL DEFAULT 0,
  avg_latency_ms REAL,
  PRIMARY KEY (minute, device_id)
);
CREATE INDEX ingest_metrics_minute_idx ON ingest_metrics (minute DESC);

-- Read-only aggregates for the admin dashboard.
CREATE OR REPLACE VIEW admin_overview AS
SELECT
  (SELECT count(*) FROM users WHERE status = 'active')                                AS active_users,
  (SELECT count(*) FROM users WHERE created_at > now() - interval '7 days')           AS new_users_7d,
  (SELECT count(*) FROM telemetry_sessions WHERE state = 'live')                      AS live_sessions,
  (SELECT count(*) FROM devices WHERE status = 'active'
     AND last_seen_at > now() - interval '5 minutes')                                 AS devices_online,
  (SELECT count(*) FROM laps WHERE created_at > now() - interval '24 hours')          AS laps_24h,
  (SELECT COALESCE(sum(packets),0) FROM ingest_metrics
     WHERE minute > now() - interval '1 hour')                                        AS packets_1h,
  (SELECT count(*) FROM subscriptions WHERE status IN ('active','trialing'))          AS paying_subs,
  (SELECT COALESCE(sum(amount),0) FROM payments
     WHERE status = 'paid' AND paid_at > date_trunc('month', now()))                  AS revenue_mtd_minor,
  (SELECT COALESCE(sum(byte_size),0) FROM lap_telemetry)                              AS telemetry_bytes,
  (SELECT count(*) FROM error_events WHERE created_at > now() - interval '1 hour')    AS errors_1h;
