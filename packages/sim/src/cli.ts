#!/usr/bin/env tsx
/**
 * APEXLAB telemetry simulator.
 *
 *   pnpm sim --track zandvoort --port 20777 --laps 5
 *
 * Emits real F1-format UDP datagrams to the given host/port, exactly as the game would.
 * Point the bridge at the same port and the entire ingest path runs without a game.
 */

import { MAPPED_TRACK_IDS, formatLapTime } from "@apexlab/telemetry-core";

import { DRIVER_PRESETS, type DriverProfile } from "./lapModel";
import { TelemetrySimulator } from "./udpSender";

interface Args {
  track: string;
  host: string;
  port: number;
  laps: number;
  rate: number;
  driver: keyof typeof DRIVER_PRESETS;
  speed: number;
  format: number;
}

function parseArgs(argv: string[]): Args {
  const out: Args = {
    track: "zandvoort",
    host: "127.0.0.1",
    port: 20777,
    laps: 5,
    rate: 60,
    driver: "strong",
    speed: 1,
    format: 2025,
  };
  for (let i = 0; i < argv.length; i++) {
    const [key, inline] = argv[i]!.replace(/^--/, "").split("=");
    const value = inline ?? argv[++i];
    if (value === undefined) continue;
    switch (key) {
      case "track": out.track = value; break;
      case "host": out.host = value; break;
      case "port": out.port = Number(value); break;
      case "laps": out.laps = Number(value); break;
      case "rate": out.rate = Number(value); break;
      case "driver": out.driver = value as Args["driver"]; break;
      case "speed": out.speed = Number(value); break;
      case "format": out.format = Number(value); break;
      default: break;
    }
  }
  return out;
}

function usage(): void {
  console.log(`
APEXLAB telemetry simulator

  --track <id>     circuit to drive        (default zandvoort)
  --host <ip>      destination host        (default 127.0.0.1)
  --port <n>       destination UDP port    (default 20777)
  --laps <n>       laps to emit            (default 5)
  --rate <hz>      packet rate             (default 60)
  --driver <name>  ${Object.keys(DRIVER_PRESETS).join(" | ")}
  --speed <x>      playback multiplier     (default 1 = real time)
  --format <year>  packet format 2023-2025 (default 2025)

Circuits with geometry: ${MAPPED_TRACK_IDS.join(", ")}
`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    usage();
    return;
  }
  const args = parseArgs(argv);
  const driver: DriverProfile = DRIVER_PRESETS[args.driver] ?? DRIVER_PRESETS.strong!;

  if (!MAPPED_TRACK_IDS.includes(args.track)) {
    console.error(`Unknown circuit "${args.track}".`);
    console.error(`Available: ${MAPPED_TRACK_IDS.join(", ")}`);
    process.exitCode = 1;
    return;
  }

  console.log(
    `APEXLAB simulator → ${args.host}:${args.port}  ·  ${args.track}  ·  ${args.laps} laps  ·  ${args.rate} Hz  ·  ${args.driver}`,
  );
  console.log("Synthetic telemetry. Not a recorded lap.\n");

  const sim = new TelemetrySimulator({
    trackId: args.track,
    host: args.host,
    port: args.port,
    laps: args.laps,
    rateHz: args.rate,
    driver,
    speed: args.speed,
    packetFormat: args.format,
    onLap: (n, ms) => console.log(`  lap ${String(n).padStart(2)}  ${formatLapTime(ms)}`),
  });

  const stop = () => {
    console.log("\nStopping simulator.");
    sim.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  await sim.run();
  console.log("\nDone.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
