import { writeFileSync } from "node:fs";
import { getTrackGeometry, MAPPED_TRACK_IDS, TRACKS_BY_ID } from "@apexlab/telemetry-core";

const cells = MAPPED_TRACK_IDS.map((id) => {
  const g = getTrackGeometry(id)!;
  const { minX, maxX, minY, maxY } = g.bounds;
  const w = maxX - minX, h = maxY - minY;
  const scale = 260 / Math.max(w, h);
  const pts: string[] = [];
  for (let i = 0; i < g.x.length; i += 4) {
    pts.push(`${((g.x[i]! - minX) * scale).toFixed(1)},${((maxY - g.y[i]!) * scale).toFixed(1)}`);
  }
  return `<div style="width:300px"><svg width="300" height="300" viewBox="-20 -20 300 300"><polyline points="${pts.join(" ")}" fill="none" stroke="#e9a227" stroke-width="4" stroke-linejoin="round"/></svg><p style="font:12px monospace;color:#ccc;text-align:center">${TRACKS_BY_ID.get(id)!.displayName}</p></div>`;
});
writeFileSync("/tmp/tracks.html", `<body style="background:#0a0c0f;display:flex;flex-wrap:wrap;gap:8px">${cells.join("")}</body>`);
console.log("written");
