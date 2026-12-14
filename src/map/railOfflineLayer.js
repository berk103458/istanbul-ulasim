/**
 * Çevrimdışı raylı sistem katmanı — hatları ve istasyonları ANA MapLibre haritasına çizer.
 *
 * - Veri yalnız yerel şemadan (rail-schematic.json, SW ön belleğinde) üretilir; ağ gerekmez.
 * - İstasyon adları glif (ağdan gelen yazı tipi) gerektirmesin diye tuvalde çizilip
 *   simge olarak eklenir; böylece etiketler taban harita yokken de görünür.
 * - Renkler: hat rengi veriden, diğer her şey tasarım tokenlarından (mapTokens).
 * - Hat odağı sözleşmesi: "linefocuschange" ile gizlenir, odak bitince geri gelir.
 * - destroy(): katman/kaynak/dinleyiciler silinir, harita önceki görünümüne döner.
 *
 * Bu modül yalnız çevrimdışı raylı ekranın tembel parçasından yüklenir.
 */
import { toNativeZoom } from "./mapTokens.js";
import { buildRailGeoJSON } from "./railOfflineGeo.js";
import { loadRailGraph, railPath, raydaNokta } from "../core/routeShapes.js";

export const RAIL_LINES_SOURCE_ID = "transit-rail-offline-lines";
export const RAIL_STATIONS_SOURCE_ID = "transit-rail-offline-stations";
export const RAIL_CASING_LAYER_ID = "rail-offline-casing";
export const RAIL_LINES_LAYER_ID = "rail-offline-lines";
export const RAIL_DASHED_LAYER_ID = "rail-offline-lines-dashed";
export const RAIL_SELECTED_LAYER_ID = "rail-offline-selected";
export const RAIL_STATIONS_LAYER_ID = "rail-offline-stations";
export const RAIL_LABELS_LAYER_ID = "rail-offline-labels";
export const RAIL_LAYER_IDS = Object.freeze([
  RAIL_CASING_LAYER_ID, RAIL_LINES_LAYER_ID, RAIL_DASHED_LAYER_ID,
  RAIL_SELECTED_LAYER_ID, RAIL_STATIONS_LAYER_ID, RAIL_LABELS_LAYER_ID,
]);
export const RAIL_LABEL_IMAGE_PREFIX = "rail-offline-label";

/** Uygulama ölçeğinde zoom eşikleri (TransitMap.getZoom()). */
export const RAIL_ZOOM = Object.freeze({
  /** Aktarma istasyonları bu zoom'dan itibaren çizilir (ana merkezler her zaman). */
  INTERCHANGE_MIN: 10.5,
  /** Tüm istasyonlar. */
  STATION_MIN: 12,
  /** Aktarma istasyonu adları (ana merkez adları her zaman). */
  LABEL_INTERCHANGE_MIN: 12,
  /** Tüm istasyon adları. */
  LABEL_ALL_MIN: 13.5,
  /** İstasyon seçilince uçulan zoom. */
  STATION_FOCUS: 15,
  /** Hat sığdırmada üst sınır. */
  FIT_MAX: 14,
});

const ACTIVE = ["boolean", ["get", "active"], true];
const SELECTED = ["boolean", ["get", "selected"], false];
const FOCUS = ["boolean", ["get", "focus"], false];
const DASHED = ["boolean", ["get", "dashed"], false];
const rankAtMost = (rank) => ["<=", ["get", "rank"], rank];
const byRank = (hub, interchange, station) => ["match", ["get", "rank"], [0, 1], hub, 2, interchange, station];
const zoomRamp = (...stops) => ["interpolate", ["linear"], ["zoom"], ...stops];

/**
 * Katman tanımları (saf). `tokens` mapTokens() çıktısıdır.
 * @param {{ surface: string, text: string, highlight: string }} tokens
 * @param {{ labelPrefix?: string }} [options]
 */
