import { describe, expect, it } from "vitest";

import { F1Adapter } from "./adapter";
import {
  finalClassificationEntrySize,
  lapDataLayoutSize,
  parseCarStatus,
  parseCarTelemetry,
  parseEvent,
  parseFinalClassification,
  parseLapData,
  parseMotion,
  parseSession,
  readHeader,
  strideFor,
} from "./packets";
import { HEADER_SIZE, MAX_CARS, PACKET_ID } from "./spec";
import {
  writeCarStatusPacket,
  writeCarTelemetryPacket,
  writeEventPacket,
  writeFinalClassificationPacket,
  writeLapDataPacket,
  writeMotionPacket,
  writeSessionPacket,
  type WriteHeader,
} from "./writer";

const header = (packetId: number, format = 2025): WriteHeader => ({
  packetFormat: format,
  gameYear: format - 2000,
  packetId: packetId as never,
  sessionUid: 1234567890123456789n,
  sessionTime: 12.5,
  frameIdentifier: 42,
  playerCarIndex: 3,
});

describe("header", () => {
  it("reads a well-formed header", () => {
    const buf = writeSessionPacket(header(PACKET_ID.SESSION), {
      weather: 0,
      trackTempC: 30,
      airTempC: 22,
      totalLaps: 5,
      trackLengthM: 4259,
      sessionType: 5,
      trackRawId: 26,
    });
    const h = readHeader(buf)!;
    expect(h.packetFormat).toBe(2025);
    expect(h.packetId).toBe(PACKET_ID.SESSION);
    expect(h.sessionUid).toBe("1234567890123456789");
    expect(h.playerCarIndex).toBe(3);
    expect(Math.round(h.sessionTime * 10)).toBe(125);
  });

  it("rejects buffers that are too short", () => {
    expect(readHeader(new Uint8Array(4))).toBeNull();
  });

  it("rejects unsupported packet formats", () => {
    const buf = writeSessionPacket(header(PACKET_ID.SESSION, 2019), {
      weather: 0,
      trackTempC: 0,
      airTempC: 0,
      totalLaps: 0,
      trackLengthM: 0,
      sessionType: 0,
      trackRawId: 0,
    });
    expect(readHeader(buf)).toBeNull();
  });

  it("never throws on random bytes", () => {
    for (let i = 0; i < 200; i++) {
      const buf = new Uint8Array(Math.floor(Math.random() * 200));
      for (let k = 0; k < buf.length; k++) buf[k] = Math.floor(Math.random() * 256);
      expect(() => readHeader(buf)).not.toThrow();
    }
  });
});

describe("car telemetry", () => {
  it("round-trips every consumed field for the player car", () => {
    const buf = writeCarTelemetryPacket(header(PACKET_ID.CAR_TELEMETRY), {
      speedKph: 287,
      throttle: 1,
      steer: -0.25,
      brake: 0,
      gear: 7,
      engineRpm: 11850,
      drs: true,
      brakeTempC: [401, 402, 403, 404],
      tyreSurfaceTempC: [96, 97, 98, 99],
    });
    const h = readHeader(buf)!;
    expect(strideFor(h, buf)).toBe(60);
    const c = parseCarTelemetry(h, buf)!;
    expect(c.speedKph).toBe(287);
    expect(c.throttle).toBe(1);
    expect(c.brake).toBe(0);
    expect(c.gear).toBe(7);
    expect(c.engineRpm).toBe(11850);
    expect(c.drs).toBe(true);
    expect(c.brakeTempC).toEqual([401, 402, 403, 404]);
    expect(c.tyreSurfaceTempC).toEqual([96, 97, 98, 99]);
    expect(c.steer).toBeCloseTo(-0.25, 5);
  });

  it("reads the player's entry, not car 0", () => {
    const buf = writeCarTelemetryPacket(header(PACKET_ID.CAR_TELEMETRY), {
      speedKph: 199,
      throttle: 0.5,
      steer: 0,
      brake: 0,
      gear: 4,
      engineRpm: 9000,
      drs: false,
    });
    const h = readHeader(buf)!;
    expect(parseCarTelemetry(h, buf)!.speedKph).toBe(199);
    const spoofed = { ...h, playerCarIndex: 0 };
    expect(parseCarTelemetry(spoofed, buf)!.speedKph).toBe(0);
  });
});

