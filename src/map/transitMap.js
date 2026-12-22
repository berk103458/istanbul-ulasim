import { Map as GLMap, Marker, Popup, Evented, LngLatBounds, AttributionControl, addProtocol } from "maplibre-gl";
import { SCHEME, createTileStore, depoIstegi } from "./tileStore.js";
import { getLang } from "../i18n/index.js";
import { ICONS } from "../ui/icons.js";
import { BASE_SOURCE, BASE_URL, GOOGLE_SOURCE, createBasemap } from "./basemapStyle.js";

/** Google altlığı yalnız derlemede anahtar verildiyse açılır; modülü ayrı parçada yüklenir. */
const GOOGLE_TILES_ENABLED = (() => {
  try {
    return Boolean(import.meta.env?.VITE_GOOGLE_MAPS_TILES_KEY);
  } catch {
    return false;
  }
})();

/** Altlık kaynakları (OpenFreeMap vektör ya da Google raster); biri diğerinin yerine geçer. */
const BASEMAP_SOURCES = [BASE_SOURCE, GOOGLE_SOURCE];
import {
  MAP_ZOOM, fallbackTokens, mapTokens, modeColorExpression, modePriorityExpression, toNativeZoom,
} from "./mapTokens.js";

export const STOPS_SOURCE_ID = "istanbul-stops";
export const STOPS_CLUSTER_LAYER_ID = "istanbul-stops-clusters";
export const STOPS_COUNT_LAYER_ID = "istanbul-stops-cluster-count";
export const STOPS_POINT_LAYER_ID = "istanbul-stops-point";
export const STOPS_ARROW_LAYER_ID = "istanbul-stops-direction-arrow";
export const STOPS_CLUSTER_FOCUS_LAYER_ID = "istanbul-stops-cluster-focus";
export const STOPS_SELECTED_LAYER_ID = "istanbul-stops-selected";
export const STOPS_ICON_LAYER_ID = "istanbul-stops-mode-icon";
export const STOPS_LABEL_LAYER_ID = "istanbul-stops-label";
export const STOP_ARROW_IMAGE_PREFIX = "stop-dir-arrow";
export const STOP_MODE_IMAGE_PREFIX = "stop-mode";
/** Durak kaynağına bağlı tüm katmanlar (görünürlük birlikte değişir). */
export const STOPS_LAYER_IDS = Object.freeze([
  STOPS_CLUSTER_LAYER_ID, STOPS_CLUSTER_FOCUS_LAYER_ID, STOPS_COUNT_LAYER_ID, STOPS_SELECTED_LAYER_ID,
  STOPS_POINT_LAYER_ID, STOPS_ARROW_LAYER_ID, STOPS_ICON_LAYER_ID, STOPS_LABEL_LAYER_ID,
]);
/** Harita atfı (ⓘ) sol altta durur; konumu map.css alt panele göre ayarlar. */
export const ATTRIBUTION_POSITION = "bottom-left";

/** Durak türü → iğne içi simge (src/ui/icons.js). */
export const STOP_MODE_ICONS = Object.freeze({
  otobus: "otobus", minibus: "otobus", mb: "mb", rayli: "metro", metro: "metro",
  marmaray: "marmaray", tram: "tram", vapur: "vapur", fun: "fun",
});

const NOT_CLUSTER = ["!", ["has", "point_count"]];
const NOT_MINIBUS = ["!=", ["get", "tur"], "minibus"];
const MAJOR_MODE = ["match", ["get", "tur"], ["rayli", "metro", "marmaray", "tram", "vapur", "fun"], true, false];
const NO_FEATURE = ["==", ["get", "cluster_id"], -1];
const clusterFocusFilter = (id) => ["==", ["get", "cluster_id"], id ?? -1];
/** Küme yarıçapı durak sayısıyla büyür (tek renk, boyut = yoğunluk). */
const CLUSTER_RADIUS = ["interpolate", ["linear"], ["get", "point_count"], 2, 13, 25, 17, 100, 22, 400, 28];
const DEFAULT_GRAPHIC_COLOR = fallbackTokens()["--color-accent"];

/** Mod simgesini MapLibre sprite'ı için beyaz çizgili SVG veri adresine çevirir. */
export function modeIconDataUrl(iconName, stroke = fallbackTokens()["--simge-beyaz"]) {
  const body = ICONS[iconName] || ICONS.otobus;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="${stroke}" color="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function hexToRgb(hex) {
  const rgb = String(hex || "").match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const clean = String(hex || "").trim().replace("#", "");
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [180, 83, 9];
}

function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/**
 * Generates an anti-aliased RGBA sprite with a small directional arrowhead positioned
 * just above the stop circle center (pointing North = 0°), so MapLibre `icon-rotate`
 * orbits the arrow around the stop dot along the travel bearing without DOM overhead.
 */
export function createDirectionArrowImage(fillHex = "#0f62fe", strokeHex = "#ffffff", size = 48) {
  const data = new Uint8Array(size * size * 4);
  const [fr, fg, fb] = hexToRgb(fillHex);
  const [sr, sg, sb] = hexToRgb(strokeHex);
  const cx = size / 2;

  // Outer halo triangle + inner fill triangle positioned ahead of center (radius ~9..22px in 2x sprite)
  const outer = [cx, 1.5, cx - 8.5, 13.5, cx + 8.5, 13.5];
  const inner = [cx, 4.2, cx - 5.5, 11.6, cx + 5.5, 11.6];
  const samples = [0.25, 0.75];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let inOuter = 0;
      let inInner = 0;
      for (const oy of samples) {
        for (const ox of samples) {
          const px = x + ox;
          const py = y + oy;
          if (pointInTriangle(px, py, ...outer)) inOuter++;
          if (pointInTriangle(px, py, ...inner)) inInner++;
        }
      }
      if (!inOuter) continue;
      const idx = (y * size + x) * 4;
      const alpha = inOuter / 4;
      const fillMix = inInner / inOuter;
      data[idx] = Math.round(sr * (1 - fillMix) + fr * fillMix);
      data[idx + 1] = Math.round(sg * (1 - fillMix) + fg * fillMix);
      data[idx + 2] = Math.round(sb * (1 - fillMix) + fb * fillMix);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }
  return { width: size, height: size, data };
}

// The app and its transit feeds use [latitude, longitude] and a 256px zoom
// scale. Convert at this boundary to GeoJSON and MapLibre's 512px scale.
const position = (point) => Array.isArray(point) ? [point[1], point[0]] : [point.lng ?? point.lon, point.lat];
const valid = (coords) => coords.every(Number.isFinite);
const boundsFor = (points) => {
  const bounds = new LngLatBounds();
  for (const point of points) {
    const coords = position(point);
    if (valid(coords) && Math.abs(coords[1]) <= 90) bounds.extend(coords);
  }
  return bounds;
};

