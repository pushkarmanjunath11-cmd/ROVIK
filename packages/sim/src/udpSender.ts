/**
 * UDP telemetry emitter.
 *
 * Replays a generated lap as genuine F1-format datagrams so the bridge, the parser and
 * the whole ingest path can be developed and tested without the game running. This is
 * the difference between a telemetry platform you can work on and one you can only work
 * on while sitting at a console.
 */

import { createSocket, type Socket } from "node:dgram";

import { TRACKS_BY_ID, type LapTelemetry } from "@apexlab/telemetry-core";
import {
  PACKET_ID,
  writeCarStatusPacket,
  writeCarTelemetryPacket,
  writeEventPacket,
  writeLapDataPacket,
  writeMotionPacket,
  writeSessionPacket,
  type WriteHeader,
} from "@apexlab/telemetry-f1";

import { generateLap, DRIVER_PRESETS, type DriverProfile } from "./lapModel";

export interface SimOptions {
  trackId: string;
  host: string;
  port: number;
  laps: number;
  rateHz: number;
  driver?: DriverProfile;
  /** Play back faster than real time; 1 = real time. */
  speed?: number;
  packetFormat?: number;
  onLap?: (lapNumber: number, lapTimeMs: number) => void;
  onTick?: (info: { lap: number; distanceM: number; speedKph: number; elapsedMs: number }) => void;
}

const TRACK_RAW_IDS: Record<string, number> = {
  melbourne: 0, bahrain: 3, barcelona: 4, monaco: 5, montreal: 6, silverstone: 7,
  hungaroring: 9, spa: 10, monza: 11, singapore: 12, suzuka: 13, "yas-marina": 14,
  austin: 15, interlagos: 16, "red-bull-ring": 17, mexico: 19, baku: 20,
  zandvoort: 26, imola: 27, jeddah: 29, "las-vegas": 31, losail: 32,
};

export class TelemetrySimulator {
  private socket: Socket | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private frameId = 0;
  /** Counts emitFrame calls, not datagrams — frameId advances 4-5x per tick, so it never
   * lands on a clean multiple of 30 and a SESSION packet would otherwise never go out. */
  private tick = 0;

  constructor(private readonly opts: SimOptions) {}

