/**
 * Circuit catalogue.
 *
 * Layouts are first-party approximations authored as straight/arc chains (see
 * geometry.ts). Corner names are factual. Lengths and corner counts come from public
 * circuit data. Nothing here is derived from any third party's dataset or artwork.
 */

import {
  buildTrackGeometry,
  type PathElement,
  type TrackGeometry,
} from "./geometry";

export interface TrackDef {
  id: string;
  displayName: string;
  countryCode: string;
  lengthM: number;
  cornerCount: number;
  direction: 1 | -1;
  sector1Pct: number;
  sector2Pct: number;
  /** Reference lap time in ms for a strong player — used only to sanity-check demo data. */
  referenceLapMs: number;
  /**
   * Aerodynamic configuration a driver would realistically run here.
   * 0 = Monza-style low drag, 1 = Monaco-style maximum downforce. Drives both the drag
   * term and the downforce-dependent grip term in the lap simulator.
   */
  aeroLevel: number;
  path?: readonly PathElement[];
}

const S = (length: number, label?: string): PathElement =>
  label ? { type: "straight", length, label } : { type: "straight", length };
const A = (radius: number, angle: number, label: string): PathElement => ({
  type: "arc",
  radius,
  angle,
  label,
});

// ---------------------------------------------------------------- Zandvoort --
const ZANDVOORT: PathElement[] = [
  S(320, "Start/finish straight"),
  A(38, 170, "Turn 1 — Tarzanbocht"),
  S(70),
  A(45, -75, "Turn 2 — Gerlachbocht"),
  S(50),
  A(32, 90, "Turn 3 — Hugenholtzbocht"),
  S(150, "Hunserug"),
  A(150, 30, "Turn 4"),
  S(90),
  A(180, -30, "Turn 5"),
  S(70),
  A(120, 45, "Turn 6"),
  S(110),
  A(90, 60, "Turn 7 — Scheivlak"),
  S(140),
  A(70, -60, "Turn 8"),
  S(80),
  A(60, 80, "Turn 9 — Mastersbocht"),
  S(60),
  A(55, -70, "Turn 10"),
  S(120),
  A(45, 55, "Turn 11 — Hans Ernst"),
  S(70),
  A(50, 30, "Turn 12"),
  S(160),
  A(80, -55, "Turn 13"),
  S(90),
  A(55, 90, "Turn 14 — Arie Luyendyk"),
  S(240),
];

// ------------------------------------------------------------------- Monaco --
const MONACO: PathElement[] = [
  S(240, "Start/finish"),
  A(60, 70, "Sainte Dévote"),
  S(300, "Beau Rivage"),
  A(90, -40, "Massenet"),
  S(60),
  A(70, 55, "Casino"),
  S(90),
  A(45, -60, "Mirabeau Haute"),
  S(70),
  A(14, 175, "Grand Hotel Hairpin"),
  S(60),
  A(40, -45, "Mirabeau Bas"),
  S(50),
  A(35, 80, "Portier"),
  S(200, "Tunnel"),
  A(300, -20, "Tunnel exit"),
  S(180),
  A(30, 60, "Nouvelle Chicane"),
  S(40),
  A(30, -55, "Nouvelle Chicane exit"),
  S(120),
  A(70, 40, "Tabac"),
  S(90),
  A(45, -50, "Swimming Pool entry"),
  S(50),
  A(45, 55, "Swimming Pool exit"),
  S(60),
  A(35, -70, "La Rascasse approach"),
  S(50),
  A(20, 130, "La Rascasse"),
  S(60),
  A(35, 65, "Anthony Noghès"),
  S(150),
];

// -------------------------------------------------------------- Silverstone --
const SILVERSTONE: PathElement[] = [
  S(300, "Start/finish"),
  A(140, 55, "Abbey"),
  S(90),
  A(160, -35, "Farm Curve"),
  S(180),
  A(45, 90, "Village"),
  S(70),
  A(35, 130, "The Loop"),
  S(90),
  A(120, -35, "Aintree"),
  S(420, "Wellington Straight"),
  A(50, 95, "Brooklands"),
  S(80),
  A(60, 110, "Luffield"),
  S(120),
  A(200, 25, "Woodcote"),
  S(300, "National Straight"),
  A(180, 45, "Copse"),
  S(160),
  A(140, -40, "Maggotts"),
  S(60),
  A(120, 55, "Becketts"),
  S(60),
  A(110, -50, "Chapel"),
  S(560, "Hangar Straight"),
  A(90, 75, "Stowe"),
  S(280, "Vale"),
  A(40, -85, "Vale"),
  S(60),
  A(75, 90, "Club"),
  S(240),
];