function paddedBounds(bounds, fraction = 0) {
  const south = bounds.getSouth(), north = bounds.getNorth();
  const west = bounds.getWest(), east = bounds.getEast();
  const dx = (east - west) * fraction, dy = (north - south) * fraction;
  return {
    getSouth: () => south - dy, getNorth: () => north + dy,
    getWest: () => west - dx, getEast: () => east + dx,
    pad: (ratio) => paddedBounds(bounds, ratio),
    contains(point) {
      const [lon, lat] = position(point);
      return lat >= south - dy && lat <= north + dy && lon >= west - dx && lon <= east + dx;
    },
  };
}

let nextGraphicId = 0;
let nextGroupId = 0;
const collection = (features) => ({ type: "FeatureCollection", features });

export class GraphicsGroup {
  constructor() {
    this.id = `transit-${++nextGroupId}`;
    this.items = new Set();
    this.map = null;
  }

  addTo(parent) {
    parent.addLayer(this);
    return this;
  }

  attach(map) {
    if (this.map === map) return;
    if (this.map) this.detach();
    this.map = map;
    map.groups.add(this);
    for (const item of this.items) this.attachItem(item);
    this.invalidate();
  }

  attachItem(item) {
    item.attach(item instanceof GraphicsGroup ? this.map : this);
  }

  detach() {
    if (!this.map) return;
    for (const item of this.items) item.detach();
    this.map.removeGeometry(this);
    this.map.groups.delete(this);
    this.map = null;
  }

  addLayer(item) {
    if (this.items.has(item)) return;
    this.items.add(item);
    if (this.map) this.attachItem(item);
    this.invalidate();
  }

  removeLayer(item) {
    if (!this.items.delete(item)) return;
    if (this.map) item.detach();
    this.invalidate();
  }

  clearLayers() {
    for (const item of this.items) {
      if (this.map) item.detach();
    }
    this.items.clear();
    this.invalidate();
  }

  invalidate() {
    this.map?.queueGeometry(this);
  }
}

class Graphic {
  constructor(kind, point, options) {
    this.id = ++nextGraphicId;
    this.kind = kind;
    this.point = point;
    this.options = options;
    this.handlers = {};
  }

  addTo(parent) {
    parent.addLayer(this);
    return this;
  }

  attach(group) {
    this.group = group;
    if (this.kind === "marker" && group.map.native && valid(position(this.point))) {
      this.element = document.createElement("div");
      this.element.className = "transit-marker";
      this.element.style.zIndex = this.options.zIndexOffset ?? 0;
      this.element.style.pointerEvents = this.options.interactive === false ? "none" : "";
      this.setIcon(this.options.icon);
      this.marker = new Marker({ element: this.element }).setLngLat(position(this.point)).addTo(group.map.native);
      // MapLibre supplies default marker semantics. Replace them with the
      // action and label used by this specific transit marker.
      this.element.removeAttribute("role");
      this.element.removeAttribute("aria-label");
      if (this.popup || this.handlers.click || this.tooltip) {
        this.element.setAttribute("role", "button");
        this.element.tabIndex = 0;
        this.element.setAttribute("aria-label", this.options.alt || this.options.title || this.element.textContent.trim() ||
          (getLang() === "en" ? "Map marker" : "Harita işareti"));
        this.element.title = this.options.title || "";
        this.element.addEventListener("click", (event) => {
          event.stopPropagation();
          this.activate(position(this.point));
        });
        this.element.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          this.activate(position(this.point));
        });
      } else {
        this.element.setAttribute("aria-hidden", "true");
      }
    }
    this.renderLabel();
  }

  renderLabel() {
    if (!this.tooltipOptions?.permanent || this.label || !this.group?.map.native || !valid(position(this.point))) return;
    const node = document.createElement("div");
    node.className = this.tooltipOptions.className || "durak-etiket";
    node.innerHTML = this.tooltip;
    node.style.pointerEvents = "none";
    this.label = new Marker({ element: node, anchor: "bottom", offset: [0, -10] })
      .setLngLat(position(this.point)).addTo(this.group.map.native);
    node.removeAttribute("role");
    node.removeAttribute("aria-label");
  }

  detach() {
    this.group?.map.closePopup(this);
    this.marker?.remove();
    this.label?.remove();
    this.marker = this.element = this.label = this.group = null;
  }

  setLatLng(point) {
    this.point = point;
    const coords = position(point);
    if (valid(coords)) {
      this.marker?.setLngLat(coords);
      this.label?.setLngLat(coords);
      this.group?.map.movePopup(this, coords);
    }
    if (this.kind !== "marker") this.group?.invalidate();
    return this;
  }

  getLatLng() {
    const [lng, lat] = position(this.point);
    return { lat, lng };
  }

  setRadius(radius) {
    return this.setStyle({ radius });
  }

  setStyle(options) {
    Object.assign(this.options, options);
    this.group?.invalidate();
    return this;
  }

  setIcon(icon = {}) {
    this.options.icon = icon;
    if (this.element) {
      const { className = "", html = "", iconSize: [w, h] = [28, 28], iconAnchor: [x, y] = [w / 2, h / 2] } = icon;
      const inner = document.createElement("div");
      inner.className = className;
      inner.style.width = `${w}px`;
      inner.style.height = `${h}px`;
      inner.style.translate = `${w / 2 - x}px ${h / 2 - y}px`;
      inner.innerHTML = html;
      this.element.replaceChildren(inner);
    }
    return this;
  }

  on(type, handler) {
    this.handlers[type] = handler;
    return this;
  }

  bindTooltip(content, options) {
    this.tooltip = content;
    this.tooltipOptions = options;
    this.renderLabel();
    return this;
  }

  bindPopup(content) {
    this.popup = content;
    return this;
  }

  setPopupContent(content) {
    this.popup = content;
    this.group?.map.updatePopup(this, content);
    return this;
  }

  activate(coords) {
    const map = this.group?.map;
    if (this.popup) map?.showPopup(coords, this.popup, this);
    else if (this.tooltip && !this.tooltipOptions?.permanent) map?.showPopup(coords, this.tooltip, this);
    this.handlers.click?.();
  }

  feature() {
    const o = this.options;
    const color = o.color || DEFAULT_GRAPHIC_COLOR;
    const properties = {
      color, weight: o.weight ?? 2, opacity: o.opacity ?? 1,
      fill: o.fillColor || color, fillOpacity: o.fillOpacity ?? 0.2,
      radius: o.radius ?? 5, dash: o.dashArray || "",
    };
    let geometry;
    if (this.kind === "line") {
      const lines = Array.isArray(this.point[0]?.[0]) ? this.point : [this.point];
      const coordinates = lines.map((line) => line.filter(Boolean).map(position).filter(valid)).filter((line) => line.length >= 2);
      if (!coordinates.length) return null;
      geometry = { type: "MultiLineString", coordinates };
    } else {
      const coords = position(this.point);
      if (!valid(coords)) return null;
      if (this.kind === "area") {
        const metersPerDegree = 111320;
        const x = o.radius / (metersPerDegree * Math.cos(coords[1] * Math.PI / 180));
        const y = o.radius / metersPerDegree;
        const ring = Array.from({ length: 64 }, (_, i) => {
          const angle = (i / 64) * Math.PI * 2;
          return [coords[0] + x * Math.cos(angle), coords[1] + y * Math.sin(angle)];
        });
        geometry = { type: "Polygon", coordinates: [[...ring, ring[0]]] };
      } else {
        geometry = { type: "Point", coordinates: coords };
      }
    }
    return { type: "Feature", id: this.id, geometry, properties };
  }
}

