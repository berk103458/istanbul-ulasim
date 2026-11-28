/**
 * Current-stop detection with threshold and GPS jitter hysteresis.
 * Pure, deterministic state machine independent of DOM and map internals.
 */
import { Core } from "./geo.js";

export const DEFAULT_ENTER_RADIUS_M = 60;
export const DEFAULT_EXIT_RADIUS_M = 95;
export const DEFAULT_SWITCH_MARGIN_M = 15;
export const DEFAULT_MAX_ACCURACY_M = 120;

export function stopIdentity(stop) {
  if (!stop || typeof stop !== "object") return "";
  if (stop.kod) return `kod:${String(stop.kod)}`;
  if (stop.stopId) return `stopId:${String(stop.stopId)}`;
  if (stop.id != null && stop.id !== "") return `id:${String(stop.id)}`;
  if (stop.ad && Core.gecerliKonum(stop)) {
    return `place:${stop.ad}:${Math.round(stop.lat * 1e5)}:${Math.round(stop.lon * 1e5)}`;
  }
  return "";
}

function normalizeOptions(options = {}) {
  const enterRadiusM = Number.isFinite(options.enterRadiusM) ? Math.max(10, options.enterRadiusM) : DEFAULT_ENTER_RADIUS_M;
  const exitRadiusM = Number.isFinite(options.exitRadiusM)
    ? Math.max(enterRadiusM + 10, options.exitRadiusM)
    : Math.max(enterRadiusM + 35, DEFAULT_EXIT_RADIUS_M);
  const switchMarginM = Number.isFinite(options.switchMarginM) ? Math.max(0, options.switchMarginM) : DEFAULT_SWITCH_MARGIN_M;
  const maxAccuracyM = Number.isFinite(options.maxAccuracyM) ? Math.max(30, options.maxAccuracyM) : DEFAULT_MAX_ACCURACY_M;
  return { enterRadiusM, exitRadiusM, switchMarginM, maxAccuracyM };
}

function emptyNoLocation() {
  return {
    status: "no-location",
    currentStop: null,
    distanceM: null,
    nearestStop: null,
    nearestDistanceM: null,
  };
}

/**
 * Evaluate the next current-stop state from previous state, current GPS position, and candidate stops.
 *
 * Hysteresis rules:
 * - Enter a stop when distance <= enterRadiusM (default 60 m) and GPS accuracy is acceptable.
 * - Stay locked on the current stop while distance <= exitRadiusM (default 95 m) to absorb GPS drift.
 * - Switch to a different stop within enterRadiusM only when it is closer by at least switchMarginM (default 15 m),
 *   or when the previously locked stop has drifted past exitRadiusM.
 * - When GPS accuracy is poor (> maxAccuracyM), preserve an existing lock within a wider tolerance,
 *   but never enter a new lock from coarse positioning.
 */
export function evaluateCurrentStop(prevState, position, stops = [], options = {}) {
  if (!Core.gecerliKonum(position)) {
    return emptyNoLocation();
  }

  const { enterRadiusM, exitRadiusM, switchMarginM, maxAccuracyM } = normalizeOptions(options);
  const validStops = [];
  for (const stop of stops || []) {
    if (!Core.gecerliKonum(stop)) continue;
    const dist = Core.mesafe(position, stop);
    if (!Number.isFinite(dist)) continue;
    validStops.push({ stop, dist, id: stopIdentity(stop) });
  }
  validStops.sort((a, b) => a.dist - b.dist);

  const best = validStops[0] || null;
  const nearestStop = best ? best.stop : null;
  const nearestDistanceM = best ? Math.round(best.dist) : null;

  const prevStop = prevState?.status === "at-stop" && prevState.currentStop ? prevState.currentStop : null;
  const prevId = prevStop ? stopIdentity(prevStop) : "";
  const matchedPrev = prevId ? validStops.find((entry) => entry.id === prevId) : null;
  const prevDist = matchedPrev
    ? matchedPrev.dist
    : prevStop && Core.gecerliKonum(prevStop)
    ? Core.mesafe(position, prevStop)
    : Infinity;
  const resolvedPrevStop = matchedPrev ? matchedPrev.stop : prevStop;

  const acc = Number(position.acc);
  const poorAccuracy = Number.isFinite(acc) && acc > 0 && acc > maxAccuracyM;

  if (poorAccuracy) {
    if (resolvedPrevStop && prevDist <= exitRadiusM + Math.min(acc, 60)) {
      return {
        status: "at-stop",
        currentStop: resolvedPrevStop,
        distanceM: Math.round(prevDist),
        nearestStop: nearestStop || resolvedPrevStop,
        nearestDistanceM: nearestDistanceM ?? Math.round(prevDist),
      };
    }
    return {
      status: "nearby",
      currentStop: null,
      distanceM: null,
      nearestStop,
      nearestDistanceM,
    };
  }

  if (resolvedPrevStop) {
    const bestIsSame = Boolean(best && best.id && best.id === prevId);
    if (bestIsSame) {
      if (best.dist <= exitRadiusM) {
        return {
          status: "at-stop",
          currentStop: best.stop,
          distanceM: Math.round(best.dist),
          nearestStop: best.stop,
          nearestDistanceM: Math.round(best.dist),
        };
      }
      return {
        status: "nearby",
        currentStop: null,
        distanceM: null,
        nearestStop,
        nearestDistanceM,
      };
    }

    const canSwitchToBest =
      Boolean(best) &&
      best.dist <= enterRadiusM &&
      (prevDist > exitRadiusM || best.dist + switchMarginM <= prevDist);

    if (canSwitchToBest) {
      return {
        status: "at-stop",
        currentStop: best.stop,
        distanceM: Math.round(best.dist),
        nearestStop,
        nearestDistanceM,
      };
    }

    if (prevDist <= exitRadiusM) {
      return {
        status: "at-stop",
        currentStop: resolvedPrevStop,
        distanceM: Math.round(prevDist),
        nearestStop: nearestStop || resolvedPrevStop,
        nearestDistanceM: nearestDistanceM ?? Math.round(prevDist),
      };
    }
  }

  if (best && best.dist <= enterRadiusM) {
    return {
      status: "at-stop",
      currentStop: best.stop,
      distanceM: Math.round(best.dist),
      nearestStop,
      nearestDistanceM,
    };
  }

  return {
    status: "nearby",
    currentStop: null,
    distanceM: null,
    nearestStop,
    nearestDistanceM,
  };
}

export function createCurrentStopTracker(options = {}) {
  let state = emptyNoLocation();
  return {
    update(position, stops) {
      state = evaluateCurrentStop(state, position, stops, options);
      return state;
    },
    reset() {
      state = emptyNoLocation();
      return state;
    },
    getState() {
      return state;
    },
  };
}
