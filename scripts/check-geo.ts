import { getTrackGeometry, TRACKS_BY_ID, MAPPED_TRACK_IDS } from "@apexlab/telemetry-core";
for (const id of MAPPED_TRACK_IDS) {
  const g = getTrackGeometry(id)!;
  const n = g.x.length;
  // closure error before correction is not recoverable post-hoc; measure aspect + span
  const w = g.bounds.maxX - g.bounds.minX, h = g.bounds.maxY - g.bounds.minY;
  const straights = g.segments.filter(s => s.kind === 'straight').length;
  const corners = g.segments.filter(s => s.kind !== 'straight').length;
  console.log(id.padEnd(12), "span", w.toFixed(0).padStart(5), h.toFixed(0).padStart(5), "aspect", (w/h).toFixed(2), "segs", corners, "corners /", straights, "straights");
}
