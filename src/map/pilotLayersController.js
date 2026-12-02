import { mapGraphics } from "./transitMap.js";
/**
 * İstanbul Ulaşım — Faz 6C Pilot Harita Katmanları Seçim ve Gösterim Bileşeni
 *
 * Deniz, minibüs (hat + durak) ve taksi dolmuş pilot verileri için haritaya
 * bağımsız bağlanabilir seçim arayüzü ve vektör geometri katmanı denetleyicisi.
 *
 * Sözleşme:
 * - Veri çekirdeği: src/core/transitPilotLayers.js (loadOfflinePilotLayer,
 *   loadOfflinePilotManifest, queryPilotFeaturesInBbox, guardPilotScheduleOutput)
 * - Yalnızca hat/durak geometrisi ve İBB kaynak/lisans atfı gösterir.
 * - Sefer saati, canlı araç konumu ve rota üretimi kesin olarak kapalıdır.
 */
import * as defaultPilotCore from "../core/transitPilotLayers.js";
import {
  PILOT_IBB_LICENSE_URL,
  resolvePilotLang,
  tPilot,
} from "./pilotLayersI18n.js";
import { esc as escHtml } from "../ui/html.js";
import { setHTMLQuietly } from "../ui/liveRegions.js";
import { safeColor } from "../views/a11y.js";
import { MODE_TOKENS, PILOT_LAYER_MIN_ZOOM, tokenColor } from "./mapTokens.js";

export { PILOT_LAYER_MIN_ZOOM };

export const PILOT_LAYER_IDS = Object.freeze([
  "deniz",
  "minibus_hatlar",
  "minibus_duraklar",
  "taksi_dolmus",
]);

export const PILOT_GEOMETRY_ONLY_CAPABILITIES = Object.freeze({
  geometryOnly: true,
  schedules: false,
  realtime: false,
  routing: false,
});

export const PILOT_DEFAULT_ATTRIBUTION = Object.freeze({
  provider: "İstanbul Büyükşehir Belediyesi (İBB) Açık Veri Portalı",
  providerEn: "Istanbul Metropolitan Municipality (İBB) Open Data Portal",
  licenseId: "ibb-license",
  licenseName: "İstanbul Büyükşehir Belediyesi Açık Veri Lisansı",
  licenseNameEn: "Istanbul Metropolitan Municipality Open Data License",
  licenseUrl: PILOT_IBB_LICENSE_URL,
  noticeTr:
    "Atıf 4.0 Uluslararası (CC BY 4.0) kapsamında lisanslanan kamu sektörü bilgilerini içerir.",
  noticeEn:
    "Contains public sector information licensed under Attribution 4.0 International (CC BY 4.0).",
  nonEndorsement: true,
});

export const PILOT_LAYER_META = Object.freeze({
  deniz: Object.freeze({
    id: "deniz",
    mode: "maritime",
    includesRoutes: true,
    includesStops: true,
    colorToken: "--mod-vapur",
    supplementaryColorToken: "--mod-wifi",
    weight: 3,
    dashArray: null,
    supplementaryDashArray: "6 5",
    pinLetter: "D",
    zIndexOffset: 260,
  }),
  minibus_hatlar: Object.freeze({
    id: "minibus_hatlar",
    mode: "minibus",
    includesRoutes: true,
    includesStops: false,
    colorToken: "--mod-aktarma",
    supplementaryColorToken: "--mod-aktarma",
    weight: 2.5,
    dashArray: null,
    supplementaryDashArray: null,
    pinLetter: "M",
    zIndexOffset: 240,
  }),
  minibus_duraklar: Object.freeze({
    id: "minibus_duraklar",
    mode: "minibus",
    includesRoutes: false,
    includesStops: true,
    colorToken: "--mod-aktarma",
    supplementaryColorToken: "--mod-aktarma",
    weight: 2,
    dashArray: null,
    supplementaryDashArray: null,
    pinLetter: "M",
    zIndexOffset: 250,
  }),
  taksi_dolmus: Object.freeze({
    id: "taksi_dolmus",
    mode: "taxi_dolmus",
    includesRoutes: true,
    includesStops: true,
    colorToken: "--mod-tram",
    supplementaryColorToken: "--mod-tram",
    weight: 3,
    dashArray: "8 4",
    supplementaryDashArray: "8 4",
    pinLetter: "T",
    zIndexOffset: 255,
  }),
});

const ROUTE_LIMIT_BY_ZOOM = (zoom) => {
  const z = Number.isFinite(zoom) ? zoom : 12;
  if (z <= 11) return 90;
  if (z <= 13) return 180;
  return 320;
};

const STOP_LIMIT_BY_ZOOM = (zoom) => {
  const z = Number.isFinite(zoom) ? zoom : 12;
  if (z <= 11) return 90;
  if (z <= 13) return 180;
  return 260;
};


export function formatPilotDate(raw) {
  if (!raw || typeof raw !== "string") return "";
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : raw.slice(0, 10);
}

