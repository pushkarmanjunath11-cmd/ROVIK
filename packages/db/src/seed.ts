/**
 * Reference-data seed.
 *
 * Circuits, corner maps and car catalogue are generated from `@apexlab/telemetry-core`
 * rather than duplicated as SQL, so the geometry the analysis engine uses and the
 * segments stored in the database can never drift apart.
 *
 * Idempotent: every statement is an upsert, so `pnpm db:seed` is safe to re-run.
 */

import {
  getTrackGeometry,
  TRACKS,
} from "@apexlab/telemetry-core";

import { transaction } from "./client";

/** Codemasters raw track ids → APEXLAB ids, for the games we support. */
const RAW_TRACK_IDS: Record<string, number> = {
  melbourne: 0, shanghai: 2, bahrain: 3, barcelona: 4, monaco: 5, montreal: 6,
  silverstone: 7, hungaroring: 9, spa: 10, monza: 11, singapore: 12, suzuka: 13,
  "yas-marina": 14, austin: 15, interlagos: 16, "red-bull-ring": 17, mexico: 19,
  baku: 20, zandvoort: 26, imola: 27, jeddah: 29, "las-vegas": 31, losail: 32,
};

const GAMES = [
  { id: "f1-25", name: "F1 25", packetFormat: 2025, adapter: "f1", released: "2025-05-30" },
  { id: "f1-24", name: "F1 24", packetFormat: 2024, adapter: "f1", released: "2024-05-31" },
  { id: "f1-23", name: "F1 23", packetFormat: 2023, adapter: "f1", released: "2023-06-16" },
];

/**
 * Plans carry entitlements, not prices. Prices live in `plan_prices` keyed by Stripe
 * price ids and are inserted by the operator (or synced from Stripe), never by this seed —
 * that is what keeps pricing out of the codebase.
 */
const PLANS = [
  {
    id: "free",
    name: "Free",
    tagline: "Record laps and see where you stand.",
    order: 0,
    isDefault: true,
    entitlements: {
      telemetry_retention_days: 30,
      lap_history_limit: 250,
      comparison_enabled: false,
      ideal_lap_enabled: false,
      ai_coach_enabled: false,
      setup_engine_enabled: false,
      race_analysis_enabled: false,
      advanced_channels: false,
      league_analytics: false,
      team_analytics: false,
      storage_bytes: 500_000_000,
      live_share_scopes: "private",
    },
  },
  {
    id: "pro",
    name: "Pro",
    tagline: "Find the time you already have.",
    order: 1,
    isDefault: false,
    entitlements: {
      telemetry_retention_days: -1,
      lap_history_limit: -1,
      comparison_enabled: true,
      ideal_lap_enabled: true,
      ai_coach_enabled: true,
      setup_engine_enabled: true,
      race_analysis_enabled: true,
      advanced_channels: true,
      league_analytics: false,
      team_analytics: false,
      storage_bytes: 25_000_000_000,
      live_share_scopes: "private,friends,league",
    },
  },
  {
    id: "elite",
    name: "Elite",
    tagline: "A race engineer for every session.",
    order: 2,
    isDefault: false,
    entitlements: {
      telemetry_retention_days: -1,
      lap_history_limit: -1,
      comparison_enabled: true,
      ideal_lap_enabled: true,
      ai_coach_enabled: true,
      setup_engine_enabled: true,
      race_analysis_enabled: true,
      advanced_channels: true,
      league_analytics: true,
      team_analytics: true,
      storage_bytes: -1,
      live_share_scopes: "private,friends,league,public",
    },
  },
];

const ACHIEVEMENTS = [
  { id: "first-lap", name: "Installation lap", description: "Record your first lap on APEXLAB.", tier: "bronze", criteria: { laps: 1 } },
  { id: "hundred-laps", name: "Race distance", description: "Record 100 valid laps.", tier: "silver", criteria: { validLaps: 100 } },
  { id: "clean-session", name: "Clean sheet", description: "Complete a session of 10+ laps with none invalidated.", tier: "silver", criteria: { cleanSessionLaps: 10 } },
  { id: "metronome", name: "Metronome", description: "Ten consecutive laps within 0.4s of each other.", tier: "gold", criteria: { consecutiveWithinMs: 400, count: 10 } },
  { id: "ideal-lap", name: "Nothing left", description: "Set a lap within 0.1s of your own ideal lap.", tier: "gold", criteria: { withinIdealMs: 100 } },
  { id: "five-circuits", name: "Grand tour", description: "Set a verified lap on five different circuits.", tier: "silver", criteria: { circuits: 5 } },
  { id: "engineer-listener", name: "Took the advice", description: "Improve a corner flagged by the race engineer by 0.15s.", tier: "gold", criteria: { improvedSegmentMs: 150 } },
  { id: "top-ten", name: "Top ten", description: "Finish in the top ten of any circuit leaderboard.", tier: "platinum", criteria: { leaderboardPosition: 10 } },
];

const FEATURE_FLAGS = [
  { key: "setup_engine_ui", enabled: false, description: "Full setup engine interface. Analyser is live; UI is partial." },
  { key: "leagues_ui", enabled: false, description: "League creation and championship management screens." },
  { key: "mobile_push", enabled: false, description: "Push notifications from the mobile companion app." },
  { key: "llm_phrasing", enabled: false, description: "Optional LLM rephrasing of race-engineer insights." },
  { key: "public_live_sessions", enabled: false, description: "Allow live sessions to be shared publicly." },
];

