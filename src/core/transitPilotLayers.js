/**
 * İstanbul Ulaşım — Faz 6C Ek Deniz, Minibüs ve Taksi Dolmuş Harita Pilotu Çekirdeği
 *
 * Kapsam:
 * - İBB Açık Veri yetkili GeoJSON kaynaklarından (deniz hatları/iskeleleri, minibüs hatları/durakları,
 *   taksi dolmuş hatları/durakları) doğrulanmış geometri normalizasyonu.
 * - Kaynak, atıf/lisans ve tazelik (freshness) doğrulaması.
 * - Çevrimdışı (offline) paketlenmiş pilot veri yükleme ve doğrulama.
 * - Süresi dolmuş GTFS takviminden (ör. 2024-12-31 sonlu İBB GTFS) güncel saat veya rota üretimini engelleme.
 *
 * Not: Bu modül yalnızca harita pilotu geometrisi ve kaynak/güncelleme bilgisini işler;
 * ortak harita, rota motoru, i18n, service worker ve veri derleyici entegrasyonu sonraya bırakılmıştır.
 */

export const PILOT_SCHEMA_VERSION = "1.0.0";

export const ISTANBUL_BBOX = Object.freeze({
  minLat: 40.7,
  maxLat: 41.6,
  minLon: 27.85,
  maxLon: 30.05,
});

export const DEFAULT_STALE_AFTER_DAYS = 90;
export const DEFAULT_MAX_FUTURE_SKEW_DAYS = 1;
const DAY_MS = 86_400_000;

export const IBB_OPEN_DATA_LICENSE = Object.freeze({
  id: "ibb-license",
  name: "İstanbul Büyükşehir Belediyesi Açık Veri Lisansı",
  nameEn: "Istanbul Metropolitan Municipality Open Data License",
  url: "https://data.ibb.gov.tr/license",
  attributionRequired: true,
  defaultAttributionTr:
    "Atıf 4.0 Uluslararası (CC BY 4.0) kapsamında lisanslanan kamu sektörü bilgilerini içerir.",
  defaultAttributionEn:
    "Contains public sector information licensed under Attribution 4.0 International (CC BY 4.0).",
  provider: "İstanbul Büyükşehir Belediyesi (İBB) Açık Veri Portalı",
  nonEndorsement: true,
});

export const GEOMETRY_ONLY_CAPABILITIES = Object.freeze({
  geometryOnly: true,
  schedules: false,
  realtime: false,
  routing: false,
});

export const PILOT_LAYER_CATALOG = Object.freeze({
  deniz: Object.freeze({
    id: "deniz",
    mode: "maritime",
    file: "pilot-deniz.json",
    includes: Object.freeze(["routes", "stops"]),
    datasets: Object.freeze([
      "deniz-ulasim-hatlari-vektor-verisi",
      "deniz-ulasim-istasyonlari-vektor-verisi",
    ]),
  }),
  minibus_hatlar: Object.freeze({
    id: "minibus_hatlar",
    mode: "minibus",
    file: "pilot-minibus-hatlar.json",
    includes: Object.freeze(["routes"]),
    datasets: Object.freeze(["minibus-hatlari-verisi"]),
  }),
  minibus_duraklar: Object.freeze({
    id: "minibus_duraklar",
    mode: "minibus",
    file: "pilot-minibus-duraklar.json",
    includes: Object.freeze(["stops"]),
    datasets: Object.freeze(["minibus-duraklari-verisi"]),
  }),
  taksi_dolmus: Object.freeze({
    id: "taksi_dolmus",
    mode: "taxi_dolmus",
    file: "pilot-taksi-dolmus.json",
    includes: Object.freeze(["routes", "stops"]),
    datasets: Object.freeze([
      "taksi-dolmus-hatlari-verisi",
      "taksi-dolmus-duraklari-verisi",
    ]),
  }),
});

export const PILOT_MANIFEST_FILE = "pilot-manifest.json";

const MARITIME_OPERATOR_HINTS = [
  { pattern: /\bŞH\.?\b|ŞEHİR HATLARI/i, label: "Şehir Hatları" },
  { pattern: /\bİDO\b|\bIDO\b/i, label: "İDO" },
  { pattern: /\bTURYOL\b/i, label: "Turyol" },
  { pattern: /\bDENTUR\b/i, label: "Dentur Avrasya" },
  { pattern: /\bMAVİ MARMARA\b/i, label: "Mavi Marmara" },
  { pattern: /\bPRENSTUR\b/i, label: "Prenstur" },
  { pattern: /\bBUDO\b/i, label: "BUDO" },
  { pattern: /\bBEYDEN\b/i, label: "Beyden" },
  { pattern: /\bSEYRÜSEFA\b/i, label: "Seyrüsefa" },
];

function cleanText(value) {
  if (value == null) return "";
  return String(value).replace(/\s+/g, " ").trim();
}

export function roundCoord(value, precision = 5) {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

export function isValidCoordinate(lon, lat, bbox = ISTANBUL_BBOX) {
  if (typeof lon !== "number" || typeof lat !== "number") return false;
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
  if (bbox) {
    if (
      lat < bbox.minLat ||
      lat > bbox.maxLat ||
      lon < bbox.minLon ||
      lon > bbox.maxLon
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Normalize a GeoJSON [lon, lat] position to Leaflet/Core [lat, lon] tuple.
 * Returns null if the coordinate is malformed or out of bounds.
 */
export function normalizeGeoJsonPosition(coord, opts = {}) {
  const { bbox = ISTANBUL_BBOX, precision = 5 } = opts;
  if (!Array.isArray(coord) || coord.length < 2) return null;
  const lon = coord[0];
  const lat = coord[1];
  if (!isValidCoordinate(lon, lat, bbox)) return null;
  return [roundCoord(lat, precision), roundCoord(lon, precision)];
}

/**
 * Validate an already [lat, lon] coordinate tuple (used for bundled offline JSON).
 */
export function normalizeLatLonPosition(coord, opts = {}) {
  const { bbox = ISTANBUL_BBOX, precision = 5 } = opts;
  if (!Array.isArray(coord) || coord.length < 2) return null;
  const lat = coord[0];
  const lon = coord[1];
  if (!isValidCoordinate(lon, lat, bbox)) return null;
  return [roundCoord(lat, precision), roundCoord(lon, precision)];
}

function perpDistanceMeters(pt, start, end) {
  const refLatRad = ((start[0] + end[0]) * 0.5 * Math.PI) / 180;
  const kx = 111_320 * Math.cos(refLatRad);
  const ky = 110_540;
  const px = (pt[1] - start[1]) * kx;
  const py = (pt[0] - start[0]) * ky;
  const bx = (end[1] - start[1]) * kx;
  const by = (end[0] - start[0]) * ky;
  const lenSq = bx * bx + by * by;
  if (lenSq === 0) return Math.hypot(px, py);
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  return Math.hypot(px - t * bx, py - t * by);
}

/**
 * Douglas-Peucker simplification in meters on [lat, lon] polyline segments.
 * Preserves first and last vertices and never reduces a valid segment below 2 points.
 */
export function simplifyLatLonLine(points, toleranceM = 0) {
  if (!Array.isArray(points) || points.length <= 2 || !(toleranceM > 0)) {
    return Array.isArray(points) ? points.slice() : [];
  }

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];

  while (stack.length) {
    const [first, last] = stack.pop();
    let maxDist = 0;
    let maxIdx = -1;
    for (let i = first + 1; i < last; i++) {
      const d = perpDistanceMeters(points[i], points[first], points[last]);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxIdx !== -1 && maxDist > toleranceM) {
      keep[maxIdx] = 1;
      stack.push([first, maxIdx], [maxIdx, last]);
    }
  }

  const out = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}

function dedupeConsecutivePoints(points) {
  if (!points.length) return [];
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = out[out.length - 1];
    const curr = points[i];
    if (curr[0] !== prev[0] || curr[1] !== prev[1]) {
      out.push(curr);
    }
  }
  return out;
}

function computePointsBbox(segments) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const seg of segments) {
    for (const [lat, lon] of seg) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
    }
  }
  if (!Number.isFinite(minLat)) return null;
  return [minLat, minLon, maxLat, maxLon];
}

