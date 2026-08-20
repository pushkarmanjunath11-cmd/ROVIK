-- ============================================================================
-- APEXLAB 0005 — leagues, teams, social graph, achievements, notifications
-- ============================================================================

CREATE TYPE league_role   AS ENUM ('owner', 'admin', 'member');
CREATE TYPE league_status AS ENUM ('draft', 'active', 'completed', 'archived');

CREATE TABLE leagues (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  slug          CITEXT UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9-]{3,40}$'),
  description   TEXT,
  logo_url      TEXT,
  invite_code   TEXT UNIQUE NOT NULL CHECK (invite_code ~ '^[A-Z0-9]{6,10}$'),
  game_id       TEXT NOT NULL REFERENCES games(id),
  status        league_status NOT NULL DEFAULT 'draft',
  is_public     BOOLEAN NOT NULL DEFAULT false,
  max_members   SMALLINT NOT NULL DEFAULT 24,
  points_system JSONB NOT NULL DEFAULT '{"1":25,"2":18,"3":15,"4":12,"5":10,"6":8,"7":6,"8":4,"9":2,"10":1,"fastestLap":1}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE races
  ADD CONSTRAINT races_league_fk FOREIGN KEY (league_id) REFERENCES leagues(id) ON DELETE SET NULL;

CREATE TABLE league_members (
  league_id  UUID NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       league_role NOT NULL DEFAULT 'member',
  car_number SMALLINT,
  team_name  TEXT,
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (league_id, user_id)
);

CREATE TABLE league_rounds (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id    UUID NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  ordinal      SMALLINT NOT NULL,
  track_id     TEXT NOT NULL REFERENCES tracks(id),
  scheduled_at TIMESTAMPTZ,
  laps         SMALLINT,
  completed    BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (league_id, ordinal)
);

CREATE TABLE league_standings (
  league_id  UUID NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points     INTEGER NOT NULL DEFAULT 0,
  wins       SMALLINT NOT NULL DEFAULT 0,
  podiums    SMALLINT NOT NULL DEFAULT 0,
  poles      SMALLINT NOT NULL DEFAULT 0,
  fastest_laps SMALLINT NOT NULL DEFAULT 0,
  dnfs       SMALLINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (league_id, user_id)
);

-- ----------------------------------------------------------------- teams ---
CREATE TABLE teams (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  slug       CITEXT UNIQUE NOT NULL,
  logo_url   TEXT,
  is_private BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE team_members (
  team_id   UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role      league_role NOT NULL DEFAULT 'member',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id)
);

-- --------------------------------------------------------- social graph ----
CREATE TABLE follows (
  follower_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id <> followee_id)
);
CREATE INDEX follows_followee_idx ON follows (followee_id);

-- Mutual follow == friend. Materialised for cheap "friends leaderboard" queries.
CREATE VIEW friends AS
  SELECT f.follower_id AS user_id, f.followee_id AS friend_id
  FROM follows f
  JOIN follows g ON g.follower_id = f.followee_id AND g.followee_id = f.follower_id;

CREATE TABLE shares (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('lap','comparison','setup','race','session')),
  subject_id  UUID NOT NULL,
  slug        TEXT UNIQUE NOT NULL,
  visibility  visibility NOT NULL DEFAULT 'public',
  expires_at  TIMESTAMPTZ,
  view_count  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- --------------------------------------------------------- achievements ----
CREATE TABLE achievements (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL,
  tier        TEXT NOT NULL CHECK (tier IN ('bronze','silver','gold','platinum')),
  icon        TEXT,
  criteria    JSONB NOT NULL
);

CREATE TABLE user_achievements (
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,
  progress       REAL NOT NULL DEFAULT 0,
  unlocked_at    TIMESTAMPTZ,
  PRIMARY KEY (user_id, achievement_id)
);

-- -------------------------------------------------------- notifications ----
CREATE TABLE notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT,
  link       TEXT,
  meta       JSONB NOT NULL DEFAULT '{}'::jsonb,
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notifications_unread_idx ON notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;