// ---------------------------------------------------------------------- Spa --
const SPA: PathElement[] = [
  S(200, "Start/finish"),
  A(22, 145, "La Source"),
  S(280),
  A(120, -35, "Eau Rouge"),
  S(60),
  A(140, 60, "Raidillon"),
  S(900, "Kemmel Straight"),
  A(60, 80, "Les Combes"),
  S(60),
  A(55, -75, "Malmedy"),
  S(120),
  A(90, 55, "Bruxelles approach"),
  S(70),
  A(35, 120, "Bruxelles"),
  S(280),
  A(150, -30, "Speaker's Corner"),
  S(160),
  A(110, 70, "Pouhon"),
  S(90),
  A(130, 45, "Pouhon exit"),
  S(220),
  A(60, -60, "Fagnes"),
  S(70),
  A(65, 70, "Campus"),
  S(180),
  A(50, 85, "Stavelot"),
  S(520, "Masta"),
  A(400, -25, "Blanchimont"),
  S(420),
  A(28, 95, "Bus Stop entry"),
  S(50),
  A(28, -90, "Bus Stop exit"),
  S(200),
];

// -------------------------------------------------------------------- Monza --
const MONZA: PathElement[] = [
  S(1100, "Rettifilo Tribune"),
  A(28, 85, "Variante del Rettifilo"),
  S(60),
  A(30, -75, "Rettifilo exit"),
  S(500),
  A(160, 50, "Curva Grande"),
  S(420),
  A(35, -80, "Variante della Roggia"),
  S(60),
  A(35, 70, "Roggia exit"),
  S(200),
  A(90, 75, "Curva di Lesmo 1"),
  S(220),
  A(70, 85, "Curva di Lesmo 2"),
  S(720, "Serraglio"),
  A(40, -70, "Variante Ascari"),
  S(70),
  A(45, 85, "Ascari"),
  S(60),
  A(60, -55, "Ascari exit"),
  S(1100, "Rettifilo Centro"),
  A(90, 100, "Curva Parabolica"),
  S(500),
];

// ------------------------------------------------------------------- Suzuka --
const SUZUKA: PathElement[] = [
  S(400, "Start/finish"),
  A(90, 60, "Turn 1"),
  S(80),
  A(110, 45, "Turn 2"),
  S(120),
  A(180, -35, "S Curves 1"),
  S(70),
  A(150, 40, "S Curves 2"),
  S(70),
  A(150, -40, "S Curves 3"),
  S(70),
  A(140, 45, "S Curves 4"),
  S(90),
  A(120, -50, "Dunlop Curve"),
  S(140),
  A(70, 80, "Degner 1"),
  S(90),
  A(45, 75, "Degner 2"),
  S(280),
  A(18, 165, "Hairpin"),
  S(320),
  A(300, -25, "Spoon approach"),
  S(120),
  A(60, 110, "Spoon"),
  S(1000, "Back straight"),
  A(400, -15, "130R"),
  S(300),
  A(35, 90, "Casio Triangle"),
  S(60),
  A(35, -80, "Casio exit"),
  S(200),
];

