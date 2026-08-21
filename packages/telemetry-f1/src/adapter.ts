/**
 * F1 24 / F1 25 game adapter.
 *
 * Turns raw datagrams into normalised `ParsedPacket`s. Everything version-specific in
 * APEXLAB lives behind this class.
 */

import {
  UNKNOWN_ASSISTS,
  type Assists,
  type CarRef,
  type GameAdapter,
  type LapCompletion,
  type ParsedPacket,
  type RaceResultData,
  type SessionDescriptor,
  type TelemetryFrame,
  type TrackRef,
  type TyreCompound,
  type WeatherKind,
} from "@apexlab/telemetry-core";
import { TRACKS_BY_ID } from "@apexlab/telemetry-core";

import {
  parseCarStatus,
  parseCarTelemetry,
  parseEvent,
  parseFinalClassification,
  parseLapData,
  parseMotion,
  parseParticipants,
  parseSession,
  readHeader,
  type CarStatus,
  type LapData,
  type SessionData,
} from "./packets";
import { HEADER_SIZE, PACKET_ID, RESULT_STATUS, SUPPORTED_FORMATS, TRACK_IDS } from "./spec";

interface AdapterState {
  sessionUid: string | null;
  session: SessionData | null;
  status: CarStatus | null;
  lap: LapData | null;
  lastLapNum: number | null;
  /** Sector times captured from the final packet of the previous lap. */
  pendingSectors: { s1: number | null; s2: number | null } | null;
  lapInvalidated: boolean;
  sessionStartMs: number;
}

export interface F1AdapterOptions {
  /** Which title this instance reports as. Defaults to inferring from packetFormat. */
  gameId?: string;
  /** Called when a packet's declared layout does not match this adapter's expectations. */
  onDiagnostic?: (d: { code: string; packetId: number; packetFormat: number }) => void;
}

const GAME_BY_FORMAT: Record<number, string> = {
  2023: "f1-23",
  2024: "f1-24",
  2025: "f1-25",
};

export class F1Adapter implements GameAdapter {
  readonly id: string;
  readonly displayName: string;

  private state: AdapterState = {
    sessionUid: null,
    session: null,
    status: null,
    lap: null,
    lastLapNum: null,
    pendingSectors: null,
    lapInvalidated: false,
    sessionStartMs: Date.now(),
  };

  constructor(private readonly opts: F1AdapterOptions = {}) {
    this.id = opts.gameId ?? "f1-25";
    this.displayName = this.id === "f1-24" ? "F1 24" : this.id === "f1-23" ? "F1 23" : "F1 25";
  }

  accepts(buf: Uint8Array): boolean {
    if (buf.byteLength < HEADER_SIZE) return false;
    const format = buf[0]! | (buf[1]! << 8);
    return SUPPORTED_FORMATS.has(format);
  }

  resolveTrack(rawId: number): TrackRef | null {
    const id = TRACK_IDS[rawId];
    if (!id) return null;
    const def = TRACKS_BY_ID.get(id);
    return {
      id,
      displayName: def?.displayName ?? id,
      lengthM: def?.lengthM ?? 0,
    };
  }

  resolveCar(rawId: number): CarRef | null {
    // The F1 titles expose a team id rather than a car id; APEXLAB stores a generic car
    // per season because setup and performance are team-scoped in-game.
    return { id: `f1-team-${rawId}`, displayName: `Team ${rawId}` };
  }

  /** Reset between sessions or when the bridge reconnects. */
  reset(): void {
    this.state = {
      sessionUid: null,
      session: null,
      status: null,
      lap: null,
      lastLapNum: null,
      pendingSectors: null,
      lapInvalidated: false,
      sessionStartMs: Date.now(),
    };
  }

