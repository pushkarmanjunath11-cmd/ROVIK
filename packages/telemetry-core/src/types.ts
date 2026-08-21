/**
 * APEXLAB — game-agnostic telemetry contract.
 *
 * Nothing in this file knows about any particular racing title. Game adapters
 * (see `packages/telemetry-f1`) translate binary packets into these shapes; every
 * consumer downstream — storage, analysis, UI, mobile — speaks only this language.
 *
 * Rule: a channel that a game does not expose is `null`. Never 0. A zero throttle
 * reading and an absent throttle reading are different facts and the analysis engine
 * refuses to conflate them.
 */

export type GameId = string;

export type Vec3 = readonly [x: number, y: number, z: number];
/** Wheel-ordered quad: [rearLeft, rearRight, frontLeft, frontRight]. */
export type Quad = readonly [rl: number, rr: number, fl: number, fr: number];

export type PlatformKind = "pc" | "playstation" | "xbox" | "other";

export type SessionKind =
  | "practice"
  | "qualifying"
  | "race"
  | "time_trial"
  | "sprint"
  | "unknown";

export type TyreCompound =
  | "soft"
  | "medium"
  | "hard"
  | "intermediate"
  | "wet"
  | "unknown";

export type WeatherKind =
  | "clear"
  | "light_cloud"
  | "overcast"
  | "light_rain"
  | "heavy_rain"
  | "storm"
  | "unknown";

export type ErsMode = "none" | "medium" | "hotlap" | "overtake";

export type LapValidity = "valid" | "invalid" | "in_lap" | "out_lap" | "unverified";

export type InputDevice = "wheel" | "controller" | "keyboard" | "unknown";

export interface FrameFlags {
  inPit: boolean;
  offTrack: boolean;
  lapInvalidated: boolean;
  drsAllowed: boolean;
  paused: boolean;
}

/**
 * A single normalised instant of telemetry.
 * `t` is milliseconds since the session started, monotonic within a session.
 */
export interface TelemetryFrame {
  t: number;
  lap: number | null;
  /** Metres travelled since the start/finish line on the current lap. */
  distance: number | null;
  lapDistancePct: number | null;

  speed: number | null; // km/h
  throttle: number | null; // 0..1
  brake: number | null; // 0..1
  steer: number | null; // -1 (full left) .. +1 (full right)
  gear: number | null; // -1 reverse, 0 neutral, 1..8
  rpm: number | null;
  drs: boolean | null;

  ersMode: ErsMode | null;
  ersStoreJoules: number | null;
  ersDeployedThisLap: number | null;

  fuelKg: number | null;
  fuelRemainingLaps: number | null;

  tyreCompound: TyreCompound | null;
  tyreAgeLaps: number | null;
  tyreTempC: Quad | null;
  tyreWearPct: Quad | null;
  brakeTempC: Quad | null;

  worldPos: Vec3 | null;
  /** Heading in radians, derived or supplied. */
  yaw: number | null;

  sector: 1 | 2 | 3 | null;
  /** Race position, 1-based. Null outside race sessions. */
  trackPosition: number | null;

  weather: WeatherKind | null;
  airTempC: number | null;
  trackTempC: number | null;

  flags: FrameFlags;
}

export const EMPTY_FLAGS: FrameFlags = Object.freeze({
  inPit: false,
  offTrack: false,
  lapInvalidated: false,
  drsAllowed: false,
  paused: false,
});

/** Session-scope facts, emitted whenever the adapter learns or changes them. */
export interface SessionDescriptor {
  gameId: GameId;
  gameVersion: string | null;
  platform: PlatformKind | null;
  kind: SessionKind;
  trackRawId: number | null;
  trackId: string | null;
  carRawId: number | null;
  carId: string | null;
  totalLaps: number | null;
  weather: WeatherKind;
  airTempC: number | null;
  trackTempC: number | null;
  assists: Assists;
  inputDevice: InputDevice;
  /** Adapter-stable identity for a game session, used to detect session changes. */
  sessionUid: string;
}