function isSafeHttpUrl(url) {
  if (typeof url !== "string") return false;
  return /^https:\/\/[^\s"'<>]+$/i.test(url.trim());
}

/**
 * Enforce strict geometry-only capability invariants on any loaded pilot bundle.
 * Strips schedule, live-tracking, ETA, and routing flags/fields even if tampered.
 */
export function enforceGeometryOnlyBundle(result, fallbackLayerId = null) {
  const meta = fallbackLayerId ? PILOT_LAYER_META[fallbackLayerId] : null;
  if (!result || typeof result !== "object") {
    return {
      ok: false,
      status: "missing",
      layerId: fallbackLayerId,
      mode: meta?.mode || null,
      capabilities: PILOT_GEOMETRY_ONLY_CAPABILITIES,
      source: null,
      freshness: null,
      attribution: null,
      routes: [],
      stops: [],
      stats: { routeCount: 0, stopCount: 0, droppedRoutes: 0, droppedStops: 0, bbox: null },
      warnings: [],
      errors: ["Pilot veri paketi bulunamadı."],
    };
  }

  const routes = Array.isArray(result.routes)
    ? result.routes.map((r) => ({
        id: r.id,
        mode: r.mode || result.mode || meta?.mode || "unknown",
        lineCode: r.lineCode ?? null,
        name: r.name || r.routeText || r.lineCode || "",
        serviceType: r.serviceType ?? null,
        routeText: r.routeText ?? null,
        variant: r.variant ?? null,
        isSupplementary: r.isSupplementary === true,
        segments: Array.isArray(r.segments) ? r.segments : [],
        bbox: Array.isArray(r.bbox) && r.bbox.length === 4 ? r.bbox : null,
        pointCount: Number.isFinite(r.pointCount) ? r.pointCount : 0,
      }))
    : [];

  const stops = Array.isArray(result.stops)
    ? result.stops.map((s) => ({
        id: s.id,
        mode: s.mode || result.mode || meta?.mode || "unknown",
        name: s.name ?? null,
        unnamed: Boolean(s.unnamed || !s.name),
        operatorHint: s.operatorHint ?? null,
        operatorHintSource: s.operatorHintSource ?? null,
        note: s.note ?? null,
        lat: Number(s.lat),
        lon: Number(s.lon),
      }))
    : [];

  return {
    ok: Boolean(result.ok) && (routes.length > 0 || stops.length > 0),
    status: result.status || (result.ok ? "ready" : "missing"),
    schemaVersion: result.schemaVersion || null,
    layerId: result.layerId || fallbackLayerId || null,
    mode: result.mode || meta?.mode || null,
    capabilities: PILOT_GEOMETRY_ONLY_CAPABILITIES,
    source: result.source || null,
    freshness: result.freshness || null,
    attribution: result.attribution || null,
    routes,
    stops,
    stats: {
      routeCount: routes.length,
      stopCount: stops.length,
      droppedRoutes: Number(result.stats?.droppedRoutes || 0),
      droppedStops: Number(result.stats?.droppedStops || 0),
      bbox: result.stats?.bbox || null,
    },
    warnings: Array.isArray(result.warnings) ? result.warnings.slice() : [],
    errors: Array.isArray(result.errors) ? result.errors.slice() : [],
  };
}

/**
 * Convert map bounds or plain bbox object into { minLat, maxLat, minLon, maxLon }.
 */
export function mapBoundsToViewBbox(bounds, padRatio = 0.12) {
  if (!bounds || typeof bounds !== "object") return null;

  if (
    typeof bounds.getSouth === "function" &&
    typeof bounds.getNorth === "function" &&
    typeof bounds.getWest === "function" &&
    typeof bounds.getEast === "function"
  ) {
    const padded = padRatio > 0 && typeof bounds.pad === "function" ? bounds.pad(padRatio) : bounds;
    const minLat = Number(padded.getSouth());
    const maxLat = Number(padded.getNorth());
    const minLon = Number(padded.getWest());
    const maxLon = Number(padded.getEast());
    if (![minLat, maxLat, minLon, maxLon].every(Number.isFinite)) return null;
    return { minLat, maxLat, minLon, maxLon };
  }

  const { minLat, maxLat, minLon, maxLon } = bounds;
  if (![minLat, maxLat, minLon, maxLon].every(Number.isFinite)) return null;
  if (padRatio > 0) {
    const dLat = (maxLat - minLat) * padRatio;
    const dLon = (maxLon - minLon) * padRatio;
    return {
      minLat: minLat - dLat,
      maxLat: maxLat + dLat,
      minLon: minLon - dLon,
      maxLon: maxLon + dLon,
    };
  }
  return { minLat, maxLat, minLon, maxLon };
}

function fallbackQueryPilotFeaturesInBbox(validatedLayer, viewBbox) {
  if (!validatedLayer || !viewBbox) return { routes: [], stops: [] };
  const { minLat, maxLat, minLon, maxLon } = viewBbox;
  if (![minLat, maxLat, minLon, maxLon].every(Number.isFinite)) {
    return { routes: [], stops: [] };
  }
  const routes = (validatedLayer.routes || []).filter((r) => {
    const b = r.bbox;
    if (!Array.isArray(b) || b.length < 4) return false;
    return !(b[2] < minLat || b[0] > maxLat || b[3] < minLon || b[1] > maxLon);
  });
  const stops = (validatedLayer.stops || []).filter(
    (s) =>
      Number.isFinite(s.lat) &&
      Number.isFinite(s.lon) &&
      s.lat >= minLat &&
      s.lat <= maxLat &&
      s.lon >= minLon &&
      s.lon <= maxLon
  );
  return { routes, stops };
}

/**
 * Grid-cluster dense pilot stop points at low/medium zoom for smooth map rendering
 * even on 7,916+ minibus stops.
 */
export function clusterPilotStops(stops, zoom = 13, limit = 220) {
  if (!Array.isArray(stops) || !stops.length) {
    return { items: [], clustered: false, truncated: false };
  }
  const valid = stops.filter((s) => Number.isFinite(s?.lat) && Number.isFinite(s?.lon));
  if (!valid.length) return { items: [], clustered: false, truncated: false };

  const z = Number.isFinite(zoom) ? zoom : 13;
  if (z >= 15 || valid.length <= 60) {
    const truncated = valid.length > limit;
    return {
      items: valid.slice(0, limit).map((stop) => ({
        type: "stop",
        lat: stop.lat,
        lon: stop.lon,
        stop,
      })),
      clustered: false,
      truncated,
    };
  }

  const cellDeg = z <= 10 ? 0.04 : z === 11 ? 0.022 : z === 12 ? 0.012 : z === 13 ? 0.006 : 0.003;
  const buckets = new Map();
  for (const pt of valid) {
    const key = `${Math.floor(pt.lat / cellDeg)}:${Math.floor(pt.lon / cellDeg)}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { sumLat: 0, sumLon: 0, count: 0, sample: pt };
      buckets.set(key, bucket);
    }
    bucket.sumLat += pt.lat;
    bucket.sumLon += pt.lon;
    bucket.count++;
  }

  const items = [];
  let clustered = false;
  for (const bucket of buckets.values()) {
    if (bucket.count === 1) {
      items.push({
        type: "stop",
        lat: bucket.sample.lat,
        lon: bucket.sample.lon,
        stop: bucket.sample,
      });
    } else {
      clustered = true;
      items.push({
        type: "cluster",
        lat: bucket.sumLat / bucket.count,
        lon: bucket.sumLon / bucket.count,
        count: bucket.count,
      });
    }
    if (items.length >= limit) break;
  }

  return {
    items,
    clustered,
    truncated: buckets.size > limit,
  };
}

function routeCenterDistSq(route, centerLat, centerLon) {
  const b = route?.bbox;
  if (!Array.isArray(b) || b.length < 4) return Number.POSITIVE_INFINITY;
  const rLat = (b[0] + b[2]) * 0.5;
  const rLon = (b[1] + b[3]) * 0.5;
  const dLat = rLat - centerLat;
  const dLon = rLon - centerLon;
  return dLat * dLat + dLon * dLon;
}

/**
 * Filter a validated pilot layer to the visible map viewport using transitPilotLayers'
 * queryPilotFeaturesInBbox contract, applying per-zoom render caps & stop clustering.
 */
export function selectVisiblePilotFeatures(validatedLayer, viewBbox, zoom = 12, opts = {}) {
  if (!validatedLayer || !validatedLayer.ok || !viewBbox) {
    return {
      routes: [],
      stopItems: [],
      visibleRouteCount: 0,
      renderedRouteCount: 0,
      visibleStopCount: 0,
      renderedStopCount: 0,
      routesTruncated: false,
      stopsClustered: false,
      stopsTruncated: false,
    };
  }

  const queryFn =
    typeof opts.queryPilotFeaturesInBbox === "function"
      ? opts.queryPilotFeaturesInBbox
      : fallbackQueryPilotFeaturesInBbox;

  const { routes: visibleRoutes = [], stops: visibleStops = [] } = queryFn(validatedLayer, viewBbox) || {};
  const routeLimit = Number.isFinite(opts.routeLimit) ? opts.routeLimit : ROUTE_LIMIT_BY_ZOOM(zoom);
  const stopLimit = Number.isFinite(opts.stopLimit) ? opts.stopLimit : STOP_LIMIT_BY_ZOOM(zoom);

  let selectedRoutes = visibleRoutes;
  let routesTruncated = false;
  if (visibleRoutes.length > routeLimit) {
    routesTruncated = true;
    const centerLat = (viewBbox.minLat + viewBbox.maxLat) * 0.5;
    const centerLon = (viewBbox.minLon + viewBbox.maxLon) * 0.5;
    selectedRoutes = visibleRoutes
      .slice()
      .sort((a, b) => routeCenterDistSq(a, centerLat, centerLon) - routeCenterDistSq(b, centerLat, centerLon))
      .slice(0, routeLimit);
  }

  const stopCluster = clusterPilotStops(visibleStops, zoom, stopLimit);

  return {
    routes: selectedRoutes,
    stopItems: stopCluster.items,
    visibleRouteCount: visibleRoutes.length,
    renderedRouteCount: selectedRoutes.length,
    visibleStopCount: visibleStops.length,
    renderedStopCount: stopCluster.items.length,
    routesTruncated,
    stopsClustered: stopCluster.clustered,
    stopsTruncated: stopCluster.truncated,
  };
}

function buildAttributionInfo(bundle, lang) {
  const activeLang = resolvePilotLang(lang);
  const attr = bundle?.attribution || null;
  const licenseObj = bundle?.source?.license || null;
  const provider =
    activeLang === "en"
      ? PILOT_DEFAULT_ATTRIBUTION.providerEn
      : attr?.provider || PILOT_DEFAULT_ATTRIBUTION.provider;
  const licenseName =
    activeLang === "en"
      ? licenseObj?.nameEn || PILOT_DEFAULT_ATTRIBUTION.licenseNameEn
      : attr?.licenseName || licenseObj?.name || PILOT_DEFAULT_ATTRIBUTION.licenseName;
  const rawUrl = attr?.licenseUrl || licenseObj?.url || PILOT_DEFAULT_ATTRIBUTION.licenseUrl;
  const licenseUrl = isSafeHttpUrl(rawUrl) ? rawUrl : PILOT_DEFAULT_ATTRIBUTION.licenseUrl;
  const notice =
    activeLang === "en"
      ? licenseObj?.defaultAttributionEn || PILOT_DEFAULT_ATTRIBUTION.noticeEn
      : attr?.attributionNotice || licenseObj?.defaultAttributionTr || PILOT_DEFAULT_ATTRIBUTION.noticeTr;

  return {
    provider,
    licenseId: attr?.licenseId || PILOT_DEFAULT_ATTRIBUTION.licenseId,
    licenseName,
    licenseUrl,
    notice,
    nonEndorsement: attr?.nonEndorsement !== false,
  };
}

/**
 * Produce an immutable, honest UI summary for a single pilot layer.
 */
export function summarizePilotLayerState(layerId, entry = {}, lang = null) {
  const meta = PILOT_LAYER_META[layerId] || {
    id: layerId,
    mode: "unknown",
    includesRoutes: true,
    includesStops: true,
    colorToken: "--mod-vapur",
  };
  const activeLang = resolvePilotLang(lang);
  const enabled = Boolean(entry.enabled);
  const loading = Boolean(entry.loading);
  const bundle = entry.bundle || null;
  const visible = entry.visible || null;

  const attribution = buildAttributionInfo(bundle, activeLang);

  if (loading) {
    return {
      layerId,
      mode: meta.mode,
      enabled,
      loading: true,
      loaded: Boolean(bundle),
      ok: false,
      status: "loading",
      isError: false,
      isMissing: false,
      isStale: false,
      isDegradedMetadata: false,
      isEmptyViewport: false,
      truncated: false,
      updatedDate: "",
      totalRoutes: 0,
      totalStops: 0,
      visibleRoutes: 0,
      visibleStops: 0,
      capabilities: PILOT_GEOMETRY_ONLY_CAPABILITIES,
      attribution,
      errorMessage: "",
    };
  }

  if (!bundle) {
    return {
      layerId,
      mode: meta.mode,
      enabled,
      loading: false,
      loaded: false,
      ok: false,
      status: "idle",
      isError: false,
      isMissing: false,
      isStale: false,
      isDegradedMetadata: false,
      isEmptyViewport: false,
      truncated: false,
      updatedDate: "",
      totalRoutes: 0,
      totalStops: 0,
      visibleRoutes: 0,
      visibleStops: 0,
      capabilities: PILOT_GEOMETRY_ONLY_CAPABILITIES,
      attribution,
      errorMessage: "",
    };
  }

  const status = bundle.status || (bundle.ok ? "ready" : "missing");
  const isMissing = status === "missing" || status === "unavailable" || status === "unknown_layer";
  const isCorrupt = status === "corrupt" || status === "invalid_source";
  const isError = !bundle.ok || isMissing || isCorrupt;
  const isStale = !isError && (status === "stale" || Boolean(bundle.freshness?.isStale));
  const isDegradedMetadata = !isError && status === "degraded_metadata";
  const updatedDate = formatPilotDate(bundle.freshness?.lastModified || bundle.source?.lastModified || "");

  const totalRoutes = Number(bundle.stats?.routeCount ?? bundle.routes?.length ?? 0);
  const totalStops = Number(bundle.stats?.stopCount ?? bundle.stops?.length ?? 0);
  const visibleRoutes = enabled && !isError ? Number(visible?.visibleRouteCount ?? 0) : 0;
  const visibleStops = enabled && !isError ? Number(visible?.visibleStopCount ?? 0) : 0;
  // Düşük zoom'da katman bilerek çizilmez (kalabalığı önler); "kayıt yok" uyarısı verilmez.
  const isZoomGated = enabled && !isError && Boolean(visible?.zoomGated);
  const isEmptyViewport = enabled && !isError && !isZoomGated && visibleRoutes === 0 && visibleStops === 0;
  const truncated = Boolean(visible?.routesTruncated || visible?.stopsTruncated);

  let errorMessage = "";
  if (isError) {
    if (status === "missing") errorMessage = tPilot("pilot.status.missing", {}, activeLang);
    else if (status === "unavailable") errorMessage = tPilot("pilot.status.unavailable", {}, activeLang);
    else if (status === "invalid_source") errorMessage = tPilot("pilot.status.invalidSource", {}, activeLang);
    else if (status === "unknown_layer") errorMessage = tPilot("pilot.status.unknownLayer", {}, activeLang);
    else errorMessage = tPilot("pilot.status.corrupt", {}, activeLang);
  }

  return {
    layerId,
    mode: bundle.mode || meta.mode,
    enabled,
    loading: false,
    loaded: true,
    ok: !isError,
    status,
    isError,
    isMissing,
    isStale,
    isDegradedMetadata,
    isEmptyViewport,
    isZoomGated,
    minZoom: PILOT_LAYER_MIN_ZOOM[layerId] ?? 0,
    truncated,
    updatedDate,
    totalRoutes,
    totalStops,
    visibleRoutes,
    visibleStops,
    capabilities: PILOT_GEOMETRY_ONLY_CAPABILITIES,
    attribution,
    errorMessage,
  };
}

function formatCountLabel(layerId, summary, lang, short = false) {
  const meta = PILOT_LAYER_META[layerId];
  const vars = {
    visRoutes: summary.visibleRoutes,
    totalRoutes: summary.totalRoutes,
    visStops: summary.visibleStops,
    totalStops: summary.totalStops,
  };
  if (meta?.includesRoutes && meta?.includesStops) {
    return tPilot(short ? "pilot.count.routesStopsShort" : "pilot.count.routesStops", vars, lang);
  }
  if (meta?.includesRoutes) {
    return tPilot(short ? "pilot.count.routesShort" : "pilot.count.routesOnly", vars, lang);
  }
  return tPilot(short ? "pilot.count.stopsShort" : "pilot.count.stopsOnly", vars, lang);
}

/**
 * Render geometry-only popup HTML for a pilot route polyline.
 * Guarantees NO schedules, NO live ETAs, NO route-planning actions.
 */
export function renderPilotRoutePopupHTML(route, summary, lang = null) {
  const activeLang = resolvePilotLang(lang);
  const mode = route?.mode || summary?.mode || "maritime";
  const modeKey =
    mode === "minibus"
      ? "pilot.popup.mode.minibus"
      : mode === "taxi_dolmus"
        ? "pilot.popup.mode.taxi_dolmus"
        : "pilot.popup.mode.maritime";
  const title = route?.name || route?.routeText || route?.lineCode || tPilot("pilot.popup.unnamedRoute", {}, activeLang);

  const metaLines = [];
  if (route?.lineCode) {
    metaLines.push(tPilot("pilot.popup.lineCode", { code: route.lineCode }, activeLang));
  }
  if (route?.serviceType) {
    metaLines.push(tPilot("pilot.popup.serviceType", { type: route.serviceType }, activeLang));
  }
  if (route?.isSupplementary) {
    metaLines.push(tPilot("pilot.popup.supplementary", {}, activeLang));
  }
  if (route?.variant && route.variant !== title) {
    metaLines.push(tPilot("pilot.popup.variant", { variant: route.variant }, activeLang));
  }
  if (summary?.updatedDate && !summary.isStale) {
    metaLines.push(tPilot("pilot.popup.updated", { date: summary.updatedDate }, activeLang));
  }

  const staleHtml = summary?.isStale
    ? `<div class="pilot-popup-warn">${escHtml(tPilot("pilot.popup.staleWarn", { date: summary.updatedDate || "?" }, activeLang))}</div>`
    : "";

  const attr = summary?.attribution || buildAttributionInfo(null, activeLang);
  const attrText = tPilot(
    "pilot.popup.attribution",
    { provider: attr.provider, license: attr.licenseName },
    activeLang
  );

  return `
    <div class="pilot-popup" data-pilot-geometry-only="true">
      <div class="pilot-popup-mode pilot-popup-mode--${escHtml(mode)}">${escHtml(tPilot(modeKey, {}, activeLang))}</div>
      <div class="pilot-popup-title">${escHtml(title)}</div>
      ${metaLines.length ? `<div class="pilot-popup-meta">${escHtml(metaLines.join(" · "))}</div>` : ""}
      ${staleHtml}
      <div class="pilot-popup-scope">${escHtml(tPilot("pilot.popup.geometryOnly", {}, activeLang))}</div>
      <div class="pilot-popup-attribution">
        ${escHtml(attrText)} · <a class="pilot-link" href="${escHtml(attr.licenseUrl)}" target="_blank" rel="noopener noreferrer">${escHtml(tPilot("pilot.licenseLinkLabel", {}, activeLang))}</a>
      </div>
    </div>`.trim();
}

/**
 * Render geometry-only popup HTML for a pilot stop/pier marker.
 * Guarantees NO schedules, NO live ETAs, NO route-planning actions.
 */
export function renderPilotStopPopupHTML(stop, summary, lang = null) {
  const activeLang = resolvePilotLang(lang);
  const mode = stop?.mode || summary?.mode || "maritime";
  const modeKey =
    mode === "minibus"
      ? "pilot.popup.mode.minibus"
      : mode === "taxi_dolmus"
        ? "pilot.popup.mode.taxi_dolmus"
        : "pilot.popup.mode.maritime";
  const fallbackName =
    mode === "maritime"
      ? tPilot("pilot.popup.unnamedPier", {}, activeLang)
      : tPilot("pilot.popup.unnamedStop", {}, activeLang);
  const title = stop?.name || fallbackName;

  const metaLines = [];
  if (stop?.operatorHint) {
    metaLines.push(tPilot("pilot.popup.operatorHint", { hint: stop.operatorHint }, activeLang));
  }
  if (stop?.note) {
    metaLines.push(tPilot("pilot.popup.note", { note: stop.note }, activeLang));
  }
  if (summary?.updatedDate && !summary.isStale) {
    metaLines.push(tPilot("pilot.popup.updated", { date: summary.updatedDate }, activeLang));
  }

  const staleHtml = summary?.isStale
    ? `<div class="pilot-popup-warn">${escHtml(tPilot("pilot.popup.staleWarn", { date: summary.updatedDate || "?" }, activeLang))}</div>`
    : "";

  const attr = summary?.attribution || buildAttributionInfo(null, activeLang);
  const attrText = tPilot(
    "pilot.popup.attribution",
    { provider: attr.provider, license: attr.licenseName },
    activeLang
  );

  return `
    <div class="pilot-popup" data-pilot-geometry-only="true">
      <div class="pilot-popup-mode pilot-popup-mode--${escHtml(mode)}">${escHtml(tPilot(modeKey, {}, activeLang))}</div>
      <div class="pilot-popup-title">${escHtml(title)}</div>
      ${metaLines.length ? `<div class="pilot-popup-meta">${escHtml(metaLines.join(" · "))}</div>` : ""}
      ${staleHtml}
      <div class="pilot-popup-scope">${escHtml(tPilot("pilot.popup.geometryOnly", {}, activeLang))}</div>
      <div class="pilot-popup-attribution">
        ${escHtml(attrText)} · <a class="pilot-link" href="${escHtml(attr.licenseUrl)}" target="_blank" rel="noopener noreferrer">${escHtml(tPilot("pilot.licenseLinkLabel", {}, activeLang))}</a>
      </div>
    </div>`.trim();
}

function renderLayerStatusChipsHTML(layerId, summary, lang) {
  if (summary.loading) {
    return `<div class="pilot-row-status"><span class="pilot-chip">${escHtml(tPilot("pilot.status.loading", {}, lang))}</span></div>`;
  }
  if (!summary.enabled && !summary.isError) {
    return "";
  }
  if (summary.isError) {
    return `<div class="pilot-row-status"><span class="pilot-chip pilot-chip--err">${escHtml(summary.errorMessage)}</span></div>`;
  }

  const chips = [];
  if (summary.isZoomGated) {
    chips.push(`<span class="pilot-chip">${escHtml(tPilot("pilot.status.zoomIn", {}, lang))}</span>`);
  } else if (summary.isEmptyViewport) {
    chips.push(`<span class="pilot-chip pilot-chip--warn">${escHtml(tPilot("pilot.status.emptyViewport", {}, lang))}</span>`);
  } else {
    chips.push(`<span class="pilot-chip pilot-chip--ok">${escHtml(formatCountLabel(layerId, summary, lang, false))}</span>`);
  }

  if (summary.isStale) {
    chips.push(
      `<span class="pilot-chip pilot-chip--warn">${escHtml(tPilot("pilot.status.stale", { date: summary.updatedDate || "?" }, lang))}</span>`
    );
  } else if (summary.isDegradedMetadata) {
    chips.push(`<span class="pilot-chip pilot-chip--warn">${escHtml(tPilot("pilot.status.degradedMeta", {}, lang))}</span>`);
  } else if (summary.updatedDate) {
    chips.push(`<span class="pilot-chip">${escHtml(tPilot("pilot.status.dataDate", { date: summary.updatedDate }, lang))}</span>`);
  }

  if (summary.truncated) {
    chips.push(`<span class="pilot-chip">${escHtml(tPilot("pilot.status.truncatedHint", {}, lang))}</span>`);
  }

  return `<div class="pilot-row-status">${chips.join("")}</div>`;
}

/**
 * Render the standalone pilot layer selector HTML (supports floating and inline modes).
 */
/**
 * Lejantta gösterilen mod iğneleri (renk: MODE_TOKENS üzerinden --mod-* tokenı).
 * Yalnızca haritada gerçekten durak iğnesi olan türler listelenir.
 */
export const MAP_LEGEND_MODES = Object.freeze(["otobus", "metro", "marmaray", "tram", "vapur", "minibus"]);

/**
 * Harita lejantı: küme rengi, mod iğnesi renkleri, güzergâh çizgisi ve seçim
 * halkası ne anlama gelir. Saf işlev; katman menüsünde (pilot paneli) gösterilir,
 * ayarlar panelindeki "Harita Katmanları" kartına da gömülebilir.
 * @param {"tr"|"en"|null} [lang]
 */
export function renderMapLegendHTML(lang = null) {
  const l = resolvePilotLang(lang);
  const modes = MAP_LEGEND_MODES.map(
    (mode) =>
      `<li class="pilot-legend-mode"><span class="pilot-legend-pin" style="--bg:var(${escHtml(MODE_TOKENS[mode])})" aria-hidden="true"></span><span>${escHtml(tPilot(`pilot.legend.mode.${mode}`, {}, l))}</span></li>`
  ).join("");
  const row = (swatch, key) =>
    `<li class="pilot-legend-row"><span class="pilot-legend-swatch ${swatch}" aria-hidden="true">${swatch === "pilot-legend-swatch--cluster" ? "12" : ""}</span><span>${escHtml(tPilot(key, {}, l))}</span></li>`;
  return `
        <section class="pilot-legend" aria-label="${escHtml(tPilot("pilot.legend.title", {}, l))}" data-map-legend="true">
          <h4 class="pilot-legend-title">${escHtml(tPilot("pilot.legend.title", {}, l))}</h4>
          <ul class="pilot-legend-list">
            ${row("pilot-legend-swatch--cluster", "pilot.legend.cluster")}
            ${row("pilot-legend-swatch--line", "pilot.legend.route")}
            ${row("pilot-legend-swatch--selected", "pilot.legend.selected")}
          </ul>
          <p class="pilot-legend-caption">${escHtml(tPilot("pilot.legend.modes", {}, l))}</p>
          <ul class="pilot-legend-modes">${modes}</ul>
        </section>`;
}

export function renderPilotSelectorHTML(snapshot, opts = {}) {
  const lang = resolvePilotLang(opts.lang ?? snapshot?.lang);
  const mode = opts.mode === "inline" ? "inline" : "floating";
  const open = mode === "inline" ? true : Boolean(snapshot?.open);
  const activeCount = Array.isArray(snapshot?.activeIds) ? snapshot.activeIds.length : 0;
  const announcement = snapshot?.announcement || "";
  const attr = snapshot?.attribution || buildAttributionInfo(null, lang);
  const panelId = opts.panelId || "pilotLayersPanel";

  const triggerLabel =
    activeCount > 0
      ? tPilot("pilot.triggerCount", { n: activeCount }, lang)
      : tPilot("pilot.trigger", {}, lang);

  const rowsHtml = PILOT_LAYER_IDS.map((layerId) => {
    const meta = PILOT_LAYER_META[layerId];
    const summary = snapshot?.layers?.[layerId] || summarizePilotLayerState(layerId, {}, lang);
    const title = tPilot(`pilot.layer.${layerId}.title`, {}, lang);
    const desc = tPilot(`pilot.layer.${layerId}.desc`, {}, lang);
    const descId = `pilot-desc-${layerId}`;
    const btnText = summary.loading
      ? tPilot("pilot.status.loading", {}, lang)
      : summary.enabled
        ? tPilot("pilot.on", {}, lang)
        : tPilot("pilot.off", {}, lang);
    const retryHtml = summary.isError
      ? `<button type="button" class="pilot-btn pilot-btn--ghost" data-pilot-retry="${escHtml(layerId)}" data-pilot-action-key="retry:${escHtml(layerId)}">${escHtml(tPilot("pilot.retry", {}, lang))}</button>`
      : "";

    return `
      <li class="pilot-row${summary.enabled ? " pilot-row--active" : ""}" data-pilot-layer="${escHtml(layerId)}">
        <div class="pilot-row-info">
          <div class="pilot-row-title">
            <span class="pilot-swatch${meta.dashArray ? " pilot-swatch--dashed" : ""}" style="--bg:${escHtml(safeColor(`var(${meta.colorToken})`))}" aria-hidden="true"></span>
            <span>${escHtml(title)}</span>
          </div>
          <div class="pilot-row-desc" id="${escHtml(descId)}">${escHtml(desc)}</div>
          ${renderLayerStatusChipsHTML(layerId, summary, lang)}
        </div>
        <div class="pilot-row-actions">
          <button type="button" class="pilot-btn${summary.enabled ? " pilot-btn--primary" : ""}" data-pilot-toggle="${escHtml(layerId)}" data-pilot-action-key="toggle:${escHtml(layerId)}" aria-pressed="${summary.enabled ? "true" : "false"}" aria-describedby="${escHtml(descId)}" aria-label="${escHtml(title)}">${escHtml(btnText)}</button>
          ${retryHtml}
        </div>
      </li>`;
  }).join("");

  const triggerHtml =
    mode === "floating"
      ? `<button type="button" class="pilot-trigger${activeCount > 0 ? " pilot-trigger--active" : ""}" data-pilot-open-toggle="true" data-pilot-action-key="trigger" aria-expanded="${open ? "true" : "false"}" aria-controls="${escHtml(panelId)}" aria-label="${escHtml(tPilot("pilot.triggerAria", {}, lang))}"><span>${escHtml(triggerLabel)}</span></button>`
      : "";

  const clearBtnHtml =
    activeCount > 0
      ? `<button type="button" class="pilot-btn pilot-btn--ghost" data-pilot-clear="true" data-pilot-action-key="clear">${escHtml(tPilot("pilot.clearAll", {}, lang))}</button>`
      : "";

  const closeBtnHtml =
    mode === "floating"
      ? `<button type="button" class="pilot-close" data-pilot-close="true" data-pilot-action-key="close" aria-label="${escHtml(tPilot("pilot.close", {}, lang))}" title="${escHtml(tPilot("pilot.close", {}, lang))}">✕</button>`
      : "";

  return `
    <section class="pilot-control pilot-control--${mode}" role="region" aria-label="${escHtml(tPilot("pilot.regionLabel", {}, lang))}" data-pilot-geometry-only="true">
      ${triggerHtml}
      <div id="${escHtml(panelId)}" class="pilot-panel"${open ? "" : " hidden"}>
        <div class="pilot-header">
          <div class="pilot-heading-group">
            <h3 class="pilot-title">${escHtml(tPilot("pilot.title", {}, lang))}</h3>
            <span class="pilot-badge">${escHtml(tPilot("pilot.badge", {}, lang))}</span>
          </div>
          <div class="pilot-header-actions">
            ${clearBtnHtml}
            ${closeBtnHtml}
          </div>
        </div>
        <p class="pilot-scope-note" role="note">${escHtml(tPilot("pilot.geometryOnlyNotice", {}, lang))}</p>
        <ul class="pilot-list">${rowsHtml}</ul>
        ${renderMapLegendHTML(lang)}
        <footer class="pilot-attribution" aria-label="${escHtml(tPilot("pilot.attributionTitle", {}, lang))}">
          <div><strong>${escHtml(attr.provider)}</strong> · ${escHtml(attr.licenseName)}</div>
          <div>${escHtml(attr.notice)}</div>
          <div>${escHtml(tPilot("pilot.nonEndorsement", {}, lang))} ${escHtml(tPilot("pilot.catalogDateCaveat", {}, lang))}</div>
          <div><a class="pilot-link" href="${escHtml(attr.licenseUrl)}" target="_blank" rel="noopener noreferrer">${escHtml(tPilot("pilot.licenseLinkLabel", {}, lang))}</a></div>
        </footer>
      </div>
      <div class="pilot-live-region" role="status" aria-live="polite" aria-atomic="true">${escHtml(announcement)}</div>
    </section>`.trim();
}

/**
 * Render the compact floating map status pill (e.g. for .harita-ust-sol).
 * Returns empty string when no pilot layer is active.
 */
export function renderPilotStatusPillHTML(snapshot, langOverride = null) {
  const lang = resolvePilotLang(langOverride ?? snapshot?.lang);
  const activeIds = Array.isArray(snapshot?.activeIds) ? snapshot.activeIds : [];
  if (!activeIds.length) return "";

  const activeSummaries = activeIds
    .map((id) => snapshot?.layers?.[id])
    .filter(Boolean);
  const layerNames = activeIds
    .map((id) => tPilot(`pilot.layer.${id}.short`, {}, lang))
    .join(", ");

  if (activeSummaries.some((s) => s.loading)) {
    return `<div class="pilot-status-pill" role="status" aria-live="polite">${escHtml(tPilot("pilot.pill.loading", {}, lang))}</div>`;
  }

  const errorLayers = activeSummaries.filter((s) => s.isError);
  if (errorLayers.length === activeSummaries.length) {
    return `<div class="pilot-status-pill pilot-status-pill--err" role="status" aria-live="polite">${escHtml(tPilot("pilot.pill.missing", { layers: layerNames }, lang))}</div>`;
  }

  const staleLayer = activeSummaries.find((s) => s.isStale);
  if (staleLayer) {
    return `<div class="pilot-status-pill pilot-status-pill--warn" role="status" aria-live="polite">${escHtml(tPilot("pilot.pill.stale", { layers: layerNames, date: staleLayer.updatedDate || "?" }, lang))}</div>`;
  }

  const visRoutes = activeSummaries.reduce((acc, s) => acc + (s.ok ? s.visibleRoutes : 0), 0);
  const visStops = activeSummaries.reduce((acc, s) => acc + (s.ok ? s.visibleStops : 0), 0);
  if (visRoutes === 0 && visStops === 0 && activeSummaries.some((s) => s.isZoomGated)) {
    return `<div class="pilot-status-pill" role="status" aria-live="polite">${escHtml(tPilot("pilot.pill.zoomIn", { layers: layerNames }, lang))}</div>`;
  }
  if (visRoutes === 0 && visStops === 0) {
    return `<div class="pilot-status-pill pilot-status-pill--warn" role="status" aria-live="polite">${escHtml(tPilot("pilot.pill.empty", { layers: layerNames }, lang))}</div>`;
  }

  const parts = [];
  if (visRoutes > 0) parts.push(tPilot("pilot.count.routesShort", { visRoutes }, lang));
  if (visStops > 0) parts.push(tPilot("pilot.count.stopsShort", { visStops }, lang));

  // Sayılar harita her kaydığında değişir: görsel bilgi, canlı bölge değil.
  return `<div class="pilot-status-pill">${escHtml(tPilot("pilot.pill.active", { layers: layerNames, summary: parts.join(" · ") }, lang))}</div>`;
}

/**
 * Create a standalone, map-bindable pilot layers controller for Faz 6C.
 *
 * @param {object} options
 * @param {object} [options.map] - TransitMap instance
 * @param {object} [options.graphics] - injected map graphics
 * @param {HTMLElement} [options.container] - Optional DOM container to mount selector UI
 * @param {HTMLElement} [options.statusContainer] - Optional DOM container for floating status pill
 * @param {"floating"|"inline"} [options.mode="floating"] - Selector presentation mode
 * @param {object} [options.pilotCore] - Optional injected src/core/transitPilotLayers.js module
 * @param {string} [options.basePath="./data/"] - Base URL for pilot-*.json offline files
 * @param {Function} [options.fetcher] - Optional JSON fetcher passed to loadOfflinePilotLayer
 * @param {{ get?: Function, set?: Function }} [options.storage] - Optional persistence adapter (e.g. KV)
 * @param {string} [options.storageKey="pilotLayers"] - Persistence key
 * @param {"tr"|"en"|null} [options.lang=null] - Optional fixed language override
 * @param {number|Function} [options.nowMs] - Optional deterministic clock for freshness checks
 * @param {number} [options.staleAfterDays=90] - Freshness stale threshold in days
 * @param {boolean} [options.initialOpen=false] - Initial panel open state (floating mode)
 * @param {Function} [options.onStateChange] - Called with immutable snapshot on every state change
 */
export function createPilotLayersController(options = {}) {
  const {
    map = null,
    graphics = mapGraphics,
    container: initialContainer = null,
    statusContainer: initialStatusContainer = null,
    mode = "floating",
    pilotCore: providedCore = null,
    basePath = "./data/",
    fetcher = undefined,
    storage = null,
    storageKey = "pilotLayers",
    lang: initialLang = null,
    nowMs = () => Date.now(),
    staleAfterDays = 90,
    initialOpen = false,
    onStateChange = null,
  } = options;

  const resolvedCore = providedCore || defaultPilotCore;
  let langOverride = initialLang === "tr" || initialLang === "en" ? initialLang : null;
  let panelOpen = mode === "inline" ? true : Boolean(initialOpen);
  let announcement = "";
  let destroyed = false;

  let rootGroup = null;
  // Hat odağı açıkken pilot katmanlar haritadan ayrılır (seçimler ve veri korunur).
  let suppressed = false;
  const subGroups = new Map();

  let hostEl = null;
  let statusEl = null;
  let langObserver = null;

  const entries = new Map();
  for (const id of PILOT_LAYER_IDS) {
    entries.set(id, {
      enabled: false,
      loading: false,
      loadSeq: 0,
      inFlight: null,
      bundle: null,
      visible: null,
    });
  }

  function currentNowMs() {
    return typeof nowMs === "function" ? nowMs() : Number(nowMs);
  }

  function currentLang() {
    return resolvePilotLang(langOverride);
  }

  function ensureLayerGroups() {
    if (!map || !graphics || typeof graphics.layerGroup !== "function") return null;
    if (!rootGroup) {
      rootGroup = graphics.layerGroup();
      if (!suppressed) attachRootGroup();
    }
    for (const id of PILOT_LAYER_IDS) {
      if (!subGroups.has(id)) {
        const sub = graphics.layerGroup();
        if (typeof sub.addTo === "function") sub.addTo(rootGroup);
        else if (typeof rootGroup.addLayer === "function") rootGroup.addLayer(sub);
        subGroups.set(id, sub);
      }
    }
    return rootGroup;
  }

  function attachRootGroup() {
    if (!rootGroup || !map) return;
    if (typeof rootGroup.addTo === "function") rootGroup.addTo(map);
    else if (typeof map.addLayer === "function") map.addLayer(rootGroup);
  }

  /** Pilot çizimlerini geçici olarak gizler/geri getirir; etkin katman seçimi değişmez. */
  function setSuppressed(next) {
    const value = Boolean(next);
    if (value === suppressed) return suppressed;
    suppressed = value;
    if (!rootGroup || !map) return suppressed;
    if (suppressed) {
      if (typeof map.removeLayer === "function") map.removeLayer(rootGroup);
    } else {
      attachRootGroup();
    }
    return suppressed;
  }

  function clearLayerOnMap(layerId) {
    const sub = subGroups.get(layerId);
    if (sub && typeof sub.clearLayers === "function") {
      sub.clearLayers();
    }
  }

  function getSnapshot() {
    const lang = currentLang();
    const activeIds = [];
    const layers = {};
    let aggregateAttr = null;

    for (const id of PILOT_LAYER_IDS) {
      const entry = entries.get(id);
      if (entry.enabled) activeIds.push(id);
      const summary = summarizePilotLayerState(id, entry, lang);
      layers[id] = summary;
      if (!aggregateAttr && entry.bundle?.attribution) {
        aggregateAttr = summary.attribution;
      }
    }

    const visibleRoutes = activeIds.reduce((sum, id) => sum + (layers[id].ok ? layers[id].visibleRoutes : 0), 0);
    const visibleStops = activeIds.reduce((sum, id) => sum + (layers[id].ok ? layers[id].visibleStops : 0), 0);

    return {
      open: mode === "inline" ? true : panelOpen,
      mode,
      lang,
      activeIds,
      layers,
      visibleTotals: { routes: visibleRoutes, stops: visibleStops },
      capabilities: PILOT_GEOMETRY_ONLY_CAPABILITIES,
      attribution: aggregateAttr || buildAttributionInfo(null, lang),
      announcement,
    };
  }

  function notifyChange() {
    const snap = getSnapshot();
    renderUI(snap);
    if (typeof onStateChange === "function") {
      try {
        onStateChange(snap);
      } catch {
        // isolate subscriber errors
      }
    }
    return snap;
  }

  function persistActiveLayers() {
    if (!storage || typeof storage.set !== "function") return;
    const activeIds = PILOT_LAYER_IDS.filter((id) => entries.get(id)?.enabled);
    try {
      storage.set(storageKey, activeIds);
    } catch {
      // ignore storage errors
    }
  }

  function getFocusableButtons() {
    if (!hostEl || typeof hostEl.querySelectorAll !== "function") return [];
    const panel = hostEl.querySelector(".pilot-panel");
    if (!panel || panel.hasAttribute("hidden")) return [];
    return [...panel.querySelectorAll("button[data-pilot-action-key], a.pilot-link")];
  }

  function renderUI(snapshot = getSnapshot()) {
    if (hostEl) {
      let focusedKey = null;
      const activeEl = typeof document !== "undefined" ? document.activeElement : null;
      if (activeEl && typeof activeEl.getAttribute === "function") {
        const candidateKey = activeEl.getAttribute("data-pilot-action-key");
        if (candidateKey && typeof hostEl.contains === "function" && hostEl.contains(activeEl)) {
          focusedKey = candidateKey;
        }
      }

      // Harita her kaydığında baştan çizilir; değişmeyen duyuru yeniden okunmasın.
      setHTMLQuietly(hostEl, renderPilotSelectorHTML(snapshot, { mode, lang: snapshot.lang }));

      if (focusedKey && typeof hostEl.querySelector === "function") {
        const restoreEl = hostEl.querySelector(`[data-pilot-action-key="${focusedKey}"]`);
        if (restoreEl && typeof restoreEl.focus === "function") {
          restoreEl.focus();
        }
      }
    }

    if (statusEl) {
      setHTMLQuietly(statusEl, renderPilotStatusPillHTML(snapshot, snapshot.lang));
    }
  }

  function drawLayer(layerId) {
    const entry = entries.get(layerId);
    if (!entry) return;
    clearLayerOnMap(layerId);

    if (!entry.enabled || !entry.bundle || !entry.bundle.ok) {
      entry.visible = null;
      return;
    }

    const bounds = map && typeof map.getBounds === "function" ? map.getBounds() : null;
    const viewBbox = mapBoundsToViewBbox(bounds, 0.12);
    const zoom = map && typeof map.getZoom === "function" ? map.getZoom() : 12;

    // Kalabalığı önle: katman kendi eşiğinin altındaki zoom'da çizilmez
    // (PILOT_LAYER_MIN_ZOOM, uygulama ölçeği). Durum çubuğu "yakınlaştırın" der.
    if (zoom < (PILOT_LAYER_MIN_ZOOM[layerId] ?? 0)) {
      entry.visible = { ...selectVisiblePilotFeatures(null, null), zoomGated: true };
      return;
    }

    const visible = selectVisiblePilotFeatures(entry.bundle, viewBbox, zoom, {
      queryPilotFeaturesInBbox: resolvedCore?.queryPilotFeaturesInBbox,
    });
    entry.visible = visible;

    if (!map || !graphics) return;
    ensureLayerGroups();
    const sub = subGroups.get(layerId);
    if (!sub) return;

    const meta = PILOT_LAYER_META[layerId];
    const lang = currentLang();
    const summary = summarizePilotLayerState(layerId, entry, lang);
    const layerTitle = tPilot(`pilot.layer.${layerId}.title`, {}, lang);

    // Draw route polylines (geometry only)
    for (const route of visible.routes) {
      if (!Array.isArray(route.segments) || !route.segments.length) continue;
      const latlngs = route.segments.length === 1 ? route.segments[0] : route.segments;
      const color = tokenColor(route.isSupplementary ? meta.supplementaryColorToken : meta.colorToken);
      const dashArray = route.isSupplementary ? meta.supplementaryDashArray : meta.dashArray;
      const polyOpts = {
        color,
        weight: zoom >= 14 ? meta.weight + 0.8 : meta.weight,
        opacity: summary.isStale ? 0.65 : 0.86,
      };
      if (dashArray) polyOpts.dashArray = dashArray;

      if (typeof graphics.polyline === "function") {
        const poly = graphics.polyline(latlngs, polyOpts);
        if (typeof poly.bindPopup === "function") {
          poly.bindPopup(() => renderPilotRoutePopupHTML(route, summarizePilotLayerState(layerId, entry, currentLang()), currentLang()));
        }
        if (typeof poly.addTo === "function") poly.addTo(sub);
        else if (typeof sub.addLayer === "function") sub.addLayer(poly);
      }
    }

    // Draw stop / pier markers & clusters (geometry only, keyboard accessible)
    for (const item of visible.stopItems) {
      if (item.type === "cluster") {
        const aria = tPilot("pilot.cluster.aria", { layer: layerTitle, n: item.count }, lang);
        const icon =
          typeof graphics.divIcon === "function"
            ? graphics.divIcon({
                className: "",
                iconSize: [32, 32],
                iconAnchor: [16, 16],
                html: `<div class="pilot-cluster-pin pilot-cluster-pin--${escHtml(meta.mode)}">${item.count}</div>`,
              })
            : undefined;
        if (typeof graphics.marker === "function") {
          const m = graphics.marker([item.lat, item.lon], {
            icon,
            keyboard: true,
            title: aria,
            alt: aria,
            zIndexOffset: meta.zIndexOffset,
          });
          if (typeof m.on === "function") {
            m.on("click", () => {
              if (typeof map.setView === "function") {
                map.setView([item.lat, item.lon], Math.min(16, zoom + 2), { animate: true });
              }
            });
          }
          if (typeof m.addTo === "function") m.addTo(sub);
          else if (typeof sub.addLayer === "function") sub.addLayer(m);
        }
      } else {
        const stop = item.stop;
        const stopName =
          stop.name ||
          tPilot(meta.mode === "maritime" ? "pilot.popup.unnamedPier" : "pilot.popup.unnamedStop", {}, lang);
        const aria = tPilot("pilot.stop.aria", { layer: layerTitle, name: stopName }, lang);
        const icon =
          typeof graphics.divIcon === "function"
            ? graphics.divIcon({
                className: "",
                iconSize: [24, 24],
                iconAnchor: [12, 12],
                html: `<div class="pilot-stop-pin pilot-stop-pin--${escHtml(meta.mode)}">${escHtml(meta.pinLetter)}</div>`,
              })
            : undefined;
        if (typeof graphics.marker === "function") {
          const m = graphics.marker([stop.lat, stop.lon], {
            icon,
            keyboard: true,
            title: aria,
            alt: aria,
            zIndexOffset: meta.zIndexOffset + 5,
          });
          if (typeof m.bindPopup === "function") {
            m.bindPopup(() => renderPilotStopPopupHTML(stop, summarizePilotLayerState(layerId, entry, currentLang()), currentLang()));
          }
          if (typeof m.addTo === "function") m.addTo(sub);
          else if (typeof sub.addLayer === "function") sub.addLayer(m);
        }
      }
    }
  }

  async function loadLayer(layerId, { force = false } = {}) {
    const entry = entries.get(layerId);
    if (!entry) {
      return summarizePilotLayerState(layerId, { bundle: { ok: false, status: "unknown_layer" } }, currentLang());
    }

    if (!force && entry.bundle?.ok) {
      drawLayer(layerId);
      notifyChange();
      return summarizePilotLayerState(layerId, entry, currentLang());
    }

    if (entry.inFlight && !force) {
      return entry.inFlight;
    }

    const seq = ++entry.loadSeq;
    entry.loading = true;
    notifyChange();

    const task = (async () => {
      try {
        let rawResult;
        if (!resolvedCore || typeof resolvedCore.loadOfflinePilotLayer !== "function") {
          rawResult = {
            ok: false,
            status: "unavailable",
            layerId,
            mode: PILOT_LAYER_META[layerId]?.mode || null,
            routes: [],
            stops: [],
            errors: ["Pilot veri çekirdeği (src/core/transitPilotLayers.js) yüklü değil."],
          };
        } else {
          const loadOpts = {
            basePath,
            nowMs: currentNowMs(),
            staleAfterDays,
          };
          if (typeof fetcher === "function") loadOpts.fetcher = fetcher;
          rawResult = await resolvedCore.loadOfflinePilotLayer(layerId, loadOpts);
        }

        const safeBundle = enforceGeometryOnlyBundle(rawResult, layerId);
        if (destroyed || seq !== entry.loadSeq) {
          if (safeBundle.ok) entry.bundle = safeBundle;
          return summarizePilotLayerState(layerId, entry, currentLang());
        }

        entry.bundle = safeBundle;
        entry.loading = false;
        entry.inFlight = null;

        if (entry.enabled && safeBundle.ok) {
          drawLayer(layerId);
          announcement = tPilot(
            "pilot.announce.enabled",
            { layer: tPilot(`pilot.layer.${layerId}.title`, {}, currentLang()) },
            currentLang()
          );
        } else {
          clearLayerOnMap(layerId);
          entry.visible = null;
          if (!safeBundle.ok && entry.enabled) {
            const summary = summarizePilotLayerState(layerId, entry, currentLang());
            announcement = tPilot(
              "pilot.announce.error",
              {
                layer: tPilot(`pilot.layer.${layerId}.title`, {}, currentLang()),
                message: summary.errorMessage,
              },
              currentLang()
            );
          }
        }
        notifyChange();
        return summarizePilotLayerState(layerId, entry, currentLang());
      } catch (err) {
        if (destroyed || seq !== entry.loadSeq) {
          return summarizePilotLayerState(layerId, entry, currentLang());
        }
        entry.bundle = enforceGeometryOnlyBundle(
          {
            ok: false,
            status: "unavailable",
            layerId,
            errors: [err?.message || "Pilot verisi okunamadı."],
          },
          layerId
        );
        entry.loading = false;
        entry.inFlight = null;
        clearLayerOnMap(layerId);
        entry.visible = null;
        const summary = summarizePilotLayerState(layerId, entry, currentLang());
        announcement = tPilot(
          "pilot.announce.error",
          {
            layer: tPilot(`pilot.layer.${layerId}.title`, {}, currentLang()),
            message: summary.errorMessage,
          },
          currentLang()
        );
        notifyChange();
        return summary;
      }
    })();

    entry.inFlight = task;
    return task;
  }

  async function toggleLayer(layerId, forceEnabled, opts = {}) {
    if (!entries.has(layerId)) {
      return summarizePilotLayerState(layerId, { bundle: { ok: false, status: "unknown_layer" } }, currentLang());
    }
    const entry = entries.get(layerId);
    const nextEnabled = typeof forceEnabled === "boolean" ? forceEnabled : !entry.enabled;
    entry.enabled = nextEnabled;
    if (opts.persist !== false) persistActiveLayers();

    if (!nextEnabled) {
      entry.loadSeq++;
      entry.loading = false;
      entry.inFlight = null;
      entry.visible = null;
      clearLayerOnMap(layerId);
      announcement = tPilot(
        "pilot.announce.disabled",
        { layer: tPilot(`pilot.layer.${layerId}.title`, {}, currentLang()) },
        currentLang()
      );
      notifyChange();
      return summarizePilotLayerState(layerId, entry, currentLang());
    }

    return loadLayer(layerId, { force: Boolean(opts.force) });
  }

  async function retryLayer(layerId) {
    if (!entries.has(layerId)) return null;
    const entry = entries.get(layerId);
    entry.enabled = true;
    persistActiveLayers();
    return loadLayer(layerId, { force: true });
  }

  function clearAll() {
    for (const id of PILOT_LAYER_IDS) {
      const entry = entries.get(id);
      entry.enabled = false;
      entry.loadSeq++;
      entry.loading = false;
      entry.inFlight = null;
      entry.visible = null;
      clearLayerOnMap(id);
    }
    persistActiveLayers();
    announcement = tPilot("pilot.announce.cleared", {}, currentLang());
    notifyChange();
  }

  function refreshViewport() {
    if (destroyed) return getSnapshot();
    let anyActive = false;
    for (const id of PILOT_LAYER_IDS) {
      const entry = entries.get(id);
      if (entry.enabled) {
        anyActive = true;
        if (entry.bundle?.ok) drawLayer(id);
      }
    }
    if (anyActive) {
      return notifyChange();
    }
    return getSnapshot();
  }

  function setOpen(nextOpen, { restoreFocus = false } = {}) {
    if (mode === "inline") {
      panelOpen = true;
      return notifyChange();
    }
    panelOpen = Boolean(nextOpen);
    const snap = notifyChange();
    if (!panelOpen && restoreFocus && hostEl && typeof hostEl.querySelector === "function") {
      hostEl.querySelector('[data-pilot-action-key="trigger"]')?.focus?.();
    }
    return snap;
  }

  function toggleOpen() {
    return setOpen(!panelOpen);
  }

  function setLang(nextLang) {
    langOverride = nextLang === "en" ? "en" : nextLang === "tr" ? "tr" : null;
    refreshViewport();
    return notifyChange();
  }

  function refreshLanguage() {
    refreshViewport();
    return notifyChange();
  }

  /**
   * Explicitly verify that schedules, live tracking, and routing remain disabled.
   */
  function assertGeometryOnly(layerId = null, gtfsValidity = null) {
    const bundle = layerId ? entries.get(layerId)?.bundle : null;
    if (resolvedCore && typeof resolvedCore.guardPilotScheduleOutput === "function") {
      return resolvedCore.guardPilotScheduleOutput(bundle || { capabilities: PILOT_GEOMETRY_ONLY_CAPABILITIES }, gtfsValidity);
    }
    return {
      allowed: false,
      departures: [],
      routes: [],
      capabilities: PILOT_GEOMETRY_ONLY_CAPABILITIES,
      reason: gtfsValidity?.expired ? "gtfs_calendar_expired" : "geojson_geometry_only",
      notice: tPilot("pilot.geometryOnlyNotice", {}, currentLang()),
    };
  }

  async function restore() {
    if (!storage || typeof storage.get !== "function") return [];
    let saved = [];
    try {
      saved = await storage.get(storageKey);
    } catch {
      saved = [];
    }
    const validIds = Array.isArray(saved) ? PILOT_LAYER_IDS.filter((id) => saved.includes(id)) : [];
    return Promise.all(validIds.map((id) => toggleLayer(id, true, { persist: false })));
  }

  // Event handlers
  const handleMapViewportChange = () => {
    refreshViewport();
  };

  const handleHostClick = (e) => {
    const target = e?.target;
    if (!target || typeof target.closest !== "function") return;

    const trigger = target.closest("[data-pilot-open-toggle]");
    if (trigger) {
      e.preventDefault?.();
      toggleOpen();
      return;
    }

    const closeBtn = target.closest("[data-pilot-close]");
    if (closeBtn) {
      e.preventDefault?.();
      setOpen(false, { restoreFocus: true });
      return;
    }

    const clearBtn = target.closest("[data-pilot-clear]");
    if (clearBtn) {
      e.preventDefault?.();
      clearAll();
      return;
    }

    const retryBtn = target.closest("[data-pilot-retry]");
    if (retryBtn) {
      e.preventDefault?.();
      const id = retryBtn.getAttribute("data-pilot-retry");
      if (id) retryLayer(id);
      return;
    }

    const toggleBtn = target.closest("[data-pilot-toggle]");
    if (toggleBtn) {
      e.preventDefault?.();
      const id = toggleBtn.getAttribute("data-pilot-toggle");
      if (id) toggleLayer(id);
    }
  };

  const handleHostKeydown = (e) => {
    const key = e?.key;
    if (!key) return;

    if (key === "Escape" && mode === "floating" && panelOpen) {
      e.preventDefault?.();
      setOpen(false, { restoreFocus: true });
      return;
    }

    if (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End") {
      const items = getFocusableButtons();
      if (!items.length) return;
      const idx = items.indexOf(e.target);
      if (idx === -1) return;
      e.preventDefault?.();
      let nextIdx = idx;
      if (key === "ArrowDown") nextIdx = (idx + 1) % items.length;
      else if (key === "ArrowUp") nextIdx = (idx - 1 + items.length) % items.length;
      else if (key === "Home") nextIdx = 0;
      else if (key === "End") nextIdx = items.length - 1;
      items[nextIdx]?.focus?.();
    }
  };

  if (map && typeof map.on === "function") {
    map.on("moveend", handleMapViewportChange);
    map.on("zoomend", handleMapViewportChange);
  }

  function mount(containerEl, statusContainerEl = undefined) {
    if (hostEl) {
      hostEl.removeEventListener?.("click", handleHostClick);
      hostEl.removeEventListener?.("keydown", handleHostKeydown);
    }
    hostEl = containerEl || null;
    if (statusContainerEl !== undefined) {
      statusEl = statusContainerEl;
    }
    if (hostEl) {
      hostEl.addEventListener?.("click", handleHostClick);
      hostEl.addEventListener?.("keydown", handleHostKeydown);
    }
    if (!langObserver && typeof MutationObserver === "function" && typeof document !== "undefined" && document.documentElement) {
      langObserver = new MutationObserver(() => {
        if (!langOverride && !destroyed) refreshLanguage();
      });
      langObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    }
    renderUI(getSnapshot());
    return controller;
  }

  function destroy() {
    destroyed = true;
    for (const id of PILOT_LAYER_IDS) {
      const entry = entries.get(id);
      entry.enabled = false;
      entry.loadSeq++;
      entry.loading = false;
      entry.inFlight = null;
      entry.visible = null;
      clearLayerOnMap(id);
    }
    if (map && typeof map.off === "function") {
      map.off("moveend", handleMapViewportChange);
      map.off("zoomend", handleMapViewportChange);
    }
    if (rootGroup && map && typeof map.removeLayer === "function") {
      map.removeLayer(rootGroup);
    }
    rootGroup = null;
    subGroups.clear();
    if (hostEl) {
      hostEl.removeEventListener?.("click", handleHostClick);
      hostEl.removeEventListener?.("keydown", handleHostKeydown);
      hostEl.innerHTML = "";
    }
    if (statusEl) {
      statusEl.innerHTML = "";
    }
    if (langObserver) {
      langObserver.disconnect();
      langObserver = null;
    }
  }

  const controller = {
    mount,
    destroy,
    toggleLayer,
    retryLayer,
    clearAll,
    refreshViewport,
    setOpen,
    toggleOpen,
    setLang,
    refreshLanguage,
    restore,
    getState: getSnapshot,
    setSuppressed,
    isSuppressed: () => suppressed,
    assertGeometryOnly,
    get layerGroup() {
      return ensureLayerGroups();
    },
  };

  if (initialContainer || initialStatusContainer) {
    mount(initialContainer, initialStatusContainer);
  }

  return controller;
}
