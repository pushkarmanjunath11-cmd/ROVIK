/**
 * Telemetry hub — the one stateful component in the platform.
 *
 * Responsibilities:
 *   • authenticate bridge connections by device token, and rotate the token on connect
 *   • hold the live state of every active session (last frame, best lap, delta)
 *   • fan live frames out to browsers over SSE
 *   • persist completed laps, after verifying them
 *
 * Scaling note: this is deliberately an in-process singleton with a narrow interface.
 * `broadcast`/`subscribe` are the only cross-instance operations, so replacing the
 * in-memory fan-out with Redis pub/sub is a change to two methods, not an architecture
 * rewrite. Until then a device pins to the instance holding its socket, which is correct
 * for a single-container deployment and is what the ingest path is sized for.
 */

import {
  applyStandingDelta,
  closeSession as dbCloseSession,
  authenticateDeviceToken,
  completeLeagueRound,
  incompleteLeagueRoundsForTrack,
  insertLap,
  insertRace,
  openSession,
  recordIngestMetrics,
  rotateDeviceToken,
  touchDevice,
  type DeviceAuth,
} from "@apexlab/db";
import {
  computeStandingDelta,
  isDnfStatus,
  summariseLap,
  TRACKS_BY_ID,
  unpackFlags,
  unpackFrames,
  unpackLap,
  verifyLap,
  type LapCompletion,
  type LapTelemetry,
  type LiveFramePayload,
  type RaceResultData,
  type WireChannel,
} from "@apexlab/telemetry-core";
import { createHash, randomBytes } from "node:crypto";

export interface LiveState {
  sessionId: string;
  userId: string;
  deviceId: string;
  gameId: string;
  trackId: string | null;
  kind: string;
  startedAt: number;
  lastFrameAt: number;
  packetRateHz: number;
  bestLapMs: number | null;
  lapCount: number;
  frame: LiveFramePayload | null;
  visibility: string;
}

type Listener = (payload: LiveFramePayload) => void;

const RING_SIZE = 600; // ~10 s at 60 Hz

class Hub {
  private states = new Map<string, LiveState>();
  private byDevice = new Map<string, string>();
  private listeners = new Map<string, Set<Listener>>();
  private rings = new Map<string, LiveFramePayload[]>();
  private counters = new Map<string, { frames: number; bytes: number; since: number }>();

  /* ------------------------------------------------------------- auth -- */

  static hashToken(token: string): Buffer {
    return createHash("sha256").update(token).digest();
  }

  async authenticate(token: string): Promise<DeviceAuth | null> {
    if (!token || token.length < 16) return null;
    return authenticateDeviceToken(Hub.hashToken(token)).catch(() => null);
  }

  /** Issue a fresh token and revoke the presented one. Called on every reconnect. */
  async rotate(auth: DeviceAuth): Promise<string | null> {
    const next = randomBytes(32).toString("base64url");
    try {
      await rotateDeviceToken(auth.token_id, auth.device_id, Hub.hashToken(next));
      return next;
    } catch {
      return null;
    }
  }

  /* ---------------------------------------------------------- sessions -- */