export const TRACKS: readonly TrackDef[] = [
  {
    id: "zandvoort",
    displayName: "Zandvoort",
    countryCode: "NL",
    lengthM: 4259,
    cornerCount: 14,
    direction: 1,
    sector1Pct: 0.33,
    sector2Pct: 0.68,
    referenceLapMs: 70_500, aeroLevel: 0.85,
    path: ZANDVOORT,
  },
  {
    id: "monaco",
    displayName: "Monaco",
    countryCode: "MC",
    lengthM: 3337,
    cornerCount: 19,
    direction: 1,
    sector1Pct: 0.31,
    sector2Pct: 0.66,
    referenceLapMs: 71_800, aeroLevel: 1.0,
    path: MONACO,
  },
  {
    id: "silverstone",
    displayName: "Silverstone",
    countryCode: "GB",
    lengthM: 5891,
    cornerCount: 18,
    direction: 1,
    sector1Pct: 0.35,
    sector2Pct: 0.66,
    referenceLapMs: 87_200, aeroLevel: 0.6,
    path: SILVERSTONE,
  },
  {
    id: "spa",
    displayName: "Spa-Francorchamps",
    countryCode: "BE",
    lengthM: 7004,
    cornerCount: 19,
    direction: 1,
    sector1Pct: 0.28,
    sector2Pct: 0.66,
    referenceLapMs: 104_900, aeroLevel: 0.4,
    path: SPA,
  },
  {
    id: "monza",
    displayName: "Monza",
    countryCode: "IT",
    lengthM: 5793,
    cornerCount: 11,
    direction: 1,
    sector1Pct: 0.35,
    sector2Pct: 0.66,
    referenceLapMs: 81_300, aeroLevel: 0.15,
    path: MONZA,
  },
  {
    id: "suzuka",
    displayName: "Suzuka",
    countryCode: "JP",
    lengthM: 5807,
    cornerCount: 18,
    direction: 1,
    sector1Pct: 0.33,
    sector2Pct: 0.68,
    referenceLapMs: 90_100, aeroLevel: 0.7,
    path: SUZUKA,
  },
  // Catalogued for leaderboards and session labelling; geometry lands with the
  // circuit-import tool (admin → tracks). Laps recorded here still store telemetry;
  // only the map and corner names are unavailable until geometry exists.
  { id: "bahrain", displayName: "Bahrain", countryCode: "BH", lengthM: 5412, cornerCount: 15, direction: 1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.55, referenceLapMs: 91_500 },
  { id: "jeddah", displayName: "Jeddah", countryCode: "SA", lengthM: 6174, cornerCount: 27, direction: -1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.35, referenceLapMs: 88_900 },
  { id: "melbourne", displayName: "Melbourne", countryCode: "AU", lengthM: 5278, cornerCount: 14, direction: 1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.6, referenceLapMs: 78_400 },
  { id: "imola", displayName: "Imola", countryCode: "IT", lengthM: 4909, cornerCount: 19, direction: -1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.7, referenceLapMs: 76_800 },
  { id: "barcelona", displayName: "Barcelona", countryCode: "ES", lengthM: 4657, cornerCount: 14, direction: 1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.75, referenceLapMs: 74_600 },
  { id: "montreal", displayName: "Montréal", countryCode: "CA", lengthM: 4361, cornerCount: 14, direction: 1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.45, referenceLapMs: 72_100 },
  { id: "red-bull-ring", displayName: "Red Bull Ring", countryCode: "AT", lengthM: 4318, cornerCount: 10, direction: 1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.5, referenceLapMs: 64_800 },
  { id: "hungaroring", displayName: "Hungaroring", countryCode: "HU", lengthM: 4381, cornerCount: 14, direction: 1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.95, referenceLapMs: 76_200 },
  { id: "baku", displayName: "Baku", countryCode: "AZ", lengthM: 6003, cornerCount: 20, direction: -1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.3, referenceLapMs: 102_400 },
  { id: "singapore", displayName: "Singapore", countryCode: "SG", lengthM: 4940, cornerCount: 19, direction: -1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.95, referenceLapMs: 89_600 },
  { id: "austin", displayName: "Austin", countryCode: "US", lengthM: 5513, cornerCount: 20, direction: -1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.7, referenceLapMs: 94_800 },
  { id: "mexico", displayName: "Mexico City", countryCode: "MX", lengthM: 4304, cornerCount: 17, direction: 1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.9, referenceLapMs: 77_900 },
  { id: "interlagos", displayName: "Interlagos", countryCode: "BR", lengthM: 4309, cornerCount: 15, direction: -1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.65, referenceLapMs: 70_600 },
  { id: "las-vegas", displayName: "Las Vegas", countryCode: "US", lengthM: 6201, cornerCount: 17, direction: -1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.25, referenceLapMs: 94_100 },
  { id: "losail", displayName: "Losail", countryCode: "QA", lengthM: 5419, cornerCount: 16, direction: 1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.7, referenceLapMs: 83_500 },
  { id: "yas-marina", displayName: "Yas Marina", countryCode: "AE", lengthM: 5281, cornerCount: 16, direction: -1, sector1Pct: 0.33, sector2Pct: 0.66, aeroLevel: 0.6, referenceLapMs: 84_200 },
];

export const TRACKS_BY_ID: ReadonlyMap<string, TrackDef> = new Map(
  TRACKS.map((t) => [t.id, t]),
);

/** Tracks that have geometry, i.e. can render a map and do corner attribution. */
export const MAPPED_TRACK_IDS: readonly string[] = TRACKS.filter((t) => t.path).map(
  (t) => t.id,
);

const geometryCache = new Map<string, TrackGeometry>();

/** Built lazily and memoised — building a 7 km centreline is ~7 000 iterations. */
export function getTrackGeometry(trackId: string): TrackGeometry | null {
  const cached = geometryCache.get(trackId);
  if (cached) return cached;
  const def = TRACKS_BY_ID.get(trackId);
  if (!def?.path) return null;
  const geo = buildTrackGeometry(def.path, {
    lengthM: def.lengthM,
    sector1Pct: def.sector1Pct,
    sector2Pct: def.sector2Pct,
    direction: def.direction,
  });
  geometryCache.set(trackId, geo);
  return geo;
}

/** Sector boundaries in metres. */
export function sectorSplits(trackId: string): [number, number] | null {
  const def = TRACKS_BY_ID.get(trackId);
  if (!def) return null;
  return [
    Math.round(def.lengthM * def.sector1Pct),
    Math.round(def.lengthM * def.sector2Pct),
  ];
}