let store = null;
/** Harita parçası deposu ve MapLibre protokolü bir kez kurulur. */
function tileStore() {
  if (!store) {
    store = createTileStore();
    addProtocol?.(SCHEME, store.yukle);
  }
  return store;
}

export const mapGraphics = {
  layerGroup: () => new GraphicsGroup(),
  divIcon: (options) => options,
  marker: (point, options) => new Graphic("marker", point, options),
  circleMarker: (point, options) => new Graphic("point", point, options),
  circle: (point, options) => new Graphic("area", point, options),
  polyline: (points, options) => new Graphic("line", points, options),
};

const property = (name) => ["get", name];
const geometryType = (type) => ["==", ["geometry-type"], type];

export function geometryLayers(source, features) {
  const layers = [];
  if (features.some((f) => f.geometry.type === "Polygon")) {
    layers.push({
      id: `${source}-area`, type: "fill", source, filter: geometryType("Polygon"),
      paint: { "fill-color": property("fill"), "fill-opacity": property("fillOpacity") },
    }, {
      id: `${source}-edge`, type: "line", source, filter: geometryType("Polygon"),
      paint: { "line-color": property("color"), "line-width": property("weight"), "line-opacity": property("opacity") },
    });
  }
  const dashes = new Set(features.filter((f) => f.geometry.type === "MultiLineString").map((f) => f.properties.dash));
  for (const dash of dashes) {
    const id = dash ? `${source}-dash-${dash.replace(/[^\d]+/g, "-")}` : `${source}-line`;
    const width = features.find((feature) => feature.properties.dash === dash && feature.geometry.type === "MultiLineString").properties.weight;
    layers.push({
      id, type: "line", source, filter: ["all", geometryType("LineString"), ["==", property("dash"), dash]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": property("color"), "line-width": property("weight"), "line-opacity": property("opacity"),
        ...(dash ? { "line-dasharray": dash.split(/[,\s]+/).map((n) => Number(n) / Math.max(width, 1)) } : {}),
      },
    });
  }
  if (features.some((f) => f.geometry.type === "Point")) {
    layers.push({
      id: `${source}-point`, type: "circle", source, filter: geometryType("Point"),
      paint: {
        "circle-radius": property("radius"), "circle-color": property("fill"), "circle-opacity": property("fillOpacity"),
        "circle-stroke-color": property("color"), "circle-stroke-width": property("weight"),
        "circle-stroke-opacity": property("opacity"),
      },
    });
  }
  return layers;
}

const contentFor = (popup, content) => {
  const value = typeof content === "function" ? content() : content;
  if (typeof value === "string") popup.setHTML(value);
  else if (value) popup.setDOMContent(value);
};

export function collapseAttribution(container) {
  const attrib = container?.querySelector?.(".maplibregl-ctrl-attrib.maplibregl-compact");
  if (!attrib) return false;
  attrib.classList.remove("maplibregl-compact-show");
  attrib.removeAttribute("open");
  return true;
}

export class TransitMap extends Evented {
  constructor(container, { center, zoom, interactive = true, theme, mode, detail, MapClass = GLMap }) {
    super();
    this.container = typeof container === "string" ? document.getElementById(container) : container;
    this.center = center;
    this.zoom = zoom;
    this.groups = new Set();
    this.pending = new Set();
    this.graphics = new GraphicsGroup().addTo(this);
    this.hits = new Map();
    this.layerTaps = new Set();
    this.geometry = new Map();
    this.stopClustersVisible = true;
    this.online = navigator.onLine !== false;
    // Daha önce bakılan yerlerin haritası cihazda: internet yokken altlık oradan çizilir.
    this.savedMap = false;
    this.tiles = tileStore();
    this.depoyaBak();
    this.appearance = { theme, mode, detail };
    this.status = document.createElement("div");
    this.status.className = "map-availability";
    this.status.setAttribute("role", "status");
    this.status.hidden = true;
    const style = this.basemap();
    try {
      this.native = new MapClass({
        container: this.container, style, center: position(center), zoom: zoom - 1,
        interactive, attributionControl: false, maxZoom: 20,
        renderWorldCopies: false, dragRotate: false, pitchWithRotate: false,
        touchPitch: false, maxPitch: 0, pixelRatio: Math.min(globalThis.devicePixelRatio || 1, 2),
        cancelPendingTileRequestsWhileZooming: true,
        transformRequest: depoIstegi,
      });
    } catch (error) {
      console.warn("MapLibre başlatılamadı", error);
      this.native = null;
      this.unavailable = true;
      this.container.replaceChildren();
    }
    this.container.appendChild(this.status);
    this.native?.touchZoomRotate?.disableRotation();
    // Atıf (attribution) kompakt ve kapalı başlar: yalnız ⓘ düğmesi görünür,
    // dokununca açılır. MapLibre varsayılanı açık başlatıp harita kontrollerinin
    // altına uzanan geniş bir şerit gösteriyordu. Sol alt köşeye eklenir;
    // map.css onu telefonda alt panelin üstüne, masaüstünde güvenli alana taşır
    // (sağ altta konum düğmesiyle çakışıyordu, telefonda alt menünün altındaydı).
    if (typeof this.native?.addControl === "function") {
      this.native.addControl(new AttributionControl({ compact: true }), ATTRIBUTION_POSITION);
    }
    // Atıf ilk 5 saniye (ya da haritaya dokunana kadar) açık durur, sonra ⓘ düğmesine iner (OSMF atıf kuralı).
    const atifiKapat = () => collapseAttribution(this.container);
    this.native?.once?.("load", () => setTimeout(atifiKapat, 5000)?.unref?.());
    this.native?.once?.("dragstart", atifiKapat);
    this.google = null;
    if (this.native && GOOGLE_TILES_ENABLED) this.loadGoogle();
    this.native?.on("style.load", () => {
      this.ready = true;
      this.syncBasemap();
      this.syncStopClusterLayer();
      for (const group of this.groups) this.queueGeometry(group);
    });
    this.native?.on("error", (event) => {
      // Google karoları hiç gelmediyse (anahtar kısıtı, kota) OpenFreeMap'e dönülür.
      if (event.sourceId === GOOGLE_SOURCE && !this.tileReady) {
        this.dropGoogle();
        return;
      }
      const networkError = event.error?.message?.includes("tiles.openfreemap.org") || event.sourceId === BASE_SOURCE;
      if (!networkError || !this.online || this.tileReady) return;
      this.tileFailed = true;
      this.updateStatus();
    });
    this.native?.on("sourcedata", (event) => {
      if (!BASEMAP_SOURCES.includes(event.sourceId) || event.sourceDataType !== "content" || !event.coord) return;
      this.tileReady = true;
      this.tileFailed = false;
      this.updateStatus();
    });
    this.native?.on("webglcontextlost", () => {
      this.unavailable = true;
      this.updateStatus();
    });
    this.native?.on("webglcontextrestored", () => {
      this.unavailable = false;
      this.updateStatus();
    });
    if (interactive) this.bindInteractions();
    this.networkChanged = () => {
      this.online = navigator.onLine !== false;
      this.tileFailed = this.tileReady = false;
      this.syncBasemap();
      this.updateStatus();
      this.depoyaBak();
    };
    window.addEventListener("online", this.networkChanged);
    window.addEventListener("offline", this.networkChanged);
    this.updateStatus();
  }