  parse(buf: Uint8Array): ParsedPacket | null {
    const header = readHeader(buf);
    if (!header) return null;

    if (this.state.sessionUid !== header.sessionUid) {
      this.reset();
      this.state.sessionUid = header.sessionUid;
      this.state.sessionStartMs = Date.now() - header.sessionTime * 1000;
    }

    const t = Math.round(header.sessionTime * 1000);
    const base: ParsedPacket = { kind: String(header.packetId), sessionUid: header.sessionUid };

    switch (header.packetId) {
      case PACKET_ID.SESSION: {
        const s = parseSession(header, buf);
        if (!s) return this.diagnose("session_parse_failed", header.packetId, header.packetFormat);
        this.state.session = s;
        return { ...base, session: this.descriptor(header.packetFormat, s) };
      }

      case PACKET_ID.CAR_TELEMETRY: {
        const c = parseCarTelemetry(header, buf);
        if (!c) return this.diagnose("telemetry_parse_failed", header.packetId, header.packetFormat);
        const frame: Partial<TelemetryFrame> = {
          t,
          speed: c.speedKph,
          throttle: clamp01(c.throttle),
          brake: clamp01(c.brake),
          steer: Math.max(-1, Math.min(1, c.steer)),
          gear: c.gear,
          rpm: c.engineRpm,
          drs: c.drs,
          tyreTempC: c.tyreSurfaceTempC,
          brakeTempC: c.brakeTempC,
        };
        return { ...base, frame };
      }

      case PACKET_ID.LAP_DATA: {
        const l = parseLapData(header, buf);
        if (!l) return this.diagnose("layout_mismatch", header.packetId, header.packetFormat);

        const packet: ParsedPacket = {
          ...base,
          frame: {
            t,
            lap: l.currentLapNum,
            distance: l.lapDistanceM >= 0 ? l.lapDistanceM : null,
            lapDistancePct: this.lapPct(l.lapDistanceM),
            sector: l.sector,
            trackPosition: l.carPosition || null,
            flags: {
              inPit: l.pitStatus > 0,
              offTrack: false,
              lapInvalidated: l.currentLapInvalid,
              drsAllowed: this.state.status?.drsAllowed ?? false,
              paused: this.state.session?.gamePaused ?? false,
            },
          },
        };

        if (l.currentLapInvalid) this.state.lapInvalidated = true;

        // A lap completes when the lap counter advances. `lastLapTimeMs` on the first
        // packet of the new lap is the authoritative time for the lap that just ended.
        if (
          this.state.lastLapNum !== null &&
          l.currentLapNum > this.state.lastLapNum &&
          l.lastLapTimeMs > 0
        ) {
          const s1 = this.state.pendingSectors?.s1 ?? null;
          const s2 = this.state.pendingSectors?.s2 ?? null;
          const s3 = s1 !== null && s2 !== null ? l.lastLapTimeMs - s1 - s2 : null;
          const completion: LapCompletion = {
            lapNumber: this.state.lastLapNum,
            lapTimeMs: l.lastLapTimeMs,
            sector1Ms: s1,
            sector2Ms: s2,
            sector3Ms: s3 !== null && s3 > 0 ? s3 : null,
            validity: this.state.lapInvalidated ? "invalid" : "valid",
            tyreCompound: (this.state.status?.visualTyreCompound ?? null) as TyreCompound | null,
            tyreAgeLaps: this.state.status?.tyreAgeLaps ?? null,
          };
          packet.lapCompleted = completion;
          this.state.lapInvalidated = l.currentLapInvalid;
        }

        // Keep the running sector times; they are only complete near the lap's end.
        this.state.pendingSectors = { s1: l.sector1Ms, s2: l.sector2Ms };
        this.state.lastLapNum = l.currentLapNum;
        this.state.lap = l;
        return packet;
      }

      case PACKET_ID.CAR_STATUS: {
        const s = parseCarStatus(header, buf);
        if (!s) return this.diagnose("status_parse_failed", header.packetId, header.packetFormat);
        this.state.status = s;
        return {
          ...base,
          frame: {
            t,
            ersStoreJoules: s.ersStoreJoules,
            ersDeployedThisLap: s.ersDeployedThisLap,
            ersMode: s.ersDeployMode as TelemetryFrame["ersMode"],
            fuelKg: s.fuelInTankKg,
            fuelRemainingLaps: s.fuelRemainingLaps,
            tyreCompound: s.visualTyreCompound as TyreCompound,
            tyreAgeLaps: s.tyreAgeLaps,
          },
          session: { assists: this.assists(s), inputDevice: "unknown" },
        };
      }

      case PACKET_ID.MOTION: {
        const m = parseMotion(header, buf);
        if (!m) return null;
        return {
          ...base,
          frame: { t, worldPos: m.worldPosition, yaw: m.yaw },
        };
      }

      case PACKET_ID.PARTICIPANTS: {
        const p = parseParticipants(header, buf);
        if (!p) return null;
        return {
          ...base,
          participants: p.map((x) => ({
            index: x.index,
            name: x.name,
            team: `Team ${x.teamId}`,
            isPlayer: x.isPlayer,
            position: null,
            bestLapMs: null,
            currentLap: null,
            penaltiesMs: 0,
            status: null,
          })),
        };
      }

      case PACKET_ID.FINAL_CLASSIFICATION: {
        const c = parseFinalClassification(header, buf);
        if (!c) return this.diagnose("layout_mismatch", header.packetId, header.packetFormat);
        const mine = c.cars[header.playerCarIndex];
        if (!mine) return null; // player's own vehicle index absent — nothing to report

        // The packet carries every car's best lap, not only the player's, so "fastest lap
        // in the field" is answerable from this one upload — no cross-referencing another
        // driver's separately-uploaded session is needed (see RaceResultData's docstring).
        let fastestOverall = mine.bestLapTimeMs > 0 ? mine.bestLapTimeMs : Infinity;
        for (const car of c.cars) {
          if (car.bestLapTimeMs > 0 && car.bestLapTimeMs < fastestOverall) fastestOverall = car.bestLapTimeMs;
        }
        const fastestLapInField = mine.bestLapTimeMs > 0 && mine.bestLapTimeMs === fastestOverall;

        return {
          ...base,
          raceResult: {
            position: mine.position,
            gridPosition: mine.gridPosition,
            numLaps: mine.numLaps,
            points: mine.points,
            numPitStops: mine.numPitStops,
            resultStatus: (RESULT_STATUS[mine.resultStatus] ?? "invalid") as RaceResultData["resultStatus"],
            bestLapTimeMs: mine.bestLapTimeMs > 0 ? mine.bestLapTimeMs : null,
            totalRaceTimeSec: mine.totalRaceTimeSec > 0 ? mine.totalRaceTimeSec : null,
            penaltiesTimeSec: mine.penaltiesTimeSec,
            fastestLapInField,
            fieldSize: c.numCars,
          },
        };
      }

      case PACKET_ID.EVENT: {
        const e = parseEvent(header, buf);
        if (!e) return null;
        switch (e.code) {
          case "SSTA":
            return { ...base, events: [{ type: "session_start", at: t }] };
          case "SEND":
            return { ...base, events: [{ type: "session_end", at: t }] };
          case "FLBK":
            return { ...base, events: [{ type: "flashback", at: t }] };
          case "RTMT":
            return { ...base, events: [{ type: "retirement", at: t }] };
          case "PENA":
            return {
              ...base,
              events: [
                { type: "penalty", at: t, ms: (e.penaltySec ?? 0) * 1000, reason: "in-game penalty" },
              ],
            };
          case "OVTK":
            return {
              ...base,
              events: [
                {
                  type: "overtake",
                  at: t,
                  gained: e.overtakingVehicleIdx === header.playerCarIndex,
                },
              ],
            };
          default:
            return null;
        }
      }

      default:
        return null;
    }
  }

