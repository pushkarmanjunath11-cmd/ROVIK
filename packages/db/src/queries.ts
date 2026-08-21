/**
 * Typed query layer.
 *
 * Every function here is parameterised, scoped by owner where the data is user-owned,
 * and returns plain objects the UI can render without further mapping. Nothing in the
 * application builds SQL strings.
 */

import { randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

import {
  packLap,
  unpackLap,
  type LapTelemetry,
} from "@apexlab/telemetry-core";

import { one, sql, transaction, tryQuery } from "./client";

/* ------------------------------------------------------------------ users -- */

export interface UserRow {
  id: string;
  email: string;
  role: "user" | "moderator" | "admin";
  status: "active" | "suspended" | "pending_deletion" | "deleted";
  password_hash: string | null;
  email_verified_at: Date | null;
}

export interface ProfileRow {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  country_code: string | null;
  primary_platform: string | null;
  input_device: string;
  driver_rating: string | null;
  onboarding_step: number;
  telemetry_default_visibility: string;
}

export function findUserByEmail(email: string): Promise<UserRow | null> {
  return one<UserRow>(
    `SELECT id, email, role, status, password_hash, email_verified_at
     FROM users WHERE email = $1 AND status <> 'deleted'`,
    [email],
  );
}

export function findUserById(id: string): Promise<UserRow | null> {
  return one<UserRow>(
    `SELECT id, email, role, status, password_hash, email_verified_at
     FROM users WHERE id = $1 AND status <> 'deleted'`,
    [id],
  );
}

export function getProfile(userId: string): Promise<ProfileRow | null> {
  return one<ProfileRow>(`SELECT * FROM profiles WHERE user_id = $1`, [userId]);
}

export function getProfileByUsername(username: string): Promise<ProfileRow | null> {
  return one<ProfileRow>(`SELECT * FROM profiles WHERE username = $1`, [username]);
}

export async function createUserWithProfile(input: {
  email: string;
  passwordHash: string | null;
  username: string;
  displayName: string;
}): Promise<UserRow> {
  return transaction(async (c) => {
    const { rows } = await c.query<UserRow>(
      `INSERT INTO users (email, password_hash) VALUES ($1,$2)
       RETURNING id, email, role, status, password_hash, email_verified_at`,
      [input.email, input.passwordHash],
    );
    const user = rows[0]!;
    await c.query(
      `INSERT INTO profiles (user_id, username, display_name) VALUES ($1,$2,$3)`,
      [user.id, input.username, input.displayName],
    );
    await c.query(`INSERT INTO storage_usage (user_id) VALUES ($1)`, [user.id]);
    return user;
  });
}

export async function usernameAvailable(username: string): Promise<boolean> {
  const row = await one<{ exists: boolean }>(
    `SELECT EXISTS(SELECT 1 FROM profiles WHERE username = $1) AS exists`,
    [username],
  );
  return !row?.exists;
}

/* --------------------------------------------------------------- sessions -- */

export async function createSession(input: {
  userId: string;
  tokenHash: Buffer;
  expiresAt: Date;
  userAgent?: string | null;
  ip?: string | null;
}): Promise<void> {
  await sql(
    `INSERT INTO sessions (user_id, token_hash, expires_at, user_agent, ip)
     VALUES ($1,$2,$3,$4,$5)`,
    [input.userId, input.tokenHash, input.expiresAt, input.userAgent ?? null, input.ip ?? null],
  );
}

export function findSessionUser(tokenHash: Buffer): Promise<(UserRow & { session_id: string }) | null> {
  return one<UserRow & { session_id: string }>(
    `SELECT u.id, u.email, u.role, u.status, u.password_hash, u.email_verified_at, s.id AS session_id
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.status = 'active'`,
    [tokenHash],
  );
}

export async function deleteSession(tokenHash: Buffer): Promise<void> {
  await sql(`DELETE FROM sessions WHERE token_hash = $1`, [tokenHash]);
}

export async function purgeExpiredSessions(): Promise<void> {
  await sql(`DELETE FROM sessions WHERE expires_at < now()`);
}

/* ---------------------------------------------------------------- devices -- */

export interface DeviceRow {
  id: string;
  user_id: string;
  name: string;
  kind: string;
  status: string;
  bridge_version: string | null;
  source_platform: string | null;
  udp_port: number | null;
  last_seen_at: Date | null;
  last_packet_at: Date | null;
  packet_rate_hz: number | null;
  current_session_id: string | null;
  is_primary: boolean;
  created_at: Date;
}

export function listDevices(userId: string): Promise<DeviceRow[]> {
  return sql<DeviceRow>(
    `SELECT * FROM devices WHERE user_id = $1 AND status <> 'revoked' ORDER BY created_at`,
    [userId],
  );
}

export async function createPairingCode(input: {
  code: string;
  userId: string;
  deviceName: string | null;
  deviceKind: string | null;
  expiresAt: Date;
}): Promise<void> {
  await sql(
    `INSERT INTO pairing_codes (code, user_id, device_name, device_kind, expires_at)
     VALUES ($1,$2,$3,$4,$5)`,
    [input.code, input.userId, input.deviceName, input.deviceKind, input.expiresAt],
  );
}

export interface PairedDevice {
  deviceId: string;
  userId: string;
  displayName: string;
}

/**
 * Exchange a pairing code for a device and its first token. Single use: the code row is
 * marked consumed inside the same transaction that creates the device.
 */
export async function consumePairingCode(input: {
  code: string;
  tokenHash: Buffer;
  deviceName: string;
  deviceKind: string;
  bridgeVersion: string;
  osVersion: string | null;
  udpPort: number | null;
}): Promise<PairedDevice | null> {
  return transaction(async (c) => {
    const { rows } = await c.query<{ user_id: string; display_name: string }>(
      `UPDATE pairing_codes SET consumed_at = now()
       WHERE code = $1 AND consumed_at IS NULL AND expires_at > now()
       RETURNING user_id,
         (SELECT display_name FROM profiles WHERE user_id = pairing_codes.user_id) AS display_name`,
      [input.code],
    );
    const claim = rows[0];
    if (!claim) return null;

    const device = await c.query<{ id: string }>(
      `INSERT INTO devices (user_id, name, kind, status, bridge_version, os_version, udp_port)
       VALUES ($1,$2,$3,'active',$4,$5,$6) RETURNING id`,
      [
        claim.user_id,
        input.deviceName,
        input.deviceKind,
        input.bridgeVersion,
        input.osVersion,
        input.udpPort,
      ],
    );
    const deviceId = device.rows[0]!.id;
    await c.query(
      `INSERT INTO device_tokens (device_id, token_hash) VALUES ($1,$2)`,
      [deviceId, input.tokenHash],
    );
    await c.query(`UPDATE pairing_codes SET device_id = $1 WHERE code = $2`, [deviceId, input.code]);
    return { deviceId, userId: claim.user_id, displayName: claim.display_name ?? "Driver" };
  });
}

export interface DeviceAuth {
  device_id: string;
  user_id: string;
  display_name: string | null;
  token_id: string;
}

export function authenticateDeviceToken(tokenHash: Buffer): Promise<DeviceAuth | null> {
  return one<DeviceAuth>(
    `SELECT d.id AS device_id, d.user_id, p.display_name, t.id AS token_id
     FROM device_tokens t
     JOIN devices d ON d.id = t.device_id
     LEFT JOIN profiles p ON p.user_id = d.user_id
     WHERE t.token_hash = $1
       AND t.revoked_at IS NULL
       AND (t.expires_at IS NULL OR t.expires_at > now())
       AND d.status = 'active'`,
    [tokenHash],
  );
}

/** Token rotation on reconnect: the old token is revoked in the same transaction. */
export async function rotateDeviceToken(oldTokenId: string, deviceId: string, newHash: Buffer): Promise<void> {
  await transaction(async (c) => {
    await c.query(`UPDATE device_tokens SET revoked_at = now(), rotated_at = now() WHERE id = $1`, [
      oldTokenId,
    ]);
    await c.query(`INSERT INTO device_tokens (device_id, token_hash) VALUES ($1,$2)`, [
      deviceId,
      newHash,
    ]);
  });
}

export async function touchDevice(input: {
  deviceId: string;
  packetRateHz?: number | null;
  sessionId?: string | null;
  sawPacket?: boolean;
}): Promise<void> {
  await sql(
    `UPDATE devices SET
       last_seen_at = now(),
       last_packet_at = CASE WHEN $2 THEN now() ELSE last_packet_at END,
       packet_rate_hz = COALESCE($3, packet_rate_hz),
       current_session_id = COALESCE($4, current_session_id)
     WHERE id = $1`,
    [input.deviceId, input.sawPacket ?? false, input.packetRateHz ?? null, input.sessionId ?? null],
  );
}

export async function renameDevice(userId: string, deviceId: string, name: string): Promise<void> {
  await sql(`UPDATE devices SET name = $3 WHERE id = $2 AND user_id = $1`, [userId, deviceId, name]);
}

export async function revokeDevice(userId: string, deviceId: string): Promise<void> {
  await transaction(async (c) => {
    await c.query(
      `UPDATE devices SET status = 'revoked', revoked_at = now() WHERE id = $2 AND user_id = $1`,
      [userId, deviceId],
    );
    await c.query(
      `UPDATE device_tokens SET revoked_at = now()
       WHERE device_id = $1 AND revoked_at IS NULL`,
      [deviceId],
    );
  });
}

/* ------------------------------------------------------ telemetry sessions -- */

export interface TelemetrySessionRow {
  id: string;
  user_id: string;
  game_id: string;
  track_id: string | null;
  car_id: string | null;
  kind: string;
  state: string;
  lap_count: number;
  valid_lap_count: number;
  best_lap_ms: number | null;
  weather: string;
  started_at: Date;
  ended_at: Date | null;
}

export async function openSession(input: {
  userId: string;
  deviceId: string | null;
  gameId: string;
  gameVersion: string | null;
  platform: string | null;
  trackId: string | null;
  carId: string | null;
  kind: string;
  weather: string;
  airTempC: number | null;
  trackTempC: number | null;
  assists: unknown;
  inputDevice: string;
  visibility: string;
}): Promise<string> {
  const row = await one<{ id: string }>(
    `INSERT INTO telemetry_sessions
       (user_id, device_id, game_id, game_version, platform, track_id, car_id, kind,
        weather, air_temp_c, track_temp_c, assists, input_device, visibility)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     RETURNING id`,
    [
      input.userId,
      input.deviceId,
      input.gameId,
      input.gameVersion,
      input.platform,
      input.trackId,
      input.carId,
      input.kind,
      input.weather,
      input.airTempC,
      input.trackTempC,
      JSON.stringify(input.assists ?? {}),
      input.inputDevice,
      input.visibility,
    ],
  );
  return row!.id;
}

export async function closeSession(sessionId: string): Promise<void> {
  await sql(
    `UPDATE telemetry_sessions SET state = 'completed', ended_at = now()
     WHERE id = $1 AND state = 'live'`,
    [sessionId],
  );
}

export function recentSessions(userId: string, limit = 10): Promise<TelemetrySessionRow[]> {
  return sql<TelemetrySessionRow>(
    `SELECT * FROM telemetry_sessions
     WHERE user_id = $1 ORDER BY started_at DESC LIMIT $2`,
    [userId, limit],
  );
}

export function liveSessionFor(userId: string): Promise<TelemetrySessionRow | null> {
  return one<TelemetrySessionRow>(
    `SELECT * FROM telemetry_sessions
     WHERE user_id = $1 AND state = 'live' ORDER BY started_at DESC LIMIT 1`,
    [userId],
  );
}

/* ------------------------------------------------------------------- laps -- */

export interface LapRow {
  id: string;
  session_id: string;
  user_id: string;
  track_id: string | null;
  car_id: string | null;
  game_id: string;
  lap_number: number;
  lap_time_ms: number | null;
  sector_1_ms: number | null;
  sector_2_ms: number | null;
  sector_3_ms: number | null;
  validity: string;
  verified: boolean;
  tyre_compound: string;
  top_speed_kph: number | null;
  created_at: Date;
  track_name?: string;
}

export async function insertLap(input: {
  sessionId: string;
  userId: string;
  trackId: string | null;
  carId: string | null;
  gameId: string;
  lapNumber: number;
  lapTimeMs: number | null;
  sector1Ms: number | null;
  sector2Ms: number | null;
  sector3Ms: number | null;
  validity: string;
  verified: boolean;
  verificationNotes: string | null;
  tyreCompound: string;
  tyreAgeLaps: number | null;
  weather: string;
  summary: {
    topSpeedKph: number | null;
    avgSpeedKph: number | null;
    fullThrottlePct: number | null;
    brakingPct: number | null;
    coastingPct: number | null;
    gearChanges: number;
    drsDistanceM: number;
    sampleCount: number;
  };
  visibility: string;
  telemetry: LapTelemetry | null;
}): Promise<string> {
  return transaction(async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO laps
        (session_id, user_id, track_id, car_id, game_id, lap_number, lap_time_ms,
         sector_1_ms, sector_2_ms, sector_3_ms, validity, verified, verification_notes,
         tyre_compound, tyre_age_laps, weather, top_speed_kph, avg_speed_kph,
         full_throttle_pct, braking_pct, coasting_pct, gear_changes, drs_distance_m,
         sample_count, visibility, ended_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25, now())
       ON CONFLICT (session_id, lap_number) DO UPDATE SET lap_time_ms = EXCLUDED.lap_time_ms
       RETURNING id`,
      [
        input.sessionId, input.userId, input.trackId, input.carId, input.gameId,
        input.lapNumber, input.lapTimeMs, input.sector1Ms, input.sector2Ms, input.sector3Ms,
        input.validity, input.verified, input.verificationNotes, input.tyreCompound,
        input.tyreAgeLaps, input.weather, input.summary.topSpeedKph, input.summary.avgSpeedKph,
        input.summary.fullThrottlePct, input.summary.brakingPct, input.summary.coastingPct,
        input.summary.gearChanges, input.summary.drsDistanceM, input.summary.sampleCount,
        input.visibility,
      ],
    );
    const lapId = rows[0]!.id;

    for (const [n, ms] of [
      [1, input.sector1Ms],
      [2, input.sector2Ms],
      [3, input.sector3Ms],
    ] as const) {
      if (ms === null) continue;
      await c.query(
        `INSERT INTO lap_sectors (lap_id, sector, time_ms) VALUES ($1,$2,$3)
         ON CONFLICT (lap_id, sector) DO UPDATE SET time_ms = EXCLUDED.time_ms`,
        [lapId, n, ms],
      );
    }

    if (input.telemetry) {
      const packed = packLap(input.telemetry);
      const blob = gzipSync(packed, { level: 6 });
      await c.query(
        `INSERT INTO lap_telemetry
           (lap_id, user_id, grid_step_m, sample_count, channels, blob, byte_size)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (lap_id) DO UPDATE SET blob = EXCLUDED.blob, byte_size = EXCLUDED.byte_size`,
        [
          lapId,
          input.userId,
          input.telemetry.gridStepM,
          input.telemetry.sampleCount,
          Object.keys(input.telemetry.channels),
          blob,
          blob.byteLength,
        ],
      );
      await c.query(
        `UPDATE storage_usage SET lap_blobs = lap_blobs + $2, lap_count = lap_count + 1,
           updated_at = now() WHERE user_id = $1`,
        [input.userId, blob.byteLength],
      );
    }

    // Personal best maintenance.
    if (input.validity === "valid" && input.lapTimeMs && input.trackId) {
      await c.query(
        `INSERT INTO personal_bests (user_id, game_id, track_id, car_id, lap_id, lap_time_ms)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (user_id, game_id, track_id, car_id) DO UPDATE
           SET lap_id = EXCLUDED.lap_id, lap_time_ms = EXCLUDED.lap_time_ms, set_at = now()
           WHERE personal_bests.lap_time_ms > EXCLUDED.lap_time_ms`,
        [input.userId, input.gameId, input.trackId, input.carId, lapId, input.lapTimeMs],
      );
    }
    return lapId;
  });
}

export function recentLaps(userId: string, limit = 12): Promise<LapRow[]> {
  return sql<LapRow>(
    `SELECT l.*, t.display_name AS track_name
     FROM laps l LEFT JOIN tracks t ON t.id = l.track_id
     WHERE l.user_id = $1
     ORDER BY l.created_at DESC LIMIT $2`,
    [userId, limit],
  );
}

export interface PublicBestLapRow {
  lap_id: string;
  track_id: string;
  track_name: string | null;
  lap_time_ms: number;
  verified: boolean;
  created_at: Date;
}

/** One row per circuit — that driver's best `visibility = 'public'` lap on it. */
export function publicBestLaps(userId: string, limit = 30): Promise<PublicBestLapRow[]> {
  return sql<PublicBestLapRow>(
    `SELECT DISTINCT ON (l.track_id)
       l.id AS lap_id, l.track_id, t.display_name AS track_name, l.lap_time_ms,
       l.verified, l.created_at
     FROM laps l LEFT JOIN tracks t ON t.id = l.track_id
     WHERE l.user_id = $1 AND l.visibility = 'public' AND l.validity = 'valid'
       AND l.lap_time_ms IS NOT NULL AND l.track_id IS NOT NULL
     ORDER BY l.track_id, l.lap_time_ms ASC
     LIMIT $2`,
    [userId, limit],
  );
}

export interface PublicProfileStats {
  public_lap_count: string;
  tracks_driven: string;
  member_since: Date;
}

export function publicProfileStats(userId: string): Promise<PublicProfileStats | null> {
  return one<PublicProfileStats>(
    `SELECT
       (SELECT count(*) FROM laps WHERE user_id = $1 AND visibility = 'public') AS public_lap_count,
       (SELECT count(DISTINCT track_id) FROM laps WHERE user_id = $1 AND visibility = 'public') AS tracks_driven,
       (SELECT created_at FROM users WHERE id = $1) AS member_since`,
    [userId],
  );
}

export function lapById(lapId: string, userId: string): Promise<LapRow | null> {
  return one<LapRow>(
    `SELECT l.*, t.display_name AS track_name
     FROM laps l LEFT JOIN tracks t ON t.id = l.track_id
     WHERE l.id = $1 AND (l.user_id = $2 OR l.visibility = 'public')`,
    [lapId, userId],
  );
}

export function sessionLaps(sessionId: string, userId: string): Promise<LapRow[]> {
  return sql<LapRow>(
    `SELECT * FROM laps WHERE session_id = $1 AND user_id = $2 ORDER BY lap_number`,
    [sessionId, userId],
  );
}

export async function loadLapTelemetry(lapId: string, userId: string): Promise<LapTelemetry | null> {
  const row = await one<{ blob: Buffer | null; storage_key: string | null }>(
    `SELECT lt.blob, lt.storage_key
     FROM lap_telemetry lt
     JOIN laps l ON l.id = lt.lap_id
     WHERE lt.lap_id = $1 AND (l.user_id = $2 OR l.visibility = 'public')`,
    [lapId, userId],
  );
  if (!row?.blob) return null;
  return unpackLap(new Uint8Array(gunzipSync(row.blob)), lapId);
}

export function personalBest(
  userId: string,
  gameId: string,
  trackId: string,
): Promise<{ lap_id: string; lap_time_ms: number } | null> {
  return one<{ lap_id: string; lap_time_ms: number }>(
    `SELECT lap_id, lap_time_ms FROM personal_bests
     WHERE user_id = $1 AND game_id = $2 AND track_id = $3
     ORDER BY lap_time_ms LIMIT 1`,
    [userId, gameId, trackId],
  );
}

export function validLapsForTrack(
  userId: string,
  gameId: string,
  trackId: string,
  limit = 40,
): Promise<LapRow[]> {
  return sql<LapRow>(
    `SELECT * FROM laps
     WHERE user_id = $1 AND game_id = $2 AND track_id = $3 AND validity = 'valid'
     ORDER BY lap_time_ms ASC NULLS LAST LIMIT $4`,
    [userId, gameId, trackId, limit],
  );
}

/* ---------------------------------------------------------- leaderboards -- */

export interface LeaderboardRow {
  position: number;
  lap_id: string;
  user_id: string;
  username: string;
  display_name: string;
  country_code: string | null;
  lap_time_ms: number;
  sector_1_ms: number | null;
  sector_2_ms: number | null;
  sector_3_ms: number | null;
  platform: string | null;
  input_device: string;
  created_at: Date;
}

export interface LeaderboardFilters {
  gameId: string;
  trackId: string;
  carId?: string | null;
  platform?: string | null;
  inputDevice?: string | null;
  assistsOff?: boolean;
  scope?: "global" | "friends";
  viewerId?: string | null;
  limit?: number;
}

export function leaderboard(f: LeaderboardFilters): Promise<LeaderboardRow[] | null> {
  const params: unknown[] = [f.gameId, f.trackId];
  const where: string[] = [
    "l.game_id = $1",
    "l.track_id = $2",
    "l.validity = 'valid'",
    "l.verified = true",
    "l.lap_time_ms IS NOT NULL",
  ];
  if (f.carId) {
    params.push(f.carId);
    where.push(`l.car_id = $${params.length}`);
  }
  if (f.platform) {
    params.push(f.platform);
    where.push(`s.platform = $${params.length}`);
  }
  if (f.inputDevice) {
    params.push(f.inputDevice);
    where.push(`s.input_device = $${params.length}`);
  }
  if (f.assistsOff) {
    where.push(`COALESCE(s.assists->>'tractionControl','unknown') = 'off'`);
  }
  if (f.scope === "friends" && f.viewerId) {
    params.push(f.viewerId);
    where.push(
      `l.user_id IN (SELECT friend_id FROM friends WHERE user_id = $${params.length})`,
    );
  }
  params.push(f.limit ?? 50);

  return tryQuery<LeaderboardRow>(
    `SELECT
       ROW_NUMBER() OVER (ORDER BY best.lap_time_ms) AS position,
       best.lap_id, best.user_id, p.username, p.display_name, p.country_code,
       best.lap_time_ms, best.sector_1_ms, best.sector_2_ms, best.sector_3_ms,
       best.platform, best.input_device, best.created_at
     FROM (
       SELECT DISTINCT ON (l.user_id)
         l.id AS lap_id, l.user_id, l.lap_time_ms, l.sector_1_ms, l.sector_2_ms,
         l.sector_3_ms, s.platform, s.input_device, l.created_at
       FROM laps l
       JOIN telemetry_sessions s ON s.id = l.session_id
       WHERE ${where.join(" AND ")}
       ORDER BY l.user_id, l.lap_time_ms
     ) best
     JOIN profiles p ON p.user_id = best.user_id
     ORDER BY best.lap_time_ms
     LIMIT $${params.length}`,
    params,
  );
}

/* --------------------------------------------------------------- leagues -- */

export interface LeagueRow {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  description: string | null;
  invite_code: string;
  game_id: string;
  status: string;
  is_public: boolean;
  max_members: number;
  points_system: Record<string, number>;
  created_at: Date;
  member_count?: number;
  role?: string;
}

export interface LeagueMemberRow {
  league_id: string;
  user_id: string;
  role: string;
  car_number: number | null;
  team_name: string | null;
  joined_at: Date;
  username: string;
  display_name: string;
}

export interface LeagueStandingRow {
  league_id: string;
  user_id: string;
  points: number;
  wins: number;
  podiums: number;
  poles: number;
  fastest_laps: number;
  dnfs: number;
  username: string;
  display_name: string;
}

const LEAGUE_INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateInviteCode(): string {
  const bytes = randomBytes(8);
  let out = "";
  for (const b of bytes) out += LEAGUE_INVITE_ALPHABET[b % LEAGUE_INVITE_ALPHABET.length];
  return out;
}

/** Creates the league and seats its owner as the first member, atomically. */
export async function createLeague(input: {
  ownerId: string;
  name: string;
  slug: string;
  description: string | null;
  gameId: string;
  isPublic: boolean;
}): Promise<LeagueRow> {
  return transaction(async (c) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const inviteCode = generateInviteCode();
      try {
        const { rows } = await c.query<LeagueRow>(
          `INSERT INTO leagues (owner_id, name, slug, description, invite_code, game_id, is_public, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'active')
           RETURNING *`,
          [input.ownerId, input.name, input.slug, input.description, inviteCode, input.gameId, input.isPublic],
        );
        const league = rows[0]!;
        await c.query(
          `INSERT INTO league_members (league_id, user_id, role) VALUES ($1,$2,'owner')`,
          [league.id, input.ownerId],
        );
        return league;
      } catch (err) {
        // Unique violation on invite_code is the only retryable case; a slug collision is
        // the caller's to handle (it is derived from a name the user chose).
        const code = (err as { code?: string }).code;
        if (code === "23505" && attempt < 4) continue;
        throw err;
      }
    }
    throw new Error("apexlab: could not allocate a unique invite code");
  });
}

export function leagueBySlug(slug: string): Promise<LeagueRow | null> {
  return one<LeagueRow>(`SELECT * FROM leagues WHERE slug = $1`, [slug]);
}

export function listUserLeagues(userId: string): Promise<LeagueRow[]> {
  return sql<LeagueRow>(
    `SELECT l.*, lm.role,
       (SELECT count(*) FROM league_members WHERE league_id = l.id) AS member_count
     FROM leagues l
     JOIN league_members lm ON lm.league_id = l.id
     WHERE lm.user_id = $1
     ORDER BY l.created_at DESC`,
    [userId],
  );
}

export function isLeagueMember(leagueId: string, userId: string): Promise<boolean> {
  return one(`SELECT 1 FROM league_members WHERE league_id = $1 AND user_id = $2`, [
    leagueId,
    userId,
  ]).then((r) => r !== null);
}

/**
 * Join a league by its invite code. Returns null for an unknown code, an already-full
 * league, or when the caller is already a member (idempotent, not an error — clicking
 * "join" twice should not be surprising).
 */
export async function joinLeagueByInviteCode(input: {
  userId: string;
  inviteCode: string;
}): Promise<LeagueRow | null> {
  return transaction(async (c) => {
    const { rows } = await c.query<LeagueRow & { member_count: string }>(
      `SELECT l.*, (SELECT count(*) FROM league_members WHERE league_id = l.id) AS member_count
       FROM leagues l WHERE l.invite_code = $1`,
      [input.inviteCode],
    );
    const league = rows[0];
    if (!league) return null;

    const already = await c.query(
      `SELECT 1 FROM league_members WHERE league_id = $1 AND user_id = $2`,
      [league.id, input.userId],
    );
    if (already.rows.length > 0) return league;

    if (Number(league.member_count) >= league.max_members) return null;

    await c.query(
      `INSERT INTO league_members (league_id, user_id, role) VALUES ($1,$2,'member')`,
      [league.id, input.userId],
    );
    return league;
  });
}

export function listLeagueMembers(leagueId: string): Promise<LeagueMemberRow[]> {
  return sql<LeagueMemberRow>(
    `SELECT lm.*, p.username, p.display_name
     FROM league_members lm
     JOIN profiles p ON p.user_id = lm.user_id
     WHERE lm.league_id = $1
     ORDER BY lm.role = 'owner' DESC, lm.joined_at`,
    [leagueId],
  );
}

/** Standings are read directly from `league_standings`, updated by applyStandingDelta
 * below whenever a member's race is classified against a scheduled round. */
export function leagueStandings(leagueId: string): Promise<LeagueStandingRow[]> {
  return sql<LeagueStandingRow>(
    `SELECT ls.*, p.username, p.display_name
     FROM league_standings ls
     JOIN profiles p ON p.user_id = ls.user_id
     WHERE ls.league_id = $1
     ORDER BY ls.points DESC`,
    [leagueId],
  );
}

/* ------------------------------------------------------------ league rounds -- */

export interface LeagueRoundRow {
  id: string;
  league_id: string;
  ordinal: number;
  track_id: string;
  scheduled_at: Date | null;
  laps: number | null;
  completed: boolean;
}

export function listLeagueRounds(leagueId: string): Promise<LeagueRoundRow[]> {
  return sql<LeagueRoundRow>(
    `SELECT * FROM league_rounds WHERE league_id = $1 ORDER BY ordinal`,
    [leagueId],
  );
}

export async function createLeagueRound(input: {
  leagueId: string;
  ordinal: number;
  trackId: string;
  scheduledAt: Date | null;
}): Promise<string> {
  const row = await one<{ id: string }>(
    `INSERT INTO league_rounds (league_id, ordinal, track_id, scheduled_at)
     VALUES ($1,$2,$3,$4)
     RETURNING id`,
    [input.leagueId, input.ordinal, input.trackId, input.scheduledAt],
  );
  return row!.id;
}

/**
 * A member's own race counts toward a league's round if that league has an incomplete
 * round scheduled on the same track. There is no other correlation available: each
 * member's bridge uploads their own session independently, with no shared identifier
 * tying separate uploads to "the same real-world race" — see NOTES.md. If a driver
 * belongs to two leagues that both scheduled the same circuit, their race counts toward
 * both; that is the honest consequence of the heuristic, not a bug to work around.
 */
export function incompleteLeagueRoundsForTrack(
  userId: string,
  gameId: string,
  trackId: string,
): Promise<(LeagueRoundRow & { points_system: Record<string, number> })[]> {
  return sql(
    `SELECT lr.*, l.points_system
     FROM league_rounds lr
     JOIN leagues l ON l.id = lr.league_id
     JOIN league_members lm ON lm.league_id = l.id AND lm.user_id = $1
     WHERE lr.track_id = $3 AND lr.completed = false AND l.game_id = $2
     ORDER BY lr.ordinal`,
    [userId, gameId, trackId],
  );
}

export async function completeLeagueRound(roundId: string): Promise<void> {
  await sql(`UPDATE league_rounds SET completed = true WHERE id = $1`, [roundId]);
}

/** Atomic increment — safe to call once per (league, user, race), never a full overwrite. */
export async function applyStandingDelta(input: {
  leagueId: string;
  userId: string;
  points: number;
  wins: number;
  podiums: number;
  poles: number;
  fastestLaps: number;
  dnfs: number;
}): Promise<void> {
  await sql(
    `INSERT INTO league_standings
       (league_id, user_id, points, wins, podiums, poles, fastest_laps, dnfs, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())
     ON CONFLICT (league_id, user_id) DO UPDATE SET
       points = league_standings.points + EXCLUDED.points,
       wins = league_standings.wins + EXCLUDED.wins,
       podiums = league_standings.podiums + EXCLUDED.podiums,
       poles = league_standings.poles + EXCLUDED.poles,
       fastest_laps = league_standings.fastest_laps + EXCLUDED.fastest_laps,
       dnfs = league_standings.dnfs + EXCLUDED.dnfs,
       updated_at = now()`,
    [
      input.leagueId, input.userId, input.points, input.wins,
      input.podiums, input.poles, input.fastestLaps, input.dnfs,
    ],
  );
}

/* -------------------------------------------------------------------- races -- */

export async function insertRace(input: {
  sessionId: string;
  userId: string;
  leagueId: string | null;
  trackId: string | null;
  lapsTotal: number | null;
  gridPosition: number | null;
  finishPosition: number | null;
  bestLapMs: number | null;
  pitStops: number;
  penaltiesMs: number;
  dnf: boolean;
}): Promise<string> {
  const row = await one<{ id: string }>(
    `INSERT INTO races
       (session_id, user_id, league_id, track_id, laps_total, grid_position,
        finish_position, best_lap_ms, pit_stops, penalties_ms, dnf)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING id`,
    [
      input.sessionId, input.userId, input.leagueId, input.trackId, input.lapsTotal,
      input.gridPosition, input.finishPosition, input.bestLapMs, input.pitStops,
      input.penaltiesMs, input.dnf,
    ],
  );
  return row!.id;
}

export interface RaceRow {
  id: string;
  session_id: string;
  user_id: string;
  league_id: string | null;
  track_id: string | null;
  laps_total: number | null;
  grid_position: number | null;
  finish_position: number | null;
  best_lap_ms: number | null;
  pit_stops: number;
  penalties_ms: number;
  dnf: boolean;
  created_at: Date;
  track_name?: string;
}

export function recentRaces(userId: string, limit = 20): Promise<RaceRow[]> {
  return sql<RaceRow>(
    `SELECT r.*, t.display_name AS track_name
     FROM races r LEFT JOIN tracks t ON t.id = r.track_id
     WHERE r.user_id = $1
     ORDER BY r.created_at DESC LIMIT $2`,
    [userId, limit],
  );
}

/* ---------------------------------------------------------- entitlements -- */

export interface Entitlements {
  planId: string;
  values: Record<string, boolean | number | string>;
}

export async function loadEntitlements(userId: string): Promise<Entitlements | null> {
  const rows = await tryQuery<{
    plan_id: string;
    key: string;
    value_bool: boolean | null;
    value_int: string | null;
    value_text: string | null;
  }>(
    `SELECT plan_id, key, value_bool, value_int, value_text
     FROM user_entitlements WHERE user_id = $1`,
    [userId],
  );
  if (!rows || rows.length === 0) return null;
  const values: Record<string, boolean | number | string> = {};
  for (const r of rows) {
    values[r.key] =
      r.value_bool !== null
        ? r.value_bool
        : r.value_int !== null
          ? Number(r.value_int)
          : (r.value_text ?? "");
  }
  return { planId: rows[0]!.plan_id, values };
}

export interface PlanCatalogueEntry {
  id: string;
  name: string;
  tagline: string | null;
  sortOrder: number;
  isDefault: boolean;
  prices: {
    id: string;
    currency: string;
    unitAmount: number;
    interval: string;
    trialDays: number;
  }[];
  entitlements: Record<string, boolean | number | string>;
}

export async function planCatalogue(): Promise<PlanCatalogueEntry[] | null> {
  const plans = await tryQuery<{
    id: string;
    name: string;
    tagline: string | null;
    sort_order: number;
    is_default: boolean;
  }>(`SELECT id, name, tagline, sort_order, is_default FROM plans WHERE is_public ORDER BY sort_order`);
  if (!plans) return null;

  const prices = await tryQuery<{
    id: string;
    plan_id: string;
    currency: string;
    unit_amount: number;
    interval: string;
    trial_days: number;
  }>(`SELECT id, plan_id, currency, unit_amount, interval, trial_days FROM plan_prices WHERE active`);

  const ents = await tryQuery<{
    plan_id: string;
    key: string;
    value_bool: boolean | null;
    value_int: string | null;
    value_text: string | null;
  }>(`SELECT plan_id, key, value_bool, value_int, value_text FROM plan_entitlements`);

  return plans.map((p) => ({
    id: p.id,
    name: p.name,
    tagline: p.tagline,
    sortOrder: p.sort_order,
    isDefault: p.is_default,
    prices: (prices ?? [])
      .filter((x) => x.plan_id === p.id)
      .map((x) => ({
        id: x.id,
        currency: x.currency,
        unitAmount: x.unit_amount,
        interval: x.interval,
        trialDays: x.trial_days,
      })),
    entitlements: Object.fromEntries(
      (ents ?? [])
        .filter((e) => e.plan_id === p.id)
        .map((e) => [
          e.key,
          e.value_bool !== null
            ? e.value_bool
            : e.value_int !== null
              ? Number(e.value_int)
              : (e.value_text ?? ""),
        ]),
    ),
  }));
}

/** A single price by its Stripe id — checkout needs to know which plan it belongs to. */
export function planPriceById(
  priceId: string,
): Promise<{ id: string; plan_id: string; active: boolean } | null> {
  return one(`SELECT id, plan_id, active FROM plan_prices WHERE id = $1`, [priceId]);
}

/* ------------------------------------------------------------------ billing -- */

export interface CustomerRow {
  user_id: string;
  stripe_customer_id: string | null;
  billing_email: string | null;
}

export function customerForUser(userId: string): Promise<CustomerRow | null> {
  return one<CustomerRow>(`SELECT * FROM customers WHERE user_id = $1`, [userId]);
}

export function userIdForStripeCustomer(stripeCustomerId: string): Promise<{ user_id: string } | null> {
  return one(`SELECT user_id FROM customers WHERE stripe_customer_id = $1`, [stripeCustomerId]);
}

/** Idempotent: a user gets exactly one customers row, created on first checkout. */
export async function linkStripeCustomer(input: {
  userId: string;
  stripeCustomerId: string;
  billingEmail: string | null;
}): Promise<void> {
  await sql(
    `INSERT INTO customers (user_id, stripe_customer_id, billing_email)
     VALUES ($1,$2,$3)
     ON CONFLICT (user_id) DO UPDATE SET
       stripe_customer_id = EXCLUDED.stripe_customer_id,
       billing_email = EXCLUDED.billing_email`,
    [input.userId, input.stripeCustomerId, input.billingEmail],
  );
}

export interface SubscriptionRow {
  id: string;
  user_id: string;
  plan_id: string;
  price_id: string | null;
  status: string;
  current_period_start: Date | null;
  current_period_end: Date | null;
  cancel_at_period_end: boolean;
  canceled_at: Date | null;
  trial_end: Date | null;
}

export function activeSubscriptionForUser(userId: string): Promise<SubscriptionRow | null> {
  return one<SubscriptionRow>(
    `SELECT * FROM subscriptions
     WHERE user_id = $1 AND status IN ('trialing','active','past_due')
     ORDER BY created_at DESC LIMIT 1`,
    [userId],
  );
}

/** Upserted from the subscription webhooks — Stripe's subscription id is the primary key. */
export async function upsertSubscription(input: {
  id: string;
  userId: string;
  planId: string;
  priceId: string | null;
  status: string;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: Date | null;
  trialEnd: Date | null;
}): Promise<void> {
  await sql(
    `INSERT INTO subscriptions
       (id, user_id, plan_id, price_id, status, current_period_start, current_period_end,
        cancel_at_period_end, canceled_at, trial_end, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now())
     ON CONFLICT (id) DO UPDATE SET
       plan_id = EXCLUDED.plan_id,
       price_id = EXCLUDED.price_id,
       status = EXCLUDED.status,
       current_period_start = EXCLUDED.current_period_start,
       current_period_end = EXCLUDED.current_period_end,
       cancel_at_period_end = EXCLUDED.cancel_at_period_end,
       canceled_at = EXCLUDED.canceled_at,
       trial_end = EXCLUDED.trial_end,
       updated_at = now()`,
    [
      input.id, input.userId, input.planId, input.priceId, input.status,
      input.currentPeriodStart, input.currentPeriodEnd, input.cancelAtPeriodEnd,
      input.canceledAt, input.trialEnd,
    ],
  );
}

export async function recordPayment(input: {
  id: string;
  userId: string;
  subscriptionId: string | null;
  amount: number;
  currency: string;
  status: string;
  hostedInvoiceUrl: string | null;
  failureReason: string | null;
  paidAt: Date | null;
}): Promise<void> {
  await sql(
    `INSERT INTO payments
       (id, user_id, subscription_id, amount, currency, status, hosted_invoice_url,
        failure_reason, paid_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (id) DO UPDATE SET
       status = EXCLUDED.status,
       hosted_invoice_url = EXCLUDED.hosted_invoice_url,
       failure_reason = EXCLUDED.failure_reason,
       paid_at = EXCLUDED.paid_at`,
    [
      input.id, input.userId, input.subscriptionId, input.amount, input.currency,
      input.status, input.hostedInvoiceUrl, input.failureReason, input.paidAt,
    ],
  );
}

/**
 * Webhook idempotency gate. Returns true (and records the event) the first time an event
 * id is seen; false on every replay, so the caller can skip reprocessing without erroring —
 * Stripe retries on anything but a 2xx, so a duplicate must be a cheap no-op, not a failure.
 */
export async function claimStripeEvent(input: {
  id: string;
  type: string;
  payload: unknown;
}): Promise<boolean> {
  const row = await one<{ id: string }>(
    `INSERT INTO stripe_events (id, type, payload) VALUES ($1,$2,$3)
     ON CONFLICT (id) DO NOTHING
     RETURNING id`,
    [input.id, input.type, JSON.stringify(input.payload)],
  );
  return row !== null;
}

export async function createNotification(input: {
  userId: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  meta?: unknown;
}): Promise<void> {
  await sql(
    `INSERT INTO notifications (user_id, kind, title, body, link, meta)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [input.userId, input.kind, input.title, input.body, input.link, JSON.stringify(input.meta ?? {})],
  );
}

/* ----------------------------------------------------------------- admin -- */

export interface AdminOverview {
  active_users: string;
  new_users_7d: string;
  live_sessions: string;
  devices_online: string;
  laps_24h: string;
  packets_1h: string;
  paying_subs: string;
  revenue_mtd_minor: string;
  telemetry_bytes: string;
  errors_1h: string;
}

export function adminOverview(): Promise<AdminOverview[] | null> {
  return tryQuery<AdminOverview>(`SELECT * FROM admin_overview`);
}

export interface ErrorEventRow {
  id: number;
  fingerprint: string;
  level: string;
  source: string;
  message: string;
  user_id: string | null;
  device_id: string | null;
  created_at: Date;
}

export function recentErrors(limit = 30): Promise<ErrorEventRow[] | null> {
  return tryQuery<ErrorEventRow>(
    `SELECT id, fingerprint, level, source, message, user_id, device_id, created_at
     FROM error_events ORDER BY created_at DESC LIMIT $1`,
    [limit],
  );
}

export async function recordIngestMetrics(input: {
  deviceId: string;
  packets: number;
  frames: number;
  bytes: number;
  dropped: number;
  rejected: number;
  avgLatencyMs: number | null;
}): Promise<void> {
  await sql(
    `INSERT INTO ingest_metrics (minute, device_id, packets, frames, bytes, dropped, rejected, avg_latency_ms)
     VALUES (date_trunc('minute', now()), $1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (minute, device_id) DO UPDATE SET
       packets = ingest_metrics.packets + EXCLUDED.packets,
       frames  = ingest_metrics.frames + EXCLUDED.frames,
       bytes   = ingest_metrics.bytes + EXCLUDED.bytes,
       dropped = ingest_metrics.dropped + EXCLUDED.dropped,
       rejected = ingest_metrics.rejected + EXCLUDED.rejected,
       avg_latency_ms = COALESCE(EXCLUDED.avg_latency_ms, ingest_metrics.avg_latency_ms)`,
    [
      input.deviceId, input.packets, input.frames, input.bytes,
      input.dropped, input.rejected, input.avgLatencyMs,
    ],
  );
}

export async function logError(input: {
  fingerprint: string;
  level: "warn" | "error" | "fatal";
  source: string;
  message: string;
  stack?: string | null;
  userId?: string | null;
  deviceId?: string | null;
  context?: unknown;
}): Promise<void> {
  await tryQuery(
    `INSERT INTO error_events (fingerprint, level, source, message, stack, user_id, device_id, context)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      input.fingerprint, input.level, input.source, input.message,
      input.stack ?? null, input.userId ?? null, input.deviceId ?? null,
      JSON.stringify(input.context ?? {}),
    ],
  );
}

/* ------------------------------------------------------------ rate limits -- */

/**
 * Token bucket in Postgres. Chosen over an in-memory limiter because the ingest process
 * and the web process must share the same budget, and over Redis because adding a second
 * datastore for this alone is not worth the operational cost at this scale.
 */
export async function consumeRateLimit(
  bucket: string,
  capacity: number,
  refillPerSecond: number,
  cost = 1,
): Promise<boolean> {
  const row = await one<{ allowed: boolean }>(
    `INSERT INTO rate_limits (bucket, tokens, refilled_at)
       VALUES ($1, $2 - $4, now())
     ON CONFLICT (bucket) DO UPDATE SET
       tokens = LEAST($2::real, rate_limits.tokens
                 + EXTRACT(EPOCH FROM (now() - rate_limits.refilled_at))::real * $3) - $4,
       refilled_at = now()
     RETURNING (rate_limits.tokens >= 0) AS allowed`,
    [bucket, capacity, refillPerSecond, cost],
  );
  return row?.allowed ?? true;
}

/* ------------------------------------------------------- race engineer -- */

export interface AiAnalysisRow {
  id: string;
  user_id: string;
  kind: string;
  subject_id: string;
  engine_version: string;
  headline: string | null;
  insights: unknown;
  evidence: unknown;
  confidence: string;
  insufficient_data: boolean;
  llm_model: string | null;
  tokens_used: number | null;
  created_at: Date;
}

/**
 * Cached analysis lookup.
 *
 * Keyed by engine version as well as subject, so shipping a new analyser version
 * invalidates every stored brief automatically rather than serving stale conclusions from
 * an older model of the world.
 */
export function getAiAnalysis(
  kind: string,
  subjectId: string,
  engineVersion: string,
  userId: string,
): Promise<AiAnalysisRow | null> {
  return one<AiAnalysisRow>(
    `SELECT * FROM ai_analysis
     WHERE kind = $1 AND subject_id = $2 AND engine_version = $3 AND user_id = $4`,
    [kind, subjectId, engineVersion, userId],
  );
}

export async function putAiAnalysis(input: {
  userId: string;
  kind: string;
  subjectId: string;
  engineVersion: string;
  headline: string | null;
  insights: unknown;
  evidence: unknown;
  confidence: number;
  insufficientData: boolean;
  llmModel?: string | null;
  tokensUsed?: number | null;
}): Promise<string | null> {
  const row = await one<{ id: string }>(
    `INSERT INTO ai_analysis
       (user_id, kind, subject_id, engine_version, headline, insights, evidence,
        confidence, insufficient_data, llm_model, tokens_used)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (kind, subject_id, engine_version) DO UPDATE SET
       headline = EXCLUDED.headline,
       insights = EXCLUDED.insights,
       evidence = EXCLUDED.evidence,
       confidence = EXCLUDED.confidence,
       insufficient_data = EXCLUDED.insufficient_data,
       llm_model = EXCLUDED.llm_model,
       tokens_used = EXCLUDED.tokens_used
     RETURNING id`,
    [
      input.userId, input.kind, input.subjectId, input.engineVersion, input.headline,
      JSON.stringify(input.insights ?? []), JSON.stringify(input.evidence ?? {}),
      input.confidence, input.insufficientData,
      input.llmModel ?? null, input.tokensUsed ?? null,
    ],
  );
  return row?.id ?? null;
}

/** Most recent stored brief for a user, used by the dashboard coach card. */
export function latestAiAnalysis(userId: string, kind: string): Promise<AiAnalysisRow | null> {
  return one<AiAnalysisRow>(
    `SELECT * FROM ai_analysis WHERE user_id = $1 AND kind = $2
     ORDER BY created_at DESC LIMIT 1`,
    [userId, kind],
  );
}

/** Session rows plus their laps, for the coach. One round trip rather than N+1. */
export function sessionWithLaps(
  sessionId: string,
  userId: string,
): Promise<(LapRow & { session_track_id: string | null; session_game_id: string })[]> {
  return sql(
    `SELECT l.*, s.track_id AS session_track_id, s.game_id AS session_game_id
     FROM laps l
     JOIN telemetry_sessions s ON s.id = l.session_id
     WHERE l.session_id = $1 AND l.user_id = $2
     ORDER BY l.lap_number`,
    [sessionId, userId],
  );
}

/* -------------------------------------------------------------- setups -- */

export interface SetupRow {
  id: string;
  user_id: string;
  game_id: string;
  track_id: string;
  name: string;
  session_kind: string;
  weather: string;
  values: Record<string, number>;
  source: "user" | "telemetry" | "recommended";
  created_at: Date;
  updated_at: Date;
}

export async function saveSetup(input: {
  userId: string;
  gameId: string;
  trackId: string;
  name: string;
  values: Record<string, number>;
  source?: "user" | "recommended";
}): Promise<string> {
  const row = await one<{ id: string }>(
    `INSERT INTO setups (user_id, game_id, track_id, name, values, source)
     VALUES ($1,$2,$3,$4,$5,$6)
     RETURNING id`,
    [input.userId, input.gameId, input.trackId, input.name, JSON.stringify(input.values), input.source ?? "user"],
  );
  return row!.id;
}

/** A user's saved setups for one circuit, most recent first. */
export function userSetupsForTrack(
  userId: string,
  gameId: string,
  trackId: string,
): Promise<SetupRow[]> {
  return sql<SetupRow>(
    `SELECT * FROM setups WHERE user_id = $1 AND game_id = $2 AND track_id = $3
     ORDER BY created_at DESC`,
    [userId, gameId, trackId],
  );
}

export interface SetupRecommendationRow {
  id: string;
  user_id: string;
  base_setup_id: string | null;
  track_id: string;
  inputs: Record<string, unknown>;
  changes: unknown;
  confidence: string;
  insufficient_data: boolean;
  created_at: Date;
}

export async function saveSetupRecommendation(input: {
  userId: string;
  baseSetupId: string | null;
  trackId: string;
  inputs: Record<string, unknown>;
  changes: unknown;
  confidence: number;
  insufficientData: boolean;
}): Promise<string> {
  const row = await one<{ id: string }>(
    `INSERT INTO setup_recommendations
       (user_id, base_setup_id, track_id, inputs, changes, confidence, insufficient_data)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id`,
    [
      input.userId, input.baseSetupId, input.trackId, JSON.stringify(input.inputs),
      JSON.stringify(input.changes), input.confidence, input.insufficientData,
    ],
  );
  return row!.id;
}

export function latestSetupRecommendation(
  userId: string,
  trackId: string,
): Promise<SetupRecommendationRow | null> {
  return one<SetupRecommendationRow>(
    `SELECT * FROM setup_recommendations WHERE user_id = $1 AND track_id = $2
     ORDER BY created_at DESC LIMIT 1`,
    [userId, trackId],
  );
}