function mergeBboxes(a, b) {
  if (!a) return b ? b.slice() : null;
  if (!b) return a.slice();
  return [
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.max(a[2], b[2]),
    Math.max(a[3], b[3]),
  ];
}

function normalizeRawLineRing(rawCoords, opts) {
  if (!Array.isArray(rawCoords) || rawCoords.length < 2) {
    return { ok: false, reason: "degenerate_line", rawPoints: Array.isArray(rawCoords) ? rawCoords.length : 0, droppedPoints: 0 };
  }

  const { coordOrder = "lonlat", simplifyToleranceM = 0 } = opts;
  const parsePos = coordOrder === "latlon" ? normalizeLatLonPosition : normalizeGeoJsonPosition;

  const valid = [];
  let droppedPoints = 0;
  let outOfBoundsCount = 0;

  for (const coord of rawCoords) {
    const pos = parsePos(coord, opts);
    if (pos) {
      valid.push(pos);
    } else {
      droppedPoints++;
      if (
        Array.isArray(coord) &&
        coord.length >= 2 &&
        typeof coord[0] === "number" &&
        typeof coord[1] === "number" &&
        Number.isFinite(coord[0]) &&
        Number.isFinite(coord[1])
      ) {
        outOfBoundsCount++;
      }
    }
  }

  const deduped = dedupeConsecutivePoints(valid);
  if (deduped.length < 2) {
    const reason =
      valid.length === 0 && outOfBoundsCount > 0
        ? "out_of_bounds"
        : valid.length === 0 && droppedPoints > 0
          ? "invalid_coordinates"
          : "degenerate_line";
    return {
      ok: false,
      reason,
      rawPoints: rawCoords.length,
      droppedPoints,
    };
  }

  const finalPoints =
    simplifyToleranceM > 0 ? simplifyLatLonLine(deduped, simplifyToleranceM) : deduped;

  if (finalPoints.length < 2) {
    return {
      ok: false,
      reason: "degenerate_line",
      rawPoints: rawCoords.length,
      droppedPoints,
    };
  }

  return {
    ok: true,
    points: finalPoints,
    rawPoints: rawCoords.length,
    droppedPoints,
  };
}

/**
 * Normalize a GeoJSON LineString or MultiLineString geometry into validated [lat, lon] segments.
 */
export function normalizeLineGeometry(geometry, opts = {}) {
  if (!geometry || typeof geometry !== "object") {
    return { ok: false, reason: "missing_geometry", segments: [], rawPointCount: 0, pointCount: 0, droppedPoints: 0, droppedSegments: 0 };
  }

  const { type, coordinates } = geometry;
  if (type !== "LineString" && type !== "MultiLineString") {
    return { ok: false, reason: "unsupported_geometry_type", segments: [], rawPointCount: 0, pointCount: 0, droppedPoints: 0, droppedSegments: 0 };
  }
  if (!Array.isArray(coordinates) || coordinates.length === 0) {
    return { ok: false, reason: "empty_coordinates", segments: [], rawPointCount: 0, pointCount: 0, droppedPoints: 0, droppedSegments: 0 };
  }

  const rawSegments = type === "LineString" ? [coordinates] : coordinates;
  const segments = [];
  let rawPointCount = 0;
  let pointCount = 0;
  let droppedPoints = 0;
  let droppedSegments = 0;
  let lastFailReason = "degenerate_line";

  for (const rawSeg of rawSegments) {
    const res = normalizeRawLineRing(rawSeg, opts);
    rawPointCount += res.rawPoints;
    droppedPoints += res.droppedPoints;
    if (res.ok) {
      segments.push(res.points);
      pointCount += res.points.length;
    } else {
      droppedSegments++;
      lastFailReason = res.reason;
    }
  }

  if (!segments.length) {
    return {
      ok: false,
      reason: lastFailReason,
      segments: [],
      rawPointCount,
      pointCount: 0,
      droppedPoints,
      droppedSegments,
    };
  }

  return {
    ok: true,
    reason: null,
    segments,
    bbox: computePointsBbox(segments),
    rawPointCount,
    pointCount,
    droppedPoints,
    droppedSegments,
  };
}

/**
 * Normalize a GeoJSON Point geometry into validated { lat, lon }.
 */
export function normalizePointGeometry(geometry, opts = {}) {
  if (!geometry || typeof geometry !== "object") {
    return { ok: false, reason: "missing_geometry" };
  }
  if (geometry.type !== "Point") {
    return { ok: false, reason: "unsupported_geometry_type" };
  }
  if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2) {
    return { ok: false, reason: "invalid_coordinates" };
  }

  const [lon, lat] = geometry.coordinates;
  if (typeof lon !== "number" || typeof lat !== "number" || !Number.isFinite(lon) || !Number.isFinite(lat)) {
    return { ok: false, reason: "invalid_coordinates" };
  }

  const pos = normalizeGeoJsonPosition(geometry.coordinates, opts);
  if (!pos) {
    return { ok: false, reason: "out_of_bounds" };
  }
  return { ok: true, reason: null, lat: pos[0], lon: pos[1] };
}

/**
 * Conservative heuristic to surface operator hints embedded in İBB pier names (e.g. "Kadıköy İDO").
 * Does NOT assert an authoritative operator ID or active schedule binding.
 */