  /** İnternet yokken saklanan harita varsa altlık ondan çizilir. */
  async depoyaBak() {
    this.savedMap = await this.tiles.varMi(BASE_URL);
    if (this.savedMap && !this.online) this.syncBasemap();
    this.updateStatus();
  }

  basemap() {
    const { theme, mode, detail } = this.appearance;
    return createBasemap(theme, mode, detail, this.online || this.savedMap, this.online ? this.google : null);
  }

  /** Google oturumunu açar; başarısızsa OpenFreeMap altlığı yerinde kalır. */
  async loadGoogle() {
    const mode = this.appearance.mode;
    let tiles;
    try {
      tiles = await import("./googleTiles.js");
    } catch {
      return;
    }
    const credentials = await tiles.googleSession({ mode, language: getLang() });
    if (!credentials || !this.native || mode !== this.appearance.mode) return;
    this.google = credentials;
    this.tileReady = false;
    if (!this.googleAttribution && typeof this.native.addControl === "function") {
      this.googleAttribution = new tiles.GoogleAttribution(credentials);
      this.native.addControl(this.googleAttribution, ATTRIBUTION_POSITION);
    }
    this.syncBasemap();
  }

  dropGoogle() {
    if (!this.google) return;
    this.google = null;
    if (this.googleAttribution) this.native?.removeControl?.(this.googleAttribution);
    this.googleAttribution = null;
    this.syncBasemap();
  }

  setAppearance(theme, mode, detail) {
    const modeChanged = mode !== this.appearance.mode;
    this.appearance = { theme, mode, detail };
    // Google stili (açık/koyu) oturuma bağlıdır; mod değişince yeni oturum alınır.
    if (this.google && modeChanged) {
      this.dropGoogle();
      this.loadGoogle();
    }
    this.syncBasemap();
    this.updateStatus();
  }

  syncBasemap() {
    if (!this.ready) return;
    const map = this.native;
    const { sources, layers } = this.basemap();
    // İstenmeyen altlık kaynağını katmanlarıyla birlikte kaldır, eksik olanı ekle.
    for (const id of BASEMAP_SOURCES) {
      if (sources[id] || !map.getSource(id)) continue;
      for (const layer of map.getStyle().layers.filter((layer) => layer.source === id)) map.removeLayer(layer.id);
      map.removeSource(id);
    }
    for (const id of BASEMAP_SOURCES) {
      if (sources[id] && !map.getSource(id)) map.addSource(id, sources[id]);
    }
    const before = map.getStyle().layers.find(
      (layer) => layer.source === STOPS_SOURCE_ID || layer.source?.startsWith("transit-")
    )?.id;
    for (const layer of layers) {
      if (!map.getLayer(layer.id)) {
        map.addLayer(layer, before);
        continue;
      }
      for (const [key, value] of Object.entries(layer.paint || {})) map.setPaintProperty(layer.id, key, value);
      if (layer.minzoom !== undefined) map.setLayerZoomRange(layer.id, layer.minzoom, 24);
    }
    this.syncStopClusterLayer();
  }

  setStopClustersVisible(visible) {
    this.stopClustersVisible = Boolean(visible);
    if (!this.ready || !this.native) return;
    const visibility = this.stopClustersVisible ? "visible" : "none";
    for (const id of STOPS_LAYER_IDS) {
      if (this.native.getLayer(id) && typeof this.native.setLayoutProperty === "function") {
        this.native.setLayoutProperty(id, "visibility", visibility);
      }
    }
  }

  setStopClusterData(featureCollection, options = {}) {
    this.stopClusterData = featureCollection;
    // Zoom seçenekleri MapLibre ölçeğindedir; verilmeyenler MAP_ZOOM sabitlerinden türetilir.
    this.stopClusterOptions = { clusterRadius: 48, ...options };
    this.syncStopClusterLayer();
  }

  /** Katmanı ekler; varsa boya/yerleşim/filtre değerlerini günceller (tema değişimi). */
  upsertLayer(layer, before) {
    const map = this.native;
    if (!map.getLayer(layer.id)) {
      map.addLayer(layer, before);
      return;
    }
    for (const [k, v] of Object.entries(layer.paint || {})) map.setPaintProperty(layer.id, k, v);
    if (typeof map.setLayoutProperty === "function") {
      for (const [k, v] of Object.entries(layer.layout || {})) map.setLayoutProperty(layer.id, k, v);
    }
    if (layer.filter && typeof map.setFilter === "function") map.setFilter(layer.id, layer.filter);
  }

  /**
   * Seçili durağı vurgular (halka). `null` vurguyu kaldırır.
   * @param {{ featureId?: number, kod?: string, stopId?: string }|null} stop
   */
  setSelectedStop(stop) {
    const key = stop?.featureId != null ? ["==", ["id"], stop.featureId]
      : stop?.kod ? ["==", ["get", "kod"], String(stop.kod)]
      : stop?.stopId ? ["==", ["get", "stopId"], String(stop.stopId)]
      : null;
    this.selectedStopFilter = key ? ["all", NOT_CLUSTER, key] : NO_FEATURE;
    this.selectedStop = key ? stop : null;
    if (this.ready && this.native?.getLayer(STOPS_SELECTED_LAYER_ID)) {
      this.native.setFilter?.(STOPS_SELECTED_LAYER_ID, this.selectedStopFilter);
    }
  }