describe("lap data", () => {
  const lap = {
    lastLapTimeMs: 71_934,
    currentLapTimeMs: 24_765,
    sector1Ms: 24_402,
    sector2Ms: 25_810,
    lapDistanceM: 1234.5,
    totalDistanceM: 5493.5,
    carPosition: 7,
    currentLapNum: 12,
    sector: 2 as const,
    currentLapInvalid: false,
  };

  it("layout size matches the derived stride for 2024 and 2025", () => {
    for (const format of [2024, 2025]) {
      const buf = writeLapDataPacket(header(PACKET_ID.LAP_DATA, format), lap);
      const h = readHeader(buf)!;
      expect(strideFor(h, buf)).toBe(lapDataLayoutSize(format));
      expect(lapDataLayoutSize(format)).toBe(57);
    }
  });

  it("layout size differs for 2023", () => {
    expect(lapDataLayoutSize(2023)).toBe(50);
  });

  it("round-trips the fields APEXLAB consumes", () => {
    const buf = writeLapDataPacket(header(PACKET_ID.LAP_DATA), lap);
    const h = readHeader(buf)!;
    const l = parseLapData(h, buf)!;
    expect(l.lastLapTimeMs).toBe(71_934);
    expect(l.currentLapTimeMs).toBe(24_765);
    expect(l.sector1Ms).toBe(24_402);
    expect(l.sector2Ms).toBe(25_810);
    expect(l.lapDistanceM).toBeCloseTo(1234.5, 2);
    expect(l.carPosition).toBe(7);
    expect(l.currentLapNum).toBe(12);
    expect(l.sector).toBe(2);
    expect(l.currentLapInvalid).toBe(false);
  });

  it("encodes sector times over a minute using the minutes part", () => {
    const buf = writeLapDataPacket(header(PACKET_ID.LAP_DATA), {
      ...lap,
      sector1Ms: 74_500,
    });
    const h = readHeader(buf)!;
    expect(parseLapData(h, buf)!.sector1Ms).toBe(74_500);
  });

  it("refuses to parse when the stride does not match the declared layout", () => {
    const buf = writeLapDataPacket(header(PACKET_ID.LAP_DATA), lap);
    // Dropping 22 bytes makes the derived stride a clean 56 — a plausible-looking but
    // wrong layout, exactly the case that must be rejected rather than mis-parsed.
    const truncated = buf.subarray(0, buf.byteLength - 22);
    const h = readHeader(truncated)!;
    expect(strideFor(h, truncated)).toBe(56);
    expect(parseLapData(h, truncated)).toBeNull();
  });
});

describe("car status", () => {
  it("round-trips and maps compounds and ERS modes", () => {
    const buf = writeCarStatusPacket(header(PACKET_ID.CAR_STATUS), {
      tractionControl: 0,
      antiLockBrakes: false,
      frontBrakeBias: 58,
      fuelInTankKg: 42.5,
      fuelRemainingLaps: 3.25,
      drsAllowed: true,
      actualTyreCompound: 18,
      visualTyreCompound: 17,
      tyreAgeLaps: 6,
      ersStoreJoules: 3_500_000,
      ersDeployMode: 3,
      ersDeployedThisLap: 1_200_000,
    });
    const h = readHeader(buf)!;
    const s = parseCarStatus(h, buf)!;
    expect(s.fuelInTankKg).toBeCloseTo(42.5, 3);
    expect(s.fuelRemainingLaps).toBeCloseTo(3.25, 3);
    expect(s.drsAllowed).toBe(true);
    expect(s.actualTyreCompound).toBe("medium");
    expect(s.visualTyreCompound).toBe("medium");
    expect(s.tyreAgeLaps).toBe(6);
    expect(s.ersStoreJoules).toBeCloseTo(3_500_000, 0);
    expect(s.ersDeployMode).toBe("overtake");
  });
});