  private diagnose(code: string, packetId: number, packetFormat: number): null {
    this.opts.onDiagnostic?.({ code, packetId, packetFormat });
    return null;
  }

  private lapPct(distanceM: number): number | null {
    const len = this.state.session?.trackLengthM;
    if (!len || len <= 0 || distanceM < 0) return null;
    return Math.max(0, Math.min(1, distanceM / len));
  }

  private assists(s: CarStatus): Assists {
    return {
      ...UNKNOWN_ASSISTS,
      tractionControl: s.tractionControl === 0 ? "off" : s.tractionControl === 1 ? "medium" : "full",
      abs: s.antiLockBrakes,
      antiLock: s.antiLockBrakes,
    };
  }

  private descriptor(packetFormat: number, s: SessionData): Partial<SessionDescriptor> {
    return {
      gameId: this.opts.gameId ?? GAME_BY_FORMAT[packetFormat] ?? "f1-25",
      gameVersion: String(packetFormat),
      kind: s.sessionKind as SessionDescriptor["kind"],
      trackRawId: s.trackRawId,
      trackId: s.trackId,
      totalLaps: s.totalLaps || null,
      weather: s.weather as WeatherKind,
      airTempC: s.airTempC,
      trackTempC: s.trackTempC,
    };
  }
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}
