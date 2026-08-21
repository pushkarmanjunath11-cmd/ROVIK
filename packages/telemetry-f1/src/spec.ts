/**
 * F1 UDP specification constants.
 *
 * Codemasters/EA publish a packet specification per title. Structures are mostly stable
 * across F1 23 → F1 25 but per-entry sizes do change, so every parser here:
 *
 *   1. reads the header, which has been stable since F1 23 (29 bytes)
 *   2. derives the per-car stride from the datagram length rather than trusting a
 *      hard-coded constant, and cross-checks it against the expected value
 *   3. reads only fields whose offsets are stable within the entry
 *
 * That means a point release which appends fields to the end of a struct does not break
 * ingestion — it just means the appended fields are not read until an adapter is updated.
 */

export const HEADER_SIZE = 29;

export const PACKET_ID = {
  MOTION: 0,
  SESSION: 1,
  LAP_DATA: 2,
  EVENT: 3,
  PARTICIPANTS: 4,
  CAR_SETUPS: 5,
  CAR_TELEMETRY: 6,
  CAR_STATUS: 7,
  FINAL_CLASSIFICATION: 8,
  LOBBY_INFO: 9,
  CAR_DAMAGE: 10,
  SESSION_HISTORY: 11,
  TYRE_SETS: 12,
  MOTION_EX: 13,
  TIME_TRIAL: 14,
  LAP_POSITIONS: 15,
} as const;

export type PacketId = (typeof PACKET_ID)[keyof typeof PACKET_ID];

export const MAX_CARS = 22;

/** Packet formats this adapter accepts. */
export const SUPPORTED_FORMATS = new Set([2023, 2024, 2025]);

/**
 * Expected per-car entry sizes. Used as a cross-check, not as the source of truth —
 * see the note at the top of this file.
 */
export const EXPECTED_STRIDE: Record<number, Partial<Record<PacketId, number>>> = {
  2023: {
    [PACKET_ID.MOTION]: 60,
    [PACKET_ID.LAP_DATA]: 50,
    [PACKET_ID.CAR_TELEMETRY]: 60,
    [PACKET_ID.CAR_STATUS]: 55,
  },
  2024: {
    [PACKET_ID.MOTION]: 60,
    [PACKET_ID.LAP_DATA]: 57,
    [PACKET_ID.CAR_TELEMETRY]: 60,
    [PACKET_ID.CAR_STATUS]: 55,
  },
  2025: {
    [PACKET_ID.MOTION]: 60,
    [PACKET_ID.LAP_DATA]: 57,
    [PACKET_ID.CAR_TELEMETRY]: 60,
    [PACKET_ID.CAR_STATUS]: 55,
  },
};

/** Trailing bytes after the per-car array, which must be excluded from the stride calc. */
export const TRAILER_BYTES: Partial<Record<PacketId, number>> = {
  [PACKET_ID.CAR_TELEMETRY]: 3, // mfdPanelIndex, mfdPanelIndexSecondary, suggestedGear
  [PACKET_ID.LAP_DATA]: 2, // timeTrialPBCarIdx, timeTrialRivalCarIdx
  [PACKET_ID.MOTION]: 0,
  [PACKET_ID.CAR_STATUS]: 0,
};

/** Codemasters track ids → APEXLAB canonical track ids. */
export const TRACK_IDS: Readonly<Record<number, string>> = {
  0: "melbourne",
  1: "paul-ricard",
  2: "shanghai",
  3: "bahrain",
  4: "barcelona",
  5: "monaco",
  6: "montreal",
  7: "silverstone",
  8: "hockenheim",
  9: "hungaroring",
  10: "spa",
  11: "monza",
  12: "singapore",
  13: "suzuka",
  14: "yas-marina",
  15: "austin",
  16: "interlagos",
  17: "red-bull-ring",
  18: "sochi",
  19: "mexico",
  20: "baku",
  21: "bahrain-short",
  22: "silverstone-short",
  23: "austin-short",
  24: "suzuka-short",
  25: "hanoi",
  26: "zandvoort",
  27: "imola",
  28: "portimao",
  29: "jeddah",
  30: "miami",
  31: "las-vegas",
  32: "losail",
};

/** Session type → APEXLAB session kind. */
export const SESSION_KINDS: Readonly<Record<number, string>> = {
  0: "unknown",
  1: "practice",
  2: "practice",
  3: "practice",
  4: "practice",
  5: "practice",
  6: "qualifying",
  7: "qualifying",
  8: "qualifying",
  9: "qualifying",
  10: "qualifying",
  11: "race",
  12: "race",
  13: "race",
  14: "time_trial",
  15: "sprint",
  16: "sprint",
  17: "sprint",
  18: "sprint",
  19: "sprint",
};

export const WEATHER_KINDS: Readonly<Record<number, string>> = {
  0: "clear",
  1: "light_cloud",
  2: "overcast",
  3: "light_rain",
  4: "heavy_rain",
  5: "storm",
};

/** m_actualTyreCompound → canonical compound. */
export const ACTUAL_COMPOUND: Readonly<Record<number, string>> = {
  7: "intermediate",
  8: "wet",
  9: "hard", // classic dry
  10: "wet", // classic wet
  11: "soft", // F2 super soft
  12: "soft",
  13: "medium",
  14: "hard",
  15: "wet",
  16: "soft", // C5
  17: "soft", // C4
  18: "medium", // C3
  19: "hard", // C2
  20: "hard", // C1
  21: "hard", // C0
};

/** m_visualTyreCompound → what the player sees on the sidewall. */
export const VISUAL_COMPOUND: Readonly<Record<number, string>> = {
  7: "intermediate",
  8: "wet",
  16: "soft",
  17: "medium",
  18: "hard",
  19: "soft",
  20: "medium",
  21: "hard",
};

/** m_resultStatus on the Final Classification packet. */
export const RESULT_STATUS: Readonly<Record<number, string>> = {
  0: "invalid",
  1: "inactive",
  2: "active",
  3: "finished",
  4: "dnf",
  5: "disqualified",
  6: "not_classified",
  7: "retired",
};

export const ERS_MODES: Readonly<Record<number, string>> = {
  0: "none",
  1: "medium",
  2: "hotlap",
  3: "overtake",
};

export const EVENT_CODES = {
  SESSION_STARTED: "SSTA",
  SESSION_ENDED: "SEND",
  FASTEST_LAP: "FTLP",
  RETIREMENT: "RTMT",
  DRS_ENABLED: "DRSE",
  DRS_DISABLED: "DRSD",
  TEAMMATE_IN_PITS: "TMPT",
  CHEQUERED_FLAG: "CHQF",
  RACE_WINNER: "RCWN",
  PENALTY_ISSUED: "PENA",
  SPEED_TRAP: "SPTP",
  START_LIGHTS: "STLG",
  LIGHTS_OUT: "LGOT",
  DRIVE_THROUGH_SERVED: "DTSV",
  STOP_GO_SERVED: "SGSV",
  FLASHBACK: "FLBK",
  BUTTON_STATUS: "BUTN",
  RED_FLAG: "RDFL",
  OVERTAKE: "OVTK",
  SAFETY_CAR: "SCAR",
  COLLISION: "COLL",
} as const;
