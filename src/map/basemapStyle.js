import { mapTokens, paletAnahtari } from "./mapTokens.js";
import { weatherMapPalette } from "../core/weather.js";

export const BASE_SOURCE = "openfreemap";
export const BASE_URL = "https://tiles.openfreemap.org/backup_planet";
const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

// Google Haritalar altlığı (Map Tiles API, 2D). Oturum işleri googleTiles.js'te, ayrı parçada.
export const GOOGLE_SOURCE = "google";
export const GOOGLE_HOST = "https://tile.googleapis.com";

/** MapLibre raster kaynağı. 2x karolar 256'lık ızgarada çizilir (keskin, retina). */
export function googleSource({ session, key }) {
  const q = `session=${encodeURIComponent(session)}&key=${encodeURIComponent(key)}`;
  return { type: "raster", tiles: [`${GOOGLE_HOST}/v1/2dtiles/{z}/{x}/{y}?${q}`], tileSize: 256, maxzoom: 22 };
}

// Altlık tonları (kara, park, yol, etiket) her görünüm için elle ayarlıdır ve
// tokens.css'te karşılıkları yoktur. Su ve vurgu ise tokenlardan okunur
// (--map-water, --color-accent); buradaki değerler yalnızca yedek/başvurudur.
const palettes = {
  "iskele-light": { land: "#efede6", park: "#dbe5cf", water: "#c6dde6", street: "#ffffff", edge: "#dad6cb", road: "#ffffff", text: "#4e5a65", nautical: "#2f6076", accent: "#0b3954" },
  "harita-light": { land: "#efece6", park: "#d8e3cd", water: "#b8cfd8", street: "#fbfaf7", edge: "#d6d1c6", road: "#ffffff", text: "#525b62", nautical: "#2b5866", accent: "#0f5c5c" },
  "peron-dark": { land: "#14191e", park: "#17241d", water: "#0c2233", street: "#232a31", edge: "#1a2026", road: "#2e3740", text: "#9ba6b2", nautical: "#6fa3c0", accent: "#f2c94c" },
};

const name = ["coalesce", ["get", "name:tr"], ["get", "name"]];
const textSize = ["interpolate", ["linear"], ["zoom"], 9, 11, 15, 14];
const classIn = (...classes) => ["match", ["get", "class"], classes, true, false];
const noTunnel = ["!=", ["get", "brunnel"], "tunnel"];
const lineWidth = (low, high) => ["interpolate", ["linear"], ["zoom"], 9, low, 17, high];

const activeWeather = () =>
  (typeof document !== "undefined" && document.documentElement?.dataset?.weather) || "";

export function mapPalette(theme, mode) {
  const base = palettes[paletAnahtari(theme, mode)];
  const tokens = mapTokens(theme, mode);
  // Hava teması açıksa altlık havaya göre boyanır; vurgu yine tokenlardan gelir.
  const wx = weatherMapPalette(activeWeather(), mode === "dark");
  if (wx) return { ...wx, accent: tokens.highlight || base.accent };
  return { ...base, water: tokens.water || base.water, accent: tokens.highlight || base.accent };
}

export function createBasemap(theme, mode, detail, online, google = null) {
  const p = mapPalette(theme, mode);
  // Google oturumu varsa altlık tek raster katmandır; hat/durak katmanlarımız üstüne biner.
  if (online && google?.session) {
    return {
      version: 8,
      transition: { duration: 0, delay: 0 },
      glyphs: GLYPHS,
      sources: { [GOOGLE_SOURCE]: googleSource(google) },
      layers: [
        { id: "land", type: "background", paint: { "background-color": p.land } },
        { id: "google-base", type: "raster", source: GOOGLE_SOURCE, paint: { "raster-fade-duration": 0 } },
      ],
    };
  }
  const vector = (id, type, sourceLayer, paint, extra) => ({
    id, type, source: BASE_SOURCE, "source-layer": sourceLayer, paint, ...extra,
  });
  const primary = ["all", noTunnel, classIn("motorway", "trunk", "primary", "secondary")];
  const simplified = detail === "sade";
  const label = (id, sourceLayer, water, extra) => vector(id, "symbol", sourceLayer, {
    "text-color": water ? p.nautical : p.text,
    "text-halo-color": water ? p.water : p.land,
    "text-halo-width": 1.25,
  }, {
    ...extra,
    layout: {
      "text-field": name,
      "text-font": [water ? "Noto Sans Italic" : "Noto Sans Regular"],
      "text-size": textSize,
      "text-padding": 4,
      ...extra?.layout,
    },
  });

  return {
    version: 8,
    transition: { duration: 0, delay: 0 },
    glyphs: GLYPHS,
    sources: online ? { [BASE_SOURCE]: { type: "vector", url: BASE_URL } } : {},
    layers: [
      { id: "land", type: "background", paint: { "background-color": p.land } },
      ...(online ? [
        vector("green-cover", "fill", "landcover", { "fill-color": p.park, "fill-opacity": 0.55 }),
        vector("green-use", "fill", "landuse", { "fill-color": p.park }, {
          filter: classIn("grass", "wood", "forest", "cemetery", "recreation_ground", "village_green", "garden"),
        }),
        vector("park", "fill", "park", { "fill-color": p.park }),
        vector("water", "fill", "water", { "fill-color": p.water }),
        vector("streams", "line", "waterway", { "line-color": p.water, "line-width": lineWidth(0.4, 2) }, { minzoom: 12 }),
        vector("streets", "line", "transportation", { "line-color": p.street, "line-width": lineWidth(0.35, 3) }, {
          minzoom: simplified ? 14 : 11,
          filter: ["all", noTunnel, classIn("tertiary", "minor", "service")],
        }),
        vector("arterial-edge", "line", "transportation", { "line-color": p.edge, "line-width": lineWidth(1, 7) }, {
          filter: primary, layout: { "line-join": "round", "line-cap": "round" },
        }),
        vector("arterial", "line", "transportation", { "line-color": p.road, "line-width": lineWidth(0.65, 5.4) }, {
          filter: primary, layout: { "line-join": "round", "line-cap": "round" },
        }),
        vector("ferry-track", "line", "transportation", {
          "line-color": p.nautical, "line-width": 0.8, "line-opacity": 0.25, "line-dasharray": [2, 3],
        }, { minzoom: 11, filter: ["==", ["get", "class"], "ferry"] }),
        label("water-label", "water_name", true, {
          minzoom: 9, filter: ["==", ["geometry-type"], "Point"],
        }),
        label("place-label", "place", false, {
          filter: ["step", ["zoom"], classIn("city", "town"), 10, classIn("city", "town", "suburb", "village"), 13,
            classIn("city", "town", "suburb", "village", "quarter", "neighbourhood")],
          layout: { "text-max-width": 11, "symbol-sort-key": ["coalesce", ["get", "rank"], 99] },
        }),
        label("street-label", "transportation_name", false, {
          minzoom: detail === "osm" ? 13 : simplified ? 17 : 15,
          filter: classIn("motorway", "trunk", "primary", "secondary", "tertiary", "minor"),
          layout: { "symbol-placement": "line", "text-size": 10 },
        }),
      ] : []),
    ],
  };
}
