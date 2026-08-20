-- ============================================================================
-- APEXLAB 0001 — identity, accounts, devices
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

-- ---------------------------------------------------------------- enums ----
CREATE TYPE user_role       AS ENUM ('user', 'moderator', 'admin');
CREATE TYPE user_status     AS ENUM ('active', 'suspended', 'pending_deletion', 'deleted');
CREATE TYPE platform_kind   AS ENUM ('pc', 'playstation', 'xbox', 'other');
CREATE TYPE device_kind     AS ENUM ('windows', 'macos', 'linux', 'ios', 'android', 'other');
CREATE TYPE device_status   AS ENUM ('pending', 'active', 'revoked');
CREATE TYPE input_device    AS ENUM ('wheel', 'controller', 'keyboard', 'unknown');
CREATE TYPE visibility      AS ENUM ('private', 'friends', 'league', 'public');

-- ---------------------------------------------------------------- users ----
CREATE TABLE users (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email               CITEXT UNIQUE NOT NULL,
  email_verified_at   TIMESTAMPTZ,
  password_hash       TEXT,                         -- argon2id; NULL for OAuth-only accounts
  role                user_role   NOT NULL DEFAULT 'user',
  status              user_status NOT NULL DEFAULT 'active',
  suspended_reason    TEXT,
  deletion_requested_at TIMESTAMPTZ,                -- 7-day grace window
  last_login_at       TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX users_status_idx ON users (status) WHERE status <> 'active';
CREATE INDEX users_pending_deletion_idx ON users (deletion_requested_at)
  WHERE deletion_requested_at IS NOT NULL;

-- OAuth identities (Auth.js compatible shape, one row per provider link)
CREATE TABLE oauth_accounts (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider            TEXT NOT NULL,                -- 'google' | 'discord' | 'apple'
  provider_account_id TEXT NOT NULL,
  access_token        TEXT,
  refresh_token       TEXT,
  expires_at          BIGINT,
  token_type          TEXT,
  scope               TEXT,
  id_token            TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_account_id)
);
CREATE INDEX oauth_accounts_user_idx ON oauth_accounts (user_id);

-- Database-backed sessions. The cookie holds an opaque token; only its hash lives here.
CREATE TABLE sessions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    BYTEA NOT NULL UNIQUE,
  user_agent    TEXT,
  ip            INET,
  expires_at    TIMESTAMPTZ NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx    ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE verification_tokens (
  identifier  TEXT NOT NULL,
  token_hash  BYTEA NOT NULL,
  purpose     TEXT NOT NULL,                        -- 'email_verify' | 'password_reset'
  expires_at  TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (identifier, purpose)
);

-- ------------------------------------------------------------- profiles ----
CREATE TABLE profiles (
  user_id          UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  username         CITEXT UNIQUE NOT NULL
                     CHECK (username ~ '^[a-zA-Z0-9_]{3,24}$'),
  display_name     TEXT NOT NULL,
  avatar_url       TEXT,
  country_code     CHAR(2),
  bio              TEXT CHECK (char_length(bio) <= 400),
  primary_platform platform_kind,
  input_device     input_device NOT NULL DEFAULT 'unknown',
  wheel_model      TEXT,
  -- denormalised, recomputed by the scoring job; see packages/telemetry-core/score
  driver_rating    NUMERIC(5,2),
  rating_updated_at TIMESTAMPTZ,
  profile_visibility visibility NOT NULL DEFAULT 'public',
  telemetry_default_visibility visibility NOT NULL DEFAULT 'private',
  onboarding_step  SMALLINT NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX profiles_rating_idx ON profiles (driver_rating DESC NULLS LAST);

-- -------------------------------------------------------------- devices ----
-- A "device" is a machine running the APEXLAB bridge, not the console itself.
CREATE TABLE devices (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  kind             device_kind NOT NULL DEFAULT 'other',
  status           device_status NOT NULL DEFAULT 'pending',
  bridge_version   TEXT,
  os_version       TEXT,
  -- the game platform whose UDP this bridge receives (a PC bridge can receive PS5 packets)
  source_platform  platform_kind,
  udp_port         INTEGER CHECK (udp_port BETWEEN 1024 AND 65535),
  last_seen_at     TIMESTAMPTZ,
  last_packet_at   TIMESTAMPTZ,
  packet_rate_hz   REAL,
  current_session_id UUID,                          -- FK added in 0003
  is_primary       BOOLEAN NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at       TIMESTAMPTZ
);
CREATE INDEX devices_user_idx ON devices (user_id);
CREATE UNIQUE INDEX devices_one_primary_per_user
  ON devices (user_id) WHERE is_primary AND status = 'active';

-- Device tokens are rotated on every reconnect; only the hash is stored.
CREATE TABLE device_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id    UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  token_hash   BYTEA NOT NULL UNIQUE,
  scopes       TEXT[] NOT NULL DEFAULT ARRAY['telemetry:write'],
  issued_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  rotated_at   TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ,
  expires_at   TIMESTAMPTZ
);
CREATE INDEX device_tokens_device_idx ON device_tokens (device_id)
  WHERE revoked_at IS NULL;

-- Short-lived, single-use pairing codes shown in the web UI and typed into the bridge.
CREATE TABLE pairing_codes (
  code        TEXT PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{8}$'),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_name TEXT,
  device_kind device_kind,
  consumed_at TIMESTAMPTZ,
  device_id   UUID REFERENCES devices(id) ON DELETE SET NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX pairing_codes_expiry_idx ON pairing_codes (expires_at);

-- ------------------------------------------------------ audit + limits ----
CREATE TABLE audit_log (
  id         BIGSERIAL PRIMARY KEY,
  user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  action     TEXT NOT NULL,
  subject    TEXT,
  meta       JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip         INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_user_idx ON audit_log (user_id, created_at DESC);

CREATE TABLE rate_limits (
  bucket      TEXT PRIMARY KEY,      -- e.g. 'auth:login:203.0.113.4'
  tokens      REAL NOT NULL,
  refilled_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE feature_flags (
  key         TEXT PRIMARY KEY,
  enabled     BOOLEAN NOT NULL DEFAULT false,
  rollout_pct SMALLINT NOT NULL DEFAULT 0 CHECK (rollout_pct BETWEEN 0 AND 100),
  description TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
