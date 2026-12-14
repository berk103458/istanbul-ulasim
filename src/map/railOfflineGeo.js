/**
 * Çevrimdışı raylı sistem — yerel şema verisinden (public/data/rail-schematic.json)
 * ana harita için GeoJSON üretir. Saf modüldür: DOM, harita ve ağ kullanmaz.
 *
 * Seçim (hat / istasyon) özelliklerin içine işlenir (`active`, `focus`, `selected`,
 * `rank`); böylece vurgu tek bir setData ile değişir ve katman ifadeleri sabit kalır.
 */

import { zincirle } from "../core/routeShapes.js";

/** İstanbul çevresi için kabul edilen koordinat kutusu (bozuk veriyi haritaya taşımamak için). */
export const RAIL_GEO_LIMITS = Object.freeze({ minLat: 40.5, maxLat: 41.7, minLon: 27.8, maxLon: 30.2 });

/** Etiket/çizim önceliği: küçük olan önce yerleşir. */
export const RAIL_STATION_RANK = Object.freeze({ selected: 0, majorHub: 1, interchange: 2, station: 3 });

const collection = (features) => ({ type: "FeatureCollection", features });

function validPoint(node) {
  const { lat, lon } = node || {};
  return Number.isFinite(lat) && Number.isFinite(lon) &&
    lat >= RAIL_GEO_LIMITS.minLat && lat <= RAIL_GEO_LIMITS.maxLat &&
    lon >= RAIL_GEO_LIMITS.minLon && lon <= RAIL_GEO_LIMITS.maxLon;
}

/**
 * @param {{ lines?: object[], nodes?: object[] }|null|undefined} schematic
 * @param {{ lineCode?: string, nodeId?: string|null }} [selection]
 *   lineCode boşsa tüm hatlar etkindir; doluysa yalnız o hat etkin, diğerleri sönüktür.
 * @returns {{
 *   lines: { type: "FeatureCollection", features: object[] },
 *   stations: { type: "FeatureCollection", features: object[] },
 *   points: [number, number][],
 *   selected: { id: string, name: string, lat: number, lon: number }|null,
 * }} `points` etkin istasyonların [lat, lon] listesidir (sığdırma için).
 */
/**
 * @param {(code: string, a: object, b: object) => [number, number][]|null} [path]
 *   İki istasyon arası gerçek ray yolu ([lat, lon]); null → düz çizgi.
 * @param {(node: object) => [number, number]|null} [stationPoint] İstasyonun raya oturtulmuş konumu.
 */
export function buildRailGeoJSON(schematic, { lineCode = "", nodeId = null } = {}, path = null, stationPoint = null) {
  const lines = Array.isArray(schematic?.lines) ? schematic.lines : [];
  const nodes = Array.isArray(schematic?.nodes) ? schematic.nodes : [];
  const byId = new Map();
  for (const node of nodes) {
    if (typeof node?.id === "string" && validPoint(node)) byId.set(node.id, node);
  }
  const colors = new Map(lines.map((line) => [line.code, line.color]));
  const filtered = Boolean(lineCode) && lines.some(({ code }) => code === lineCode);

  const lineFeatures = [];
  for (const line of lines) {
    // Koordinatı olmayan düğüm atlanır; tek düğüme düşen parça çizilmez (hat orada kopuk kalır).
    const coordinates = (Array.isArray(line.segments) ? line.segments : [])
      .map((segment) => {
        const dugumler = (Array.isArray(segment) ? segment : []).map((id) => byId.get(id)).filter(Boolean);
        const pts = dugumler.map((n) => [n.lat, n.lon]);
        const ll = path ? zincirle(pts, (k) => path(line.code, dugumler[k], dugumler[k + 1])) : pts;
        return ll.map(([lat, lon]) => [lon, lat]);
      })
      .filter((segment) => segment.length >= 2);
    if (!coordinates.length) continue;
    lineFeatures.push({
      type: "Feature",
      geometry: { type: "MultiLineString", coordinates },
      properties: {
        code: line.code,
        name: line.name || "",
        group: line.group || "",
        color: line.color,
        width: Number.isFinite(line.strokeWidth) ? line.strokeWidth : 4,
        dashed: Boolean(line.strokeDasharray),
        partial: Boolean(line.partial),
        active: !filtered || line.code === lineCode,
      },
    });
  }

  const stationFeatures = [];
  const points = [];
  let selected = null;
  let index = 0;
  for (const node of byId.values()) {
    const codes = Array.isArray(node.lines) ? node.lines : [];
    const onLine = filtered && codes.includes(lineCode);
    const active = !filtered || onLine;
    const isSelected = node.id === nodeId;
    if (active) points.push([node.lat, node.lon]);
    if (isSelected) selected = { id: node.id, name: node.name, lat: node.lat, lon: node.lon };
    stationFeatures.push({
      type: "Feature",
      id: ++index,
      geometry: { type: "Point", coordinates: (([la, lo]) => [lo, la])(stationPoint?.(node) || [node.lat, node.lon]) },
      properties: {
        id: node.id,
        name: node.name,
        lines: codes.join(", "),
        color: colors.get(onLine ? lineCode : codes[0]) ?? null,
        interchange: Boolean(node.isInterchange),
        hub: Boolean(node.isMajorHub),
        active,
        // Seçili hattın istasyonları her zoom'da görünür.
        focus: onLine,
        selected: isSelected,
        rank: isSelected ? RAIL_STATION_RANK.selected
          : node.isMajorHub ? RAIL_STATION_RANK.majorHub
          : node.isInterchange ? RAIL_STATION_RANK.interchange
          : RAIL_STATION_RANK.station,
      },
    });
  }

  return { lines: collection(lineFeatures), stations: collection(stationFeatures), points, selected };
}
