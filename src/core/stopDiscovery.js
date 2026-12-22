/**
 * Istanbul-wide remote stop discovery across all 39 districts (Europe, Anatolia, Adalar).
 * Covers IETT bus/metrobus, Metro, Tram, Funicular, Cable Car, Marmaray, Vapur/Ferry, and Minibus.
 * Zero hardcoded district/neighborhood coordinates or bounding boxes.
 */
import { API } from "./api.js";
import { FIRST_PAINT_BUDGET_MS, withinBudget } from "./budget.js";
import { Core } from "./geo.js";
import { perfSpan } from "./perfMarks.js";
import { yerSirala } from "./placeRank.js";
import { KV } from "./storage.js";
import { t } from "../i18n/index.js";
import {
  computeIettStopDirections,
  decodeCompactDirection,
  inferFerryPierDirection,
  inferMarmarayStationDirection,
  inferMinibusDirection,
  inferRailStationDirection,
} from "./stopDirection.js";

const DAY_MS = 864e5;
const GRID_CELL_DEG = 0.015; // ~1.5 km spatial grid cell for fast Istanbul-wide viewport queries

function directionProps(dir) {
  if (!dir?.yonHedef) {
    return { yonHedef: "", yonTip: "", yonAci: null, yonKaynak: "" };
  }
  return {
    yonHedef: dir.yonHedef,
    yonTip: dir.yonTip || "target",
    yonAci: Number.isFinite(dir.yonAci) ? Math.round(((dir.yonAci % 360) + 360) % 360) % 360 : null,
    yonKaynak: dir.yonKaynak || "",
  };
}

function groupMetroByHat(metroIst) {
  const map = new Map();
  for (const s of metroIst || []) {
    if (!s || s.hatId == null) continue;
    let list = map.get(s.hatId);
    if (!list) {
      list = [];
      map.set(s.hatId, list);
    }
    list.push(s);
  }
  return map;
}

