/**
 * F1 UDP packet *writer*.
 *
 * The inverse of the parsers, used by two things:
 *   • the telemetry simulator, so development and CI never need the actual game
 *   • the parser test suite, so every field is verified by round-trip
 *
 * Keeping the writer beside the parser means a layout change breaks the round-trip test
 * immediately rather than silently corrupting ingested telemetry.
 */

import { HEADER_SIZE, MAX_CARS, PACKET_ID, type PacketId } from "./spec";
import { finalClassificationEntrySize, lapDataLayoutSize } from "./packets";

export interface WriteHeader {
  packetFormat: number;
  gameYear: number;
  packetId: PacketId;
  sessionUid: bigint;
  sessionTime: number;
  frameIdentifier: number;
  playerCarIndex: number;
}

class Writer {
  readonly view: DataView;
  readonly bytes: Uint8Array;
  private off = 0;

  constructor(size: number) {
    this.bytes = new Uint8Array(size);
    this.view = new DataView(this.bytes.buffer);
  }
  get offset(): number {
    return this.off;
  }
  set offset(v: number) {
    this.off = v;
  }
  u8(v: number): this {
    this.view.setUint8(this.off++, v & 0xff);
    return this;
  }
  i8(v: number): this {
    this.view.setInt8(this.off++, v);
    return this;
  }
  u16(v: number): this {
    this.view.setUint16(this.off, v & 0xffff, true);
    this.off += 2;
    return this;
  }
  u32(v: number): this {
    this.view.setUint32(this.off, v >>> 0, true);
    this.off += 4;
    return this;
  }
  u64(v: bigint): this {
    this.view.setBigUint64(this.off, v, true);
    this.off += 8;
    return this;
  }
  f32(v: number): this {
    this.view.setFloat32(this.off, v, true);
    this.off += 4;
    return this;
  }
  f64(v: number): this {
    this.view.setFloat64(this.off, v, true);
    this.off += 8;
    return this;
  }
  /** Writes at most `width` bytes; the buffer is zero-filled, giving NUL termination. */
  str(s: string, width: number): this {
    const enc = new TextEncoder().encode(s).subarray(0, width);
    this.bytes.set(enc, this.off);
    this.off += width;
    return this;
  }
  zeros(n: number): this {
    this.off += n;
    return this;
  }
}

function writeHeader(w: Writer, h: WriteHeader): void {
  w.u16(h.packetFormat)
    .u8(h.gameYear)
    .u8(1) // gameMajorVersion
    .u8(0) // gameMinorVersion
    .u8(1) // packetVersion
    .u8(h.packetId)
    .u64(h.sessionUid)
    .f32(h.sessionTime)
    .u32(h.frameIdentifier)
    .u32(h.frameIdentifier)
    .u8(h.playerCarIndex)
    .u8(255);
}

export interface CarTelemetryInput {
  speedKph: number;
  throttle: number;
  steer: number;
  brake: number;
  gear: number;
  engineRpm: number;
  drs: boolean;
  brakeTempC?: [number, number, number, number];
  tyreSurfaceTempC?: [number, number, number, number];
}

const STRIDE_TELEMETRY = 60;
const STRIDE_STATUS = 55;
const STRIDE_MOTION = 60;

export function writeCarTelemetryPacket(h: WriteHeader, car: CarTelemetryInput): Uint8Array {
  const w = new Writer(HEADER_SIZE + MAX_CARS * STRIDE_TELEMETRY + 3);
  writeHeader(w, { ...h, packetId: PACKET_ID.CAR_TELEMETRY });
  for (let i = 0; i < MAX_CARS; i++) {
    const base = HEADER_SIZE + i * STRIDE_TELEMETRY;
    w.offset = base;
    const isPlayer = i === h.playerCarIndex;
    w.u16(isPlayer ? Math.round(car.speedKph) : 0)
      .f32(isPlayer ? car.throttle : 0)
      .f32(isPlayer ? car.steer : 0)
      .f32(isPlayer ? car.brake : 0)
      .u8(0)
      .i8(isPlayer ? car.gear : 0)
      .u16(isPlayer ? Math.round(car.engineRpm) : 0)
      .u8(isPlayer && car.drs ? 1 : 0)
      .u8(0)
      .u16(0);
    const bt = car.brakeTempC ?? [350, 350, 350, 350];
    for (let k = 0; k < 4; k++) w.u16(isPlayer ? bt[k]! : 0);
    const tt = car.tyreSurfaceTempC ?? [95, 95, 95, 95];
    for (let k = 0; k < 4; k++) w.u8(isPlayer ? tt[k]! : 0);
    for (let k = 0; k < 4; k++) w.u8(isPlayer ? tt[k]! - 5 : 0);
    w.u16(110);
    for (let k = 0; k < 4; k++) w.f32(23.5);
    for (let k = 0; k < 4; k++) w.u8(0);
  }
  w.offset = HEADER_SIZE + MAX_CARS * STRIDE_TELEMETRY;
  w.u8(0).u8(0).i8(car.gear);
  return w.bytes;
}