export function inferMaritimeOperatorHint(pierName) {
  const text = cleanText(pierName);
  if (!text) return null;
  for (const entry of MARITIME_OPERATOR_HINTS) {
    if (entry.pattern.test(text)) return entry.label;
  }
  return null;
}

function makeStableFeatureId(prefix, parts, index) {
  const slug = parts
    .map((p) => cleanText(p))
    .filter(Boolean)
    .join("|")
    .toLocaleLowerCase("tr-TR")
    .replace(/[^a-z0-9çğıöşü]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${prefix}:${index + 1}${slug ? ":" + slug : ""}`;
}

/**
 * Normalize an authoritative İBB GeoJSON FeatureCollection for one of the 6 pilot schemas:
 * - "maritime_route"      (deniz-ulasim-hatlari-vektor-verisi)
 * - "maritime_pier"       (deniz-ulasim-istasyonlari-vektor-verisi)
 * - "minibus_route"       (minibus-hatlari-verisi)
 * - "minibus_stop"        (minibus-duraklari-verisi)
 * - "taxi_dolmus_route"   (taksi-dolmus-hatlari-verisi)
 * - "taxi_dolmus_stop"    (taksi-dolmus-duraklari-verisi)
 */
export function normalizeIbbGeoJson(geojson, kind, opts = {}) {
  const {
    bbox = ISTANBUL_BBOX,
    precision = 5,
    simplifyToleranceM = 0,
    dedupeStops = true,
  } = opts;

  const isRouteKind =
    kind === "maritime_route" || kind === "minibus_route" || kind === "taxi_dolmus_route";
  const isStopKind =
    kind === "maritime_pier" || kind === "minibus_stop" || kind === "taxi_dolmus_stop";

  if (!isRouteKind && !isStopKind) {
    return {
      ok: false,
      kind,
      items: [],
      stats: { rawCount: 0, validCount: 0, droppedCount: 0, duplicateCount: 0, droppedByReason: {}, rawPointCount: 0, normalizedPointCount: 0, bbox: null },
      warnings: [],
      error: `Desteklenmeyen veri şeması türü: ${String(kind)}`,
    };
  }

  if (!geojson || typeof geojson !== "object" || geojson.type !== "FeatureCollection" || !Array.isArray(geojson.features)) {
    return {
      ok: false,
      kind,
      items: [],
      stats: { rawCount: 0, validCount: 0, droppedCount: 0, duplicateCount: 0, droppedByReason: { invalid_feature_collection: 1 }, rawPointCount: 0, normalizedPointCount: 0, bbox: null },
      warnings: [],
      error: "Geçersiz GeoJSON FeatureCollection yapısı",
    };
  }

  const items = [];
  const droppedByReason = {};
  const warnings = [];
  const seenStops = new Set();

  let droppedCount = 0;
  let duplicateCount = 0;
  let unnamedCount = 0;
  let rawPointCount = 0;
  let normalizedPointCount = 0;
  let droppedPointsTotal = 0;
  let droppedSegmentsTotal = 0;
  let aggregateBbox = null;

  const bumpDrop = (reason) => {
    droppedCount++;
    droppedByReason[reason] = (droppedByReason[reason] || 0) + 1;
  };

  for (let i = 0; i < geojson.features.length; i++) {
    const feature = geojson.features[i];
    if (!feature || typeof feature !== "object" || feature.type !== "Feature") {
      bumpDrop("invalid_feature");
      continue;
    }
    const props = feature.properties && typeof feature.properties === "object" ? feature.properties : {};

    if (isRouteKind) {
      const geom = normalizeLineGeometry(feature.geometry, { bbox, precision, simplifyToleranceM });
      rawPointCount += geom.rawPointCount;
      droppedPointsTotal += geom.droppedPoints;
      droppedSegmentsTotal += geom.droppedSegments;

      if (!geom.ok) {
        bumpDrop(geom.reason);
        continue;
      }

      normalizedPointCount += geom.pointCount;
      aggregateBbox = mergeBboxes(aggregateBbox, geom.bbox);

      if (kind === "maritime_route") {
        const name = cleanText(props.ISIM_HAT);
        const serviceType = cleanText(props.TUR_HAT) || "Belirtilmemiş";
        const routeText = cleanText(props.HAT_ROTA);
        if (!name && !routeText) {
          bumpDrop("missing_required_properties");
          continue;
        }
        items.push({
          id: makeStableFeatureId("deniz-hat", [serviceType, name || routeText], i),
          mode: "maritime",
          name: name || routeText,
          serviceType,
          routeText: routeText || name,
          isSupplementary: !/^şehir hatları$/i.test(serviceType),
          segments: geom.segments,
          bbox: geom.bbox,
          pointCount: geom.pointCount,
        });
      } else if (kind === "minibus_route") {
        const lineCode = cleanText(props.HATNO || props.HAT_NO);
        const name = cleanText(props.HAT_ADI);
        const variant = cleanText(props.GUZERGAH);
        if (!lineCode && !name) {
          bumpDrop("missing_required_properties");
          continue;
        }
        items.push({
          id: makeStableFeatureId("minibus-hat", [lineCode, name], i),
          mode: "minibus",
          lineCode: lineCode || null,
          name: name || lineCode,
          variant: variant || null,
          segments: geom.segments,
          bbox: geom.bbox,
          pointCount: geom.pointCount,
        });
      } else {
        const lineCode = cleanText(props.HAT_NO || props.HATNO);
        const name = cleanText(props.HAT_ADI);
        const variant = cleanText(props.GUZERGAH);
        if (!lineCode && !name) {
          bumpDrop("missing_required_properties");
          continue;
        }
        items.push({
          id: makeStableFeatureId("taksi-dolmus-hat", [lineCode, name], i),
          mode: "taxi_dolmus",
          lineCode: lineCode || null,
          name: name || lineCode,
          variant: variant || null,
          segments: geom.segments,
          bbox: geom.bbox,
          pointCount: geom.pointCount,
        });
      }
    } else {
      rawPointCount++;
      const pt = normalizePointGeometry(feature.geometry, { bbox, precision });
      if (!pt.ok) {
        bumpDrop(pt.reason);
        continue;
      }

      if (kind === "maritime_pier") {
        const name = cleanText(props.ISKELE_AD);
        if (!name) unnamedCount++;
        const dedupeKey = `${pt.lat},${pt.lon}|${name.toLocaleLowerCase("tr-TR")}`;
        if (dedupeStops && seenStops.has(dedupeKey)) {
          duplicateCount++;
          continue;
        }
        seenStops.add(dedupeKey);
        normalizedPointCount++;
        aggregateBbox = mergeBboxes(aggregateBbox, [pt.lat, pt.lon, pt.lat, pt.lon]);
        const operatorHint = inferMaritimeOperatorHint(name);
        items.push({
          id: makeStableFeatureId("deniz-iskele", [name], i),
          mode: "maritime",
          name: name || null,
          unnamed: !name,
          operatorHint,
          operatorHintSource: operatorHint ? "name_label_heuristic" : null,
          lat: pt.lat,
          lon: pt.lon,
        });
      } else if (kind === "minibus_stop") {
        const name = cleanText(props.DURAK_ADI);
        if (!name) unnamedCount++;
        const dedupeKey = `${pt.lat},${pt.lon}|${name.toLocaleLowerCase("tr-TR")}`;
        if (dedupeStops && seenStops.has(dedupeKey)) {
          duplicateCount++;
          continue;
        }
        seenStops.add(dedupeKey);
        normalizedPointCount++;
        aggregateBbox = mergeBboxes(aggregateBbox, [pt.lat, pt.lon, pt.lat, pt.lon]);
        items.push({
          id: makeStableFeatureId("minibus-durak", [name], i),
          mode: "minibus",
          name: name || null,
          unnamed: !name,
          lat: pt.lat,
          lon: pt.lon,
        });
      } else {
        const name = cleanText(props.DURAK_ADI);
        const note = cleanText(props.ACIKLAMA);
        if (!name) unnamedCount++;
        const dedupeKey = `${pt.lat},${pt.lon}|${name.toLocaleLowerCase("tr-TR")}|${note.toLocaleLowerCase("tr-TR")}`;
        if (dedupeStops && seenStops.has(dedupeKey)) {
          duplicateCount++;
          continue;
        }
        seenStops.add(dedupeKey);
        normalizedPointCount++;
        aggregateBbox = mergeBboxes(aggregateBbox, [pt.lat, pt.lon, pt.lat, pt.lon]);
        items.push({
          id: makeStableFeatureId("taksi-dolmus-durak", [name], i),
          mode: "taxi_dolmus",
          name: name || null,
          unnamed: !name,
          note: note || null,
          lat: pt.lat,
          lon: pt.lon,
        });
      }
    }
  }

  if (droppedCount > 0) {
    warnings.push(`${droppedCount} bozuk veya kapsam dışı geometri kaydı ayıklandı.`);
  }
  if (droppedPointsTotal > 0) {
    warnings.push(`${droppedPointsTotal} geçersiz koordinat noktası atıldı.`);
  }
  if (droppedSegmentsTotal > 0) {
    warnings.push(`${droppedSegmentsTotal} geçersiz alt segment atıldı.`);
  }
  if (unnamedCount > 0) {
    warnings.push(`${unnamedCount} durak/iskele kaydında ad alanı boş.`);
  }
  if (duplicateCount > 0) {
    warnings.push(`${duplicateCount} birebir yinelenen nokta ayıklandı.`);
  }

  return {
    ok: items.length > 0,
    kind,
    items,
    stats: {
      rawCount: geojson.features.length,
      validCount: items.length,
      droppedCount,
      duplicateCount,
      unnamedCount,
      droppedPointsTotal,
      droppedSegmentsTotal,
      droppedByReason,
      rawPointCount,
      normalizedPointCount,
      bbox: aggregateBbox,
    },
    warnings,
    error: items.length > 0 ? null : "Geçerli geometri kaydı bulunamadı",
  };
}

/**
 * Parse CKAN ISO timestamps (UTC when no offset is present), HTTP Last-Modified headers,
 * or epoch milliseconds into epoch ms. Returns null when missing or invalid.
 */
export function parseSourceTimestamp(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  const str = String(value).trim();
  if (!str) return null;

  // CKAN metadata_modified / last_modified values omit timezone and are UTC.
  const isoNoTz = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?$/.exec(str);
  if (isoNoTz) {
    const ms = Date.parse(`${str}Z`);
    return Number.isFinite(ms) ? ms : null;
  }

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
      return null;
    }
    return d.getTime();
  }

  const ms = Date.parse(str);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Evaluate attribution & license compliance for a pilot source record.
 */
export function evaluateSourceAttribution(sourceMeta) {
  if (!sourceMeta || typeof sourceMeta !== "object") {
    return {
      valid: false,
      provider: null,
      licenseId: null,
      licenseName: null,
      licenseUrl: null,
      attributionNotice: null,
      nonEndorsement: true,
      missingFields: ["provider", "license", "attribution"],
    };
  }

  const provider = cleanText(sourceMeta.provider || sourceMeta.organization);
  const license = sourceMeta.license && typeof sourceMeta.license === "object" ? sourceMeta.license : null;
  const licenseId = cleanText(license?.id || sourceMeta.licenseId);
  const licenseName = cleanText(license?.name || sourceMeta.licenseTitle);
  const licenseUrl = cleanText(license?.url || sourceMeta.licenseUrl);
  const attributionNotice = cleanText(
    sourceMeta.attribution ||
      sourceMeta.attributionNotice ||
      license?.defaultAttributionTr ||
      license?.attribution
  );

  const missingFields = [];
  if (!provider) missingFields.push("provider");
  if (!licenseId && !licenseUrl) missingFields.push("license");
  if (!attributionNotice) missingFields.push("attribution");

  return {
    valid: missingFields.length === 0,
    provider: provider || null,
    licenseId: licenseId || null,
    licenseName: licenseName || null,
    licenseUrl: licenseUrl || null,
    attributionNotice: attributionNotice || null,
    nonEndorsement: sourceMeta.nonEndorsement !== false,
    missingFields,
  };
}

/**
 * Evaluate source metadata freshness and update status honestly.
 * Never claims "fresh" when timestamp is missing, invalid, future-skewed, or stale.
 * Always flags that catalog modified date does not prove daily active service operation.
 */
export function evaluateSourceFreshness(sourceMeta, opts = {}) {
  const {
    nowMs = Date.now(),
    staleAfterDays = DEFAULT_STALE_AFTER_DAYS,
    maxFutureSkewDays = DEFAULT_MAX_FUTURE_SKEW_DAYS,
  } = opts;

  if (!sourceMeta || typeof sourceMeta !== "object") {
    return {
      status: "missing",
      isFresh: false,
      isStale: false,
      isUsable: false,
      lastModified: null,
      lastModifiedMs: null,
      fetchedAt: null,
      fetchedAtMs: null,
      ageDays: null,
      staleAfterDays,
      catalogDateReflectsFileUpdateOnly: true,
      reasons: ["missing_source_metadata"],
      attribution: evaluateSourceAttribution(null),
    };
  }

  const attribution = evaluateSourceAttribution(sourceMeta);
  const lastModifiedRaw = sourceMeta.lastModified || sourceMeta.catalogUpdatedAt || sourceMeta.updatedAt || null;
  const lastModifiedMs = parseSourceTimestamp(lastModifiedRaw);
  const fetchedAtRaw = sourceMeta.fetchedAt || sourceMeta.verifiedAt || null;
  const fetchedAtMs = parseSourceTimestamp(fetchedAtRaw);
  const reasons = [];

  if (!attribution.valid) {
    reasons.push("incomplete_attribution");
  }

  if (lastModifiedMs == null) {
    reasons.push(lastModifiedRaw ? "invalid_last_modified" : "missing_last_modified");
    return {
      status: "unknown",
      isFresh: false,
      isStale: false,
      isUsable: true,
      lastModified: lastModifiedRaw ? String(lastModifiedRaw) : null,
      lastModifiedMs: null,
      fetchedAt: fetchedAtRaw ? String(fetchedAtRaw) : null,
      fetchedAtMs,
      ageDays: null,
      staleAfterDays,
      catalogDateReflectsFileUpdateOnly: true,
      reasons,
      attribution,
    };
  }

  const diffMs = nowMs - lastModifiedMs;
  const ageDays = Math.floor(diffMs / DAY_MS);

  if (diffMs < -maxFutureSkewDays * DAY_MS) {
    reasons.push("future_timestamp");
    return {
      status: "invalid",
      isFresh: false,
      isStale: false,
      isUsable: false,
      lastModified: new Date(lastModifiedMs).toISOString(),
      lastModifiedMs,
      fetchedAt: fetchedAtMs != null ? new Date(fetchedAtMs).toISOString() : null,
      fetchedAtMs,
      ageDays,
      staleAfterDays,
      catalogDateReflectsFileUpdateOnly: true,
      reasons,
      attribution,
    };
  }

  const safeAgeDays = Math.max(0, ageDays);
  const isStale = safeAgeDays > staleAfterDays;
  if (isStale) {
    reasons.push("source_stale");
  }

  return {
    status: isStale ? "stale" : "fresh",
    isFresh: !isStale,
    isStale,
    isUsable: true,
    lastModified: new Date(lastModifiedMs).toISOString(),
    lastModifiedMs,
    fetchedAt: fetchedAtMs != null ? new Date(fetchedAtMs).toISOString() : null,
    fetchedAtMs,
    ageDays: safeAgeDays,
    staleAfterDays,
    catalogDateReflectsFileUpdateOnly: true,
    reasons,
    attribution,
  };
}

/**
 * Parse a strict GTFS YYYYMMDD calendar date string.
 * Returns { raw: "YYYYMMDD", iso: "YYYY-MM-DD", utcMs } or null if invalid.
 */
export function parseGtfsDate(value) {
  const raw = cleanText(value);
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return {
    raw,
    iso: `${m[1]}-${m[2]}-${m[3]}`,
    utcMs: d.getTime(),
  };
}

function formatIstanbulYyyymmdd(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}${map.month}${map.day}`;
}

function getIstanbulWeekdayKey(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  const short = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Istanbul",
    weekday: "short",
  }).format(date);
  return {
    Mon: "monday",
    Tue: "tuesday",
    Wed: "wednesday",
    Thu: "thursday",
    Fri: "friday",
    Sat: "saturday",
    Sun: "sunday",
  }[short] || null;
}

