-- ============================================================================
-- APEXLAB 0003 — sessions, laps, sectors and telemetry storage
--
-- Storage strategy (see docs/ARCHITECTURE.md §3.4):
--   HOT   telemetry_frames   raw-ish live frames, daily partitions, 24h retention
--   WARM  lap_telemetry      one gzip'd columnar blob per lap, resampled to a 1 m grid
--   COLD  lap_telemetry.storage_key → S3, blob column emptied
-- ============================================================================

CREATE TYPE session_kind AS ENUM (
  'practice', 'qualifying', 'race', 'time_trial', 'sprint', 'unknown'
);
CREATE TYPE session_state AS ENUM ('live', 'completed', 'abandoned');
CREATE TYPE tyre_compound AS ENUM (
  'soft', 'medium', 'hard', 'intermediate', 'wet',
  'c0','c1','c2','c3','c4','c5','c6', 'unknown'
);
CREATE TYPE lap_validity AS ENUM ('valid', 'invalid', 'in_lap', 'out_lap', 'unverified');
CREATE TYPE weather_kind AS ENUM ('clear','light_cloud','overcast','light_rain','heavy_rain','storm','unknown');

-- ------------------------------------------------------------- sessions ----
CREATE TABLE telemetry_sessions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id         UUID REFERENCES devices(id) ON DELETE SET NULL,
  game_id           TEXT NOT NULL REFERENCES games(id),
  game_version      TEXT,
  platform          platform_kind,
  track_id          TEXT REFERENCES tracks(id),
  car_id            TEXT REFERENCES cars(id),
  kind              session_kind  NOT NULL DEFAULT 'unknown',
  state             session_state NOT NULL DEFAULT 'live',
  visibility        visibility NOT NULL DEFAULT 'private',
  -- conditions
  weather           weather_kind NOT NULL DEFAULT 'unknown',
  air_temp_c        SMALLINT,
  track_temp_c      SMALLINT,
  -- assists, captured from the game's own flags: leaderboard filtering depends on these
  assists           JSONB NOT NULL DEFAULT '{}'::jsonb,
  input_device      input_device NOT NULL DEFAULT 'unknown',
  -- rollups (maintained by triggers below)
  lap_count         INTEGER NOT NULL DEFAULT 0,
  valid_lap_count   INTEGER NOT NULL DEFAULT 0,
  best_lap_ms       INTEGER,
  total_distance_m  BIGINT NOT NULL DEFAULT 0,
  started_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at          TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ts_user_started_idx  ON telemetry_sessions (user_id, started_at DESC);
CREATE INDEX ts_track_idx         ON telemetry_sessions (track_id, game_id);
CREATE INDEX ts_live_idx          ON telemetry_sessions (state) WHERE state = 'live';

ALTER TABLE devices
  ADD CONSTRAINT devices_current_session_fk
  FOREIGN KEY (current_session_id) REFERENCES telemetry_sessions(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------- laps ----
CREATE TABLE laps (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id        UUID NOT NULL REFERENCES telemetry_sessions(id) ON DELETE CASCADE,
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  track_id          TEXT REFERENCES tracks(id),
  car_id            TEXT REFERENCES cars(id),
  game_id           TEXT NOT NULL REFERENCES games(id),
  lap_number        INTEGER NOT NULL,
  lap_time_ms       INTEGER,
  sector_1_ms       INTEGER,
  sector_2_ms       INTEGER,
  sector_3_ms       INTEGER,
  validity          lap_validity NOT NULL DEFAULT 'unverified',
  invalid_reason    TEXT,
  -- integrity: only 'verified' laps reach global leaderboards (ARCHITECTURE §3.6)
  verified          BOOLEAN NOT NULL DEFAULT false,
  verification_notes TEXT,
  -- conditions at the time of the lap
  tyre_compound     tyre_compound NOT NULL DEFAULT 'unknown',
  tyre_age_laps     SMALLINT,
  fuel_kg_start     REAL,
  weather           weather_kind NOT NULL DEFAULT 'unknown',
  -- derived summary metrics, computed once at lap close
  top_speed_kph     REAL,
  avg_speed_kph     REAL,
  full_throttle_pct REAL,
  braking_pct       REAL,
  coasting_pct      REAL,
  gear_changes      SMALLINT,
  drs_distance_m    REAL,
  ers_deployed_j    REAL,
  sample_count      INTEGER,
  visibility        visibility NOT NULL DEFAULT 'private',
  started_at        TIMESTAMPTZ,
  ended_at          TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, lap_number)
);
CREATE INDEX laps_user_created_idx ON laps (user_id, created_at DESC);
CREATE INDEX laps_pb_lookup_idx
  ON laps (user_id, track_id, game_id, lap_time_ms)
  WHERE validity = 'valid' AND lap_time_ms IS NOT NULL;
CREATE INDEX laps_leaderboard_idx
  ON laps (track_id, game_id, car_id, lap_time_ms)
  WHERE validity = 'valid' AND verified AND lap_time_ms IS NOT NULL;
CREATE INDEX laps_session_idx ON laps (session_id, lap_number);

-- Sector rows kept separate so segment analytics can extend without widening `laps`.
CREATE TABLE lap_sectors (
  lap_id      UUID NOT NULL REFERENCES laps(id) ON DELETE CASCADE,
  sector      SMALLINT NOT NULL CHECK (sector BETWEEN 1 AND 3),
  time_ms     INTEGER NOT NULL,
  is_personal_best BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (lap_id, sector)
);

