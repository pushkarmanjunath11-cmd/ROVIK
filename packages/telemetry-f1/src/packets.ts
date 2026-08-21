/**
 * F1 UDP packet parsers.
 *
 * Each parser reads only the player's car entry (plus participants, which needs all of
 * them for race classification). Reading 22 cars × 60 bytes at 60 Hz when 21 of them are
 * discarded is measurable waste on a bridge running alongside a game.
 */

import { Reader } from "./reader";
import {
  ACTUAL_COMPOUND,
  ERS_MODES,
  EXPECTED_STRIDE,
  HEADER_SIZE,
  MAX_CARS,
  PACKET_ID,
  SESSION_KINDS,
  SUPPORTED_FORMATS,
  TRACK_IDS,
  TRAILER_BYTES,
  VISUAL_COMPOUND,
  WEATHER_KINDS,
  type PacketId,
} from "./spec";

export interface F1Header {
  packetFormat: number;
  gameYear: number;
  gameMajorVersion: number;
  gameMinorVersion: number;
  packetVersion: number;
  packetId: PacketId;
  sessionUid: string;
  sessionTime: number;
  frameIdentifier: number;
  overallFrameIdentifier: number;
  playerCarIndex: number;
  secondaryPlayerCarIndex: number;
}

export function readHeader(bytes: Uint8Array): F1Header | null {
  if (bytes.byteLength < HEADER_SIZE) return null;
  try {
    const r = new Reader(bytes);
    const packetFormat = r.u16();
    if (!SUPPORTED_FORMATS.has(packetFormat)) return null;
    const gameYear = r.u8();
    const gameMajorVersion = r.u8();
    const gameMinorVersion = r.u8();
    const packetVersion = r.u8();
    const packetId = r.u8() as PacketId;
    const sessionUid = r.u64().toString();
    const sessionTime = r.f32();
    const frameIdentifier = r.u32();
    const overallFrameIdentifier = r.u32();
    const playerCarIndex = r.u8();
    const secondaryPlayerCarIndex = r.u8();
    return {
      packetFormat,
      gameYear,
      gameMajorVersion,
      gameMinorVersion,
      packetVersion,
      packetId,
      sessionUid,
      sessionTime,
      frameIdentifier,
      overallFrameIdentifier,
      playerCarIndex,
      secondaryPlayerCarIndex,
    };
  } catch {
    return null;
  }
}

/**
 * Derive the per-car entry size from the datagram itself so a title that appends fields
 * does not break ingestion. Falls back to the published constant when the arithmetic
 * does not divide cleanly.
 */
export function strideFor(header: F1Header, bytes: Uint8Array): number | null {
  const trailer = TRAILER_BYTES[header.packetId] ?? 0;
  const body = bytes.byteLength - HEADER_SIZE - trailer;
  const derived = body / MAX_CARS;
  const expected = EXPECTED_STRIDE[header.packetFormat]?.[header.packetId];
  if (Number.isInteger(derived) && derived > 0) return derived;
  return expected ?? null;
}

function playerOffset(header: F1Header, stride: number): number {
  return HEADER_SIZE + header.playerCarIndex * stride;
}

// ------------------------------------------------------------ car telemetry --

export interface CarTelemetry {
  speedKph: number;
  throttle: number;
  steer: number;
  brake: number;
  clutch: number;
  gear: number;
  engineRpm: number;
  drs: boolean;
  brakeTempC: [number, number, number, number];
  tyreSurfaceTempC: [number, number, number, number];
  tyreInnerTempC: [number, number, number, number];
  engineTempC: number;
  tyrePressurePsi: [number, number, number, number];
  surfaceType: [number, number, number, number];
}