function parseSimpleCsv(csvText) {
  if (typeof csvText !== "string" || !csvText.trim()) return [];
  const lines = csvText.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = cols[j] ?? "";
    }
    rows.push(obj);
  }
  return rows;
}

/**
 * Evaluate GTFS calendar.csv / calendar_dates.csv validity for a target date (Europe/Istanbul).
 * Strictly blocks producing current schedules or scheduled routes when calendar is missing or expired.
 */
export function evaluateGtfsCalendarValidity(calendarInput, opts = {}) {
  const { now = new Date(), calendarDates = null } = opts;
  const targetRaw = formatIstanbulYyyymmdd(now);
  const targetParsed = parseGtfsDate(targetRaw);
  const weekdayKey = getIstanbulWeekdayKey(now);

  if (!targetParsed) {
    return {
      valid: false,
      status: "invalid_clock",
      expired: false,
      targetDate: null,
      minStartDate: null,
      maxEndDate: null,
      expiredDays: null,
      activeServiceIds: [],
      activeServiceCount: 0,
      canProduceSchedules: false,
      canProduceScheduledRoutes: false,
      reason: "invalid_target_date",
    };
  }

  const rows = typeof calendarInput === "string"
    ? parseSimpleCsv(calendarInput)
    : Array.isArray(calendarInput)
      ? calendarInput
      : [];

  const exceptionRows = typeof calendarDates === "string"
    ? parseSimpleCsv(calendarDates)
    : Array.isArray(calendarDates)
      ? calendarDates
      : [];

  if (!rows.length && !exceptionRows.length) {
    return {
      valid: false,
      status: "missing",
      expired: false,
      targetDate: targetParsed.iso,
      minStartDate: null,
      maxEndDate: null,
      expiredDays: null,
      activeServiceIds: [],
      activeServiceCount: 0,
      canProduceSchedules: false,
      canProduceScheduledRoutes: false,
      reason: "missing_gtfs_calendar",
    };
  }

  let minStart = null;
  let maxEnd = null;
  const activeServices = new Set();

  for (const row of rows) {
    const start = parseGtfsDate(row?.start_date);
    const end = parseGtfsDate(row?.end_date);
    if (!start || !end || end.utcMs < start.utcMs) continue;
    if (!minStart || start.utcMs < minStart.utcMs) minStart = start;
    if (!maxEnd || end.utcMs > maxEnd.utcMs) maxEnd = end;

    const serviceId = cleanText(row?.service_id);
    if (!serviceId) continue;

    const withinRange = targetParsed.utcMs >= start.utcMs && targetParsed.utcMs <= end.utcMs;
    const runsToday = weekdayKey ? String(row?.[weekdayKey] ?? "0").trim() === "1" : false;
    if (withinRange && runsToday) {
      activeServices.add(serviceId);
    }
  }

  for (const ex of exceptionRows) {
    const exDate = parseGtfsDate(ex?.date);
    const serviceId = cleanText(ex?.service_id);
    const exType = Number(ex?.exception_type);
    if (!exDate || !serviceId) continue;
    if (exType === 1) {
      if (!minStart || exDate.utcMs < minStart.utcMs) minStart = exDate;
      if (!maxEnd || exDate.utcMs > maxEnd.utcMs) maxEnd = exDate;
      if (exDate.raw === targetParsed.raw) activeServices.add(serviceId);
    } else if (exType === 2 && exDate.raw === targetParsed.raw) {
      activeServices.delete(serviceId);
    }
  }

  if (!maxEnd) {
    return {
      valid: false,
      status: "corrupt",
      expired: false,
      targetDate: targetParsed.iso,
      minStartDate: null,
      maxEndDate: null,
      expiredDays: null,
      activeServiceIds: [],
      activeServiceCount: 0,
      canProduceSchedules: false,
      canProduceScheduledRoutes: false,
      reason: "invalid_gtfs_calendar_dates",
    };
  }

  const isExpired = targetParsed.utcMs > maxEnd.utcMs;
  const expiredDays = isExpired ? Math.floor((targetParsed.utcMs - maxEnd.utcMs) / DAY_MS) : 0;
  const activeServiceIds = [...activeServices];

  if (isExpired) {
    return {
      valid: false,
      status: "expired",
      expired: true,
      targetDate: targetParsed.iso,
      minStartDate: minStart?.iso || null,
      maxEndDate: maxEnd.iso,
      expiredDays,
      activeServiceIds: [],
      activeServiceCount: 0,
      canProduceSchedules: false,
      canProduceScheduledRoutes: false,
      reason: "gtfs_calendar_expired",
    };
  }

  if (activeServiceIds.length === 0) {
    return {
      valid: false,
      status: "no_service_on_date",
      expired: false,
      targetDate: targetParsed.iso,
      minStartDate: minStart?.iso || null,
      maxEndDate: maxEnd.iso,
      expiredDays: 0,
      activeServiceIds: [],
      activeServiceCount: 0,
      canProduceSchedules: false,
      canProduceScheduledRoutes: false,
      reason: "no_active_gtfs_service",
    };
  }

  return {
    valid: true,
    status: "active",
    expired: false,
    targetDate: targetParsed.iso,
    minStartDate: minStart?.iso || null,
    maxEndDate: maxEnd.iso,
    expiredDays: 0,
    activeServiceIds,
    activeServiceCount: activeServiceIds.length,
    canProduceSchedules: true,
    canProduceScheduledRoutes: true,
    reason: null,
  };
}