describe("final classification", () => {
  const winner = {
    position: 1,
    numLaps: 30,
    gridPosition: 3,
    points: 25,
    numPitStops: 1,
    resultStatus: 3, // finished
    resultReason: 2, // finished
    bestLapTimeMs: 71_500,
    totalRaceTimeSec: 2145.789,
    penaltiesTimeSec: 0,
    numPenalties: 0,
  };
  const dnf = {
    position: 18,
    numLaps: 12,
    gridPosition: 9,
    points: 0,
    numPitStops: 2,
    resultStatus: 4, // didnotfinish
    resultReason: 8, // mechanical failure
    bestLapTimeMs: 73_100,
    totalRaceTimeSec: 0,
    penaltiesTimeSec: 5,
    numPenalties: 1,
  };

  it("round-trips a field of cars, keyed by vehicle index, on F1 25 (with resultReason)", () => {
    const buf = writeFinalClassificationPacket(header(PACKET_ID.FINAL_CLASSIFICATION, 2025), [
      winner,
      dnf,
    ]);
    const h = readHeader(buf)!;
    const c = parseFinalClassification(h, buf)!;
    expect(c.numCars).toBe(2);
    expect(c.cars).toHaveLength(2);

    expect(c.cars[0]).toMatchObject({ vehicleIdx: 0, position: 1, points: 25, resultStatus: 3, resultReason: 2 });
    expect(c.cars[0]!.bestLapTimeMs).toBe(71_500);
    expect(c.cars[0]!.totalRaceTimeSec).toBeCloseTo(2145.789, 3);

    expect(c.cars[1]).toMatchObject({
      vehicleIdx: 1,
      position: 18,
      resultStatus: 4,
      resultReason: 8,
      numPenalties: 1,
    });
  });

  it("round-trips on F1 24, which has no resultReason field", () => {
    const buf = writeFinalClassificationPacket(header(PACKET_ID.FINAL_CLASSIFICATION, 2024), [winner]);
    const h = readHeader(buf)!;
    const c = parseFinalClassification(h, buf)!;
    // resultReason does not exist on the wire for this format — always reported as 0
    // (invalid) rather than reading the next field's bytes as if it were there.
    expect(c.cars[0]!.resultReason).toBe(0);
    expect(c.cars[0]!.resultStatus).toBe(3);
    expect(c.cars[0]!.points).toBe(25);
    expect(c.cars[0]!.bestLapTimeMs).toBe(71_500);
  });

  it("a 2024 packet is one byte per car shorter than a 2025 packet", () => {
    expect(finalClassificationEntrySize(2024)).toBe(45);
    expect(finalClassificationEntrySize(2023)).toBe(45);
    expect(finalClassificationEntrySize(2025)).toBe(46);
  });

  it("refuses to parse when the stride does not match the declared layout", () => {
    // A 2025-format packet fed to a 2024-format header reads one byte short per car —
    // the exact "plausible-looking but wrong" case the rest of the parser layer rejects.
    const buf = writeFinalClassificationPacket(header(PACKET_ID.FINAL_CLASSIFICATION, 2025), [winner]);
    const wrongFormatHeader = { ...readHeader(buf)!, packetFormat: 2024 };
    expect(parseFinalClassification(wrongFormatHeader, buf)).toBeNull();
  });

  it("rejects a numCars value that could read past the array", () => {
    const buf = writeFinalClassificationPacket(header(PACKET_ID.FINAL_CLASSIFICATION), [winner]);
    buf[HEADER_SIZE] = 250; // corrupt numCars to an impossible value
    const h = readHeader(buf)!;
    expect(parseFinalClassification(h, buf)).toBeNull();
  });
});

describe("motion", () => {
  it("round-trips world position and yaw", () => {
    const buf = writeMotionPacket(header(PACKET_ID.MOTION), [123.5, -4.25, 987.75], 1.5);
    const h = readHeader(buf)!;
    const m = parseMotion(h, buf)!;
    expect(m.worldPosition[0]).toBeCloseTo(123.5, 3);
    expect(m.worldPosition[1]).toBeCloseTo(-4.25, 3);
    expect(m.worldPosition[2]).toBeCloseTo(987.75, 3);
    expect(m.yaw).toBeCloseTo(1.5, 4);
  });
});

