/**
 * Session and lap resolution.
 *
 * Games do not tell you "a new session started" or "that lap is finished" in any
 * reliable single field — you infer it from transitions. These resolvers own that
 * inference so it exists in exactly one place and is unit-testable without a game.
 */

import type { LapTelemetry } from "./channels";
import { resampleLap } from "./resample";
import type {
  LapCompletion,
  ParsedPacket,
  RaceResultData,
  SessionDescriptor,
  TelemetryFrame,
} from "./types";
import { EMPTY_FLAGS, UNKNOWN_ASSISTS } from "./types";

export interface ResolvedSession {
  sessionUid: string;
  descriptor: SessionDescriptor;
  startedAtMs: number;
}

export interface ResolvedLap {
  lapNumber: number;
  completion: LapCompletion;
  frames: TelemetryFrame[];
  telemetry: LapTelemetry | null;
}

export interface ResolverEvents {
  onSessionStart?(s: ResolvedSession): void;
  onSessionUpdate?(s: ResolvedSession): void;
  onSessionEnd?(uid: string): void;
  onFrame?(f: TelemetryFrame, sessionUid: string): void;
  onLapComplete?(lap: ResolvedLap, sessionUid: string): void;
  /** Fires once, at the end of a race — see RaceResultData's docstring in types.ts. */
  onRaceResult?(result: RaceResultData, sessionUid: string): void;
}

export interface ResolverOptions {
  /** Track length, used to bound the resample grid. */
  trackLengthM?: number;
  gridStepM?: number;
  /** Sessions with no packets for this long are closed. */
  idleTimeoutMs?: number;
  /** Discard laps with fewer frames than this — they are almost always artefacts. */
  minFramesPerLap?: number;
}

const emptyFrame = (t: number): TelemetryFrame => ({
  t,
  lap: null,
  distance: null,
  lapDistancePct: null,
  speed: null,
  throttle: null,
  brake: null,
  steer: null,
  gear: null,
  rpm: null,
  drs: null,
  ersMode: null,
  ersStoreJoules: null,
  ersDeployedThisLap: null,
  fuelKg: null,
  fuelRemainingLaps: null,
  tyreCompound: null,
  tyreAgeLaps: null,
  tyreTempC: null,
  tyreWearPct: null,
  brakeTempC: null,
  worldPos: null,
  yaw: null,
  sector: null,
  trackPosition: null,
  weather: null,
  airTempC: null,
  trackTempC: null,
  flags: { ...EMPTY_FLAGS },
});

/**
 * Merges partial frames from multiple packet types into whole frames, tracks the current
 * session, and cuts laps at the boundaries the adapter reports.
 */
export class TelemetryResolver {
  private session: ResolvedSession | null = null;
  private current: TelemetryFrame;
  private lapFrames: TelemetryFrame[] = [];
  private currentLapNumber: number | null = null;
  private lastPacketAt = 0;

  constructor(
    private readonly events: ResolverEvents = {},
    private readonly opts: ResolverOptions = {},
  ) {
    this.current = emptyFrame(0);
  }

  get sessionUid(): string | null {
    return this.session?.sessionUid ?? null;
  }

  get lapFrameCount(): number {
    return this.lapFrames.length;
  }

  get liveFrame(): TelemetryFrame {
    return this.current;
  }

  /** Feed one parsed packet. `nowMs` is the receive timestamp. */
  ingest(packet: ParsedPacket, nowMs: number = Date.now()): void {
    this.lastPacketAt = nowMs;

    // --- session transitions ------------------------------------------------
    if (!this.session || this.session.sessionUid !== packet.sessionUid) {
      if (this.session) this.closeSession();
      this.session = {
        sessionUid: packet.sessionUid,
        startedAtMs: nowMs,
        descriptor: {
          gameId: packet.session?.gameId ?? "unknown",
          gameVersion: packet.session?.gameVersion ?? null,
          platform: packet.session?.platform ?? null,
          kind: packet.session?.kind ?? "unknown",
          trackRawId: packet.session?.trackRawId ?? null,
          trackId: packet.session?.trackId ?? null,
          carRawId: packet.session?.carRawId ?? null,
          carId: packet.session?.carId ?? null,
          totalLaps: packet.session?.totalLaps ?? null,
          weather: packet.session?.weather ?? "unknown",
          airTempC: packet.session?.airTempC ?? null,
          trackTempC: packet.session?.trackTempC ?? null,
          assists: packet.session?.assists ?? { ...UNKNOWN_ASSISTS },
          inputDevice: packet.session?.inputDevice ?? "unknown",
          sessionUid: packet.sessionUid,
        },
      };
      this.lapFrames = [];
      this.currentLapNumber = null;
      this.current = emptyFrame(0);
      this.events.onSessionStart?.(this.session);
    } else if (packet.session) {
      Object.assign(this.session.descriptor, stripUndefined(packet.session));
      this.events.onSessionUpdate?.(this.session);
    }

    // --- frame merge --------------------------------------------------------
    if (packet.frame) {
      const t = packet.frame.t ?? nowMs - this.session.startedAtMs;
      this.current = { ...this.current, ...stripUndefined(packet.frame), t };
      if (packet.frame.flags) {
        this.current.flags = { ...this.current.flags, ...packet.frame.flags };
      }

      const lapNo = this.current.lap;
      if (lapNo !== null && this.currentLapNumber === null) {
        this.currentLapNumber = lapNo;
      }
      // Distance reset without an explicit completion packet: cut the lap anyway.
      // Skipped when this same packet also carries an explicit completion (below) —
      // otherwise this fires first, empties lapFrames, and the explicit completion
      // that follows finds nothing left to cut, silently discarding the real
      // validity/sector data in favour of the "unverified" fallback.
      if (
        lapNo !== null &&
        this.currentLapNumber !== null &&
        lapNo !== this.currentLapNumber &&
        !packet.lapCompleted
      ) {
        this.cutLap(null);
        this.currentLapNumber = lapNo;
      }

      this.lapFrames.push(this.current);
      this.events.onFrame?.(this.current, this.session.sessionUid);
    }

    // --- explicit lap completion -------------------------------------------
    if (packet.lapCompleted) {
      this.cutLap(packet.lapCompleted);
      this.currentLapNumber = packet.lapCompleted.lapNumber + 1;
    }

    // --- end-of-race classification -----------------------------------------
    if (packet.raceResult) {
      this.events.onRaceResult?.(packet.raceResult, packet.sessionUid);
    }
  }