export interface LapDataInput {
  lastLapTimeMs: number;
  currentLapTimeMs: number;
  sector1Ms: number;
  sector2Ms: number;
  lapDistanceM: number;
  totalDistanceM: number;
  carPosition: number;
  currentLapNum: number;
  sector: 1 | 2 | 3;
  currentLapInvalid: boolean;
  pitStatus?: number;
  gridPosition?: number;
}

export function writeLapDataPacket(h: WriteHeader, lap: LapDataInput): Uint8Array {
  const stride = lapDataLayoutSize(h.packetFormat);
  const w = new Writer(HEADER_SIZE + MAX_CARS * stride + 2);
  writeHeader(w, { ...h, packetId: PACKET_ID.LAP_DATA });
  for (let i = 0; i < MAX_CARS; i++) {
    w.offset = HEADER_SIZE + i * stride;
    const p = i === h.playerCarIndex;
    w.u32(p ? lap.lastLapTimeMs : 0).u32(p ? lap.currentLapTimeMs : 0);
    w.u16(p ? lap.sector1Ms % 60_000 : 0).u8(p ? Math.floor(lap.sector1Ms / 60_000) : 0);
    w.u16(p ? lap.sector2Ms % 60_000 : 0).u8(p ? Math.floor(lap.sector2Ms / 60_000) : 0);
    if (h.packetFormat >= 2024) {
      w.u16(0).u8(0).u16(0).u8(0);
    } else {
      w.u16(0).u16(0);
    }
    w.f32(p ? lap.lapDistanceM : 0)
      .f32(p ? lap.totalDistanceM : 0)
      .f32(0);
    w.u8(p ? lap.carPosition : 0)
      .u8(p ? lap.currentLapNum : 0)
      .u8(lap.pitStatus ?? 0)
      .u8(0)
      .u8(p ? lap.sector - 1 : 0)
      .u8(p && lap.currentLapInvalid ? 1 : 0)
      .u8(0)
      .u8(0)
      .u8(0)
      .u8(0)
      .u8(0)
      .u8(lap.gridPosition ?? 0)
      .u8(1)
      .u8(2)
      .u8(0);
    w.u16(0).u16(0).u8(0);
    if (h.packetFormat >= 2024) w.f32(0).u8(0);
  }
  w.offset = HEADER_SIZE + MAX_CARS * stride;
  w.u8(255).u8(255);
  return w.bytes;
}

export interface CarStatusInput {
  tractionControl: number;
  antiLockBrakes: boolean;
  frontBrakeBias: number;
  fuelInTankKg: number;
  fuelRemainingLaps: number;
  drsAllowed: boolean;
  actualTyreCompound: number;
  visualTyreCompound: number;
  tyreAgeLaps: number;
  ersStoreJoules: number;
  ersDeployMode: number;
  ersDeployedThisLap: number;
}

export function writeCarStatusPacket(h: WriteHeader, st: CarStatusInput): Uint8Array {
  const w = new Writer(HEADER_SIZE + MAX_CARS * STRIDE_STATUS);
  writeHeader(w, { ...h, packetId: PACKET_ID.CAR_STATUS });
  for (let i = 0; i < MAX_CARS; i++) {
    w.offset = HEADER_SIZE + i * STRIDE_STATUS;
    const p = i === h.playerCarIndex;
    w.u8(p ? st.tractionControl : 0)
      .u8(p && st.antiLockBrakes ? 1 : 0)
      .u8(1)
      .u8(p ? st.frontBrakeBias : 58)
      .u8(0)
      .f32(p ? st.fuelInTankKg : 0)
      .f32(110)
      .f32(p ? st.fuelRemainingLaps : 0)
      .u16(13000)
      .u16(3000)
      .u8(8)
      .u8(p && st.drsAllowed ? 1 : 0)
      .u16(0)
      .u8(p ? st.actualTyreCompound : 0)
      .u8(p ? st.visualTyreCompound : 0)
      .u8(p ? st.tyreAgeLaps : 0)
      .i8(0)
      .f32(0)
      .f32(0)
      .f32(p ? st.ersStoreJoules : 0)
      .u8(p ? st.ersDeployMode : 0)
      .f32(0)
      .f32(0)
      .f32(p ? st.ersDeployedThisLap : 0)
      .u8(0);
  }
  return w.bytes;
}