  async run(): Promise<void> {
    const track = TRACKS_BY_ID.get(this.opts.trackId);
    if (!track) throw new Error(`apexlab/sim: unknown track "${this.opts.trackId}"`);

    this.socket = createSocket("udp4");
    const sessionUid = BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000));
    const packetFormat = this.opts.packetFormat ?? 2025;
    const speed = this.opts.speed ?? 1;
    const dtMs = 1000 / this.opts.rateHz;

    const header = (packetId: number, sessionTime: number): WriteHeader => ({
      packetFormat,
      gameYear: packetFormat - 2000,
      packetId: packetId as never,
      sessionUid,
      sessionTime,
      frameIdentifier: this.frameId++,
      playerCarIndex: 0,
    });

    this.send(
      writeEventPacket(header(PACKET_ID.EVENT, 0), "SSTA"),
    );

    let sessionTimeMs = 0;
    let totalDistanceM = 0;
    let lastLapTimeMs = 0;

    for (let lapNumber = 1; lapNumber <= this.opts.laps && !this.stopped; lapNumber++) {
      const lap = generateLap({
        trackId: this.opts.trackId,
        driver: this.opts.driver ?? DRIVER_PRESETS.strong!,
        seed: lapNumber * 7919,
        fuelKg: Math.max(2, 20 - lapNumber * 1.6),
        tyreWear: Math.min(0.9, lapNumber * 0.06),
      });
      if (!lap) throw new Error("apexlab/sim: lap generation failed");

      const tel = lap.telemetry;
      const tArr = tel.channels.t!;
      let cursor = 0;
      let lapElapsed = 0;

      while (lapElapsed <= lap.lapTimeMs && !this.stopped) {
        while (cursor < tel.sampleCount - 1 && tArr[cursor + 1]! < lapElapsed) cursor++;

        const sessionTimeSec = sessionTimeMs / 1000;
        this.emitFrame(header, sessionTimeSec, {
          tel,
          index: cursor,
          lapNumber,
          lapElapsed,
          lastLapTimeMs,
          totalDistanceM: totalDistanceM + cursor,
          track,
          sector1Ms: cursor * 1 >= sectorSplit(track, 1) ? lap.sector1Ms : 0,
          sector2Ms: cursor * 1 >= sectorSplit(track, 2) ? lap.sector2Ms : 0,
          sector: cursor < sectorSplit(track, 1) ? 1 : cursor < sectorSplit(track, 2) ? 2 : 3,
        });

        this.opts.onTick?.({
          lap: lapNumber,
          distanceM: cursor,
          speedKph: tel.channels.speed?.[cursor] ?? 0,
          elapsedMs: sessionTimeMs,
        });

        lapElapsed += dtMs;
        sessionTimeMs += dtMs;
        if (speed > 0) await sleep(dtMs / speed);
      }

      lastLapTimeMs = lap.lapTimeMs;
      totalDistanceM += tel.sampleCount;
      this.opts.onLap?.(lapNumber, lap.lapTimeMs);
    }

    this.send(writeEventPacket(header(PACKET_ID.EVENT, sessionTimeMs / 1000), "SEND"));
    this.close();
  }

  stop(): void {
    this.stopped = true;
    this.close();
  }

  private close(): void {
    if (this.timer) clearTimeout(this.timer);
    this.socket?.close();
    this.socket = null;
  }

  private emitFrame(
    header: (packetId: number, sessionTime: number) => WriteHeader,
    sessionTimeSec: number,
    ctx: {
      tel: LapTelemetry;
      index: number;
      lapNumber: number;
      lapElapsed: number;
      lastLapTimeMs: number;
      totalDistanceM: number;
      track: { id: string; lengthM: number };
      sector1Ms: number;
      sector2Ms: number;
      sector: 1 | 2 | 3;
    },
  ): void {
    const { tel, index } = ctx;
    const ch = tel.channels;

    this.send(
      writeCarTelemetryPacket(header(PACKET_ID.CAR_TELEMETRY, sessionTimeSec), {
        speedKph: ch.speed?.[index] ?? 0,
        throttle: ch.throttle?.[index] ?? 0,
        steer: ch.steer?.[index] ?? 0,
        brake: ch.brake?.[index] ?? 0,
        gear: Math.round(ch.gear?.[index] ?? 1),
        engineRpm: Math.round(ch.rpm?.[index] ?? 0),
        drs: (ch.drs?.[index] ?? 0) > 0.5,
      }),
    );

    this.send(
      writeLapDataPacket(header(PACKET_ID.LAP_DATA, sessionTimeSec), {
        lastLapTimeMs: ctx.lastLapTimeMs,
        currentLapTimeMs: Math.round(ctx.lapElapsed),
        sector1Ms: ctx.sector1Ms,
        sector2Ms: ctx.sector2Ms,
        lapDistanceM: index,
        totalDistanceM: ctx.totalDistanceM,
        carPosition: 1,
        currentLapNum: ctx.lapNumber,
        sector: ctx.sector,
        currentLapInvalid: false,
      }),
    );

    this.send(
      writeCarStatusPacket(header(PACKET_ID.CAR_STATUS, sessionTimeSec), {
        tractionControl: 0,
        antiLockBrakes: false,
        frontBrakeBias: 58,
        fuelInTankKg: ch.fuel?.[index] ?? 10,
        fuelRemainingLaps: 4,
        drsAllowed: (ch.drs?.[index] ?? 0) > 0.5,
        actualTyreCompound: 18,
        visualTyreCompound: 17,
        tyreAgeLaps: ctx.lapNumber,
        ersStoreJoules: ch.ersStore?.[index] ?? 0,
        ersDeployMode: 1,
        ersDeployedThisLap: 0,
      }),
    );

    this.send(
      writeMotionPacket(
        header(PACKET_ID.MOTION, sessionTimeSec),
        [ch.x?.[index] ?? 0, 0, ch.y?.[index] ?? 0],
        0,
      ),
    );

    // The session packet only needs to arrive occasionally.
    this.tick += 1;
    if (this.tick === 1 || this.tick % 30 === 0) {
      this.send(
        writeSessionPacket(header(PACKET_ID.SESSION, sessionTimeSec), {
          weather: 0,
          trackTempC: 32,
          airTempC: 22,
          totalLaps: 0,
          trackLengthM: ctx.track.lengthM,
          sessionType: 14, // time trial
          trackRawId: TRACK_RAW_IDS[ctx.track.id] ?? 26,
        }),
      );
    }
  }

  private send(bytes: Uint8Array): void {
    this.socket?.send(bytes, this.opts.port, this.opts.host, () => {});
  }
}

function sectorSplit(track: { lengthM: number }, sector: 1 | 2): number {
  return sector === 1 ? Math.round(track.lengthM * 0.33) : Math.round(track.lengthM * 0.66);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