  /** Call periodically; closes a session that has gone quiet. */
  tick(nowMs: number = Date.now()): void {
    const timeout = this.opts.idleTimeoutMs ?? 60_000;
    if (this.session && nowMs - this.lastPacketAt > timeout) this.closeSession();
  }

  closeSession(): void {
    if (!this.session) return;
    if (this.lapFrames.length > 0) this.cutLap(null);
    this.events.onSessionEnd?.(this.session.sessionUid);
    this.session = null;
    this.lapFrames = [];
    this.currentLapNumber = null;
  }

  private cutLap(completion: LapCompletion | null): void {
    const frames = this.lapFrames;
    this.lapFrames = [];
    if (!this.session) return;

    const minFrames = this.opts.minFramesPerLap ?? 120;
    if (frames.length < minFrames) return;

    const lapNumber = completion?.lapNumber ?? this.currentLapNumber ?? 0;
    const telemetry = resampleLap(frames, {
      gridStepM: this.opts.gridStepM,
      trackLengthM: this.opts.trackLengthM,
    });

    const resolved: ResolvedLap = {
      lapNumber,
      completion:
        completion ??
        ({
          lapNumber,
          lapTimeMs: frames.length ? frames[frames.length - 1]!.t - frames[0]!.t : null,
          sector1Ms: null,
          sector2Ms: null,
          sector3Ms: null,
          validity: frames.some((f) => f.flags.lapInvalidated) ? "invalid" : "unverified",
          tyreCompound: frames[frames.length - 1]?.tyreCompound ?? null,
          tyreAgeLaps: frames[frames.length - 1]?.tyreAgeLaps ?? null,
        } satisfies LapCompletion),
      frames,
      telemetry,
    };
    this.events.onLapComplete?.(resolved, this.session.sessionUid);
  }
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
  return out as Partial<T>;
}

/**
 * Server-side plausibility gate. A bridge is user-controlled software, so a lap is only
 * marked `verified` when its telemetry is internally consistent (ARCHITECTURE §3.6).
 */
export interface VerificationResult {
  verified: boolean;
  failures: string[];
}

export function verifyLap(
  lap: LapTelemetry | null,
  completion: LapCompletion,
  trackLengthM: number | null,
): VerificationResult {
  const failures: string[] = [];

  if (!lap) {
    failures.push("no_telemetry");
    return { verified: false, failures };
  }
  if (completion.lapTimeMs === null || completion.lapTimeMs <= 0) {
    failures.push("no_lap_time");
  }
  const sectors = [completion.sector1Ms, completion.sector2Ms, completion.sector3Ms];
  if (sectors.every((s) => s !== null) && completion.lapTimeMs !== null) {
    const sum = sectors.reduce<number>((a, b) => a + (b ?? 0), 0);
    if (Math.abs(sum - completion.lapTimeMs) > 60) failures.push("sector_sum_mismatch");
  }
  if (trackLengthM !== null && Math.abs(lap.lengthM - trackLengthM) > trackLengthM * 0.05) {
    failures.push("distance_mismatch");
  }

  const speed = lap.channels.speed;
  const t = lap.channels.t;
  if (speed && t) {
    let maxAccel = 0;
    for (let i = 1; i < lap.sampleCount; i++) {
      const dv = (speed[i]! - speed[i - 1]!) / 3.6; // m/s
      const dt = (t[i]! - t[i - 1]!) / 1000;
      if (dt <= 0 || Number.isNaN(dv)) continue;
      maxAccel = Math.max(maxAccel, Math.abs(dv / dt));
    }
    // No F1 car exceeds ~60 m/s² longitudinally, even under maximum braking.
    if (maxAccel > 70) failures.push("implausible_longitudinal_acceleration");
    let maxSpeed = 0;
    for (let i = 0; i < lap.sampleCount; i++) {
      if (!Number.isNaN(speed[i]!)) maxSpeed = Math.max(maxSpeed, speed[i]!);
    }
    if (maxSpeed > 400) failures.push("implausible_top_speed");
  } else {
    failures.push("missing_core_channels");
  }

  return { verified: failures.length === 0, failures };
}