export function railLayerSpecs(tokens, { labelPrefix = RAIL_LABEL_IMAGE_PREFIX } = {}) {
  const z = (app) => toNativeZoom(app);
  const lineWidth = zoomRamp(8, 2, 11, 3.5, 15, 6);
  const line = (id, filter, extraPaint = {}) => ({
    id, type: "line", source: RAIL_LINES_SOURCE_ID, filter,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": lineWidth,
      // Seçili hat parlar, diğerleri söner.
      "line-opacity": ["case", ACTIVE, 0.96, 0.2],
      ...extraPaint,
    },
  });
  return [
    {
      // Zemin renginde kılıf: taban harita üstünde ve boş koyu zeminde hatları ayırır.
      id: RAIL_CASING_LAYER_ID, type: "line", source: RAIL_LINES_SOURCE_ID, filter: ACTIVE,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": tokens.surface,
        "line-width": zoomRamp(8, 4, 11, 6.5, 15, 10),
        "line-opacity": 0.85,
      },
    },
    line(RAIL_LINES_LAYER_ID, ["!", DASHED]),
    {
      ...line(RAIL_DASHED_LAYER_ID, DASHED, { "line-dasharray": [1.6, 1.4] }),
      layout: { "line-cap": "butt", "line-join": "round" },
    },
    {
      // Seçili istasyon halkası: harita iğnelerindeki vurguyla aynı dil.
      id: RAIL_SELECTED_LAYER_ID, type: "circle", source: RAIL_STATIONS_SOURCE_ID, filter: SELECTED,
      paint: {
        "circle-radius": zoomRamp(8, 9, 15, 13),
        "circle-color": tokens.surface,
        "circle-stroke-color": tokens.highlight,
        "circle-stroke-width": 3,
      },
    },
    {
      id: RAIL_STATIONS_LAYER_ID, type: "circle", source: RAIL_STATIONS_SOURCE_ID,
      filter: ["step", ["zoom"],
        ["any", rankAtMost(1), FOCUS],
        z(RAIL_ZOOM.INTERCHANGE_MIN), ["any", rankAtMost(2), FOCUS],
        z(RAIL_ZOOM.STATION_MIN), true],
      layout: { "circle-sort-key": ["-", 0, ["get", "rank"]] },
      paint: {
        "circle-radius": zoomRamp(8, byRank(3.5, 3, 2.5), 12, byRank(6, 5, 4), 16, byRank(8.5, 7, 6)),
        "circle-color": ["case", SELECTED, tokens.highlight, tokens.surface],
        // Aktarma düğümleri birden çok hatta aittir: nötr (metin rengi) çerçeve.
        "circle-stroke-color": ["case",
          ["boolean", ["get", "interchange"], false], tokens.text,
          ["to-color", ["get", "color"], tokens.text]],
        "circle-stroke-width": zoomRamp(8, 1.5, 12, 2, 16, 2.6),
        "circle-opacity": ["case", ACTIVE, 1, 0.35],
        "circle-stroke-opacity": ["case", ACTIVE, 1, 0.25],
      },
    },
    {
      id: RAIL_LABELS_LAYER_ID, type: "symbol", source: RAIL_STATIONS_SOURCE_ID,
      filter: ["step", ["zoom"],
        ["any", rankAtMost(1), ["all", FOCUS, rankAtMost(2)]],
        z(RAIL_ZOOM.LABEL_INTERCHANGE_MIN), ["any", rankAtMost(2), FOCUS],
        z(RAIL_ZOOM.LABEL_ALL_MIN), true],
      layout: {
        "icon-image": ["concat", `${labelPrefix}:`, ["get", "id"]],
        "icon-anchor": "top",
        "icon-offset": [0, 9],
        "icon-allow-overlap": false,
        "icon-ignore-placement": false,
        "icon-padding": 3,
        "symbol-sort-key": ["get", "rank"],
      },
      paint: { "icon-opacity": ["case", ACTIVE, 1, 0.5] },
    },
  ];
}

const LABEL_FONT_PX = 12;
const LABEL_RATIO = 2;

/** İstasyon adını (hale + metin) tuvale çizer; tuval yoksa (test ortamı) null döner. */
export function createLabelImage(text, { color, halo }, doc = globalThis.document) {
  const canvas = doc?.createElement?.("canvas");
  const ctx = canvas?.getContext?.("2d", { willReadFrequently: true });
  if (!ctx || !text) return null;
  const font = `600 ${LABEL_FONT_PX * LABEL_RATIO}px Inter, system-ui, -apple-system, "Segoe UI", sans-serif`;
  const pad = 3 * LABEL_RATIO;
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + pad * 2;
  canvas.height = Math.ceil(LABEL_FONT_PX * LABEL_RATIO * 1.35) + pad * 2;
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = 3 * LABEL_RATIO;
  ctx.strokeStyle = halo;
  ctx.fillStyle = color;
  ctx.strokeText(text, pad, canvas.height / 2);
  ctx.fillText(text, pad, canvas.height / 2);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width, height, data };
}