export function normalizeSearchText(value) {
  return String(value || "")
    .replace(/İ/g, "i")
    .replace(/I/g, "i")
    .replace(/ı/g, "i")
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function compactText(value) {
  return normalizeSearchText(value).replace(/\s+/g, "");
}

function titleCaseTr(value) {
  return String(value || "")
    .toLocaleLowerCase("tr")
    .replace(/(^|[\s/(.-])([^\s/(.-])/g, (_, a, b) => a + b.toLocaleUpperCase("tr"))
    .trim();
}

// localeCompare(…, options) builds a new collator on every call; with ~13k stops × their lines
// that was the single biggest start-up cost (seconds on a slow phone). One shared collator.
const LINE_CODE_COLLATOR = new Intl.Collator("tr", { numeric: true, sensitivity: "base" });

function compareLineCodes(a, b) {
  return LINE_CODE_COLLATOR.compare(String(a), String(b));
}

function gridKey(lat, lon) {
  return `${Math.floor(lat / GRID_CELL_DEG)}:${Math.floor(lon / GRID_CELL_DEG)}`;
}

function buildSpatialGrid(items) {
  const grid = new Map();
  for (const item of items) {
    const key = gridKey(item.lat, item.lon);
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(item);
  }
  return grid;
}

function querySpatialGrid(grid, south, west, north, east) {
  if (!grid || !grid.size) return [];
  const minR = Math.floor(south / GRID_CELL_DEG);
  const maxR = Math.floor(north / GRID_CELL_DEG);
  const minC = Math.floor(west / GRID_CELL_DEG);
  const maxC = Math.floor(east / GRID_CELL_DEG);
  const out = [];
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      const bucket = grid.get(`${r}:${c}`);
      if (!bucket) continue;
      for (const item of bucket) {
        if (item.lat >= south && item.lat <= north && item.lon >= west && item.lon <= east) {
          out.push(item);
        }
      }
    }
  }
  return out;
}

async function fetchLocalDataJson(relPath) {
  if (typeof fetch !== "function" || typeof window === "undefined") return null;
  try {
    const res = await fetch(`./data/${relPath}`);
    if (!res?.ok) return null;
    const text = await res.text();
    return perfSpan(`data:parse:${relPath}`, () => JSON.parse(text));
  } catch {
    return null;
  }
}

let iettCache = null;
let iettPromise = null;
let minibusCache = null;
let minibusPromise = null;
let denizCache = null;
let denizPromise = null;
let metroFallbackCache = null;
let metroFallbackPromise = null;

/**
 * Build an in-memory IETT stop catalog + spatial grid from raw `iett-ag.json` data.
 */
export function buildIettStopCatalog(rawAg) {
  const stops = [];
  const byCode = new Map();
  const stopLinesIndex = new Map();
  const stopDirectionsIndex = new Map();
  if (!rawAg || typeof rawAg !== "object" || !rawAg.duraklar) {
    return { stops, byCode, stopLinesIndex, stopDirectionsIndex, grid: new Map() };
  }

  for (const h of rawAg.hatlar || []) {
    const hatKod = String(h?.kod || "").trim();
    if (!hatKod) continue;
    for (const codes of Object.values(h.yon || {})) {
      for (const rawKod of codes || []) {
        const kod = String(rawKod);
        let set = stopLinesIndex.get(kod);
        if (!set) {
          set = new Set();
          stopLinesIndex.set(kod, set);
        }
        set.add(hatKod);
      }
    }
  }

  // Rank every line code once, then order each stop's lines by rank (integer compare).
  const lineRank = new Map();
  for (const h of rawAg.hatlar || []) {
    const hatKod = String(h?.kod || "").trim();
    if (hatKod) lineRank.set(hatKod, 0);
  }
  [...lineRank.keys()].sort(compareLineCodes).forEach((code, i) => lineRank.set(code, i));
  const byRank = (a, b) => lineRank.get(a) - lineRank.get(b);
  for (const [kod, set] of stopLinesIndex) {
    stopLinesIndex.set(kod, [...set].sort(byRank));
  }

  // Use precomputed static directions when present; fall back to lightweight calculation for fixtures
  const rawYonler = rawAg.yonler && typeof rawAg.yonler === "object" ? rawAg.yonler : null;
  if (rawYonler && Object.keys(rawYonler).length > 0) {
    for (const [rawKod, tuple] of Object.entries(rawYonler)) {
      const decoded = decodeCompactDirection(tuple);
      if (decoded) stopDirectionsIndex.set(String(rawKod), decoded);
    }
  } else {
    const computed = computeIettStopDirections(rawAg);
    for (const [kod, dir] of computed.byCode) {
      stopDirectionsIndex.set(kod, dir);
    }
  }

  for (const [rawKod, tuple] of Object.entries(rawAg.duraklar)) {
    if (!Array.isArray(tuple) || tuple.length < 3) continue;
    const lat = Number(tuple[0]);
    const lon = Number(tuple[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const kod = String(rawKod);
    const ad = titleCaseTr(tuple[2] || t("common.stop"));
    const hatlar = stopLinesIndex.get(kod) || [];
    const dir = stopDirectionsIndex.get(kod) || null;
    const entry = {
      tur: "otobus",
      kod,
      ad,
      lat,
      lon,
      hatlar,
      ...directionProps(dir),
      _norm: normalizeSearchText(ad),
      _compact: compactText(ad),
    };
    stops.push(entry);
    byCode.set(kod, entry);
  }

  return { stops, byCode, stopLinesIndex, stopDirectionsIndex, grid: buildSpatialGrid(stops) };
}

/**
 * Build an in-memory minibus stop catalog + spatial grid from `pilot-minibus-duraklar.json`.
 */
export function buildMinibusStopCatalog(rawBundle) {
  const stops = [];
  const rawStops = Array.isArray(rawBundle?.stops) ? rawBundle.stops : [];
  for (let i = 0; i < rawStops.length; i++) {
    const tuple = rawStops[i];
    if (!Array.isArray(tuple) || tuple.length < 2) continue;
    const lat = Number(tuple[0]);
    const lon = Number(tuple[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const ad = titleCaseTr(tuple[2] || t("discovery.minibusStop"));
    stops.push({
      tur: "minibus",
      stopId: `mb:${i}`,
      ad,
      lat,
      lon,
      _norm: normalizeSearchText(ad),
      _compact: compactText(ad),
    });
  }
  return { stops, grid: buildSpatialGrid(stops) };
}

/**
 * Build ferry/maritime piers from `pilot-deniz.json` (`stops: [[lat, lon, name], ...]`).
 */
export function buildDenizPierList(rawBundle) {
  const piers = [];
  const rawStops = Array.isArray(rawBundle?.stops) ? rawBundle.stops : [];
  for (const tuple of rawStops) {
    if (!Array.isArray(tuple) || tuple.length < 3) continue;
    const lat = Number(tuple[0]);
    const lon = Number(tuple[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    piers.push({
      ad: String(tuple[2] || "").trim(),
      lat,
      lon,
      op: "Şehir Hatları / Deniz",
    });
  }
  return piers;
}

export function resetIettStopCatalogCache() {
  iettCache = null;
  iettPromise = null;
  minibusCache = null;
  minibusPromise = null;
  denizCache = null;
  denizPromise = null;
  metroFallbackCache = null;
  metroFallbackPromise = null;
}

export async function loadIettStopCatalog(state = null) {
  if (iettCache) {
    if (state && !state.stopLinesIndex && iettCache.stopLinesIndex.size) {
      state.stopLinesIndex = iettCache.stopLinesIndex;
    }
    if (state && !state.stopDirectionsIndex && iettCache.stopDirectionsIndex?.size) {
      state.stopDirectionsIndex = iettCache.stopDirectionsIndex;
    }
    return iettCache;
  }
  if (iettPromise) return iettPromise;

  iettPromise = (async () => {
    try {
      // Ortak yükleyici (api.js loadIettAg): tek indirme/ayrıştırma. Eski sürümlerin KV kopyası
      // yalnız dosya alınamazsa okunur.
      let raw = await API.loadIettAg?.().catch(() => null);
      if (!raw?.duraklar || !raw?.yonler) {
        raw = await KV.get("iett.ag.v2", 7 * DAY_MS).catch(() => null);
      }
      if (raw?.duraklar) {
        iettCache = perfSpan("data:build:iett-catalog", () => buildIettStopCatalog(raw));
        if (state && !state.stopLinesIndex && iettCache.stopLinesIndex.size) {
          state.stopLinesIndex = iettCache.stopLinesIndex;
        }
        if (state && !state.stopDirectionsIndex && iettCache.stopDirectionsIndex?.size) {
          state.stopDirectionsIndex = iettCache.stopDirectionsIndex;
        }
        return iettCache;
      }
    } catch {
      // ignore catalog load errors
    } finally {
      iettPromise = null;
    }
    return { stops: [], byCode: new Map(), stopLinesIndex: new Map(), stopDirectionsIndex: new Map(), grid: new Map() };
  })();

  return iettPromise;
}

export async function loadMinibusStopCatalog() {
  if (minibusCache) return minibusCache;
  if (minibusPromise) return minibusPromise;
  minibusPromise = (async () => {
    try {
      const raw = await fetchLocalDataJson("pilot-minibus-duraklar.json");
      if (raw?.stops?.length) {
        minibusCache = buildMinibusStopCatalog(raw);
        return minibusCache;
      }
    } catch {
      // ignore
    } finally {
      minibusPromise = null;
    }
    return { stops: [], grid: new Map() };
  })();
  return minibusPromise;
}

async function loadDenizPierFallback() {
  if (denizCache) return denizCache;
  if (denizPromise) return denizPromise;
  denizPromise = (async () => {
    try {
      const raw = await fetchLocalDataJson("pilot-deniz.json");
      denizCache = raw ? buildDenizPierList(raw) : [];
      return denizCache;
    } catch {
      return [];
    } finally {
      denizPromise = null;
    }
  })();
  return denizPromise;
}

async function loadMetroFallback() {
  if (metroFallbackCache) return metroFallbackCache;
  if (metroFallbackPromise) return metroFallbackPromise;
  metroFallbackPromise = (async () => {
    try {
      const raw = await fetchLocalDataJson("metro-ag.json");
      metroFallbackCache = raw ? { hatlar: raw.hatlar || [], istasyonlar: raw.istasyonlar || [] } : { hatlar: [], istasyonlar: [] };
      return metroFallbackCache;
    } catch {
      return { hatlar: [], istasyonlar: [] };
    } finally {
      metroFallbackPromise = null;
    }
  })();
  return metroFallbackPromise;
}

export function getLinesForStop(stop, state = null, catalog = iettCache) {
  const set = new Set();
  for (const h of stop?.hatlar || []) {
    if (h) set.add(String(h).trim());
  }
  const kod = stop?.kod ? String(stop.kod) : "";
  if (kod) {
    const fromState = state?.stopLinesIndex
      ? typeof state.stopLinesIndex.get === "function"
        ? state.stopLinesIndex.get(kod)
        : state.stopLinesIndex[kod]
      : null;
    for (const h of fromState || []) {
      if (h) set.add(String(h).trim());
    }
    const fromCatalog = catalog?.stopLinesIndex?.get(kod);
    for (const h of fromCatalog || []) {
      if (h) set.add(String(h).trim());
    }
    if (!set.size && state?.ag?.duraklar) {
      const idx = state.ag.duraklar.findIndex((d) => String(d.kod) === kod);
      if (idx >= 0) {
        const dd = state.ag.desenDurak?.[idx] || [];
        for (let q = 0; q < dd.length; q += 2) {
          const p = state.ag.desenler?.[dd[q]];
          if (p?.hat) set.add(String(p.hat).trim());
        }
      }
    }
  }
  return [...set].sort(compareLineCodes);
}

export function getDirectionForStop(stop, state = null, catalog = iettCache) {
  if (!stop || typeof stop !== "object") return null;
  if (stop.yonHedef) {
    return {
      yonHedef: String(stop.yonHedef),
      yonTip: stop.yonTip || "target",
      yonAci: Number.isFinite(stop.yonAci) ? stop.yonAci : null,
      yonKaynak: stop.yonKaynak || "",
    };
  }
  if (stop.tur === "minibus") return inferMinibusDirection(stop);
  if (stop.tur === "vapur") return inferFerryPierDirection(stop);
  const kod = stop.kod ? String(stop.kod) : "";
  if (kod) {
    const fromState = state?.stopDirectionsIndex
      ? typeof state.stopDirectionsIndex.get === "function"
        ? state.stopDirectionsIndex.get(kod)
        : state.stopDirectionsIndex[kod]
      : null;
    if (fromState?.yonHedef) return fromState;
    const fromCatalog = catalog?.stopDirectionsIndex?.get(kod);
    if (fromCatalog?.yonHedef) return fromCatalog;
  }
  return null;
}

export function formatPassingLinesPreview(lines, maxShow = 4) {
  const list = Array.isArray(lines) ? lines.filter(Boolean) : [];
  if (!list.length) return "";
  const shown = list.slice(0, maxShow).join(" · ");
  return list.length > maxShow ? `${shown} +${list.length - maxShow}` : shown;
}

function railModeType(hatName) {
  return /^T\d/i.test(String(hatName || "").trim()) ? "tram" : "rayli";
}

function mergePiers(primaryPiers, fallbackPiers) {
  const out = [...(primaryPiers || [])];
  for (const pier of fallbackPiers || []) {
    if (!Core.gecerliKonum(pier)) continue;
    const norm = normalizeSearchText(pier.ad);
    const exists = out.some(
      (p) => Core.gecerliKonum(p) && Core.mesafe(p, pier) < 120 && (normalizeSearchText(p.ad).includes(norm) || norm.includes(normalizeSearchText(p.ad)))
    );
    if (!exists) out.push(pier);
  }
  return out;
}

/**
 * Load all Istanbul transit stops across all modes for the single clustered MapLibre GeoJSON layer.
 */
export async function loadAllIstanbulStops(state = null, options = {}) {
  const [iettCatalog, minibusCatalog, liveMetroIst, liveMetroHat, mrIst, livePiers, denizPiers] = await Promise.all([
    options.iettCatalog !== undefined ? Promise.resolve(options.iettCatalog) : loadIettStopCatalog(state),
    options.minibusCatalog !== undefined ? Promise.resolve(options.minibusCatalog) : loadMinibusStopCatalog(),
    options.metroIst !== undefined ? Promise.resolve(options.metroIst) : API.metro.istasyonlar().catch(() => []),
    options.metroHat !== undefined ? Promise.resolve(options.metroHat) : API.metro.hatlar().catch(() => []),
    options.mrIst !== undefined
      ? Promise.resolve(options.mrIst)
      : typeof API.marmaray?.istasyonlar === "function"
      ? API.marmaray.istasyonlar().catch(() => [])
      : Promise.resolve(API.marmaray?.istasyonlar || []),
    options.iskeleler !== undefined ? Promise.resolve(options.iskeleler) : withinBudget(API.iskeleler().catch(() => []), FIRST_PAINT_BUDGET_MS, []),
    options.denizPiers !== undefined ? Promise.resolve(options.denizPiers) : loadDenizPierFallback(),
  ]);

  let metroIst = liveMetroIst;
  let metroHat = liveMetroHat;
  if ((!metroIst?.length || !metroHat?.length) && options.metroIst === undefined) {
    const fb = await loadMetroFallback();
    if (!metroIst?.length) metroIst = fb.istasyonlar;
    if (!metroHat?.length) metroHat = fb.hatlar;
  }

  const all = [];
  for (const st of iettCatalog?.stops || []) {
    const preview = formatPassingLinesPreview(st.hatlar, 4);
    all.push({
      tur: "otobus",
      kod: st.kod,
      stopId: "",
      ad: st.ad,
      lat: st.lat,
      lon: st.lon,
      hatlar: st.hatlar,
      ...directionProps(st),
      alt: preview || t("nav.otobus"),
      renk: "var(--mod-otobus)",
    });
  }

  const hatMap = new Map((metroHat || []).map((h) => [h.id, h]));
  const metroByHat = groupMetroByHat(metroIst);
  for (const s of metroIst || []) {
    if (!Core.gecerliKonum(s)) continue;
    const h = hatMap.get(s.hatId);
    const tur = railModeType(s.hat);
    const railDir = inferRailStationDirection(s, metroByHat.get(s.hatId));
    all.push({
      tur,
      id: s.id,
      stopId: `metro:${s.id}`,
      hatId: s.hatId,
      hat: s.hat,
      ad: s.ad,
      lat: s.lat,
      lon: s.lon,
      ...directionProps(railDir),
      alt: `${s.hat} · ${t("nav.rayli")}`,
      renk: h?.renk || (tur === "tram" ? "var(--mod-tram)" : "var(--mod-metro)"),
    });
  }

  for (const s of mrIst || []) {
    if (!Core.gecerliKonum(s)) continue;
    const mrDir = inferMarmarayStationDirection(s, mrIst);
    all.push({
      tur: "marmaray",
      id: "mr:" + s.ad,
      stopId: "mr:" + s.ad,
      idx: s.idx,
      hat: "MR",
      ad: s.ad,
      lat: s.lat,
      lon: s.lon,
      ...directionProps(mrDir),
      alt: "Marmaray",
      renk: "var(--mod-marmaray)",
    });
  }

  for (const pier of mergePiers(livePiers, denizPiers)) {
    if (!Core.gecerliKonum(pier)) continue;
    const pierDir = inferFerryPierDirection(pier);
    all.push({
      tur: "vapur",
      ad: pier.ad,
      hat: t("nav.vapur"),
      op: pier.op || "Şehir Hatları",
      lat: pier.lat,
      lon: pier.lon,
      ...directionProps(pierDir),
      alt: pier.op || "Şehir Hatları",
      renk: "var(--mod-vapur)",
    });
  }

  for (const mb of minibusCatalog?.stops || []) {
    const mbDir = inferMinibusDirection(mb);
    all.push({
      tur: "minibus",
      stopId: mb.stopId,
      ad: mb.ad,
      lat: mb.lat,
      lon: mb.lon,
      ...directionProps(mbDir),
      alt: t("discovery.minibusLabel"),
      renk: "var(--mod-aktarma)",
    });
  }

  return all;
}

/**
 * Build a single compact GeoJSON FeatureCollection for MapLibre's clustered stop source.
 */
export function buildStopsGeoJson(stops, { slim = false } = {}) {
  const features = [];
  for (let i = 0; i < (stops || []).length; i++) {
    const s = stops[i];
    if (!Core.gecerliKonum(s)) continue;
    if (slim) {
      // Haritaya giden kopya yalnız katmanların okuduğu alanları taşır (tür, ad, yön açısı) ve
      // seçim için kodu; tam durak bilgisi ana iş parçacığında kalır (özellik kimliği = dizi
      // sırası + 1). ~20 bin noktalı verinin worker'a kopyalanması böylece belirgin kısalır.
      const properties = { tur: s.tur || "otobus", ad: s.etiket || s.ad || "" };
      if (s.kod) properties.kod = String(s.kod);
      if (s.stopId) properties.stopId = String(s.stopId);
      if (Number.isFinite(s.yonAci)) properties.yonAci = Math.round(((s.yonAci % 360) + 360) % 360) % 360;
      features.push({ type: "Feature", id: i + 1, geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties });
      continue;
    }
    features.push({
      type: "Feature",
      id: i + 1,
      geometry: {
        type: "Point",
        coordinates: [s.lon, s.lat],
      },
      properties: {
        tur: s.tur || "otobus",
        ad: s.ad || "",
        kod: s.kod || "",
        stopId: s.stopId || "",
        id: s.id != null ? String(s.id) : "",
        hatId: s.hatId != null ? Number(s.hatId) : -1,
        idx: Number.isInteger(s.idx) ? s.idx : -1,
        hat: s.hat || "",
        alt: s.alt || "",
        op: s.op || "",
        yonHedef: s.yonHedef || "",
        yonTip: s.yonTip || "",
        yonAci: Number.isFinite(s.yonAci) ? Math.round(((s.yonAci % 360) + 360) % 360) % 360 : -1,
        yonKaynak: s.yonKaynak || "",
      },
    });
  }
  return { type: "FeatureCollection", features };
}

/**
 * Dynamically infer a human-readable area name from nearby stops (no hardcoded district list).
 */
export function inferAreaName(center, nearbyStops = [], fallbackLabel = "") {
  if (fallbackLabel) return fallbackLabel;
  if (Array.isArray(nearbyStops) && nearbyStops.length) {
    const major = nearbyStops.find((s) => s.tur === "rayli" || s.tur === "tram" || s.tur === "marmaray" || s.tur === "vapur") || nearbyStops[0];
    if (major?.ad) return major.ad;
  }
  return t("nearby.thisArea");
}

function getBoundsRect(bounds, center, radiusM) {
  if (bounds) {
    const south = typeof bounds.getSouth === "function" ? bounds.getSouth() : bounds.south;
    const north = typeof bounds.getNorth === "function" ? bounds.getNorth() : bounds.north;
    const west = typeof bounds.getWest === "function" ? bounds.getWest() : bounds.west;
    const east = typeof bounds.getEast === "function" ? bounds.getEast() : bounds.east;
    if ([south, north, west, east].every(Number.isFinite)) {
      return { south, north, west, east };
    }
  }
  const dLat = radiusM / 111000;
  const dLon = radiusM / (111000 * Math.max(0.2, Math.cos((center.lat * Math.PI) / 180)));
  return {
    south: center.lat - dLat,
    north: center.lat + dLat,
    west: center.lon - dLon,
    east: center.lon + dLon,
  };
}

function insideRect(rect, lat, lon) {
  return lat >= rect.south && lat <= rect.north && lon >= rect.west && lon <= rect.east;
}

/**
 * Collect transit stops (IETT bus/metrobus, Metro, Tram, Funicular, Marmaray, Vapur, Minibus)
 * around ANY center or viewport bounds across all 39 districts of Istanbul.
 * Uses spatial grid indexing for sub-millisecond viewport queries.
 */
export async function collectAreaStops(center, options = {}) {
  if (!Core.gecerliKonum(center)) return [];
  const {
    bounds = null,
    radiusM = 1200,
    railRadiusM = 1800,
    limit = 20,
    state = null,
    includeTransitous = true,
    includeMinibus = true,
  } = options;

  const [iettCatalog, minibusCatalog, trStops, liveMetroIst, liveMetroHat, mrIst, livePiers, denizPiers] = await Promise.all([
    options.iettCatalog !== undefined ? Promise.resolve(options.iettCatalog) : loadIettStopCatalog(state),
    options.minibusCatalog !== undefined
      ? Promise.resolve(options.minibusCatalog)
      : includeMinibus
      ? loadMinibusStopCatalog()
      : Promise.resolve({ stops: [], grid: new Map() }),
    options.trStops !== undefined
      ? Promise.resolve(options.trStops)
      : includeTransitous && API.transitous?.yakinDuraklar
      // Dış servisler yakın durak listesini en fazla bütçe kadar bekletir; sonuç önbelleğe girer.
      ? withinBudget(API.transitous.yakinDuraklar(center.lat, center.lon, Math.min(1200, Math.max(650, radiusM))).catch(() => []), FIRST_PAINT_BUDGET_MS, [])
      : Promise.resolve([]),
    options.metroIst !== undefined ? Promise.resolve(options.metroIst) : API.metro.istasyonlar().catch(() => []),
    options.metroHat !== undefined ? Promise.resolve(options.metroHat) : API.metro.hatlar().catch(() => []),
    options.mrIst !== undefined
      ? Promise.resolve(options.mrIst)
      : typeof API.marmaray?.istasyonlar === "function"
      ? API.marmaray.istasyonlar().catch(() => [])
      : Promise.resolve(API.marmaray?.istasyonlar || []),
    options.iskeleler !== undefined ? Promise.resolve(options.iskeleler) : withinBudget(API.iskeleler().catch(() => []), FIRST_PAINT_BUDGET_MS, []),
    options.denizPiers !== undefined ? Promise.resolve(options.denizPiers) : loadDenizPierFallback(),
  ]);

  let metroIst = liveMetroIst;
  let metroHat = liveMetroHat;
  if ((!metroIst?.length || !metroHat?.length) && options.metroIst === undefined) {
    const fb = await loadMetroFallback();
    if (!metroIst?.length) metroIst = fb.istasyonlar;
    if (!metroHat?.length) metroHat = fb.hatlar;
  }

  const rect = getBoundsRect(bounds, center, radiusM);
  const busStopsByCode = new Map();
  const busStopsList = [];

  // 1) IETT bus/metrobus stops (via O(1) spatial grid when available)
  const iettCandidates = iettCatalog?.grid?.size
    ? querySpatialGrid(iettCatalog.grid, rect.south, rect.west, rect.north, rect.east)
    : (iettCatalog?.stops || []).filter((st) => insideRect(rect, st.lat, st.lon));

  for (const st of iettCandidates) {
    const m = Core.mesafe(center, st);
    if (!bounds && m > radiusM) continue;
    const hatlar = st.hatlar || [];
    const linesPreview = formatPassingLinesPreview(hatlar, 4);
    const item = {
      tur: "otobus",
      ad: st.ad,
      kod: st.kod,
      stopId: "",
      lat: st.lat,
      lon: st.lon,
      hatlar,
      ...directionProps(st),
      m,
      alt: linesPreview || t("nav.otobus"),
      renk: "var(--mod-otobus)",
    };
    busStopsByCode.set(st.kod, item);
    busStopsList.push(item);
  }

  // 2) Merge Transitous stops (enriching stopId on matching IETT stops, adding uncatalogued stops)
  const extraStops = [];
  for (const st of trStops || []) {
    const lat = Number(st.lat);
    const lon = Number(st.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (bounds && !insideRect(rect, lat, lon)) continue;
    const m = Core.mesafe(center, { lat, lon });
    if (!bounds && m > Math.max(radiusM, 1200)) continue;

    const isFerry = st.modlar?.includes("FERRY");
    const kod = String(st.code || st.kod || "").trim();
    const stopId = String(st.stopId || st.id || "").trim();
    const ad = titleCaseTr(st.name || st.ad || t("common.stop"));

    if (!isFerry && kod && busStopsByCode.has(kod)) {
      const existing = busStopsByCode.get(kod);
      if (stopId && !existing.stopId) existing.stopId = stopId;
      continue;
    }

    if (!isFerry) {
      const normName = normalizeSearchText(ad);
      const nearMatch = busStopsList.find(
        (b) => !b.stopId && Core.mesafe(b, { lat, lon }) < 55 && normalizeSearchText(b.ad) === normName
      );
      if (nearMatch) {
        if (stopId) nearMatch.stopId = stopId;
        continue;
      }
    }

    const extraDir = isFerry
      ? inferFerryPierDirection({ ad })
      : kod
      ? getDirectionForStop({ kod }, state, iettCatalog)
      : null;

    extraStops.push({
      tur: isFerry ? "vapur" : "otobus",
      ad,
      kod,
      stopId,
      lat,
      lon,
      hatlar: kod ? getLinesForStop({ kod }, state, iettCatalog) : [],
      ...directionProps(extraDir),
      m,
      alt: t(isFerry ? "nav.vapur" : "nav.otobus"),
      renk: isFerry ? "var(--mod-vapur)" : "var(--mod-otobus)",
    });
  }

  // 3) Metro, Tramvay, Füniküler, Teleferik
  const hatMap = new Map((metroHat || []).map((h) => [h.id, h]));
  const metroByHat = groupMetroByHat(metroIst);
  for (const s of metroIst || []) {
    if (!Core.gecerliKonum(s)) continue;
    if (bounds && !insideRect(rect, s.lat, s.lon)) continue;
    const m = Core.mesafe(center, s);
    if (!bounds && m > railRadiusM) continue;
    const h = hatMap.get(s.hatId);
    const tur = railModeType(s.hat);
    const railDir = inferRailStationDirection(s, metroByHat.get(s.hatId));
    extraStops.push({
      tur,
      id: s.id,
      stopId: `metro:${s.id}`,
      hatId: s.hatId,
      ad: s.ad,
      hat: s.hat,
      lat: s.lat,
      lon: s.lon,
      ...directionProps(railDir),
      m,
      alt: `${s.hat} · ${t("nav.rayli")}`,
      renk: h?.renk || (tur === "tram" ? "var(--mod-tram)" : "var(--mod-metro)"),
    });
  }

  // 4) Marmaray
  for (const s of mrIst || []) {
    if (!Core.gecerliKonum(s)) continue;
    if (bounds && !insideRect(rect, s.lat, s.lon)) continue;
    const m = Core.mesafe(center, s);
    if (!bounds && m > railRadiusM) continue;
    const mrDir = inferMarmarayStationDirection(s, mrIst);
    extraStops.push({
      tur: "marmaray",
      id: "mr:" + s.ad,
      stopId: "mr:" + s.ad,
      idx: s.idx,
      ad: s.ad,
      hat: "MR",
      lat: s.lat,
      lon: s.lon,
      ...directionProps(mrDir),
      m,
      alt: "Marmaray",
      renk: "var(--mod-marmaray)",
    });
  }

  // 5) Vapur / Deniz piers (including Adalar & Bosphorus)
  const ferryTransitous = extraStops.filter((s) => s.tur === "vapur");
  for (const pier of mergePiers(livePiers, denizPiers)) {
    if (!Core.gecerliKonum(pier)) continue;
    if (bounds && !insideRect(rect, pier.lat, pier.lon)) continue;
    const m = Core.mesafe(center, pier);
    if (!bounds && m > railRadiusM) continue;
    const pierNorm = normalizeSearchText(pier.ad);
    const existingFerry = ferryTransitous.find(
      (f) => Core.mesafe(f, pier) < 120 && (normalizeSearchText(f.ad).includes(pierNorm) || pierNorm.includes(normalizeSearchText(f.ad)))
    );
    if (existingFerry) {
      existingFerry.op = pier.op || existingFerry.op || "Şehir Hatları";
      existingFerry.alt = existingFerry.op;
      if (!existingFerry.yonHedef) Object.assign(existingFerry, directionProps(inferFerryPierDirection(pier)));
      continue;
    }
    const pierDir = inferFerryPierDirection(pier);
    extraStops.push({
      tur: "vapur",
      ad: pier.ad,
      hat: t("nav.vapur"),
      op: pier.op || "Şehir Hatları",
      lat: pier.lat,
      lon: pier.lon,
      ...directionProps(pierDir),
      m,
      alt: pier.op || "Şehir Hatları",
      renk: "var(--mod-vapur)",
    });
  }

  // 6) Minibüs stops (spatial grid lookup, deduplicating exact overlapping names)
  if (includeMinibus && minibusCatalog?.stops?.length) {
    const mbCandidates = minibusCatalog.grid?.size
      ? querySpatialGrid(minibusCatalog.grid, rect.south, rect.west, rect.north, rect.east)
      : minibusCatalog.stops.filter((st) => insideRect(rect, st.lat, st.lon));
    const seenMb = new Set();
    for (const mb of mbCandidates) {
      const m = Core.mesafe(center, mb);
      if (!bounds && m > radiusM) continue;
      const dedupKey = `${mb._norm}:${Math.round(mb.lat * 2000)}:${Math.round(mb.lon * 2000)}`;
      if (seenMb.has(dedupKey)) continue;
      seenMb.add(dedupKey);
      const mbDir = inferMinibusDirection(mb);
      extraStops.push({
        tur: "minibus",
        stopId: mb.stopId,
        ad: mb.ad,
        lat: mb.lat,
        lon: mb.lon,
        ...directionProps(mbDir),
        m,
        alt: t("discovery.minibusLabel"),
        renk: "var(--mod-aktarma)",
      });
    }
  }

  const all = [...busStopsList, ...extraStops];
  all.sort((a, b) => a.m - b.m);
  return limit > 0 ? all.slice(0, limit) : all;
}

function medianCoordinate(points) {
  if (!points.length) return null;
  const lats = points.map((p) => p.lat).sort((a, b) => a - b);
  const lons = points.map((p) => p.lon).sort((a, b) => a - b);
  const mid = Math.floor(points.length / 2);
  return { lat: lats[mid], lon: lons[mid] };
}

/**
 * Search across ALL Istanbul stops (IETT, Metro, Tram, Marmaray, Vapur, Minibus)
 * and optional geocoder place results (any of the 39 districts, neighborhoods, streets).
 * Zero hardcoded area tables.
 */
export function searchAreasAndStops(query, options = {}) {
  const qNorm = normalizeSearchText(query);
  const qCompact = compactText(query);
  if (!qNorm) return { areas: [], stops: [], results: [] };

  const {
    iettCatalog = null,
    minibusCatalog = null,
    metroIst = [],
    metroHat = [],
    mrIst = [],
    iskeleler = [],
    geocoderPlaces = [],
    maxAreas = 5,
    maxStops = 8,
  } = options;

  // 1) Area / Place matches from geocoder (Transitous / OSM covers all 39 districts, mahalles, semts)
  const localizePlaceAlt = (place) => {
    const type = String(place.placeType || "").toUpperCase();
    let typeLabel;
    if (type === "STOP") typeLabel = t("discovery.typeStop");
    else if (type === "ADDRESS") typeLabel = t("discovery.typeAddress");
    else if (type === "STREET") typeLabel = t("discovery.typeStreet");
    else if (type === "PLACE") typeLabel = t("discovery.typePlace");
    else if (place.alt === "Durak") typeLabel = t("discovery.typeStop");
    else if (place.alt === "Adres") typeLabel = t("discovery.typeAddress");
    else if (place.alt === "Yer") typeLabel = t("discovery.typePlace");
    else return place.alt || t("discovery.areaTag");

    const district = (place.areas || []).find((a) => a?.adminLevel === 6)?.name || "";
    if (district && normalizeSearchText(district) !== normalizeSearchText(place.ad)) {
      return `${district} · ${typeLabel}`;
    }
    return typeLabel;
  };

  const areaScored = [];
  const seenAreaKeys = new Set();
  for (let i = 0; i < (geocoderPlaces || []).length; i++) {
    const place = geocoderPlaces[i];
    if (!Core.gecerliKonum(place) || place.tur === "durak") continue;
    const norm = normalizeSearchText(place.ad);
    const comp = compactText(place.ad);
    const alt = localizePlaceAlt(place);
    const altNorm = normalizeSearchText(alt);
    const exactKey = `${norm}|${altNorm}`;
    if (seenAreaKeys.has(exactKey)) continue;
    const nearDuplicate = areaScored.some(
      (existing) => normalizeSearchText(existing.ad) === norm && Core.mesafe(existing, place) < 2000
    );
    if (nearDuplicate) continue;
    seenAreaKeys.add(exactKey);

    let score = 78 - Math.min(20, i * 3);
    if (norm === qNorm || comp === qCompact) score = 104 - Math.min(10, i * 2);
    else if (norm.startsWith(qNorm) || comp.startsWith(qCompact)) score = 92 - Math.min(10, i * 2);
    areaScored.push({
      kind: "area",
      ad: place.ad,
      lat: place.lat,
      lon: place.lon,
      zoom: 14,
      alt,
      placeType: place.placeType,
      score,
    });
  }

  // 2) Stop matches across Metro/Tram, Marmaray, Vapur, IETT bus, and Minibus
  const stopScored = [];
  const hatMap = new Map((metroHat || []).map((h) => [h.id, h]));
  const metroByHat = groupMetroByHat(metroIst);

  for (const s of metroIst || []) {
    if (!Core.gecerliKonum(s)) continue;
    const norm = normalizeSearchText(s.ad);
    const comp = compactText(s.ad);
    const hatNorm = normalizeSearchText(s.hat);
    let score = 0;
    if (norm === qNorm || comp === qCompact) score = 96;
    else if (norm.startsWith(qNorm) || comp.startsWith(qCompact)) score = 80;
    else if (norm.includes(qNorm) || comp.includes(qCompact)) score = 64;
    else if (hatNorm === qNorm) score = 55;
    if (score > 0) {
      const h = hatMap.get(s.hatId);
      const tur = railModeType(s.hat);
      const railDir = inferRailStationDirection(s, metroByHat.get(s.hatId));
      stopScored.push({
        kind: "stop",
        tur,
        id: s.id,
        stopId: `metro:${s.id}`,
        hatId: s.hatId,
        hat: s.hat,
        ad: s.ad,
        lat: s.lat,
        lon: s.lon,
        ...directionProps(railDir),
        alt: `${s.hat} · ${t("nav.rayli")}`,
        renk: h?.renk || (tur === "tram" ? "var(--mod-tram)" : "var(--mod-metro)"),
        score,
      });
    }
  }

  for (const s of mrIst || []) {
    if (!Core.gecerliKonum(s)) continue;
    const norm = normalizeSearchText(s.ad);
    const comp = compactText(s.ad);
    let score = 0;
    if (norm === qNorm || comp === qCompact) score = 95;
    else if (norm.startsWith(qNorm) || comp.startsWith(qCompact)) score = 79;
    else if (norm.includes(qNorm) || comp.includes(qCompact)) score = 63;
    if (score > 0) {
      const mrDir = inferMarmarayStationDirection(s, mrIst);
      stopScored.push({
        kind: "stop",
        tur: "marmaray",
        id: "mr:" + s.ad,
        stopId: "mr:" + s.ad,
        idx: s.idx,
        hat: "MR",
        ad: s.ad,
        lat: s.lat,
        lon: s.lon,
        ...directionProps(mrDir),
        alt: "Marmaray",
        renk: "var(--mod-marmaray)",
        score,
      });
    }
  }

  for (const pier of iskeleler || []) {
    if (!Core.gecerliKonum(pier)) continue;
    const norm = normalizeSearchText(pier.ad);
    const comp = compactText(pier.ad);
    let score = 0;
    if (norm === qNorm || comp === qCompact) score = 94;
    else if (norm.startsWith(qNorm) || comp.startsWith(qCompact)) score = 78;
    else if (norm.includes(qNorm) || comp.includes(qCompact)) score = 62;
    if (score > 0) {
      const pierDir = inferFerryPierDirection(pier);
      stopScored.push({
        kind: "stop",
        tur: "vapur",
        ad: pier.ad,
        op: pier.op || "Şehir Hatları",
        lat: pier.lat,
        lon: pier.lon,
        ...directionProps(pierDir),
        alt: `${pier.op || "Şehir Hatları"} · ${t("nav.vapur")}`,
        renk: "var(--mod-vapur)",
        score,
      });
    }
  }

  const areaCandidateStops = [];
  for (const st of iettCatalog?.stops || []) {
    const codeMatch = st.kod === qCompact || (qCompact.length >= 4 && st.kod.startsWith(qCompact));
    const norm = st._norm || normalizeSearchText(st.ad);
    const comp = st._compact || compactText(st.ad);
    let score = 0;
    if (codeMatch) score = 98;
    else if (norm === qNorm || comp === qCompact) score = 92;
    else if (norm.startsWith(qNorm) || comp.startsWith(qCompact)) score = 76;
    else if (norm.includes(qNorm) || comp.includes(qCompact)) score = 58;
    if (score > 0) {
      if (!codeMatch) areaCandidateStops.push(st);
      const lineBoost = Math.min(8, (st.hatlar?.length || 0) * 0.5);
      const preview = formatPassingLinesPreview(st.hatlar, 4);
      stopScored.push({
        kind: "stop",
        tur: "otobus",
        kod: st.kod,
        stopId: "",
        ad: st.ad,
        lat: st.lat,
        lon: st.lon,
        hatlar: st.hatlar || [],
        ...directionProps(st),
        alt: preview ? `${t("common.stopCode", { kod: st.kod })} · ${preview}` : t("common.stopCode", { kod: st.kod }),
        renk: "var(--mod-otobus)",
        score: score + lineBoost,
      });
    }
  }

  // Minibüs stop matches (keep lighter weight than major transit hubs when tied)
  const seenMbNames = new Set();
  for (const mb of minibusCatalog?.stops || []) {
    const norm = mb._norm || normalizeSearchText(mb.ad);
    const comp = mb._compact || compactText(mb.ad);
    let score = 0;
    if (norm === qNorm || comp === qCompact) score = 84;
    else if (norm.startsWith(qNorm) || comp.startsWith(qCompact)) score = 70;
    else if (norm.includes(qNorm) || comp.includes(qCompact)) score = 52;
    if (score > 0) {
      const key = `${norm}:${Math.round(mb.lat * 100)}:${Math.round(mb.lon * 100)}`;
      if (seenMbNames.has(key)) continue;
      seenMbNames.add(key);
      const mbDir = inferMinibusDirection(mb);
      stopScored.push({
        kind: "stop",
        tur: "minibus",
        stopId: mb.stopId,
        ad: mb.ad,
        lat: mb.lat,
        lon: mb.lon,
        ...directionProps(mbDir),
        alt: t("discovery.minibusLabel"),
        renk: "var(--mod-aktarma)",
        score,
      });
    }
  }

  // If no geocoder area matched yet (e.g. offline or instant keystroke before geocoder resolves),
  // dynamically derive an area centroid from matching stops across Istanbul — zero hardcoded list!
  if (!areaScored.length && !/^\d+$/.test(qCompact) && qNorm.length >= 3) {
    const clusterSeeds = [...areaCandidateStops, ...stopScored.filter((s) => s.tur !== "minibus")];
    if (clusterSeeds.length >= 2) {
      const center = medianCoordinate(clusterSeeds);
      if (center) {
        areaScored.push({
          kind: "area",
          ad: titleCaseTr(query.trim()),
          lat: center.lat,
          lon: center.lon,
          zoom: 14,
          alt: t("discovery.areaStopsCount", { n: clusterSeeds.length }),
          score: 97,
        });
      }
    }
  }

  areaScored.sort((a, b) => b.score - a.score || a.ad.localeCompare(b.ad, "tr"));
  const areas = areaScored.slice(0, maxAreas);

  stopScored.sort((a, b) => b.score - a.score || a.ad.localeCompare(b.ad, "tr"));
  const stops = stopScored.slice(0, maxStops);

  // Son sıra Rota önerileriyle ortak kuraldan geçer (core/placeRank.js); puan yalnız eşitliği bozar.
  const results = yerSirala(
    query,
    [...areas, ...stops].sort((a, b) => b.score - a.score || (a.kind === b.kind ? a.ad.localeCompare(b.ad, "tr") : a.kind === "area" ? -1 : 1))
  );

  return { areas, stops, results: results.slice(0, maxAreas + maxStops) };
}

/**
 * Filter IETT service announcements relevant to a stop (by passing lines or stop name/code).
 */
export function filterStopAnnouncements(duyurular, stop, lines = []) {
  if (!Array.isArray(duyurular) || !duyurular.length) return [];
  const lineSet = new Set((lines || []).map((h) => String(h || "").trim().toUpperCase()).filter(Boolean));
  const stopNameNorm = normalizeSearchText(stop?.ad || "");
  const stopKod = String(stop?.kod || "").trim();
  // Durak kodu yalnız tam sayı olarak eşleşir: "100" kodu "1000" ya da "21004" içinde aranmaz.
  const stopKodRe = stopKod
    ? new RegExp(`(?<![\\p{L}\\p{N}])${stopKod.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u")
    : null;
  const checkName = stopNameNorm.length >= 4;

  const out = [];
  const seen = new Set();
  for (const item of duyurular) {
    if (!item) continue;
    const hatKod = String(item.hatKod || item.hat || item.HATKODU || "").trim().toUpperCase();
    const mesaj = String(item.mesaj || item.MESAJ || "").trim();
    if (!mesaj) continue;
    const msgNorm = normalizeSearchText(mesaj);
    const matchesLine = Boolean(hatKod && lineSet.has(hatKod));
    const matchesStop =
      (stopKodRe && stopKodRe.test(mesaj)) ||
      (checkName && msgNorm.includes(stopNameNorm));
    if (!matchesLine && !matchesStop) continue;
    const key = `${hatKod}|${mesaj}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      hat: hatKod,
      tip: String(item.tip || item.TIP || "").trim(),
      saat: String(item.saat || item.GUNCELLEME_SAATI || "").trim(),
      mesaj,
      matchesStop,
    });
  }
  out.sort((a, b) => Number(b.matchesStop) - Number(a.matchesStop));
  return out;
}