  /** İmleç/dokunma altındaki kümeyi vurgular; `null` vurguyu kaldırır. */
  setFocusedCluster(clusterId) {
    const id = clusterId ?? null;
    if (id === (this.focusedClusterId ?? null)) return;
    this.focusedClusterId = id;
    if (this.ready && this.native?.getLayer(STOPS_CLUSTER_FOCUS_LAYER_ID)) {
      this.native.setFilter?.(STOPS_CLUSTER_FOCUS_LAYER_ID, clusterFocusFilter(id));
    }
  }

  /** Mod simgelerini (beyaz glif) sprite olarak yükler; hazır olunca katmanı ekler. */
  ensureModeIcons() {
    const map = this.native;
    if (typeof map.hasImage !== "function" || typeof map.addImage !== "function") return false;
    let ready = true;
    for (const [tur, icon] of Object.entries(STOP_MODE_ICONS)) {
      const id = `${STOP_MODE_IMAGE_PREFIX}-${tur}`;
      if (map.hasImage(id)) continue;
      ready = false;
      if (this.modeIconPending?.has(id) || typeof Image !== "function") continue;
      (this.modeIconPending ||= new Set()).add(id);
      const image = new Image(48, 48);
      image.onload = () => {
        this.modeIconPending.delete(id);
        if (!this.ready || !this.native) return;
        if (!map.hasImage(id)) map.addImage(id, image, { pixelRatio: 2 });
        if (!this.modeIconPending.size) this.syncStopClusterLayer();
      };
      image.onerror = () => this.modeIconPending.delete(id);
      image.src = modeIconDataUrl(icon);
    }
    return ready;
  }