/** Harita üzerindeki görünür bandı (sheet / yan panel / üst kontroller dışı) hesaplar. */
export function railViewportInsets(mapRect, panelRect, { top = 64, edge = 36 } = {}) {
  const insets = { top, right: edge, bottom: edge, left: edge };
  if (!mapRect || !panelRect || !(mapRect.width > 0) || !(mapRect.height > 0)) return insets;
  if (panelRect.width >= mapRect.width * 0.9) {
    // Telefon: alttan açılan sheet. Sheet neredeyse tam açıksa görünür bant kalmaz; yarıya sabitlenir.
    const covered = Math.max(0, mapRect.bottom - Math.max(panelRect.top, mapRect.top));
    insets.bottom = Math.min(covered, mapRect.height * 0.55) + edge / 2;
  } else {
    // Masaüstü: solda sabit yan panel.
    insets.left = Math.max(0, panelRect.right - mapRect.left) + edge;
  }
  return insets;
}

/**
 * @param {object} mc createMapController() çıktısı
 * @param {{ doc?: Document|null }} [options]
 */
export function createRailOfflineLayer(mc, { doc = globalThis.document } = {}) {
  const map = mc.map;
  const native = () => (map.ready ? map.native : null);
  let schematic = null;
  let selection = { lineCode: "", nodeId: null };
  let geo = null;
  let names = new Map();
  let tapHandler = null;
  let savedView = null;
  let suppressed = Boolean(mc.getLineFocus?.());
  let shown = false;
  let destroyed = false;
  let offTap = null;
  let labelPrefix = RAIL_LABEL_IMAGE_PREFIX;
  let labelKey = 0;

  const tokens = () => mc.getMapTokens();

  function insets() {
    const mapRect = map.getContainer?.()?.getBoundingClientRect?.();
    const panelRect = doc?.querySelector?.("#panel")?.getBoundingClientRect?.();
    return railViewportInsets(mapRect, panelRect);
  }

  function removeLayers() {
    const n = native();
    if (!n) return;
    for (const id of RAIL_LAYER_IDS) {
      if (n.getLayer(id)) n.removeLayer(id);
    }
    for (const id of [RAIL_LINES_SOURCE_ID, RAIL_STATIONS_SOURCE_ID]) {
      if (n.getSource(id)) n.removeSource?.(id);
    }
  }

  function setSource(n, id, data) {
    const source = n.getSource(id);
    if (source?.setData) source.setData(data);
    else if (!source) n.addSource(id, { type: "geojson", data });
  }

  function render() {
    const n = native();
    if (!n || !shown || destroyed) return;
    if (suppressed || !geo) {
      removeLayers();
      return;
    }
    setSource(n, RAIL_LINES_SOURCE_ID, geo.lines);
    setSource(n, RAIL_STATIONS_SOURCE_ID, geo.stations);
    for (const layer of railLayerSpecs(tokens(), { labelPrefix })) map.upsertLayer(layer);
  }

  // Ray ağı (gerçek güzergâh) yüklenince şema istasyon-istasyon değil ray üzerinden çizilir.
  let railGraph = null;
  const yolOnbellek = new Map();
  const rayYolu = (code, a, b) => {
    const k = `${code}|${a.id}|${b.id}`;
    if (!yolOnbellek.has(k)) yolOnbellek.set(k, railPath(railGraph, [a.lat, a.lon], [b.lat, b.lon], { hat: code }));
    return yolOnbellek.get(k);
  };
  const istasyonOnbellek = new Map();
  const istasyonRayda = (n) => {
    if (!istasyonOnbellek.has(n.id)) istasyonOnbellek.set(n.id, raydaNokta(railGraph, [n.lat, n.lon], n.lines?.[0] || ""));
    return istasyonOnbellek.get(n.id);
  };
  let railGraphIstendi = false;
  function rayAgiYukle() {
    if (railGraphIstendi) return;
    railGraphIstendi = true;
    loadRailGraph()
      .then((g) => {
        if (!g || destroyed) return;
        railGraph = g;
        if (schematic) rebuild();
      })
      .catch(() => {});
  }

  function rebuild() {
    geo = schematic
      ? buildRailGeoJSON(schematic, selection, railGraph ? rayYolu : null, railGraph ? istasyonRayda : null)
      : null;
    mc.setRailFocusPoint(geo?.selected ? { lat: geo.selected.lat, lon: geo.selected.lon } : null);
    syncHostState();
    render();
  }

  // Test ve hata ayıklama için gözlemlenebilir durum (harita tuvalinin içi DOM'dan okunamaz).
  function syncHostState() {
    const host = map.getContainer?.();
    if (!host?.dataset) return;
    if (shown && geo) {
      host.dataset.railOffline = suppressed ? "suppressed" : "on";
      host.dataset.railMapLine = selection.lineCode || "";
      host.dataset.railMapStation = geo.selected?.id || "";
      host.dataset.railMapStations = String(geo.stations.features.length);
    } else {
      for (const key of ["railOffline", "railMapLine", "railMapStation", "railMapStations"]) delete host.dataset[key];
    }
  }

  function onImageMissing(event) {
    const n = native();
    const id = event?.id;
    if (!n || typeof id !== "string" || !id.startsWith(`${labelPrefix}:`) || n.hasImage?.(id)) return;
    const name = names.get(id.slice(labelPrefix.length + 1));
    const pal = tokens();
    const image = createLabelImage(name, { color: pal.text, halo: pal.surface }, doc);
    if (image) n.addImage(id, image, { pixelRatio: LABEL_RATIO });
  }

  function onAppearanceChange() {
    // Yeni tema için etiket simgeleri yeni ön ekle yeniden üretilir (eski görseller kullanılmaz).
    labelPrefix = `${RAIL_LABEL_IMAGE_PREFIX}-${++labelKey}`;
    render();
  }

  function onLineFocusChange({ active } = {}) {
    const next = Boolean(active);
    if (next === suppressed) return;
    suppressed = next;
    syncHostState();
    render();
  }

  function onStyleLoad() {
    render();
  }

  function onTap(feature) {
    const id = feature?.properties?.id;
    if (typeof id === "string" && names.has(id)) tapHandler?.(id);
  }

  function fit(mode) {
    if (!geo || suppressed) return;
    if (mode === "station" && geo.selected) {
      const { top, right, bottom, left } = insets();
      map.flyTo([geo.selected.lat, geo.selected.lon], Math.max(map.getZoom(), RAIL_ZOOM.STATION_FOCUS), {
        offset: [(left - right) / 2, (top - bottom) / 2],
        duration: 600,
      });
    } else if (mode === "line" && geo.points.length) {
      mc.sigdir(geo.points, RAIL_ZOOM.FIT_MAX, insets());
    }
  }

  return {
    /** Katmanı açar: raylı moda girer (durak kümeleri gizlenir) ve şemayı çizer. */
    show(data) {
      if (destroyed) return;
      schematic = data;
      rayAgiYukle();
      names = new Map((data?.nodes || []).map(({ id, name }) => [id, name]));
      if (!shown) {
        shown = true;
        const center = map.getCenter?.();
        if (center) savedView = { center: [center.lat, center.lon], zoom: map.getZoom() };
        mc.setRailMode(true);
        map.on("linefocuschange", onLineFocusChange);
        map.on("appearancechange", onAppearanceChange);
        map.native?.on?.("styleimagemissing", onImageMissing);
        map.native?.on?.("style.load", onStyleLoad);
        offTap = map.onLayerTap?.([RAIL_STATIONS_LAYER_ID, RAIL_SELECTED_LAYER_ID], onTap) ?? null;
      }
      rebuild();
    },
    /**
     * Seçimi haritaya uygular. fit: "line" → etkin hatta(lara) sığdır,
     * "station" → seçili istasyona uç, boş → kamera yerinde kalır.
     */
    select({ lineCode = "", nodeId = null } = {}, { fit: mode = null } = {}) {
      if (destroyed || !shown) return;
      selection = { lineCode, nodeId };
      rebuild();
      fit(mode);
    },
    onStationTap(handler) {
      tapHandler = handler;
    },
    /** Veri yok (yükleme hatası): çizim silinir, mod açık kalır. */
    clear() {
      schematic = null;
      names = new Map();
      rebuild();
    },
    isSuppressed: () => suppressed,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      tapHandler = null;
      if (!shown) return;
      removeLayers();
      shown = false;
      geo = null;
      syncHostState();
      offTap?.();
      map.off?.("linefocuschange", onLineFocusChange);
      map.off?.("appearancechange", onAppearanceChange);
      map.native?.off?.("styleimagemissing", onImageMissing);
      map.native?.off?.("style.load", onStyleLoad);
      mc.setRailMode(false);
      // Harita, ekrana girilmeden önceki görünümüne döner (yeni sayfa kendi kadrajını kurabilir).
      if (savedView && !mc.getLineFocus?.()) map.setView(savedView.center, savedView.zoom);
    },
  };
}