describe("session", () => {
  it("maps track and session kind", () => {
    const buf = writeSessionPacket(header(PACKET_ID.SESSION), {
      weather: 2,
      trackTempC: 31,
      airTempC: 21,
      totalLaps: 15,
      trackLengthM: 4259,
      sessionType: 11,
      trackRawId: 26,
    });
    const h = readHeader(buf)!;
    const s = parseSession(h, buf)!;
    expect(s.trackId).toBe("zandvoort");
    expect(s.sessionKind).toBe("race");
    expect(s.weather).toBe("overcast");
    expect(s.trackTempC).toBe(31);
    expect(s.airTempC).toBe(21);
    expect(s.totalLaps).toBe(15);
    expect(s.trackLengthM).toBe(4259);
  });
});

describe("events", () => {
  it("reads the four-character event code", () => {
    const buf = writeEventPacket(header(PACKET_ID.EVENT), "FLBK");
    const h = readHeader(buf)!;
    expect(parseEvent(h, buf)!.code).toBe("FLBK");
  });
});

describe("adapter", () => {
  it("detects a lap completion when the lap counter advances", () => {
    const a = new F1Adapter();
    const h = header(PACKET_ID.LAP_DATA);

    const first = a.parse(
      writeLapDataPacket(h, {
        lastLapTimeMs: 0,
        currentLapTimeMs: 60_000,
        sector1Ms: 24_402,
        sector2Ms: 25_810,
        lapDistanceM: 4000,
        totalDistanceM: 4000,
        carPosition: 1,
        currentLapNum: 1,
        sector: 3,
        currentLapInvalid: false,
      }),
    );
    expect(first?.lapCompleted).toBeUndefined();

    const second = a.parse(
      writeLapDataPacket(h, {
        lastLapTimeMs: 71_934,
        currentLapTimeMs: 500,
        sector1Ms: 0,
        sector2Ms: 0,
        lapDistanceM: 20,
        totalDistanceM: 4279,
        carPosition: 1,
        currentLapNum: 2,
        sector: 1,
        currentLapInvalid: false,
      }),
    );
    expect(second?.lapCompleted).toBeDefined();
    expect(second!.lapCompleted!.lapNumber).toBe(1);
    expect(second!.lapCompleted!.lapTimeMs).toBe(71_934);
    expect(second!.lapCompleted!.sector1Ms).toBe(24_402);
    expect(second!.lapCompleted!.sector2Ms).toBe(25_810);
    expect(second!.lapCompleted!.sector3Ms).toBe(71_934 - 24_402 - 25_810);
    expect(second!.lapCompleted!.validity).toBe("valid");
  });

  it("marks a lap invalid when the game invalidated it at any point", () => {
    const a = new F1Adapter();
    const h = header(PACKET_ID.LAP_DATA);
    a.parse(
      writeLapDataPacket(h, {
        lastLapTimeMs: 0,
        currentLapTimeMs: 10_000,
        sector1Ms: 24_402,
        sector2Ms: 25_810,
        lapDistanceM: 4000,
        totalDistanceM: 4000,
        carPosition: 1,
        currentLapNum: 1,
        sector: 3,
        currentLapInvalid: true,
      }),
    );
    const second = a.parse(
      writeLapDataPacket(h, {
        lastLapTimeMs: 70_000,
        currentLapTimeMs: 100,
        sector1Ms: 0,
        sector2Ms: 0,
        lapDistanceM: 5,
        totalDistanceM: 4264,
        carPosition: 1,
        currentLapNum: 2,
        sector: 1,
        currentLapInvalid: false,
      }),
    );
    expect(second!.lapCompleted!.validity).toBe("invalid");
  });

  it("produces a race result for the player's own vehicle index, with the fastest-lap flag computed across the whole field", () => {
    const a = new F1Adapter();
    const h = header(PACKET_ID.FINAL_CLASSIFICATION); // playerCarIndex: 3

    const cars = [
      { position: 1, numLaps: 30, gridPosition: 2, points: 25, numPitStops: 1, resultStatus: 3, resultReason: 2, bestLapTimeMs: 71_800, totalRaceTimeSec: 2100, penaltiesTimeSec: 0, numPenalties: 0 },
      { position: 2, numLaps: 30, gridPosition: 1, points: 18, numPitStops: 1, resultStatus: 3, resultReason: 2, bestLapTimeMs: 71_600, totalRaceTimeSec: 2103, penaltiesTimeSec: 0, numPenalties: 0 },
      { position: 3, numLaps: 30, gridPosition: 4, points: 15, numPitStops: 2, resultStatus: 3, resultReason: 2, bestLapTimeMs: 71_900, totalRaceTimeSec: 2108, penaltiesTimeSec: 0, numPenalties: 0 },
      // vehicle index 3 — the player. Fastest lap of the field: nobody else dips below 71_600.
      { position: 4, numLaps: 30, gridPosition: 6, points: 12, numPitStops: 1, resultStatus: 3, resultReason: 2, bestLapTimeMs: 71_500, totalRaceTimeSec: 2110, penaltiesTimeSec: 5, numPenalties: 1 },
    ];
    const packet = a.parse(writeFinalClassificationPacket(h, cars));

    expect(packet?.raceResult).toEqual({
      position: 4,
      gridPosition: 6,
      numLaps: 30,
      points: 12,
      numPitStops: 1,
      resultStatus: "finished",
      bestLapTimeMs: 71_500,
      totalRaceTimeSec: 2110,
      penaltiesTimeSec: 5,
      fastestLapInField: true,
      fieldSize: 4,
    });
  });

  it("does not credit the fastest-lap flag when another car in the field was quicker", () => {
    const a = new F1Adapter();
    const h = header(PACKET_ID.FINAL_CLASSIFICATION);
    const cars = [
      { position: 1, numLaps: 30, gridPosition: 1, points: 25, numPitStops: 1, resultStatus: 3, resultReason: 2, bestLapTimeMs: 70_000, totalRaceTimeSec: 2090, penaltiesTimeSec: 0, numPenalties: 0 },
      { position: 2, numLaps: 30, gridPosition: 2, points: 18, numPitStops: 1, resultStatus: 3, resultReason: 2, bestLapTimeMs: 71_000, totalRaceTimeSec: 2095, penaltiesTimeSec: 0, numPenalties: 0 },
      { position: 3, numLaps: 30, gridPosition: 3, points: 15, numPitStops: 1, resultStatus: 3, resultReason: 2, bestLapTimeMs: 71_200, totalRaceTimeSec: 2100, penaltiesTimeSec: 0, numPenalties: 0 },
      { position: 4, numLaps: 30, gridPosition: 4, points: 12, numPitStops: 1, resultStatus: 3, resultReason: 2, bestLapTimeMs: 71_500, totalRaceTimeSec: 2110, penaltiesTimeSec: 0, numPenalties: 0 },
    ];
    const packet = a.parse(writeFinalClassificationPacket(h, cars));
    expect(packet?.raceResult?.fastestLapInField).toBe(false);
  });

  it("maps a DNF's result status and reports no lap time when none was set", () => {
    const a = new F1Adapter();
    const h = header(PACKET_ID.FINAL_CLASSIFICATION);
    const cars = [
      {}, {}, {},
      { position: 20, numLaps: 4, gridPosition: 12, points: 0, numPitStops: 0, resultStatus: 4, resultReason: 8, bestLapTimeMs: 0, totalRaceTimeSec: 0, penaltiesTimeSec: 0, numPenalties: 0 },
    ].map((c) => ({
      position: 0, numLaps: 0, gridPosition: 0, points: 0, numPitStops: 0, resultStatus: 0,
      resultReason: 0, bestLapTimeMs: 0, totalRaceTimeSec: 0, penaltiesTimeSec: 0, numPenalties: 0,
      ...c,
    }));
    const packet = a.parse(writeFinalClassificationPacket(h, cars));
    expect(packet?.raceResult?.resultStatus).toBe("dnf");
    expect(packet?.raceResult?.bestLapTimeMs).toBeNull();
    expect(packet?.raceResult?.totalRaceTimeSec).toBeNull();
  });

  it("accepts only supported packet formats", () => {
    const a = new F1Adapter();
    const good = writeSessionPacket(header(PACKET_ID.SESSION), {
      weather: 0, trackTempC: 0, airTempC: 0, totalLaps: 0,
      trackLengthM: 0, sessionType: 0, trackRawId: 0,
    });
    expect(a.accepts(good)).toBe(true);
    expect(a.accepts(new Uint8Array(HEADER_SIZE))).toBe(false);
  });

  it("resolves Zandvoort from the raw track id", () => {
    const a = new F1Adapter();
    expect(a.resolveTrack(26)?.id).toBe("zandvoort");
    expect(a.resolveTrack(26)?.lengthM).toBe(4259);
    expect(a.resolveTrack(199)).toBeNull();
  });

  it("survives a fuzzed datagram without throwing", () => {
    const a = new F1Adapter();
    for (let i = 0; i < 500; i++) {
      const size = 29 + Math.floor(Math.random() * 1400);
      const buf = new Uint8Array(size);
      for (let k = 0; k < size; k++) buf[k] = Math.floor(Math.random() * 256);
      buf[0] = 0xe9; // 2025 little-endian
      buf[1] = 0x07;
      expect(() => a.parse(buf)).not.toThrow();
    }
  });
});