export interface SeedResult {
  games: number;
  tracks: number;
  segments: number;
  cars: number;
  plans: number;
  achievements: number;
}

export async function seed(): Promise<SeedResult> {
  return transaction(async (c) => {
    // ------------------------------------------------------------- games --
    for (const g of GAMES) {
      await c.query(
        `INSERT INTO games (id, display_name, publisher, packet_format, adapter_id, supported, released_on)
         VALUES ($1,$2,$3,$4,$5,true,$6)
         ON CONFLICT (id) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           packet_format = EXCLUDED.packet_format,
           adapter_id = EXCLUDED.adapter_id`,
        [g.id, g.name, "EA / Codemasters", g.packetFormat, g.adapter, g.released],
      );
    }

    // ------------------------------------------------------------ tracks --
    let segmentCount = 0;
    for (const t of TRACKS) {
      await c.query(
        `INSERT INTO tracks (id, display_name, country_code, length_m, sector_1_m, sector_2_m, corner_count, direction)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           length_m = EXCLUDED.length_m,
           sector_1_m = EXCLUDED.sector_1_m,
           sector_2_m = EXCLUDED.sector_2_m,
           corner_count = EXCLUDED.corner_count`,
        [
          t.id,
          t.displayName,
          t.countryCode,
          t.lengthM,
          Math.round(t.lengthM * t.sector1Pct),
          Math.round(t.lengthM * t.sector2Pct),
          t.cornerCount,
          t.direction === 1 ? "clockwise" : "anticlockwise",
        ],
      );

      const raw = RAW_TRACK_IDS[t.id];
      if (raw !== undefined) {
        for (const g of GAMES) {
          await c.query(
            `INSERT INTO game_track_map (game_id, raw_id, track_id) VALUES ($1,$2,$3)
             ON CONFLICT (game_id, raw_id) DO UPDATE SET track_id = EXCLUDED.track_id`,
            [g.id, raw, t.id],
          );
        }
      }

      const geo = getTrackGeometry(t.id);
      if (!geo) continue;
      await c.query("DELETE FROM track_segments WHERE track_id = $1", [t.id]);
      for (const s of geo.segments) {
        await c.query(
          `INSERT INTO track_segments (track_id, ordinal, label, kind, start_m, end_m, apex_m, sector)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [t.id, s.ordinal, s.label, s.kind, s.startM, s.endM, s.apexM, s.sector],
        );
        segmentCount++;
      }
    }

    // -------------------------------------------------------------- cars --
    const years = [2023, 2024, 2025];
    let carCount = 0;
    for (const year of years) {
      await c.query(
        `INSERT INTO cars (id, display_name, class, year) VALUES ($1,$2,'f1',$3)
         ON CONFLICT (id) DO NOTHING`,
        [`f1-${year}`, `F1 ${year} car`, year],
      );
      carCount++;
    }
    // The games expose a team id; APEXLAB stores one car per team so setups and
    // performance can be compared like-for-like.
    for (let teamId = 0; teamId < 11; teamId++) {
      await c.query(
        `INSERT INTO cars (id, display_name, class, year) VALUES ($1,$2,'f1',2025)
         ON CONFLICT (id) DO NOTHING`,
        [`f1-team-${teamId}`, `Team ${teamId}`, 2025],
      );
      for (const g of GAMES) {
        await c.query(
          `INSERT INTO game_car_map (game_id, raw_id, car_id) VALUES ($1,$2,$3)
           ON CONFLICT (game_id, raw_id) DO NOTHING`,
          [g.id, teamId, `f1-team-${teamId}`],
        );
      }
      carCount++;
    }

    // ------------------------------------------------------------- plans --
    for (const p of PLANS) {
      await c.query(
        `INSERT INTO plans (id, name, tagline, sort_order, is_public, is_default)
         VALUES ($1,$2,$3,$4,true,$5)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name, tagline = EXCLUDED.tagline, sort_order = EXCLUDED.sort_order`,
        [p.id, p.name, p.tagline, p.order, p.isDefault],
      );
      for (const [key, value] of Object.entries(p.entitlements)) {
        const isBool = typeof value === "boolean";
        const isNum = typeof value === "number";
        await c.query(
          `INSERT INTO plan_entitlements (plan_id, key, value_bool, value_int, value_text)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (plan_id, key) DO UPDATE SET
             value_bool = EXCLUDED.value_bool,
             value_int = EXCLUDED.value_int,
             value_text = EXCLUDED.value_text`,
          [p.id, key, isBool ? value : null, isNum ? value : null, !isBool && !isNum ? value : null],
        );
      }
    }

    // ------------------------------------------------------ achievements --
    for (const a of ACHIEVEMENTS) {
      await c.query(
        `INSERT INTO achievements (id, name, description, tier, criteria)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name, description = EXCLUDED.description, criteria = EXCLUDED.criteria`,
        [a.id, a.name, a.description, a.tier, JSON.stringify(a.criteria)],
      );
    }

    // ----------------------------------------------------- feature flags --
    for (const f of FEATURE_FLAGS) {
      await c.query(
        `INSERT INTO feature_flags (key, enabled, description) VALUES ($1,$2,$3)
         ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description`,
        [f.key, f.enabled, f.description],
      );
    }

    return {
      games: GAMES.length,
      tracks: TRACKS.length,
      segments: segmentCount,
      cars: carCount,
      plans: PLANS.length,
      achievements: ACHIEVEMENTS.length,
    };
  });
}