-- Per-segment (corner/straight) metrics — the substrate for "where am I losing time".
CREATE TABLE lap_segments (
  lap_id            UUID NOT NULL REFERENCES laps(id) ON DELETE CASCADE,
  segment_id        BIGINT NOT NULL REFERENCES track_segments(id) ON DELETE CASCADE,
  time_ms           REAL NOT NULL,
  entry_speed_kph   REAL,
  min_speed_kph     REAL,
  exit_speed_kph    REAL,
  brake_point_m     REAL,          -- distance at which brake first exceeded 5%
  brake_pressure_peak REAL,
  throttle_100_m    REAL,          -- distance at which throttle first reached 100%
  time_to_full_throttle_ms REAL,   -- from apex
  steering_peak     REAL,
  gear_at_apex      SMALLINT,
  off_track         BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (lap_id, segment_id)
);

-- --------------------------------------------------- WARM: lap blob store --
-- One row per lap. Channels are Float32Array serialised little-endian and gzip'd,
-- all resampled onto the same distance grid so lap-vs-lap maths is array-aligned.
CREATE TABLE lap_telemetry (
  lap_id         UUID PRIMARY KEY REFERENCES laps(id) ON DELETE CASCADE,
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  schema_version SMALLINT NOT NULL DEFAULT 1,
  grid_step_m    REAL NOT NULL DEFAULT 1.0,
  sample_count   INTEGER NOT NULL,
  channels       TEXT[] NOT NULL,           -- ordered channel names present in the blob
  codec          TEXT NOT NULL DEFAULT 'gzip+f32le',
  blob           BYTEA,                     -- NULL once tiered to object storage
  storage_key    TEXT,                      -- S3 key when cold
  byte_size      INTEGER NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX lap_telemetry_cold_idx ON lap_telemetry (created_at)
  WHERE blob IS NOT NULL;

-- --------------------------------------------------- HOT: live frame log ---
-- Partitioned by day, dropped after 24h. Used for live UI replay and crash recovery
-- only; nothing in the product reads it after a lap has been finalised into a blob.
CREATE TABLE telemetry_frames (
  session_id  UUID   NOT NULL,
  ts          TIMESTAMPTZ NOT NULL,
  lap_number  INTEGER,
  distance_m  REAL,
  -- packed frame: one Float32Array of the standard channel order, ~50 bytes
  payload     BYTEA  NOT NULL
) PARTITION BY RANGE (ts);

CREATE INDEX telemetry_frames_session_ts_idx ON telemetry_frames USING BRIN (session_id, ts)
  WITH (pages_per_range = 32);

-- Bootstrap partitions; ops/partition-maintenance.sql rolls these forward daily.
CREATE TABLE telemetry_frames_default PARTITION OF telemetry_frames DEFAULT;

-- Helper used by the maintenance job.
CREATE OR REPLACE FUNCTION ensure_frame_partition(day DATE) RETURNS void AS $$
DECLARE
  part_name TEXT := format('telemetry_frames_%s', to_char(day, 'YYYYMMDD'));
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = part_name) THEN
    EXECUTE format(
      'CREATE TABLE %I PARTITION OF telemetry_frames FOR VALUES FROM (%L) TO (%L)',
      part_name, day, day + 1
    );
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION drop_frame_partitions_older_than(days INTEGER) RETURNS void AS $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT relname FROM pg_class
    WHERE relname ~ '^telemetry_frames_[0-9]{8}$'
      AND to_date(right(relname, 8), 'YYYYMMDD') < current_date - days
  LOOP
    EXECUTE format('DROP TABLE IF EXISTS %I', r.relname);
  END LOOP;
END;
$$ LANGUAGE plpgsql;

-- ------------------------------------------------------------- rollups -----
CREATE OR REPLACE FUNCTION laps_refresh_session_rollup() RETURNS TRIGGER AS $$
DECLARE sid UUID := COALESCE(NEW.session_id, OLD.session_id);
BEGIN
  UPDATE telemetry_sessions s SET
    lap_count       = (SELECT count(*) FROM laps WHERE session_id = sid),
    valid_lap_count = (SELECT count(*) FROM laps WHERE session_id = sid AND validity = 'valid'),
    best_lap_ms     = (SELECT min(lap_time_ms) FROM laps
                        WHERE session_id = sid AND validity = 'valid' AND lap_time_ms IS NOT NULL)
  WHERE s.id = sid;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER laps_rollup_trg
  AFTER INSERT OR UPDATE OF lap_time_ms, validity OR DELETE ON laps
  FOR EACH ROW EXECUTE FUNCTION laps_refresh_session_rollup();

-- ------------------------------------------------------- personal bests ----
-- Materialised for fast dashboard reads; refreshed on lap close.
CREATE TABLE personal_bests (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id     TEXT NOT NULL REFERENCES games(id),
  track_id    TEXT NOT NULL REFERENCES tracks(id),
  car_id      TEXT REFERENCES cars(id),
  lap_id      UUID NOT NULL REFERENCES laps(id) ON DELETE CASCADE,
  lap_time_ms INTEGER NOT NULL,
  set_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, game_id, track_id, car_id)
);

-- Best-ever composition of sectors, recomputed when a sector PB falls.
CREATE TABLE ideal_laps (
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id       TEXT NOT NULL REFERENCES games(id),
  track_id      TEXT NOT NULL REFERENCES tracks(id),
  sector_1_ms   INTEGER, sector_1_lap_id UUID REFERENCES laps(id) ON DELETE SET NULL,
  sector_2_ms   INTEGER, sector_2_lap_id UUID REFERENCES laps(id) ON DELETE SET NULL,
  sector_3_ms   INTEGER, sector_3_lap_id UUID REFERENCES laps(id) ON DELETE SET NULL,
  ideal_ms      INTEGER,
  best_actual_ms INTEGER,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, game_id, track_id)
);
