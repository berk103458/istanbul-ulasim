import { Core } from "../core/geo.js";

const GPS_MAX_AGE_MS = 45_000;
const GPS_MAX_ACCURACY_M = 100;
const ROUTE_CORRIDOR_M = 120;
const ARRIVAL_RADIUS_M = 40;
const MATCH_TOLERANCE_M = 15;
const ALERT_DISTANCE_M = 300;

function validPoint(point) {
  return Core.gecerliKonum(point) && Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180;
}

function clockTime(ms) {
  if (!Number.isFinite(ms) || ms < 0) throw new RangeError("Expected a non-negative time in milliseconds");
  return ms;
}

function prepareLeg(leg) {
  if (!["transit", "walk"].includes(leg?.kind) || !Array.isArray(leg.stops) || leg.stops.length < 2) {
    throw new TypeError("Expected a transit or walk leg with at least two ordered stops");
  }
  const stops = Array.from(leg.stops, (stop) => {
    if (!validPoint(stop)) throw new TypeError("Expected stop coordinates");
    return Object.freeze({ id: stop.id ?? null, name: stop.name ?? null, lat: stop.lat, lon: stop.lon });
  });
  const distances = [0];
  const segments = stops.slice(1).map((to, i) => {
    const from = stops[i];
    const length = Core.mesafe(from, to);
    if (!Number.isFinite(length) || length <= 0) throw new RangeError("Adjacent stops must have distinct coordinates");
    distances.push(distances[i] + length);
    return { from, to, length };
  });
  let durations = null;
  if (leg.segmentDurationsMs != null) {
    if (!Array.isArray(leg.segmentDurationsMs) || leg.segmentDurationsMs.length !== segments.length) {
      throw new TypeError("Expected one duration per segment");
    }
    durations = Array.from(leg.segmentDurationsMs);
    if (!durations.every((ms) => Number.isFinite(ms) && ms > 0)) {
      throw new RangeError("Segment durations must be positive milliseconds");
    }
  }
  return { kind: leg.kind, stops, segments, distances, durations, end: segments.length };
}

// A progress value is a stop index plus the fraction of the following segment.
function distanceAt(leg, progress) {
  const index = Math.floor(progress);
  return leg.distances[index] + (progress - index) * (leg.segments[index]?.length ?? 0);
}

function project(point, leg, confirmedProgress) {
  const confirmedDistance = distanceAt(leg, confirmedProgress);
  const candidates = leg.segments.map(({ from, to, length }, index) => {
    // Local planar projection onto the stop-to-stop chord, with longitude scaled at its latitude.
    const lonScale = Math.cos(((from.lat + to.lat) / 2) * Math.PI / 180);
    const x = (to.lon - from.lon) * lonScale;
    const y = to.lat - from.lat;
    const offsetX = (point.lon - from.lon) * lonScale;
    const offsetY = point.lat - from.lat;
    const fraction = Math.max(0, Math.min(1, (x * offsetX + y * offsetY) / (x * x + y * y)));
    const gap = Core.mesafe(point, {
      lat: from.lat + fraction * (to.lat - from.lat),
      lon: from.lon + fraction * (to.lon - from.lon),
    });
    const change = Math.abs(leg.distances[index] + fraction * length - confirmedDistance);
    return { progress: index + fraction, gap, change };
  });
  const nearestGap = candidates.reduce((nearest, candidate) => Math.min(nearest, candidate.gap), Infinity);
  if (nearestGap > ROUTE_CORRIDOR_M) return null;

  // At overlapping or parallel segments prefer the match closest in route order to the last fix.
  const limit = Math.min(ROUTE_CORRIDOR_M, nearestGap + MATCH_TOLERANCE_M);
  return candidates.reduce((best, candidate) => {
    if (candidate.gap > limit) return best;
    if (best === null || candidate.change < best.change) return candidate;
    return best;
  }, null).progress;
}

function estimateProgress(leg, progress, elapsedMs) {
  for (let index = Math.floor(progress); index < leg.end; index++) {
    const remainingMs = (index + 1 - progress) * leg.durations[index];
    if (elapsedMs < remainingMs) return progress + elapsedMs / leg.durations[index];
    elapsedMs -= remainingMs;
    progress = index + 1;
  }
  return leg.end;
}

/**
 * Starts a single platform-independent journey. Callers supply time explicitly and pass
 * normalized legs in travel order, with boarding and arrival included in each stops array.
 * Stops have { lat, lon, id?, name? } and adjacent stops must have distinct coordinates.
 * Optional segmentDurationsMs[i] covers stops i to i+1 and must cover the entire leg.
 * A position has { lat, lon, timestamp, accuracy? } (accuracy in metres). All times share the
 * same millisecond clock. Positions captured before start, from the future, stale, or with a
 * timestamp already processed are ignored. tick(nowMs) evaluates freshness without a new fix.
 * GPS older than 45 seconds is stale. A fresh off-route fix suspends estimates until a new match.
 *
 * Each call returns { status, gpsStatus, gpsAgeMs, progress, alarm }. Active progress includes
 * legIndex, legKind, destination, nextStop, confirmedStopIndex, remainingStops, remainingMeters
 * and source ('gps', 'estimated', 'unavailable'). Estimates start from the last on-route GPS
 * match, leave confirmedStopIndex intact, and can be corrected by a later fix. Estimates stop
 * at the leg boundary; GPS arrival completes the leg and a new fix starts tracking the next.
 * At alertStops (1 by default, or 2) or within 300 m along the route, a transit leg emits one
 * alarm with its legIndex, destination, and source. A transition can return the previous leg's
 * alarm alongside the new leg's progress. Calls after cancellation or completion emit no events.
 * Route distances and matching use straight chords between consecutive stops.
 */
