import { STALE_GPS_SEC, parseIettGpsTimestamp } from "../engines/etaEngine.js";
import { describeEtaTrust } from "../ui/etaIndicators.js";

const GPS_WINDOW_MS = STALE_GPS_SEC * 1000;
const SNAPSHOT_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_SNAPSHOT_BYTES = 256 * 1024;
const timed = (value) => Number.isSafeInteger(value) && value > 0;
const text = (value) => typeof value === "string" ? value.trim() : "";
const idText = (value) => Number.isSafeInteger(value) ? String(value) : text(value);

export function widgetLine(hat) {
  const id = idText(hat);
  return id ? { kind: "line", provider: "iett", id, title: id } : null;
}

export function widgetStop(stop) {
  const code = idText(stop?.kod);
  const stopId = idText(stop?.stopId);
  const title = text(stop?.ad);
  const hasPlace = title && Number.isFinite(stop.lat) && Number.isFinite(stop.lon);
  const id = code || stopId || (hasPlace ? JSON.stringify([title, stop.lat, stop.lon]) : "");
  if (!id) return null;
  return { kind: "stop", provider: code ? "iett" : stopId ? "transitous" : "app", id, title: title || id };
}

const keyOf = ({ kind, provider, id }) => JSON.stringify([kind, provider, id]);

function widgetFavorites({ favoriler, favoriDuraklar }) {
  const entries = [
    ...(Array.isArray(favoriDuraklar) ? favoriDuraklar.map(widgetStop) : []),
    ...(Array.isArray(favoriler) ? favoriler.map(widgetLine) : []),
  ];
  const unique = new Map();
  for (const entry of entries) {
    if (entry && !unique.has(keyOf(entry))) unique.set(keyOf(entry), entry);
  }
  return unique;
}

export function widgetGpsEta(eta, gpsTimestamp, calculatedAtMs) {
  const observedAtMs = parseIettGpsTimestamp(gpsTimestamp, calculatedAtMs);
  if (!timed(observedAtMs) || !Number.isFinite(eta?.saniye) || eta.saniye <= 0) return null;
  const mode = describeEtaTrust(eta).mode;
  if (["missing", "schedule", "rt_feed"].includes(mode)) return null;
  return {
    source: "iett-gps",
    mode,
    observedAtMs,
    arrivalAtMs: calculatedAtMs + Math.round(eta.saniye * 1000),
    validUntilMs: observedAtMs + GPS_WINDOW_MS,
  };
}

export function widgetScheduledEta(item, observedAtMs) {
  if (item?.canli || item?.realTime || !timed(observedAtMs)) return null;
  const arrivalAtMs = Date.parse(item?.kalkisISO);
  if (!timed(arrivalAtMs) || arrivalAtMs <= observedAtMs) return null;
  return { source: "transitous-schedule", mode: "schedule", observedAtMs, arrivalAtMs, validUntilMs: arrivalAtMs };
}

const expired = (eta, now) => eta.mode === "stale" || now >= Math.min(eta.arrivalAtMs, eta.validUntilMs);

export function nextWidgetGpsEta(approaching, calculatedAtMs) {
  const candidates = approaching.map(({ bus, t }) => widgetGpsEta(t, bus.zaman, calculatedAtMs)).filter(Boolean);
  const category = (eta) => expired(eta, calculatedAtMs) ? 2 : eta.mode === "off_route" ? 1 : 0;
  return candidates.sort((a, b) => category(a) - category(b) || a.arrivalAtMs - b.arrivalAtMs)[0] ?? null;
}

export function nextWidgetScheduledEta(departures, observedAtMs) {
  return departures.map((item) => widgetScheduledEta(item, observedAtMs)).filter(Boolean)
    .sort((a, b) => a.arrivalAtMs - b.arrivalAtMs)[0] ?? null;
}

function chooseEta(sources, now) {
  const gps = sources?.get("iett-gps");
  const schedule = sources?.get("transitous-schedule");
  if (gps && !expired(gps, now) && gps.mode !== "off_route") return gps;
  if (schedule && !expired(schedule, now)) return schedule;
  return gps || schedule;
}

export function androidFavoriteWidget(capacitor = globalThis.Capacitor) {
  if (capacitor?.getPlatform?.() !== "android") return null;
  const plugin = capacitor.Plugins?.FavoriteWidget;
  return typeof plugin?.replaceSnapshot === "function" ? plugin : null;
}

export function createFavoriteWidgetPublisher({ plugin, getFavorites, now = Date.now, onError = () => {} }) {
  const estimates = new Map();
  let pending = Promise.resolve();
  let lastPublished;
  let timetable = null;

  function publish(favorites, updates = [], newTimetable = null) {
    if (!plugin) return pending;
    const entries = widgetFavorites(favorites ?? getFavorites());
    const capturedAtMs = now();
    if (newTimetable) timetable = { key: keyOf(newTimetable.favorite), schedule: newTimetable.schedule };
    for (const key of estimates.keys()) {
      if (!entries.has(key)) estimates.delete(key);
    }
    for (const { favorite, eta } of updates) {
      if (!favorite || !eta || eta.observedAtMs > capturedAtMs) continue;
      const key = keyOf(favorite);
      if (!entries.has(key)) continue;
      const sources = estimates.get(key) ?? new Map();
      const previous = sources.get(eta.source);
      // A repeat render can see the same GPS packet with a new relative ETA.
      // Keep the original absolute arrival and expiry for that observation.
      if (previous && previous.observedAtMs >= eta.observedAtMs) continue;
      sources.set(eta.source, eta);
      estimates.set(key, sources);
    }

    const items = [...entries].map(([key, entry]) => {
      const eta = chooseEta(estimates.get(key), capturedAtMs);
      const schedule = timetable?.key === key ? timetable.schedule : null;
      return { ...entry, ...(eta && { eta }), ...(schedule && { schedule }) };
    });
    const freshness = items.map(({ eta }) => eta ? expired(eta, capturedAtMs) : null);
    const signature = JSON.stringify([items, freshness]);
    const snapshot = { version: 1, capturedAtMs, validUntilMs: capturedAtMs + SNAPSHOT_WINDOW_MS, favorites: items };
    pending = pending.then(async () => {
      if (lastPublished?.signature === signature && capturedAtMs < lastPublished.validUntilMs) return;
      if (new TextEncoder().encode(JSON.stringify(snapshot)).byteLength > MAX_SNAPSHOT_BYTES) {
        throw new RangeError("Favorite widget snapshot exceeds 256 KiB");
      }
      const result = await plugin.replaceSnapshot({ snapshot });
      if (result?.replaced) lastPublished = { signature, validUntilMs: snapshot.validUntilMs };
    }).catch(onError);
    return pending;
  }

  return { publish };
}