/**
 * Guard ensuring geometry-only GeoJSON pilot layers or expired GTFS calendars NEVER emit
 * current departure schedules or scheduled transit routes.
 */
export function guardPilotScheduleOutput(layerOrBundle, gtfsValidity = null) {
  const isGeometryOnly =
    !layerOrBundle ||
    layerOrBundle?.capabilities?.geometryOnly !== false ||
    layerOrBundle?.capabilities?.schedules !== true;

  if (gtfsValidity && gtfsValidity.expired) {
    return {
      allowed: false,
      departures: [],
      routes: [],
      capabilities: GEOMETRY_ONLY_CAPABILITIES,
      reason: "gtfs_calendar_expired",
      notice:
        "GTFS hizmet takviminin süresi dolmuştur; bu kaynaktan güncel saat veya saatli rota üretilmez.",
    };
  }

  if (gtfsValidity && !gtfsValidity.valid) {
    return {
      allowed: false,
      departures: [],
      routes: [],
      capabilities: GEOMETRY_ONLY_CAPABILITIES,
      reason: gtfsValidity.reason || "gtfs_calendar_invalid",
      notice:
        "Geçerli GTFS hizmet günü doğrulanmadığı için güncel saat veya saatli rota üretilmez.",
    };
  }

  if (isGeometryOnly) {
    return {
      allowed: false,
      departures: [],
      routes: [],
      capabilities: GEOMETRY_ONLY_CAPABILITIES,
      reason: "geojson_geometry_only",
      notice:
        "İBB GeoJSON katmanları yalnızca güzergâh ve durak/iskele geometrisi sunar; sefer saati veya rota üretmez.",
    };
  }

  return {
    allowed: false,
    departures: [],
    routes: [],
    capabilities: GEOMETRY_ONLY_CAPABILITIES,
    reason: "pilot_schedules_disabled",
    notice:
      "Harita pilotu çekirdeği yalnızca geometri katmanları içindir; tarife ve rota entegrasyonu kapalıdır.",
  };
}