export interface Assists {
  tractionControl: "off" | "medium" | "full" | "unknown";
  abs: boolean | null;
  antiLock: boolean | null;
  racingLine: boolean | null;
  gearbox: "manual" | "manual_suggested" | "auto" | "unknown";
  pitAssist: boolean | null;
  drsAssist: boolean | null;
  ersAssist: boolean | null;
  brakingAssist: "off" | "low" | "medium" | "high" | "unknown";
  dynamicRacingLine: boolean | null;
}

export const UNKNOWN_ASSISTS: Assists = Object.freeze({
  tractionControl: "unknown",
  abs: null,
  antiLock: null,
  racingLine: null,
  gearbox: "unknown",
  pitAssist: null,
  drsAssist: null,
  ersAssist: null,
  brakingAssist: "unknown",
  dynamicRacingLine: null,
});

/** Emitted when the adapter observes a completed lap. */
export interface LapCompletion {
  lapNumber: number;
  lapTimeMs: number | null;
  sector1Ms: number | null;
  sector2Ms: number | null;
  sector3Ms: number | null;
  validity: LapValidity;
  tyreCompound: TyreCompound | null;
  tyreAgeLaps: number | null;
}

/** What a game adapter produces from one raw datagram. */
export interface ParsedPacket {
  kind: string;
  sessionUid: string;
  /** Session-scope updates, if this packet carried any. */
  session?: Partial<SessionDescriptor>;
  /** A partial frame; the normaliser merges partials into a complete frame. */
  frame?: Partial<TelemetryFrame>;
  /** A lap that just finished. */
  lapCompleted?: LapCompletion;
  /** Opponent classification, races only. */
  participants?: ParticipantSnapshot[];
  events?: TelemetryEvent[];
  /** The driver's own result, sent once at the end of a race. */
  raceResult?: RaceResultData;
}

export type RaceResultStatus =
  | "invalid"
  | "inactive"
  | "active"
  | "finished"
  | "dnf"
  | "disqualified"
  | "not_classified"
  | "retired";

/**
 * The driver's own classification from the game's end-of-race packet. `fastestLapInField`
 * is knowable from this one packet alone — it carries every car's best lap, not only the
 * player's — so no correlation with other drivers' separately-uploaded sessions is needed
 * to award a fastest-lap bonus (see ARCHITECTURE-adjacent note in resolvers.ts).
 */
export interface RaceResultData {
  position: number;
  gridPosition: number;
  numLaps: number;
  points: number;
  numPitStops: number;
  resultStatus: RaceResultStatus;
  bestLapTimeMs: number | null;
  totalRaceTimeSec: number | null;
  penaltiesTimeSec: number;
  fastestLapInField: boolean;
  fieldSize: number;
}

export interface ParticipantSnapshot {
  index: number;
  name: string;
  team: string | null;
  isPlayer: boolean;
  position: number | null;
  bestLapMs: number | null;
  currentLap: number | null;
  penaltiesMs: number;
  status: string | null;
}

export type TelemetryEvent =
  | { type: "session_start"; at: number }
  | { type: "session_end"; at: number }
  | { type: "lap_invalidated"; at: number; lap: number }
  | { type: "penalty"; at: number; ms: number; reason: string }
  | { type: "overtake"; at: number; gained: boolean }
  | { type: "pit_entry"; at: number }
  | { type: "pit_exit"; at: number }
  | { type: "flashback"; at: number }
  | { type: "retirement"; at: number };

export interface TrackRef {
  id: string;
  displayName: string;
  lengthM: number;
}

export interface CarRef {
  id: string;
  displayName: string;
}

/**
 * The single extension point for supporting a new game.
 * Implement this, register it, and the rest of the platform works unchanged.
 */
export interface GameAdapter {
  readonly id: GameId;
  readonly displayName: string;
  /** Cheap header fingerprint — must not throw on arbitrary bytes. */
  accepts(buf: Uint8Array): boolean;
  /** Returns null for packets this adapter understands but does not use. */
  parse(buf: Uint8Array): ParsedPacket | null;
  resolveTrack(rawId: number): TrackRef | null;
  resolveCar(rawId: number): CarRef | null;
}