export function writeMotionPacket(
  h: WriteHeader,
  pos: [number, number, number],
  yaw: number,
): Uint8Array {
  const w = new Writer(HEADER_SIZE + MAX_CARS * STRIDE_MOTION);
  writeHeader(w, { ...h, packetId: PACKET_ID.MOTION });
  for (let i = 0; i < MAX_CARS; i++) {
    w.offset = HEADER_SIZE + i * STRIDE_MOTION;
    const p = i === h.playerCarIndex;
    w.f32(p ? pos[0] : 0)
      .f32(p ? pos[1] : 0)
      .f32(p ? pos[2] : 0)
      .f32(0)
      .f32(0)
      .f32(0)
      .zeros(12)
      .f32(0)
      .f32(0)
      .f32(0)
      .f32(p ? yaw : 0)
      .f32(0)
      .f32(0);
  }
  return w.bytes;
}

export interface SessionInput {
  weather: number;
  trackTempC: number;
  airTempC: number;
  totalLaps: number;
  trackLengthM: number;
  sessionType: number;
  trackRawId: number;
}

/**
 * Only the leading, version-stable prefix is written; the remainder is zero-filled to
 * the published packet size. The parser reads only that prefix, so a round trip is exact
 * for every field APEXLAB consumes.
 */
export function writeSessionPacket(h: WriteHeader, s: SessionInput): Uint8Array {
  const size = 753; // F1 24 PacketSessionData; trailing bytes are unread by APEXLAB
  const w = new Writer(size);
  writeHeader(w, { ...h, packetId: PACKET_ID.SESSION });
  w.offset = HEADER_SIZE;
  w.u8(s.weather)
    .i8(s.trackTempC)
    .i8(s.airTempC)
    .u8(s.totalLaps)
    .u16(s.trackLengthM)
    .u8(s.sessionType)
    .i8(s.trackRawId)
    .u8(0)
    .u16(3600)
    .u16(3600)
    .u8(80)
    .u8(0)
    .u8(0);
  return w.bytes;
}

export function writeEventPacket(h: WriteHeader, code: string): Uint8Array {
  const w = new Writer(HEADER_SIZE + 16);
  writeHeader(w, { ...h, packetId: PACKET_ID.EVENT });
  w.offset = HEADER_SIZE;
  w.str(code.padEnd(4, "\0"), 4);
  return w.bytes;
}

export interface FinalClassificationCarInput {
  position: number;
  numLaps: number;
  gridPosition: number;
  points: number;
  numPitStops: number;
  resultStatus: number;
  resultReason: number;
  bestLapTimeMs: number;
  totalRaceTimeSec: number;
  penaltiesTimeSec: number;
  numPenalties: number;
}

/** `cars[i]` is vehicle index `i`; a shorter array leaves the remaining slots zero-filled. */
export function writeFinalClassificationPacket(
  h: WriteHeader,
  cars: readonly FinalClassificationCarInput[],
): Uint8Array {
  const entrySize = finalClassificationEntrySize(h.packetFormat);
  const w = new Writer(HEADER_SIZE + 1 + MAX_CARS * entrySize);
  writeHeader(w, { ...h, packetId: PACKET_ID.FINAL_CLASSIFICATION });
  w.offset = HEADER_SIZE;
  w.u8(cars.length);
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i]!;
    w.offset = HEADER_SIZE + 1 + i * entrySize;
    w.u8(c.position).u8(c.numLaps).u8(c.gridPosition).u8(c.points).u8(c.numPitStops).u8(c.resultStatus);
    if (h.packetFormat >= 2025) w.u8(c.resultReason);
    w.u32(c.bestLapTimeMs).f64(c.totalRaceTimeSec).u8(c.penaltiesTimeSec).u8(c.numPenalties).u8(0);
    w.zeros(8 + 8 + 8); // tyre stint arrays — not read by the parser
  }
  return w.bytes;
}