/**
 * Validate and normalize an already-bundled offline pilot layer JSON document.
 * Re-validates every geometry coordinate and source/freshness/attribution metadata so corrupt
 * or stale offline files are handled safely and transparently.
 */
export function validatePilotLayerBundle(bundle, opts = {}) {
  const {
    bbox = ISTANBUL_BBOX,
    precision = 5,
    nowMs = Date.now(),
    staleAfterDays = DEFAULT_STALE_AFTER_DAYS,
    maxFutureSkewDays = DEFAULT_MAX_FUTURE_SKEW_DAYS,
  } = opts;

  if (!bundle || typeof bundle !== "object" || Array.isArray(bundle)) {
    return {
      ok: false,
      status: "corrupt",
      layerId: null,
      mode: null,
      capabilities: GEOMETRY_ONLY_CAPABILITIES,
      freshness: evaluateSourceFreshness(null, { nowMs, staleAfterDays, maxFutureSkewDays }),
      attribution: evaluateSourceAttribution(null),
      routes: [],
      stops: [],
      stats: { routeCount: 0, stopCount: 0, droppedRoutes: 0, droppedStops: 0, droppedByReason: { invalid_bundle: 1 }, bbox: null },
      warnings: [],
      errors: ["Pilot veri paketi geçerli bir JSON nesnesi değil."],
    };
  }

  const errors = [];
  const warnings = [];
  const droppedByReason = {};

  if (bundle.schemaVersion !== PILOT_SCHEMA_VERSION) {
    warnings.push(`Beklenmeyen şema sürümü: ${String(bundle.schemaVersion ?? "yok")}`);
  }

  // Enforce geometry-only invariant even if a tampered bundle tried to claim schedules/routing
  if (bundle.capabilities?.schedules || bundle.capabilities?.routing || bundle.capabilities?.realtime) {
    warnings.push("Pilot veri katmanı yalnızca geometri amaçlıdır; tarife/rota bayrakları devre dışı bırakıldı.");
  }

  const sourceMeta = bundle.source || null;
  const freshness = evaluateSourceFreshness(sourceMeta, { nowMs, staleAfterDays, maxFutureSkewDays });
  const attribution = freshness.attribution;

  if (freshness.status === "missing") {
    warnings.push("Kaynak üstverisi eksik.");
  } else if (freshness.status === "unknown") {
    warnings.push("Kaynak güncelleme tarihi eksik veya geçersiz.");
  } else if (freshness.status === "stale") {
    warnings.push(`Kaynak güncellemesi eski (${freshness.ageDays} gün).`);
  } else if (freshness.status === "invalid") {
    warnings.push("Kaynak güncelleme tarihi ileri tarihli/geçersiz.");
  }
  if (!attribution.valid) {
    warnings.push(`Eksik atıf/lisans alanları: ${attribution.missingFields.join(", ")}`);
  }

  // Validate per-subsource freshness if routes & stops came from two İBB datasets
  const subSourceFreshness = {};
  if (bundle.sources && typeof bundle.sources === "object") {
    for (const [key, subMeta] of Object.entries(bundle.sources)) {
      subSourceFreshness[key] = evaluateSourceFreshness(subMeta, { nowMs, staleAfterDays, maxFutureSkewDays });
    }
  }

  const routes = [];
  const stops = [];
  let droppedRoutes = 0;
  let droppedStops = 0;
  let aggregateBbox = null;

  const bumpDrop = (reason) => {
    droppedByReason[reason] = (droppedByReason[reason] || 0) + 1;
  };

  if (bundle.routes !== undefined && !Array.isArray(bundle.routes)) {
    errors.push("routes alanı dizi olmalıdır.");
  } else if (Array.isArray(bundle.routes)) {
    for (let i = 0; i < bundle.routes.length; i++) {
      const r = bundle.routes[i];
      if (!r || typeof r !== "object" || !Array.isArray(r.segments)) {
        droppedRoutes++;
        bumpDrop("invalid_route_record");
        continue;
      }
      const norm = normalizeLineGeometry(
        {
          type: r.segments.length === 1 ? "LineString" : "MultiLineString",
          coordinates: r.segments.length === 1 ? r.segments[0] : r.segments,
        },
        { bbox, precision, coordOrder: "latlon" }
      );
      if (!norm.ok) {
        droppedRoutes++;
        bumpDrop(norm.reason);
        continue;
      }
      aggregateBbox = mergeBboxes(aggregateBbox, norm.bbox);
      routes.push({
        id: cleanText(r.id) || `route:${i + 1}`,
        mode: cleanText(r.mode || bundle.mode) || "unknown",
        lineCode: r.lineCode != null ? cleanText(r.lineCode) || null : null,
        name: cleanText(r.name) || cleanText(r.routeText) || cleanText(r.lineCode) || "İsimsiz Hat",
        serviceType: r.serviceType != null ? cleanText(r.serviceType) || null : null,
        routeText: r.routeText != null ? cleanText(r.routeText) || null : null,
        variant: r.variant != null ? cleanText(r.variant) || null : null,
        isSupplementary: r.isSupplementary === true,
        segments: norm.segments,
        bbox: norm.bbox,
        pointCount: norm.pointCount,
      });
    }
  }

  if (bundle.stops !== undefined && !Array.isArray(bundle.stops)) {
    errors.push("stops alanı dizi olmalıdır.");
  } else if (Array.isArray(bundle.stops)) {
    for (let i = 0; i < bundle.stops.length; i++) {
      const s = bundle.stops[i];
      let lat;
      let lon;
      let name = null;
      let id = null;
      let extra = {};

      if (Array.isArray(s)) {
        // Compact tuple format: [lat, lon, name?, extra?]
        lat = s[0];
        lon = s[1];
        name = cleanText(s[2]) || null;
        id = `${cleanText(bundle.layerId || "stop")}:${i + 1}`;
        if (typeof s[3] === "string" && s[3].trim()) {
          extra = bundle.mode === "maritime"
            ? { operatorHint: cleanText(s[3]), operatorHintSource: "name_label_heuristic" }
            : { note: cleanText(s[3]) };
        }
      } else if (s && typeof s === "object") {
        lat = s.lat;
        lon = s.lon;
        name = cleanText(s.name) || null;
        id = cleanText(s.id) || `${cleanText(bundle.layerId || "stop")}:${i + 1}`;
        if (s.operatorHint) {
          extra.operatorHint = cleanText(s.operatorHint);
          extra.operatorHintSource = cleanText(s.operatorHintSource) || "name_label_heuristic";
        }
        if (s.note) extra.note = cleanText(s.note);
      } else {
        droppedStops++;
        bumpDrop("invalid_stop_record");
        continue;
      }

      const pos = normalizeLatLonPosition([lat, lon], { bbox, precision });
      if (!pos) {
        droppedStops++;
        const isFinitePair =
          typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon);
        bumpDrop(isFinitePair ? "out_of_bounds" : "invalid_coordinates");
        continue;
      }

      aggregateBbox = mergeBboxes(aggregateBbox, [pos[0], pos[1], pos[0], pos[1]]);
      stops.push({
        id,
        mode: cleanText(bundle.mode) || "unknown",
        name,
        unnamed: !name,
        lat: pos[0],
        lon: pos[1],
        ...extra,
      });
    }
  }

  if (droppedRoutes > 0) warnings.push(`${droppedRoutes} bozuk hat geometrisi ayıklandı.`);
  if (droppedStops > 0) warnings.push(`${droppedStops} bozuk durak/iskele konumu ayıklandı.`);

  const totalItems = routes.length + stops.length;
  if (totalItems === 0) {
    errors.push("Doğrulanmış geometri kaydı bulunamadı.");
  }

  const ok = errors.length === 0 && totalItems > 0 && freshness.status !== "invalid";
  const status = !ok
    ? freshness.status === "invalid"
      ? "invalid_source"
      : "corrupt"
    : freshness.status === "stale"
      ? "stale"
      : freshness.status === "unknown" || freshness.status === "missing"
        ? "degraded_metadata"
        : "ready";

  return {
    ok,
    status,
    schemaVersion: bundle.schemaVersion || null,
    layerId: cleanText(bundle.layerId) || null,
    mode: cleanText(bundle.mode) || null,
    capabilities: GEOMETRY_ONLY_CAPABILITIES,
    source: sourceMeta,
    freshness,
    subSourceFreshness,
    attribution,
    routes,
    stops,
    stats: {
      routeCount: routes.length,
      stopCount: stops.length,
      droppedRoutes,
      droppedStops,
      droppedByReason,
      bbox: aggregateBbox,
    },
    warnings,
    errors,
  };
}

