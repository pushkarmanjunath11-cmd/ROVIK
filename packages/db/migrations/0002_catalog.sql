-- ============================================================================
-- APEXLAB 0002 — game / track / car catalogue
-- Reference data. Owned by the platform, editable from the admin dashboard.
-- ============================================================================

CREATE TABLE games (
  id            TEXT PRIMARY KEY,            -- 'f1-25'
  display_name  TEXT NOT NULL,               -- 'F1 25'
  publisher     TEXT,
  packet_format INTEGER,                     -- UDP header packetFormat, e.g. 2025
  adapter_id    TEXT NOT NULL,               -- registry key in packages/telemetry-f1
  supported     BOOLEAN NOT NULL DEFAULT true,
  released_on   DATE,
  notes         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE tracks (
  id            TEXT PRIMARY KEY,            -- 'zandvoort'
  display_name  TEXT NOT NULL,
  country_code  CHAR(2),
  length_m      INTEGER NOT NULL CHECK (length_m > 0),
  sector_1_m    INTEGER,                     -- nominal split distances
  sector_2_m    INTEGER,
  corner_count  SMALLINT,
  direction     TEXT CHECK (direction IN ('clockwise','anticlockwise')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Per-game numeric track id → canonical track. Codemasters renumber between titles.
CREATE TABLE game_track_map (
  game_id     TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  raw_id      INTEGER NOT NULL,
  track_id    TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  PRIMARY KEY (game_id, raw_id)
);

-- Named segments used for corner-level loss attribution. Distance ranges along the lap.
CREATE TABLE track_segments (
  id           BIGSERIAL PRIMARY KEY,
  track_id     TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  ordinal      SMALLINT NOT NULL,
  label        TEXT NOT NULL,               -- 'Turn 9' | 'Hugenholtz' | 'Main straight'
  kind         TEXT NOT NULL CHECK (kind IN ('corner','straight','chicane','complex')),
  start_m      INTEGER NOT NULL,
  end_m        INTEGER NOT NULL,
  apex_m       INTEGER,
  sector       SMALLINT CHECK (sector BETWEEN 1 AND 3),
  CHECK (end_m > start_m),
  UNIQUE (track_id, ordinal)
);
CREATE INDEX track_segments_track_idx ON track_segments (track_id, start_m);

CREATE TABLE cars (
  id           TEXT PRIMARY KEY,            -- 'generic-2025' | 'team-a-2025'
  display_name TEXT NOT NULL,
  class        TEXT NOT NULL DEFAULT 'f1',
  year         SMALLINT
);

CREATE TABLE game_car_map (
  game_id  TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  raw_id   INTEGER NOT NULL,
  car_id   TEXT NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  PRIMARY KEY (game_id, raw_id)
);

-- A user's declared connection between their account and a game/platform.
CREATE TABLE game_connections (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id        TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  platform       platform_kind NOT NULL,
  in_game_name   TEXT,
  device_id      UUID REFERENCES devices(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, game_id, platform)
);