  syncStopClusterLayer() {
    if (!this.ready || !this.native || !this.stopClusterData) return;
    const map = this.native;
    const opts = this.stopClusterOptions || {};
    // Seçenekler MapLibre (512 px) ölçeğindedir; varsayılanlar MAP_ZOOM sabitlerinden gelir.
    const minzoom = opts.minzoom ?? toNativeZoom(MAP_ZOOM.STOP_CLUSTER_MIN);
    const stopMinzoom = opts.stopMinzoom ?? toNativeZoom(MAP_ZOOM.STOP_POINT_MIN);
    const clusterMaxZoom = opts.clusterMaxZoom ?? toNativeZoom(MAP_ZOOM.STOP_CLUSTER_MAX);
    const clusterRadius = opts.clusterRadius ?? 48;
    const arrowMinzoom = opts.arrowMinzoom ?? toNativeZoom(MAP_ZOOM.STOP_ARROW_MIN);
    const minibusMinzoom = Math.max(stopMinzoom, opts.minibusMinzoom ?? toNativeZoom(MAP_ZOOM.MINIBUS_STOP_MIN));
    const iconMinzoom = Math.max(stopMinzoom, opts.iconMinzoom ?? toNativeZoom(MAP_ZOOM.STOP_ICON_MIN));
    const labelMinzoom = Math.max(stopMinzoom, opts.labelMinzoom ?? toNativeZoom(MAP_ZOOM.STOP_LABEL_MIN));
    const labelMinorMinzoom = Math.max(labelMinzoom, opts.labelMinorMinzoom ?? toNativeZoom(MAP_ZOOM.STOP_LABEL_MINOR_MIN));
    // Renkler tokens.css'ten okunur (tema/mod değişince bu yöntem yeniden çalışır).
    const tokens = mapTokens(this.appearance.theme, this.appearance.mode);

    const existing = map.getSource(STOPS_SOURCE_ID);
    if (existing) {
      existing.setData(this.stopClusterData);
    } else {
      map.addSource(STOPS_SOURCE_ID, {
        type: "geojson",
        data: this.stopClusterData,
        cluster: true,
        clusterMaxZoom,
        clusterRadius,
      });
    }

    const beforeTransit = map.getStyle().layers.find((layer) => layer.source?.startsWith("transit-"))?.id;
    const visibility = this.stopClustersVisible ? "visible" : "none";
    const add = (layer) => this.upsertLayer({ source: STOPS_SOURCE_ID, ...layer }, beforeTransit);
    // Minibüs durakları daha yakın zoom'da açılır; küme sayılarına yine dahildir.
    const pointFilter = ["step", ["zoom"], ["all", NOT_CLUSTER, NOT_MINIBUS], minibusMinzoom, NOT_CLUSTER];
    const pointRadius = ["interpolate", ["linear"], ["zoom"], stopMinzoom, 4, iconMinzoom - 1, 6.5, iconMinzoom, 9, 18, 11];

    // 1) Kümeler: TEK anlamsal renk (vurgu); büyüklük durak sayısıyla ölçeklenir.
    add({
      id: STOPS_CLUSTER_LAYER_ID,
      type: "circle",
      minzoom,
      filter: ["has", "point_count"],
      layout: { visibility },
      paint: {
        "circle-color": tokens.cluster,
        "circle-radius": CLUSTER_RADIUS,
        "circle-stroke-width": 2,
        "circle-stroke-color": tokens.surface,
        "circle-opacity": 0.94,
      },
    });
    // 2) Küme odak halkası (imleç/dokunma).
    add({
      id: STOPS_CLUSTER_FOCUS_LAYER_ID,
      type: "circle",
      minzoom,
      filter: clusterFocusFilter(this.focusedClusterId),
      layout: { visibility },
      paint: {
        "circle-color": tokens.cluster,
        "circle-opacity": 0,
        "circle-radius": ["+", CLUSTER_RADIUS, 4],
        "circle-stroke-width": 3,
        "circle-stroke-color": tokens.highlight,
      },
    });
    add({
      id: STOPS_COUNT_LAYER_ID,
      type: "symbol",
      minzoom,
      filter: ["has", "point_count"],
      layout: {
        "text-field": ["get", "point_count_abbreviated"],
        "text-font": ["Noto Sans Bold"],
        "text-size": 12,
        // Sayı kendi balonunun içindedir; gizlenirse boş balon kalır.
        "text-allow-overlap": true,
        "text-ignore-placement": true,
        visibility,
      },
      paint: { "text-color": tokens.clusterInk },
    });
    // 3) Seçili durak vurgusu: zemin boşluğu + vurgu halkası (iğnenin altında).
    add({
      id: STOPS_SELECTED_LAYER_ID,
      type: "circle",
      minzoom: stopMinzoom,
      filter: this.selectedStopFilter || NO_FEATURE,
      layout: { visibility },
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], stopMinzoom, 9, iconMinzoom - 1, 11.5, iconMinzoom, 14, 18, 16],
        "circle-color": tokens.surface,
        "circle-stroke-width": 3,
        "circle-stroke-color": tokens.highlight,
      },
    });
    // 4) Mod iğneleri: renk --mod-* tokenlarından.
    add({
      id: STOPS_POINT_LAYER_ID,
      type: "circle",
      minzoom: stopMinzoom,
      filter: pointFilter,
      layout: { "circle-sort-key": ["-", 10, modePriorityExpression()], visibility },
      paint: {
        "circle-radius": pointRadius,
        "circle-color": modeColorExpression(tokens),
        "circle-stroke-width": 1.8,
        "circle-stroke-color": tokens.pinStroke,
        "circle-opacity": 0.97,
      },
    });

    const arrowImageId = `${STOP_ARROW_IMAGE_PREFIX}-${this.appearance.theme || "iskele"}-${this.appearance.mode || "light"}`;
    if (typeof map.hasImage === "function" && typeof map.addImage === "function" && !map.hasImage(arrowImageId)) {
      map.addImage(arrowImageId, createDirectionArrowImage(tokens.highlight, tokens.surface), { pixelRatio: 2 });
    }
    // 5) Yön okları (Faz 13).
    add({
      id: STOPS_ARROW_LAYER_ID,
      type: "symbol",
      minzoom: arrowMinzoom,
      filter: ["all", NOT_CLUSTER, ["has", "yonAci"], [">=", ["get", "yonAci"], 0]],
      layout: {
        "icon-image": arrowImageId,
        "icon-rotate": ["get", "yonAci"],
        "icon-rotation-alignment": "map",
        "icon-pitch-alignment": "map",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-size": ["interpolate", ["linear"], ["zoom"], arrowMinzoom, 0.9, iconMinzoom, 1.3, 18, 1.5],
        visibility,
      },
      paint: { "icon-opacity": 0.96 },
    });
    // 6) İğne içi mod simgesi (sprite hazır olunca eklenir).
    if (this.ensureModeIcons()) {
      add({
        id: STOPS_ICON_LAYER_ID,
        type: "symbol",
        minzoom: iconMinzoom,
        filter: NOT_CLUSTER,
        layout: {
          "icon-image": ["concat", `${STOP_MODE_IMAGE_PREFIX}-`, ["match", ["get", "tur"], Object.keys(STOP_MODE_ICONS).filter((tur) => tur !== "otobus"), ["get", "tur"], "otobus"]],
          "icon-size": ["interpolate", ["linear"], ["zoom"], iconMinzoom, 0.5, 18, 0.6],
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "symbol-sort-key": modePriorityExpression(),
          visibility,
        },
        paint: {},
      });
    }
    // 7) Durak adları: çakışan etiket gizlenir, raylı/vapur önceliklidir, uzun ad satıra bölünür.
    add({
      id: STOPS_LABEL_LAYER_ID,
      type: "symbol",
      minzoom: labelMinzoom,
      filter: ["step", ["zoom"], ["all", NOT_CLUSTER, MAJOR_MODE], labelMinorMinzoom, NOT_CLUSTER],
      layout: {
        "text-field": ["get", "ad"],
        "text-font": ["Noto Sans Bold"],
        "text-size": 12,
        "text-max-width": 9,
        "text-line-height": 1.15,
        "text-variable-anchor": ["top", "bottom", "left", "right"],
        "text-radial-offset": 1.25,
        "text-justify": "auto",
        "text-allow-overlap": false,
        "text-ignore-placement": false,
        "text-optional": true,
        "text-padding": 3,
        "symbol-sort-key": modePriorityExpression(),
        visibility,
      },
      paint: {
        "text-color": tokens.text,
        "text-halo-color": tokens.surface,
        "text-halo-width": 1.6,
      },
    });
  }

  /**
   * Çevrimdışı uyarısını bastırır: yerel veriden çizilen bir katman (çevrimdışı raylı
   * sistem) haritayı kullanılır kıldığında "harita kullanılamıyor" yazısı gösterilmez.
   */
  setOfflineNoticeHidden(hidden) {
    this.offlineNoticeHidden = Boolean(hidden);
    this.updateStatus();
  }

  /**
   * GraphicsGroup dışındaki yerel (native) katmanlara dokunmayı dinler. En yakın nokta
   * özelliği `handler(feature)` ile bildirilir; dönen işlev dinleyiciyi kaldırır.
   * `tolerance` dokunma hedefini büyütür (px, yarıçap).
   */
  onLayerTap(layerIds, handler, { tolerance = 14 } = {}) {
    const entry = { layerIds: [...layerIds], handler, tolerance };
    this.layerTaps.add(entry);
    return () => this.layerTaps.delete(entry);
  }

  layerTapAt(point) {
    const map = this.native;
    if (!map || !this.ready || !this.layerTaps.size) return null;
    for (const entry of this.layerTaps) {
      const layers = entry.layerIds.filter((id) => map.getLayer(id));
      if (!layers.length) continue;
      const r = entry.tolerance;
      const found = map.queryRenderedFeatures([[point.x - r, point.y - r], [point.x + r, point.y + r]], { layers });
      let best = null;
      let bestDistance = Infinity;
      for (const feature of found || []) {
        const coords = feature.geometry?.type === "Point" ? feature.geometry.coordinates : null;
        const at = coords && typeof map.project === "function" ? map.project(coords) : null;
        const distance = at ? Math.hypot(at.x - point.x, at.y - point.y) : 0;
        if (distance < bestDistance) {
          best = feature;
          bestDistance = distance;
        }
      }
      if (best) return { entry, feature: best };
    }
    return null;
  }

  updateStatus() {
    const en = getLang() === "en";
    this.status.textContent = this.offlineNoticeHidden && !this.unavailable ? ""
      : !this.online && this.savedMap ? (en ? "Offline · Saved map" : "Çevrimdışı · Kayıtlı harita")
      : !this.online ? (en ? "Map unavailable offline" : "Çevrimdışı · Harita kullanılamıyor")
      : this.unavailable ? (en ? "Map graphics unavailable" : "Harita grafikleri kullanılamıyor")
      : this.tileFailed ? (en ? "Map tiles could not be loaded" : "Harita karoları yüklenemedi") : "";
    this.status.hidden = !this.status.textContent;
  }

  bindInteractions() {
    const map = this.native;
    if (!map) return;
    const hitAt = (point) => {
      const layers = [...this.hits.keys()].filter((id) => map.getLayer(id));
      if (!layers.length || !this.ready) return null;
      return map.queryRenderedFeatures([[point.x - 4, point.y - 4], [point.x + 4, point.y + 4]], { layers })
        .map((feature) => this.hits.get(feature.layer.id)?.get(feature.id))
        .find((item) => item?.options.interactive !== false && (item?.popup || item?.tooltip || item?.handlers.click));
    };
    const stopClusterFeatureAt = (point) => {
      if (!this.ready || !this.stopClustersVisible) return null;
      const stopLayers = [STOPS_POINT_LAYER_ID, STOPS_ARROW_LAYER_ID, STOPS_ICON_LAYER_ID, STOPS_CLUSTER_LAYER_ID].filter((id) => map.getLayer(id));
      if (!stopLayers.length) return null;
      const hits = map.queryRenderedFeatures([[point.x - 5, point.y - 5], [point.x + 5, point.y + 5]], { layers: stopLayers });
      return hits[0] || null;
    };

    map.on("click", (event) => {
      const item = hitAt(event.point);
      if (item) {
        item.activate(item.kind === "point" ? position(item.point) : event.lngLat.toArray());
        this.fire("click", { latlng: event.lngLat });
        return;
      }
      const tap = this.layerTapAt(event.point);
      if (tap) {
        this.closePopup();
        tap.entry.handler(tap.feature);
        this.fire("click", { latlng: event.lngLat });
        return;
      }
      const stopFeature = stopClusterFeatureAt(event.point);
      if (stopFeature) {
        this.closePopup();
        const coords = stopFeature.geometry?.coordinates;
        if (stopFeature.layer?.id === STOPS_CLUSTER_LAYER_ID && coords) {
          const clusterId = stopFeature.properties?.cluster_id;
          this.setFocusedCluster(clusterId);
          const src = map.getSource(STOPS_SOURCE_ID);
          if (src && typeof src.getClusterExpansionZoom === "function" && clusterId != null) {
            const zoomTo = (z) => {
              if (Number.isFinite(z)) this.flyTo([coords[1], coords[0]], Math.min(17, Math.ceil(z) + 1));
            };
            try {
              const maybePromise = src.getClusterExpansionZoom(clusterId, (err, z) => {
                if (!err) zoomTo(z);
              });
              if (maybePromise && typeof maybePromise.then === "function") {
                maybePromise.then(zoomTo).catch(() => {});
              }
            } catch {
              this.flyTo([coords[1], coords[0]], Math.min(17, this.getZoom() + 2));
            }
          }
          this.fire("click", { latlng: event.lngLat });
          return;
        }
        if (
          [STOPS_POINT_LAYER_ID, STOPS_ARROW_LAYER_ID, STOPS_ICON_LAYER_ID].includes(stopFeature.layer?.id) &&
          coords &&
          typeof this.stopClusterOptions?.onStopClick === "function"
        ) {
          const props = stopFeature.properties || {};
          const rawAci = Number(props.yonAci);
          const full = this.stopClusterOptions.stops?.[Number(stopFeature.id) - 1];
          const stop = full ? { ...full, lat: coords[1], lon: coords[0] } : {
            tur: props.tur || "otobus",
            ad: props.ad || "",
            kod: props.kod || "",
            stopId: props.stopId || "",
            id: props.id ? (String(props.id).startsWith("mr:") ? props.id : Number(props.id)) : undefined,
            hatId: Number(props.hatId) >= 0 ? Number(props.hatId) : undefined,
            idx: Number(props.idx) >= 0 ? Number(props.idx) : undefined,
            hat: props.hat || "",
            alt: props.alt || "",
            op: props.op || "",
            yonHedef: props.yonHedef || "",
            yonTip: props.yonTip || "",
            yonAci: Number.isFinite(rawAci) && rawAci >= 0 ? rawAci : null,
            yonKaynak: props.yonKaynak || "",
            lat: coords[1],
            lon: coords[0],
          };
          this.stopClusterOptions.onStopClick(stop);
          // Seçim vurgusu: durak balonu açıkken halka kalır, balon kapanınca kalkar.
          this.setSelectedStop({ featureId: stopFeature.id, kod: stop.kod, stopId: stop.stopId });
          const selected = this.selectedStop;
          this.popup?.popup.on?.("close", () => {
            if (this.selectedStop === selected) this.setSelectedStop(null);
          });
          this.fire("click", { latlng: event.lngLat });
          return;
        }
      }
      // Boş tıklama: hiçbir grafik/durak isabeti yok. Açık bir balonu kapatan tıklama
      // "boş" sayılmaz (ilk dokunuş balonu kapatır, hat odağından çıkarmaz).
      const closedPopup = Boolean(this.popup);
      this.closePopup();
      this.fire("click", { latlng: event.lngLat, empty: !closedPopup });
    });
    map.on("mousemove", (event) => {
      const item = hitAt(event.point);
      const tap = item ? null : this.layerTapAt(event.point);
      const stopFeature = item || tap ? null : stopClusterFeatureAt(event.point);
      map.getCanvas().style.cursor = item || tap || stopFeature ? "pointer" : "";
      this.setFocusedCluster(stopFeature?.layer?.id === STOPS_CLUSTER_LAYER_ID ? stopFeature.properties?.cluster_id : null);
      if (this.hoverItem === item) return;
      this.hover?.remove();
      this.hoverItem = item;
      if (!item?.tooltip || item.popup || item.tooltipOptions?.permanent) return;
      this.hover = new Popup({ closeButton: false, closeOnClick: false, className: "transit-tooltip", offset: 9 })
        .setLngLat(position(item.point)).setHTML(item.tooltip).addTo(map);
    });
    map.getCanvas().addEventListener("mouseleave", () => {
      this.clearHover();
      this.setFocusedCluster(null);
    });
    map.on("zoomend", () => this.setFocusedCluster(null));
    map.on("move", () => this.clearHover());
    this._userMoved = false;
    map.on("movestart", (event) => {
      if (event?.originalEvent) this._userMoved = true;
    });
    for (const type of ["moveend", "zoomend", "dragstart"]) {
      map.on(type, (event) => {
        const userInitiated = type === "dragstart" ? true : Boolean(event?.originalEvent || this._userMoved);
        if (type === "moveend") this._userMoved = false;
        this.fire(type, { originalEvent: event?.originalEvent || null, userInitiated });
      });
    }
  }

  clearHover() {
    this.hover?.remove();
    this.hover = this.hoverItem = null;
  }

  queueGeometry(group) {
    if (!this.ready) return;
    this.pending.add(group);
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      for (const pending of this.pending) this.renderGeometry(pending);
      this.pending.clear();
    });
  }

  renderGeometry(group) {
    const map = this.native;
    const items = [...group.items].filter((item) => item instanceof Graphic && item.kind !== "marker");
    if (!items.length) {
      this.removeGeometry(group);
      return;
    }
    const features = items.map((item) => item.feature()).filter(Boolean);
    const layers = geometryLayers(group.id, features);
    const oldLayers = this.geometry.get(group) || [];
    const active = new Set(layers.map((layer) => layer.id));
    for (const id of oldLayers) {
      if (active.has(id)) continue;
      map.removeLayer(id);
      this.hits.delete(id);
    }
    const data = collection(features);
    const source = map.getSource(group.id);
    if (source) source.setData(data);
    else map.addSource(group.id, { type: "geojson", data });
    const registry = new Map(items.map((item) => [item.id, item]));
    const groups = [...this.groups];
    const next = groups.slice(groups.indexOf(group) + 1)
      .map((other) => this.geometry.get(other)?.[0]).find(Boolean);
    for (const layer of layers) {
      if (!map.getLayer(layer.id)) map.addLayer(layer, next);
      // Only query layers with interactive graphics on pointer events.
      if (items.some((item) => item.options.interactive !== false && (item.popup || item.tooltip || item.handlers.click))) {
        this.hits.set(layer.id, registry);
      } else {
        this.hits.delete(layer.id);
      }
    }
    this.geometry.set(group, [...active]);
  }

  removeGeometry(group) {
    this.pending?.delete(group);
    if (!this.geometry.has(group)) return;
    for (const id of this.geometry.get(group)) {
      this.hits.delete(id);
      this.native.removeLayer(id);
    }
    this.native.removeSource(group.id);
    this.geometry.delete(group);
  }

  addLayer(item) {
    if (item instanceof GraphicsGroup) item.attach(this);
    else this.graphics.addLayer(item);
  }

  removeLayer(item) {
    if (item instanceof GraphicsGroup) item.detach();
    else this.graphics.removeLayer(item);
  }

  hasLayer(group) { return group.map === this; }
  getContainer() { return this.container; }
  getZoom() { return this.native ? this.native.getZoom() + 1 : this.zoom; }

  getCenter() {
    if (this.native && typeof this.native.getCenter === "function") {
      const { lat, lng } = this.native.getCenter();
      return { lat, lon: lng, lng };
    }
    const [lon, lat] = position(this.center);
    return { lat, lon, lng: lon };
  }

  getBounds() {
    if (this.native) return paddedBounds(this.native.getBounds());
    const [lon, lat] = position(this.center);
    const span = 180 / 2 ** (this.zoom - 1);
    return paddedBounds(new LngLatBounds([lon - span, lat - span], [lon + span, lat + span]));
  }

  setView(point, zoom, { animate = false } = {}) {
    const center = position(point);
    if (!valid(center)) return;
    this._userMoved = false;
    this.center = point;
    this.zoom = zoom;
    this.native?.[animate ? "easeTo" : "jumpTo"]({ center, zoom: zoom - 1 });
  }

  flyTo(point, zoom, options = {}) {
    const center = position(point);
    if (!valid(center)) return;
    this._userMoved = false;
    this.center = point;
    if (Number.isFinite(zoom)) this.zoom = zoom;
    const targetZoom = Number.isFinite(zoom) ? zoom - 1 : undefined;
    if (this.native && typeof this.native.flyTo === "function") {
      this.native.flyTo({
        center,
        ...(targetZoom != null ? { zoom: targetZoom } : {}),
        essential: true,
        ...options,
      });
    } else {
      this.native?.easeTo?.({ center, ...(targetZoom != null ? { zoom: targetZoom } : {}) });
    }
  }

  panTo(point, { duration = 0.8, offset, zoom } = {}) {
    const center = position(point);
    if (valid(center)) {
      this._userMoved = false;
      this.native?.easeTo({ center, duration: duration * 1000, ...(offset && { offset }), ...(Number.isFinite(zoom) && { zoom: zoom - 1 }) });
    }
  }

  fitPoints(points, maxZoom, padding = 28) {
    const bounds = boundsFor(points);
    if (bounds.isEmpty()) return;
    this._userMoved = false;
    this.invalidateSize();
    if (bounds.getWest() === bounds.getEast() && bounds.getSouth() === bounds.getNorth()) {
      this.setView(bounds.getCenter(), maxZoom);
      return;
    }
    this.native?.fitBounds(bounds, { padding, maxZoom: maxZoom - 1, duration: 0 });
  }

  invalidateSize() {
    this.native?.resize();
  }

  /**
   * Pans just enough (short easeTo) to bring a point into the visible band
   * [top, height - bottom] when it is hidden there; returns whether it moved.
   * Never resizes or repaints when the point is already visible.
   */
  revealPoint(point, { top = 0, bottom = 0, margin = 48, duration = 180 } = {}) {
    const n = this.native;
    const lat = point?.lat ?? point?.[0];
    const lon = point?.lon ?? point?.lng ?? point?.[1];
    if (!n || !Number.isFinite(lat) || !Number.isFinite(lon) || typeof n.project !== "function") return false;
    const h = n.getContainer?.().clientHeight || 0;
    const visTop = top + margin;
    const visBottom = h - bottom - margin;
    if (visBottom - visTop < 40) return false;
    const { y } = n.project([lon, lat]);
    if (y >= visTop && y <= visBottom) return false;
    const target = (visTop + visBottom) / 2;
    n.panBy([0, y - target], { duration });
    return true;
  }

  showPopup(coords, content, owner = null) {
    if (!this.native) return;
    this.closePopup();
    const popup = new Popup({ maxWidth: "260px", offset: 12, closeOnClick: false });
    contentFor(popup, content);
    popup.setLngLat(coords).addTo(this.native);
    this.popup = { popup, owner };
    popup.on("close", () => {
      if (this.popup?.popup === popup) this.popup = null;
    });
  }

  openPopup(point, content) { this.showPopup(position(point), content); }

  updatePopup(owner, content) {
    if (this.popup?.owner === owner) contentFor(this.popup.popup, content);
  }

  movePopup(owner, coords) {
    if (this.popup?.owner === owner) this.popup.popup.setLngLat(coords);
  }

  closePopup(owner) {
    if (this.popup && (!owner || this.popup.owner === owner)) this.popup.popup.remove();
  }

  remove() {
    window.removeEventListener("online", this.networkChanged);
    window.removeEventListener("offline", this.networkChanged);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.ready = false;
    for (const group of [...this.groups]) group.detach();
    this.clearHover();
    this.closePopup();
    this.native?.remove();
    this.status.remove();
  }
}