function start(legs, { nowMs, alertStops = 1 } = {}) {
  const startedAtMs = clockTime(nowMs);
  if (!Array.isArray(legs) || legs.length === 0) throw new TypeError("Expected at least one journey leg");
  if (alertStops !== 1 && alertStops !== 2) throw new RangeError("alertStops must be 1 or 2");
  const route = Array.from(legs, prepareLeg);
  let now = startedAtMs;
  let status = "active";
  let legIndex = 0;
  let lastTimestamp = -Infinity;
  let fix = null;
  let confirmedProgress = null;
  let alerted = false;

  function snapshot(alarm = null) {
    if (status !== "active") return { status, gpsStatus: null, gpsAgeMs: null, progress: null, alarm };
    const leg = route[legIndex];
    const gpsAgeMs = fix === null ? null : now - fix.timestamp;
    let gpsStatus = "waiting";
    let source = "unavailable";
    let progress = null;
    if (fix !== null) {
      gpsStatus = gpsAgeMs > GPS_MAX_AGE_MS ? "stale" : fix.onRoute ? "fresh" : "off-route";
      if (gpsStatus === "fresh") {
        source = "gps";
        progress = confirmedProgress;
      } else if (gpsStatus === "stale" && fix.onRoute && leg.durations !== null) {
        source = "estimated";
        progress = estimateProgress(leg, confirmedProgress, gpsAgeMs);
      }
    }
    const stopIndex = progress === null ? null : Math.floor(progress);
    return {
      status, gpsStatus, gpsAgeMs, alarm,
      progress: {
        legIndex,
        legKind: leg.kind,
        source,
        confirmedStopIndex: confirmedProgress === null ? null : Math.floor(confirmedProgress),
        destination: leg.stops[leg.end],
        nextStop: stopIndex === null ? null : leg.stops[stopIndex + 1] ?? null,
        remainingStops: stopIndex === null ? null : leg.end - stopIndex,
        remainingMeters: progress === null ? null : leg.distances[leg.end] - distanceAt(leg, progress),
      },
    };
  }

  function evaluate(arrived = false) {
    const state = snapshot();
    const progress = state.progress;
    if (progress?.legKind === "transit" && !alerted && progress.source !== "unavailable" &&
        (progress.remainingStops <= alertStops || progress.remainingMeters <= ALERT_DISTANCE_M)) {
      alerted = true;
      const { legIndex, destination, source } = progress;
      state.alarm = { type: "alight", legIndex, destination, source };
    }
    if (!arrived) return state;
    if (legIndex + 1 === route.length) {
      status = "completed";
    } else {
      legIndex++;
      fix = null;
      confirmedProgress = null;
      alerted = false;
    }
    return snapshot(state.alarm);
  }

  function updatePosition(position, nowMs) {
    now = Math.max(now, clockTime(nowMs));
    if (status !== "active") return snapshot();
    const timestamp = position?.timestamp;
    const accuracy = position?.accuracy;
    if (!validPoint(position) || !Number.isFinite(timestamp) || timestamp <= lastTimestamp ||
        timestamp < startedAtMs || timestamp > now || now - timestamp > GPS_MAX_AGE_MS ||
        (accuracy != null && (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > GPS_MAX_ACCURACY_M))) {
      return evaluate();
    }
    lastTimestamp = timestamp;
    const leg = route[legIndex];
    const matched = project(position, leg, confirmedProgress ?? 0);
    fix = { timestamp, onRoute: matched !== null };
    if (matched === null) return evaluate();

    confirmedProgress = Math.max(confirmedProgress ?? 0, matched);
    const arrivalDistance = Math.min(ARRIVAL_RADIUS_M, leg.segments[leg.end - 1].length / 2);
    const arrived = leg.distances[leg.end] - distanceAt(leg, matched) <= arrivalDistance &&
      Core.mesafe(position, leg.stops[leg.end]) <= ARRIVAL_RADIUS_M &&
      (accuracy ?? 0) <= ARRIVAL_RADIUS_M;
    if (arrived) confirmedProgress = leg.end;
    return evaluate(arrived);
  }

  return {
    updatePosition,
    tick(nowMs) {
      now = Math.max(now, clockTime(nowMs));
      return evaluate();
    },
    cancel() {
      if (status === "active") status = "cancelled";
      return snapshot();
    },
  };
}

export const JourneyEngine = { start };
