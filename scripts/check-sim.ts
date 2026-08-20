import { generateLap, DRIVER_PRESETS } from "@apexlab/sim";
import { formatLapTime, MAPPED_TRACK_IDS, getTrackGeometry } from "@apexlab/telemetry-core";

for (const t of MAPPED_TRACK_IDS) {
  const geo = getTrackGeometry(t)!;
  for (const d of ["reference","strong","club","learning"] as const) {
    const lap = generateLap({ trackId: t, driver: DRIVER_PRESETS[d]!, seed: 1 });
    if (!lap) { console.log(t, "FAILED"); continue; }
    const sp = lap.telemetry.channels.speed!;
    let min = Infinity; for (let i=0;i<sp.length;i++) min = Math.min(min, sp[i]!);
    console.log(t.padEnd(14), d.padEnd(10), formatLapTime(lap.lapTimeMs), "top", lap.topSpeedKph, "min", min.toFixed(0), "segs", geo.segments.length);
  }
}
