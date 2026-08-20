-- ============================================================================
-- APEXLAB 0004 — analysis, scoring, race engineer, setups, races
-- ============================================================================

CREATE TYPE insight_severity AS ENUM ('info', 'opportunity', 'warning');
CREATE TYPE analysis_kind    AS ENUM ('lap', 'comparison', 'session', 'race', 'setup');

-- Cached A/B comparison so a repeated view is a single row read.
CREATE TABLE lap_comparisons (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lap_a_id       UUID NOT NULL REFERENCES laps(id) ON DELETE CASCADE,
  lap_b_id       UUID NOT NULL REFERENCES laps(id) ON DELETE CASCADE,
  total_delta_ms REAL NOT NULL,
  sector_delta_ms REAL[] NOT NULL,
  -- [{segmentId,label,deltaMs,cause}] produced by segmentLoss()
  segment_deltas JSONB NOT NULL DEFAULT '[]'::jsonb,
  delta_trace    BYTEA,             -- gzip'd Float32Array on the shared distance grid
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (lap_a_id, lap_b_id)
);

-- Six sub-scores plus composite. Formula documented in docs/DRIVER_SCORE.md.
CREATE TABLE driver_scores (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope         TEXT NOT NULL CHECK (scope IN ('lap','session','rolling_30d','all_time')),
  scope_ref     UUID,
  game_id       TEXT REFERENCES games(id),
  track_id      TEXT REFERENCES tracks(id),
  braking       NUMERIC(5,2),
  cornering     NUMERIC(5,2),
  throttle      NUMERIC(5,2),
  consistency   NUMERIC(5,2),
  racecraft     NUMERIC(5,2),
  pace          NUMERIC(5,2),
  composite     NUMERIC(5,2) NOT NULL,
  sample_laps   INTEGER NOT NULL,
  confidence    NUMERIC(4,3) NOT NULL DEFAULT 0,
  computed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX driver_scores_user_idx ON driver_scores (user_id, scope, computed_at DESC);

-- Every coaching statement the product has ever made, with its evidence attached.
-- `evidence` is required: nothing is displayed that cannot point at telemetry.
CREATE TABLE ai_analysis (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          analysis_kind NOT NULL,
  subject_id    UUID NOT NULL,
  engine_version TEXT NOT NULL,
  headline      TEXT,
  insights      JSONB NOT NULL DEFAULT '[]'::jsonb,
  evidence      JSONB NOT NULL DEFAULT '{}'::jsonb,
  confidence    NUMERIC(4,3) NOT NULL DEFAULT 0,
  insufficient_data BOOLEAN NOT NULL DEFAULT false,
  llm_model     TEXT,                    -- NULL when purely deterministic
  tokens_used   INTEGER,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, subject_id, engine_version)
);
CREATE INDEX ai_analysis_user_idx ON ai_analysis (user_id, created_at DESC);

-- ---------------------------------------------------------------- setups ---
CREATE TABLE setups (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id       TEXT NOT NULL REFERENCES games(id),
  track_id      TEXT NOT NULL REFERENCES tracks(id),
  car_id        TEXT REFERENCES cars(id),
  name          TEXT NOT NULL,
  session_kind  session_kind NOT NULL DEFAULT 'unknown',
  weather       weather_kind NOT NULL DEFAULT 'unknown',
  -- flexible because setup parameter sets differ per title
  values        JSONB NOT NULL,
  source        TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user','telemetry','recommended')),
  derived_from_lap_id UUID REFERENCES laps(id) ON DELETE SET NULL,
  visibility    visibility NOT NULL DEFAULT 'private',
  likes         INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX setups_lookup_idx ON setups (game_id, track_id, visibility);

CREATE TABLE setup_recommendations (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  base_setup_id UUID REFERENCES setups(id) ON DELETE SET NULL,
  track_id      TEXT NOT NULL REFERENCES tracks(id),
  inputs        JSONB NOT NULL,          -- weather, race length, assists, driving style
  -- [{param, from, to, reasonCode, reasonText, evidence:{...}, expectedGainMs}]
  changes       JSONB NOT NULL,
  confidence    NUMERIC(4,3) NOT NULL DEFAULT 0,
  insufficient_data BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------- races ---
CREATE TABLE races (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id        UUID NOT NULL REFERENCES telemetry_sessions(id) ON DELETE CASCADE,
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  league_id         UUID,                       -- FK added in 0005
  track_id          TEXT REFERENCES tracks(id),
  laps_total        INTEGER,
  grid_position     SMALLINT,
  finish_position   SMALLINT,
  potential_position SMALLINT,
  best_lap_ms       INTEGER,
  avg_lap_ms        INTEGER,
  consistency_pct   REAL,
  pit_stops         SMALLINT NOT NULL DEFAULT 0,
  overtakes         SMALLINT NOT NULL DEFAULT 0,
  overtaken         SMALLINT NOT NULL DEFAULT 0,
  penalties_ms      INTEGER NOT NULL DEFAULT 0,
  incidents         SMALLINT NOT NULL DEFAULT 0,
  dnf               BOOLEAN NOT NULL DEFAULT false,
  tyre_stints       JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX races_user_idx ON races (user_id, created_at DESC);

-- Classification of every opponent in the race, from the participants packet.
CREATE TABLE race_results (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  race_id       UUID NOT NULL REFERENCES races(id) ON DELETE CASCADE,
  position      SMALLINT,
  driver_name   TEXT,
  is_player     BOOLEAN NOT NULL DEFAULT false,
  user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  team          TEXT,
  grid_position SMALLINT,
  best_lap_ms   INTEGER,
  total_time_ms INTEGER,
  penalties_ms  INTEGER NOT NULL DEFAULT 0,
  status        TEXT,
  points        SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX race_results_race_idx ON race_results (race_id, position);