describe("packet sizes match the published specification", () => {
  it("car telemetry", () => {
    const buf = writeCarTelemetryPacket(header(PACKET_ID.CAR_TELEMETRY), {
      speedKph: 0, throttle: 0, steer: 0, brake: 0, gear: 0, engineRpm: 0, drs: false,
    });
    expect(buf.byteLength).toBe(HEADER_SIZE + MAX_CARS * 60 + 3);
    expect(buf.byteLength).toBe(1352);
  });

  it("car status", () => {
    const buf = writeCarStatusPacket(header(PACKET_ID.CAR_STATUS), {
      tractionControl: 0, antiLockBrakes: false, frontBrakeBias: 0, fuelInTankKg: 0,
      fuelRemainingLaps: 0, drsAllowed: false, actualTyreCompound: 0,
      visualTyreCompound: 0, tyreAgeLaps: 0, ersStoreJoules: 0, ersDeployMode: 0,
      ersDeployedThisLap: 0,
    });
    expect(buf.byteLength).toBe(1239);
  });

  it("motion", () => {
    const buf = writeMotionPacket(header(PACKET_ID.MOTION), [0, 0, 0], 0);
    expect(buf.byteLength).toBe(1349);
  });

  it("lap data (2024/2025)", () => {
    const buf = writeLapDataPacket(header(PACKET_ID.LAP_DATA), {
      lastLapTimeMs: 0, currentLapTimeMs: 0, sector1Ms: 0, sector2Ms: 0,
      lapDistanceM: 0, totalDistanceM: 0, carPosition: 0, currentLapNum: 0,
      sector: 1, currentLapInvalid: false,
    });
    expect(buf.byteLength).toBe(1285);
  });

  it("final classification (2025) — the spec document states 1042 bytes exactly", () => {
    const buf = writeFinalClassificationPacket(header(PACKET_ID.FINAL_CLASSIFICATION, 2025), []);
    expect(buf.byteLength).toBe(HEADER_SIZE + 1 + MAX_CARS * 46);
    expect(buf.byteLength).toBe(1042);
  });

  it("final classification (2024) — one byte shorter per car, no resultReason", () => {
    const buf = writeFinalClassificationPacket(header(PACKET_ID.FINAL_CLASSIFICATION, 2024), []);
    expect(buf.byteLength).toBe(HEADER_SIZE + 1 + MAX_CARS * 45);
    expect(buf.byteLength).toBe(1020);
  });
});