  async startSession(input: {
    auth: DeviceAuth;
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
    const sessionId = await openSession({
      userId: input.auth.user_id,
      deviceId: input.auth.device_id,
      gameId: input.gameId,
      gameVersion: input.gameVersion,
      platform: input.platform,
      trackId: input.trackId,
      carId: input.carId,
      kind: input.kind,
      weather: input.weather,
      airTempC: input.airTempC,
      trackTempC: input.trackTempC,
      assists: input.assists,
      inputDevice: input.inputDevice,
      visibility: input.visibility,
    });

    const state: LiveState = {
      sessionId,
      userId: input.auth.user_id,
      deviceId: input.auth.device_id,
      gameId: input.gameId,
      trackId: input.trackId,
      kind: input.kind,
      startedAt: Date.now(),
      lastFrameAt: Date.now(),
      packetRateHz: 0,
      bestLapMs: null,
      lapCount: 0,
      frame: null,
      visibility: input.visibility,
    };
    this.states.set(sessionId, state);
    this.byDevice.set(input.auth.device_id, sessionId);
    this.rings.set(sessionId, []);
    await touchDevice({ deviceId: input.auth.device_id, sessionId }).catch(() => {});
    return sessionId;
  }

  async endSession(deviceId: string): Promise<void> {
    const sessionId = this.byDevice.get(deviceId);
    if (!sessionId) return;
    this.byDevice.delete(deviceId);
    this.states.delete(sessionId);
    this.rings.delete(sessionId);
    await dbCloseSession(sessionId).catch(() => {});
  }

  sessionForDevice(deviceId: string): LiveState | null {
    const id = this.byDevice.get(deviceId);
    return id ? (this.states.get(id) ?? null) : null;
  }

  getState(sessionId: string, userId: string): LiveState | null {
    const s = this.states.get(sessionId);
    if (!s) return null;
    if (s.userId !== userId && s.visibility === "private") return null;
    return s;
  }

  listUserSessions(userId: string): LiveState[] {
    return [...this.states.values()].filter((s) => s.userId === userId);
  }

  /* ------------------------------------------------------------ frames -- */

  /** Decode a binary frame batch from the bridge and publish it. */
  ingestFrames(deviceId: string, bytes: Uint8Array): void {
    const sessionId = this.byDevice.get(deviceId);
    if (!sessionId) return;
    const state = this.states.get(sessionId);
    if (!state) return;

    let decoded: { channels: WireChannel[]; frames: Float32Array[] };
    try {
      decoded = unpackFrames(bytes);
    } catch {
      return;
    }

    const idx = (c: WireChannel) => decoded.channels.indexOf(c);
    const iT = idx("t");
    const iLap = idx("lap");
    const iDist = idx("distance");
    const iSpeed = idx("speed");
    const iThr = idx("throttle");
    const iBrk = idx("brake");
    const iSteer = idx("steer");
    const iGear = idx("gear");
    const iRpm = idx("rpm");
    const iDrs = idx("drs");
    const iSector = idx("sector");
    const iPos = idx("position");
    const iFlags = idx("flags");

    const track = state.trackId ? TRACKS_BY_ID.get(state.trackId) : null;

    for (const f of decoded.frames) {
      const at = (i: number): number | null => {
        if (i < 0) return null;
        const v = f[i];
        return v === undefined || Number.isNaN(v) ? null : v;
      };
      const distance = at(iDist);
      const currentLapMs = at(iT);
      const payload: LiveFramePayload = {
        sessionId,
        t: currentLapMs ?? 0,
        lap: at(iLap),
        distance,
        lapDistancePct:
          distance !== null && track?.lengthM ? Math.min(1, distance / track.lengthM) : null,
        speed: at(iSpeed),
        throttle: at(iThr),
        brake: at(iBrk),
        gear: at(iGear),
        rpm: at(iRpm),
        drs: iDrs >= 0 ? (f[iDrs] ?? 0) > 0.5 : null,
        steer: at(iSteer),
        sector: (at(iSector) as 1 | 2 | 3 | null) ?? null,
        position: at(iPos),
        currentLapMs,
        bestLapMs: state.bestLapMs,
        deltaMs: null,
      };
      if (iFlags >= 0) unpackFlags(f[iFlags] ?? 0); // reserved for pit/off-track UI

      state.frame = payload;
      state.lastFrameAt = Date.now();
      this.pushRing(sessionId, payload);
      this.broadcast(sessionId, payload);
    }

    const c = this.counters.get(deviceId) ?? { frames: 0, bytes: 0, since: Date.now() };
    c.frames += decoded.frames.length;
    c.bytes += bytes.byteLength;
    this.counters.set(deviceId, c);

    const elapsed = Date.now() - c.since;
    if (elapsed > 60_000) {
      state.packetRateHz = c.frames / (elapsed / 1000);
      void recordIngestMetrics({
        deviceId,
        packets: c.frames,
        frames: c.frames,
        bytes: c.bytes,
        dropped: 0,
        rejected: 0,
        avgLatencyMs: null,
      }).catch(() => {});
      void touchDevice({
        deviceId,
        packetRateHz: state.packetRateHz,
        sawPacket: true,
      }).catch(() => {});
      this.counters.set(deviceId, { frames: 0, bytes: 0, since: Date.now() });
    }
  }

  private pushRing(sessionId: string, payload: LiveFramePayload): void {
    const ring = this.rings.get(sessionId);
    if (!ring) return;
    ring.push(payload);
    if (ring.length > RING_SIZE) ring.shift();
  }

  recentFrames(sessionId: string): LiveFramePayload[] {
    return this.rings.get(sessionId) ?? [];
  }

  /* -------------------------------------------------------------- laps -- */

  /**
   * Persist a completed lap.
   *
   * The bridge is user-controlled software, so the lap is verified server-side before it
   * is marked eligible for a leaderboard. A lap that fails verification is still stored —
   * it is the driver's data and useful to them — but flagged, and excluded from ranked
   * comparisons.
   */
  async completeLap(input: {
    deviceId: string;
    completion: LapCompletion;
    telemetryBlob: Uint8Array | null;
  }): Promise<{ lapId: string; verified: boolean; failures: string[] } | null> {
    const sessionId = this.byDevice.get(input.deviceId);
    if (!sessionId) return null;
    const state = this.states.get(sessionId);
    if (!state) return null;

    let telemetry: LapTelemetry | null = null;
    if (input.telemetryBlob) {
      try {
        telemetry = unpackLap(input.telemetryBlob);
      } catch {
        telemetry = null;
      }
    }

    const track = state.trackId ? TRACKS_BY_ID.get(state.trackId) : null;
    const verification = verifyLap(telemetry, input.completion, track?.lengthM ?? null);

    const summary = telemetry
      ? summariseLap(telemetry)
      : {
          topSpeedKph: null,
          avgSpeedKph: null,
          fullThrottlePct: null,
          brakingPct: null,
          coastingPct: null,
          gearChanges: 0,
          drsDistanceM: 0,
          sampleCount: 0,
        };

    const lapId = await insertLap({
      sessionId,
      userId: state.userId,
      trackId: state.trackId,
      carId: null,
      gameId: state.gameId,
      lapNumber: input.completion.lapNumber,
      lapTimeMs: input.completion.lapTimeMs,
      sector1Ms: input.completion.sector1Ms,
      sector2Ms: input.completion.sector2Ms,
      sector3Ms: input.completion.sector3Ms,
      validity: input.completion.validity,
      verified: verification.verified && input.completion.validity === "valid",
      verificationNotes: verification.failures.join(",") || null,
      tyreCompound: input.completion.tyreCompound ?? "unknown",
      tyreAgeLaps: input.completion.tyreAgeLaps,
      weather: "unknown",
      summary,
      visibility: state.visibility,
      telemetry,
    });

    state.lapCount += 1;
    if (
      input.completion.validity === "valid" &&
      input.completion.lapTimeMs &&
      (state.bestLapMs === null || input.completion.lapTimeMs < state.bestLapMs)
    ) {
      state.bestLapMs = input.completion.lapTimeMs;
    }

    return { lapId, verified: verification.verified, failures: verification.failures };
  }

  /**
   * Persist the driver's own end-of-race classification and, if this league's own
   * points_system was already known, apply it against any of that driver's leagues that
   * scheduled an incomplete round on this track — see
   * `incompleteLeagueRoundsForTrack`'s docstring for exactly what "matches" means and
   * what it does not attempt to guarantee.
   */
  async completeRace(input: { deviceId: string; result: RaceResultData }): Promise<void> {
    const sessionId = this.byDevice.get(input.deviceId);
    if (!sessionId) return;
    const state = this.states.get(sessionId);
    if (!state) return;

    const dnf = isDnfStatus(input.result.resultStatus);
    await insertRace({
      sessionId,
      userId: state.userId,
      leagueId: null,
      trackId: state.trackId,
      lapsTotal: input.result.numLaps,
      gridPosition: input.result.gridPosition,
      finishPosition: input.result.position,
      bestLapMs: input.result.bestLapTimeMs,
      pitStops: input.result.numPitStops,
      penaltiesMs: Math.round(input.result.penaltiesTimeSec * 1000),
      dnf,
    }).catch((err) => console.error("[apexlab] failed to store race result", err));

    if (!state.trackId) return;
    const rounds = await incompleteLeagueRoundsForTrack(
      state.userId,
      state.gameId,
      state.trackId,
    ).catch(() => []);

    for (const round of rounds) {
      const delta = computeStandingDelta(input.result, round.points_system);
      await applyStandingDelta({ leagueId: round.league_id, userId: state.userId, ...delta }).catch(
        (err) => console.error("[apexlab] failed to apply standing delta", err),
      );
      await completeLeagueRound(round.id).catch(() => {});
    }
  }

  /* ---------------------------------------------------------- fan-out -- */

  subscribe(sessionId: string, listener: Listener): () => void {
    const set = this.listeners.get(sessionId) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(sessionId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(sessionId);
    };
  }

  private broadcast(sessionId: string, payload: LiveFramePayload): void {
    const set = this.listeners.get(sessionId);
    if (!set) return;
    for (const l of set) {
      try {
        l(payload);
      } catch {
        // A failing subscriber must never stall ingest.
      }
    }
  }

  stats() {
    return {
      liveSessions: this.states.size,
      connectedDevices: this.byDevice.size,
      subscribers: [...this.listeners.values()].reduce((a, s) => a + s.size, 0),
    };
  }
}

/**
 * The hub is pinned to `globalThis` in every environment, not only in development.
 *
 * Two things load this module: Next's bundled server code, and the custom `server.ts`
 * that owns the WebSocket upgrade. Those are separate module registries, so each would
 * otherwise construct its own hub and the ingest side would never reach the SSE side.
 * Pinning the instance globally is what makes them the same hub. (It also survives dev-mode
 * module reloading, which would otherwise drop every live session on the first file save.)
 */
const globalForHub = globalThis as unknown as { __apexlabHub?: Hub };
export const telemetryHub: Hub = globalForHub.__apexlabHub ?? new Hub();
globalForHub.__apexlabHub = telemetryHub;

export type { Hub };