function defaultJsonFetcher(basePath) {
  return async (filename) => {
    if (typeof fetch !== "function") {
      return { ok: false, status: 0, error: "fetch_unavailable" };
    }
    const url = `${basePath.replace(/\/+$/, "")}/${filename}`;
    try {
      const res = await fetch(url);
      if (!res || !res.ok) {
        return { ok: false, status: res?.status || 0, error: `HTTP ${res?.status || 0}` };
      }
      const data = await res.json();
      return { ok: true, status: res.status, data };
    } catch (err) {
      return { ok: false, status: 0, error: err?.message || "network_error" };
    }
  };
}

/**
 * Load and validate the bundled offline pilot manifest (public/data/pilot-manifest.json).
 */
export async function loadOfflinePilotManifest(opts = {}) {
  const {
    basePath = "./data/",
    fetcher = defaultJsonFetcher(basePath),
    nowMs = Date.now(),
    staleAfterDays = DEFAULT_STALE_AFTER_DAYS,
    maxFutureSkewDays = DEFAULT_MAX_FUTURE_SKEW_DAYS,
  } = opts;

  const res = await fetcher(PILOT_MANIFEST_FILE);
  if (!res || !res.ok || !res.data || typeof res.data !== "object") {
    return {
      ok: false,
      status: res?.status === 404 ? "missing" : "unavailable",
      manifest: null,
      layers: {},
      gtfsStatus: {
        valid: false,
        status: "unknown",
        canProduceSchedules: false,
        canProduceScheduledRoutes: false,
      },
      attribution: evaluateSourceAttribution(null),
      error: res?.error || "Manifest yüklenemedi",
    };
  }

  const manifest = res.data;
  const attribution = evaluateSourceAttribution({
    provider: manifest.attribution?.provider || manifest.license?.provider,
    license: manifest.license,
    attribution: manifest.attribution?.noticeTr || manifest.license?.defaultAttributionTr,
    nonEndorsement: manifest.attribution?.nonEndorsement,
  });

  const layers = {};
  for (const [layerId, entry] of Object.entries(manifest.layers || {})) {
    layers[layerId] = {
      ...entry,
      freshness: evaluateSourceFreshness(entry.source || null, {
        nowMs,
        staleAfterDays,
        maxFutureSkewDays,
      }),
      capabilities: GEOMETRY_ONLY_CAPABILITIES,
    };
  }

  const gtfsMaxEnd = manifest.gtfsCalendar?.maxEndDate || null;
  const gtfsStatus = gtfsMaxEnd
    ? evaluateGtfsCalendarValidity(
        [{ service_id: "manifest-check", start_date: manifest.gtfsCalendar?.minStartDate?.replace(/-/g, "") || "20180801", end_date: gtfsMaxEnd.replace(/-/g, ""), monday: "1", tuesday: "1", wednesday: "1", thursday: "1", friday: "1", saturday: "1", sunday: "1" }],
        { now: new Date(nowMs) }
      )
    : evaluateGtfsCalendarValidity([], { now: new Date(nowMs) });

  return {
    ok: Boolean(manifest.schemaVersion && Object.keys(layers).length > 0),
    status: Object.values(layers).some((l) => l.freshness.isStale) ? "stale" : "ready",
    manifest,
    layers,
    gtfsStatus,
    attribution,
    capabilities: GEOMETRY_ONLY_CAPABILITIES,
    error: null,
  };
}

