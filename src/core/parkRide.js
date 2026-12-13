import { Core } from "./geo.js";
import pilot from "../data/parkRidePilot.json" with { type: "json" };

// Pilot policy. The age of the HTTP response never refreshes the measurement.
export const PARK_RIDE_MAX_AGE_MS = 15 * 60_000;

const ISTANBUL_OFFSET_MS = 3 * 60 * 60_000;
// Accept a source clock slightly ahead of the device clock; the age is clamped to zero.
const CLOCK_SKEW_MS = 120_000;
const availabilityOrder = { available: 0, unknown: 1, stale: 2, full: 3, closed: 4 };

function sourceTimeMs(value) {
  // ParkDetay uses Istanbul wall time. Validate the calendar before applying UTC+3.
  if (typeof value !== "string") return null;
  const match = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [day, month, year, hour, minute, second] = match.slice(1).map(Number);
  if (year < 2017 || month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  const wallTime = Date.UTC(year, month - 1, day, hour, minute, second);
  if (new Date(wallTime).getUTCDate() !== day) return null;
  return wallTime - ISTANBUL_OFFSET_MS;
}

function uniqueRowsByParkId(rows) {
  const byId = new Map();
  if (!Array.isArray(rows)) return byId;
  for (const row of rows) {
    if (!Number.isSafeInteger(row?.parkID) || row.parkID <= 0) continue;
    byId.set(row.parkID, byId.has(row.parkID) ? null : row);
  }
  return byId;
}

function occupancyFor(detail, nowMs) {
  const { capacity, emptyCapacity, updateDate } = detail ?? {};
  const observedAtMs = sourceTimeMs(updateDate);
  if (observedAtMs === null || observedAtMs > nowMs + CLOCK_SKEW_MS ||
      !Number.isSafeInteger(capacity) || capacity <= 0 ||
      !Number.isSafeInteger(emptyCapacity) || emptyCapacity < 0 || emptyCapacity > capacity) {
    return { status: "unknown" };
  }

  const ageMs = Math.max(0, nowMs - observedAtMs);
  return {
    status: ageMs > PARK_RIDE_MAX_AGE_MS ? "stale" : "fresh",
    observedAt: new Date(observedAtMs).toISOString(),
    ageMs,
    capacity,
    emptySpaces: emptyCapacity,
  };
}

function withinWorkHours(workHours, nowMs) {
  if (workHours === "24 Saat") return true;
  if (typeof workHours !== "string") return false;
  const match = /^([01]\d|2[0-3]):([0-5]\d)\s*-\s*([01]\d|2[0-3]):([0-5]\d)$/.exec(workHours);
  if (!match) return false;
  const [startHour, startMinute, endHour, endMinute] = match.slice(1).map(Number);
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  const local = new Date(nowMs + ISTANBUL_OFFSET_MS);
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  return start <= end ? minute >= start && minute < end : minute >= start || minute < end;
}

function availabilityFor(listRow, listIsRecent, detail, occupancy, nowMs) {
  if (listIsRecent && listRow?.isOpen === 0) return "closed";
  if (occupancy.status !== "fresh") return occupancy.status;
  if (!listIsRecent || listRow?.isOpen !== 1 ||
      listRow.capacity !== occupancy.capacity || listRow.emptyCapacity !== occupancy.emptySpaces ||
      !withinWorkHours(listRow.workHours, nowMs) || !withinWorkHours(detail.workHours, nowMs)) {
    return "unknown";
  }
  return occupancy.emptySpaces === 0 ? "full" : "available";
}

function validOrigin(origin) {
  return Core.gecerliKonum(origin) && Math.abs(origin.lat) <= 90 && Math.abs(origin.lon) <= 180;
}

/**
 * Build rail-transfer candidates from the curated pilot and raw İBB API rows.
 * Pass listFetchedAtMs only for a Park response with a known acquisition time.
 * Preserve that time across cache reads. ParkDetay rows retain their own updateDate.
 * Ranking uses reported availability, optional straight-line proximity, then park ID.
 */
export function buildParkRideCandidates({
  parkRows = [],
  detailRows = [],
  listFetchedAtMs,
  origin,
  nowMs = Date.now(),
} = {}) {
  if (!Number.isFinite(nowMs)) throw new TypeError("nowMs must be epoch milliseconds");
  const listById = uniqueRowsByParkId(parkRows);
  const detailById = uniqueRowsByParkId(detailRows);
  const listIsRecent = Number.isFinite(listFetchedAtMs) &&
    listFetchedAtMs <= nowMs && nowMs - listFetchedAtMs <= PARK_RIDE_MAX_AGE_MS;
  const hasOrigin = validOrigin(origin);

  return pilot.parks.map((park) => {
    const detail = detailById.get(park.parkId);
    const occupancy = occupancyFor(detail, nowMs);
    return {
      ...structuredClone(park),
      occupancy,
      availability: availabilityFor(listById.get(park.parkId), listIsRecent, detail, occupancy, nowMs),
      straightLineMeters: hasOrigin ? Core.mesafe(origin, park.location) : null,
    };
  }).sort((a, b) =>
    availabilityOrder[a.availability] - availabilityOrder[b.availability] ||
    a.straightLineMeters - b.straightLineMeters ||
    a.parkId - b.parkId
  );
}