export function parseCarTelemetry(header: F1Header, bytes: Uint8Array): CarTelemetry | null {
  const stride = strideFor(header, bytes);
  if (!stride) return null;
  try {
    const r = new Reader(bytes, playerOffset(header, stride));
    const speedKph = r.u16();
    const throttle = r.f32();
    const steer = r.f32();
    const brake = r.f32();
    const clutch = r.u8();
    const gear = r.i8();
    const engineRpm = r.u16();
    const drs = r.u8() === 1;
    r.u8(); // revLightsPercent
    r.u16(); // revLightsBitValue
    const brakeTempC = r.u16s(4) as [number, number, number, number];
    const tyreSurfaceTempC = r.u8s(4) as [number, number, number, number];
    const tyreInnerTempC = r.u8s(4) as [number, number, number, number];
    const engineTempC = r.u16();
    const tyrePressurePsi = r.f32s(4) as [number, number, number, number];
    const surfaceType = r.u8s(4) as [number, number, number, number];
    return {
      speedKph,
      throttle,
      steer,
      brake,
      clutch,
      gear,
      engineRpm,
      drs,
      brakeTempC,
      tyreSurfaceTempC,
      tyreInnerTempC,
      engineTempC,
      tyrePressurePsi,
      surfaceType,
    };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ lap data --

export interface LapData {
  lastLapTimeMs: number;
  currentLapTimeMs: number;
  sector1Ms: number | null;
  sector2Ms: number | null;
  lapDistanceM: number;
  totalDistanceM: number;
  carPosition: number;
  currentLapNum: number;
  pitStatus: number;
  numPitStops: number;
  sector: 1 | 2 | 3;
  currentLapInvalid: boolean;
  penaltiesSec: number;
  gridPosition: number;
  driverStatus: number;
  resultStatus: number;
}

/**
 * Lap data is the packet whose layout has moved most between titles, so it is parsed
 * against a declared layout whose byte size is checked against the stride derived from
 * the datagram. On a mismatch the parser returns null and the adapter records a
 * `layout_mismatch` diagnostic — emitting fields read at the wrong offsets would be far
 * worse than emitting nothing, because wrong telemetry silently corrupts every downstream
 * analysis. `lapDataLayoutSize` is exported so a released title can be validated in CI
 * against a captured datagram.
 */
export function lapDataLayoutSize(packetFormat: number): number {
  // shared prefix: lastLapTime u32 + currentLapTime u32 + 2× (sector u16 + minutes u8)
  let size = 4 + 4 + 3 + 3;
  if (packetFormat >= 2024) {
    size += 3 + 3; // deltaToCarInFront and deltaToRaceLeader each gained a minutes part
  } else {
    size += 2 + 2;
  }
  size += 4 + 4 + 4; // lapDistance, totalDistance, safetyCarDelta
  size += 15; // carPosition … pitLaneTimerActive
  size += 2 + 2 + 1; // pitLaneTimeInLaneInMS, pitStopTimerInMS, pitStopShouldServePen
  if (packetFormat >= 2024) size += 4 + 1; // speedTrapFastestSpeed, speedTrapFastestLap
  return size;
}

export function parseLapData(header: F1Header, bytes: Uint8Array): LapData | null {
  const stride = strideFor(header, bytes);
  if (!stride) return null;
  if (stride !== lapDataLayoutSize(header.packetFormat)) return null;
  try {
    const r = new Reader(bytes, playerOffset(header, stride));
    const lastLapTimeMs = r.u32();
    const currentLapTimeMs = r.u32();
    // F1 23+ splits sector times into a ms part and a minutes part.
    const s1ms = r.u16();
    const s1min = r.u8();
    const s2ms = r.u16();
    const s2min = r.u8();
    if (header.packetFormat >= 2024) {
      r.u16(); // deltaToCarInFront ms
      r.u8(); // deltaToCarInFront minutes
      r.u16(); // deltaToRaceLeader ms
      r.u8(); // deltaToRaceLeader minutes
    } else {
      r.u16(); // deltaToCarInFront ms
      r.u16(); // deltaToRaceLeader ms
    }
    const lapDistanceM = r.f32();
    const totalDistanceM = r.f32();
    r.f32(); // safetyCarDelta
    const carPosition = r.u8();
    const currentLapNum = r.u8();
    const pitStatus = r.u8();
    const numPitStops = r.u8();
    const sectorRaw = r.u8();
    const currentLapInvalid = r.u8() === 1;
    const penaltiesSec = r.u8();
    r.u8(); // totalWarnings
    r.u8(); // cornerCuttingWarnings
    r.u8(); // numUnservedDriveThroughPens
    r.u8(); // numUnservedStopGoPens
    const gridPosition = r.u8();
    const driverStatus = r.u8();
    const resultStatus = r.u8();

    return {
      lastLapTimeMs,
      currentLapTimeMs,
      sector1Ms: s1ms > 0 || s1min > 0 ? s1min * 60_000 + s1ms : null,
      sector2Ms: s2ms > 0 || s2min > 0 ? s2min * 60_000 + s2ms : null,
      lapDistanceM,
      totalDistanceM,
      carPosition,
      currentLapNum,
      pitStatus,
      numPitStops,
      sector: (Math.min(2, Math.max(0, sectorRaw)) + 1) as 1 | 2 | 3,
      currentLapInvalid,
      penaltiesSec,
      gridPosition,
      driverStatus,
      resultStatus,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- car status --

export interface CarStatus {
  tractionControl: number;
  antiLockBrakes: boolean;
  fuelMix: number;
  frontBrakeBias: number;
  pitLimiter: boolean;
  fuelInTankKg: number;
  fuelCapacityKg: number;
  fuelRemainingLaps: number;
  maxRpm: number;
  idleRpm: number;
  maxGears: number;
  drsAllowed: boolean;
  drsActivationDistanceM: number;
  actualTyreCompound: string;
  visualTyreCompound: string;
  tyreAgeLaps: number;
  vehicleFiaFlags: number;
  ersStoreJoules: number;
  ersDeployMode: string;
  ersDeployedThisLap: number;
  networkPaused: boolean;
}

export function parseCarStatus(header: F1Header, bytes: Uint8Array): CarStatus | null {
  const stride = strideFor(header, bytes);
  if (!stride) return null;
  try {
    const r = new Reader(bytes, playerOffset(header, stride));
    const tractionControl = r.u8();
    const antiLockBrakes = r.u8() === 1;
    const fuelMix = r.u8();
    const frontBrakeBias = r.u8();
    const pitLimiter = r.u8() === 1;
    const fuelInTankKg = r.f32();
    const fuelCapacityKg = r.f32();
    const fuelRemainingLaps = r.f32();
    const maxRpm = r.u16();
    const idleRpm = r.u16();
    const maxGears = r.u8();
    const drsAllowed = r.u8() === 1;
    const drsActivationDistanceM = r.u16();
    const actual = r.u8();
    const visual = r.u8();
    const tyreAgeLaps = r.u8();
    const vehicleFiaFlags = r.i8();
    r.f32(); // enginePowerICE
    r.f32(); // enginePowerMGUK
    const ersStoreJoules = r.f32();
    const ersDeployMode = r.u8();
    r.f32(); // ersHarvestedThisLapMGUK
    r.f32(); // ersHarvestedThisLapMGUH
    const ersDeployedThisLap = r.f32();
    const networkPaused = r.u8() === 1;

    return {
      tractionControl,
      antiLockBrakes,
      fuelMix,
      frontBrakeBias,
      pitLimiter,
      fuelInTankKg,
      fuelCapacityKg,
      fuelRemainingLaps,
      maxRpm,
      idleRpm,
      maxGears,
      drsAllowed,
      drsActivationDistanceM,
      actualTyreCompound: ACTUAL_COMPOUND[actual] ?? "unknown",
      visualTyreCompound: VISUAL_COMPOUND[visual] ?? "unknown",
      tyreAgeLaps,
      vehicleFiaFlags,
      ersStoreJoules,
      ersDeployMode: ERS_MODES[ersDeployMode] ?? "none",
      ersDeployedThisLap,
      networkPaused,
    };
  } catch {
    return null;
  }
}

// -------------------------------------------------------------------- motion --

export interface MotionData {
  worldPosition: [number, number, number];
  worldVelocity: [number, number, number];
  gForce: [lateral: number, longitudinal: number, vertical: number];
  yaw: number;
  pitch: number;
  roll: number;
}

export function parseMotion(header: F1Header, bytes: Uint8Array): MotionData | null {
  const stride = strideFor(header, bytes);
  if (!stride) return null;
  try {
    const r = new Reader(bytes, playerOffset(header, stride));
    const worldPosition = r.f32s(3) as [number, number, number];
    const worldVelocity = r.f32s(3) as [number, number, number];
    r.skip(12); // forward + right direction unit vectors, int16 × 6
    const gForce = r.f32s(3) as [number, number, number];
    const yaw = r.f32();
    const pitch = r.f32();
    const roll = r.f32();
    return { worldPosition, worldVelocity, gForce, yaw, pitch, roll };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------- session --

export interface SessionData {
  weather: string;
  trackTempC: number;
  airTempC: number;
  totalLaps: number;
  trackLengthM: number;
  sessionKind: string;
  trackId: string | null;
  trackRawId: number;
  formula: number;
  sessionTimeLeftSec: number;
  sessionDurationSec: number;
  pitSpeedLimitKph: number;
  gamePaused: boolean;
  isSpectating: boolean;
}

/**
 * Only the leading, version-stable portion of the session packet is read. Assist flags
 * live much deeper in the struct at offsets that have moved between titles, so APEXLAB
 * takes traction control and ABS from the car status packet instead, where they have
 * been stable since F1 23.
 */
export function parseSession(header: F1Header, bytes: Uint8Array): SessionData | null {
  try {
    const r = new Reader(bytes, HEADER_SIZE);
    const weather = WEATHER_KINDS[r.u8()] ?? "unknown";
    const trackTempC = r.i8();
    const airTempC = r.i8();
    const totalLaps = r.u8();
    const trackLengthM = r.u16();
    const sessionTypeRaw = r.u8();
    const trackRawId = r.i8();
    const formula = r.u8();
    const sessionTimeLeftSec = r.u16();
    const sessionDurationSec = r.u16();
    const pitSpeedLimitKph = r.u8();
    const gamePaused = r.u8() === 1;
    const isSpectating = r.u8() === 1;
    return {
      weather,
      trackTempC,
      airTempC,
      totalLaps,
      trackLengthM,
      sessionKind: SESSION_KINDS[sessionTypeRaw] ?? "unknown",
      trackId: TRACK_IDS[trackRawId] ?? null,
      trackRawId,
      formula,
      sessionTimeLeftSec,
      sessionDurationSec,
      pitSpeedLimitKph,
      gamePaused,
      isSpectating,
    };
  } catch {
    return null;
  }
}

// -------------------------------------------------------------- participants --

export interface ParticipantData {
  index: number;
  aiControlled: boolean;
  driverId: number;
  teamId: number;
  raceNumber: number;
  name: string;
  isPlayer: boolean;
}

/**
 * Participant entry size differs across titles (the name field was 48 bytes in F1 23 and
 * 32 in F1 24), so the stride is derived from the datagram and the name is read as a
 * NUL-terminated string at its stable offset.
 */
export function parseParticipants(
  header: F1Header,
  bytes: Uint8Array,
): ParticipantData[] | null {
  try {
    const r = new Reader(bytes, HEADER_SIZE);
    const numActiveCars = r.u8();
    const body = bytes.byteLength - HEADER_SIZE - 1;
    const stride = Math.floor(body / MAX_CARS);
    if (stride < 40) return null;

    const out: ParticipantData[] = [];
    for (let i = 0; i < Math.min(numActiveCars, MAX_CARS); i++) {
      const base = HEADER_SIZE + 1 + i * stride;
      const p = new Reader(bytes, base);
      const aiControlled = p.u8() === 1;
      const driverId = p.u8();
      p.u8(); // networkId
      const teamId = p.u8();
      p.u8(); // myTeam
      const raceNumber = p.u8();
      p.u8(); // nationality
      const nameWidth = Math.min(48, stride - 7);
      const name = p.str(nameWidth);
      out.push({
        index: i,
        aiControlled,
        driverId,
        teamId,
        raceNumber,
        name,
        isPlayer: i === header.playerCarIndex,
      });
    }
    return out;
  } catch {
    return null;
  }
}

// --------------------------------------------------------------------- event --

export interface EventData {
  code: string;
  /** Decoded detail for the events APEXLAB acts on; raw bytes are otherwise ignored. */
  penaltySec?: number;
  vehicleIdx?: number;
  lapTimeMs?: number;
  speedKph?: number;
  overtakingVehicleIdx?: number;
  otherVehicleIdx?: number;
}

export function parseEvent(header: F1Header, bytes: Uint8Array): EventData | null {
  try {
    const r = new Reader(bytes, HEADER_SIZE);
    const code = r.str(4);
    const ev: EventData = { code };
    switch (code) {
      case "FTLP":
        ev.vehicleIdx = r.u8();
        ev.lapTimeMs = Math.round(r.f32() * 1000);
        break;
      case "RTMT":
      case "TMPT":
      case "DTSV":
      case "SGSV":
        ev.vehicleIdx = r.u8();
        break;
      case "PENA":
        r.u8(); // penaltyType
        r.u8(); // infringementType
        ev.vehicleIdx = r.u8();
        r.u8(); // otherVehicleIdx
        ev.penaltySec = r.u8();
        break;
      case "SPTP":
        ev.vehicleIdx = r.u8();
        ev.speedKph = r.f32();
        break;
      case "OVTK":
        ev.overtakingVehicleIdx = r.u8();
        ev.otherVehicleIdx = r.u8();
        break;
      default:
        break;
    }
    return ev;
  } catch {
    return null;
  }
}

// --------------------------------------------------------- final classification --

/**
 * m_resultReason was added to this struct in F1 25 (confirmed against the official F1 25
 * UDP specification's "what has changed since last year" changelog); F1 23/24 entries are
 * one byte shorter and have no result reason.
 */
export function finalClassificationEntrySize(packetFormat: number): number {
  let size = 6; // position, numLaps, gridPosition, points, numPitStops, resultStatus
  if (packetFormat >= 2025) size += 1; // resultReason
  size += 4; // bestLapTimeInMS
  size += 8; // totalRaceTime (double)
  size += 3; // penaltiesTime, numPenalties, numTyreStints
  size += 8 + 8 + 8; // tyreStintsActual / Visual / EndLaps, 8 bytes each
  return size;
}

export interface CarClassification {
  vehicleIdx: number;
  position: number;
  numLaps: number;
  gridPosition: number;
  points: number;
  numPitStops: number;
  resultStatus: number;
  /** 0 (invalid) on F1 23/24, which do not send this field. */
  resultReason: number;
  bestLapTimeMs: number;
  totalRaceTimeSec: number;
  penaltiesTimeSec: number;
  numPenalties: number;
}

export interface FinalClassification {
  numCars: number;
  /** Every car the game reported, indexed by vehicle index — not just the player's. */
  cars: CarClassification[];
}

export function parseFinalClassification(
  header: F1Header,
  bytes: Uint8Array,
): FinalClassification | null {
  try {
    const r = new Reader(bytes, HEADER_SIZE);
    const numCars = r.u8();
    if (numCars < 0 || numCars > MAX_CARS) return null;

    const body = bytes.byteLength - HEADER_SIZE - 1;
    const stride = Math.floor(body / MAX_CARS);
    const expected = finalClassificationEntrySize(header.packetFormat);
    // A layout mismatch here means every field after it would be misread — refuse rather
    // than guess (same rule the whole parser layer follows for exactly this reason).
    if (stride !== expected) return null;

    const cars: CarClassification[] = [];
    for (let i = 0; i < numCars; i++) {
      const c = new Reader(bytes, HEADER_SIZE + 1 + i * stride);
      const position = c.u8();
      const numLaps = c.u8();
      const gridPosition = c.u8();
      const points = c.u8();
      const numPitStops = c.u8();
      const resultStatus = c.u8();
      const resultReason = header.packetFormat >= 2025 ? c.u8() : 0;
      const bestLapTimeMs = c.u32();
      const totalRaceTimeSec = c.f64();
      const penaltiesTimeSec = c.u8();
      const numPenalties = c.u8();
      cars.push({
        vehicleIdx: i,
        position,
        numLaps,
        gridPosition,
        points,
        numPitStops,
        resultStatus,
        resultReason,
        bestLapTimeMs,
        totalRaceTimeSec,
        penaltiesTimeSec,
        numPenalties,
      });
    }
    return { numCars, cars };
  } catch {
    return null;
  }
}

export { PACKET_ID };