/**
 * Load and validate a single bundled offline pilot layer by catalog id.
 * Gracefully degrades on missing/404/network/corrupt payloads without throwing.
 */
export async function loadOfflinePilotLayer(layerId, opts = {}) {
  const entry = PILOT_LAYER_CATALOG[layerId];
  if (!entry) {
    return {
      ok: false,
      status: "unknown_layer",
      layerId: String(layerId ?? ""),
      mode: null,
      capabilities: GEOMETRY_ONLY_CAPABILITIES,
      freshness: evaluateSourceFreshness(null, opts),
      attribution: evaluateSourceAttribution(null),
      routes: [],
      stops: [],
      stats: { routeCount: 0, stopCount: 0, droppedRoutes: 0, droppedStops: 0, droppedByReason: {}, bbox: null },
      warnings: [],
      errors: [`Bilinmeyen pilot katmanı: ${String(layerId)}`],
    };
  }

  const { basePath = "./data/", fetcher = defaultJsonFetcher(basePath) } = opts;
  let res;
  try {
    res = await fetcher(entry.file);
  } catch (err) {
    res = { ok: false, status: 0, error: err?.message || "fetch_failed" };
  }

  if (!res || !res.ok) {
    const status = res?.status === 404 ? "missing" : "unavailable";
    return {
      ok: false,
      status,
      layerId: entry.id,
      mode: entry.mode,
      capabilities: GEOMETRY_ONLY_CAPABILITIES,
      freshness: evaluateSourceFreshness(null, opts),
      attribution: evaluateSourceAttribution(null),
      routes: [],
      stops: [],
      stats: { routeCount: 0, stopCount: 0, droppedRoutes: 0, droppedStops: 0, droppedByReason: {}, bbox: null },
      warnings: [],
      errors: [`Çevrimdışı pilot verisi okunamadı (${entry.file}): ${res?.error || status}`],
    };
  }

  return validatePilotLayerBundle(res.data, opts);
}

function bboxesIntersect(a, b) {
  if (!a || !b) return false;
  return !(a[2] < b.minLat || a[0] > b.maxLat || a[3] < b.minLon || a[1] > b.maxLon);
}

/**
 * Spatial filter for future map viewport integration (pure JS, Leaflet-independent).
 */
export function queryPilotFeaturesInBbox(validatedLayer, viewBbox) {
  if (!validatedLayer || !viewBbox) return { routes: [], stops: [] };
  const { minLat, maxLat, minLon, maxLon } = viewBbox;
  if (![minLat, maxLat, minLon, maxLon].every(Number.isFinite)) {
    return { routes: [], stops: [] };
  }

  const routes = (validatedLayer.routes || []).filter((r) => bboxesIntersect(r.bbox, viewBbox));
  const stops = (validatedLayer.stops || []).filter(
    (s) => s.lat >= minLat && s.lat <= maxLat && s.lon >= minLon && s.lon <= maxLon
  );
  return { routes, stops };
}

/**
 * Convert validated normalized pilot layer back to RFC 7946 GeoJSON [lon, lat] FeatureCollection.
 */
export function toGeoJsonFeatureCollection(validatedLayer) {
  const features = [];
  for (const r of validatedLayer?.routes || []) {
    const isMulti = r.segments.length > 1;
    const coords = isMulti
      ? r.segments.map((seg) => seg.map(([lat, lon]) => [lon, lat]))
      : r.segments[0].map(([lat, lon]) => [lon, lat]);
    features.push({
      type: "Feature",
      id: r.id,
      properties: {
        mode: r.mode,
        name: r.name,
        lineCode: r.lineCode ?? null,
        serviceType: r.serviceType ?? null,
        routeText: r.routeText ?? null,
        variant: r.variant ?? null,
        isSupplementary: Boolean(r.isSupplementary),
      },
      geometry: {
        type: isMulti ? "MultiLineString" : "LineString",
        coordinates: coords,
      },
    });
  }
  for (const s of validatedLayer?.stops || []) {
    features.push({
      type: "Feature",
      id: s.id,
      properties: {
        mode: s.mode,
        name: s.name,
        unnamed: Boolean(s.unnamed),
        operatorHint: s.operatorHint ?? null,
        note: s.note ?? null,
      },
      geometry: {
        type: "Point",
        coordinates: [s.lon, s.lat],
      },
    });
  }
  return {
    type: "FeatureCollection",
    features,
  };
}
