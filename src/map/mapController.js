/**
 * İstanbul Ulaşım v5.0 — MapLibre Map Controller, Live Vehicles, Batched Traffic, Fleet Radar & İSPARK
 */
import { TransitMap, mapGraphics } from "./transitMap.js";
import { MAP_ZOOM, mapTokens, modeColor } from "./mapTokens.js";
import { Zaman } from "../core/time.js";
import { Core } from "../core/geo.js";
import { KV } from "../core/storage.js";
import { Bridge } from "../core/bridge.js";
import { API } from "../core/api.js";
import { busRouteLatLngs, loadRailGraph, loadSeaGraph, noktaYolda, railPath, raydaNokta, seaPath } from "../core/routeShapes.js";
import { createGlide } from "./glide.js";
import { hareketHatti, ilerletS, noktaS, yerS } from "../engines/busMotion.js";
import { classifyLiveError, runLimited } from "../core/liveError.js";
import { buildStopsGeoJson, getDirectionForStop } from "../core/stopDiscovery.js";
import { formatStopDirection, yonHedefTemizle } from "../core/stopDirection.js";
import { iconSvg } from "../ui/icons.js";
import { esc } from "../ui/html.js";
import { safeColor } from "../views/a11y.js";
import { bas, metre, saat, renkKod, metrobusMu, hataMesaji } from "../ui/format.js";
import { t } from "../i18n/index.js";
import { DataProvider } from "../engines/dataProvider.js";
import { TrafficEngine } from "../engines/trafficEngine.js";
import { EtaEngine, parseIettGpsTimestamp, STALE_GPS_SEC } from "../engines/etaEngine.js";
import { TrackingEngine } from "../engines/trackingEngine.js";

// Canlı yoklamada aynı anda en çok bu kadar hat istenir; Retry-After beklemesi en çok bu kadar sürer.
const CANLI_ESZAMANLI_ISTEK = 4;
const CANLI_BEKLEME_UST_SN = 60;

/** Güzergâh çizgisi kalınlığı ve zemin renkli kılıfın eklediği pay (px). */
const ROUTE_LINE_WEIGHT = 4;
const ROUTE_CASING_EXTRA = 3.5;
/** Boş harita dokunuşunun hat odağını kapatmadan önce çift dokunuş için beklediği süre (ms). */
export const EMPTY_TAP_EXIT_DELAY_MS = 280;

// Trafik yoğunluk ölçeği: tokens.css'te karşılığı yok (bilinçli olarak sabit).
const TRAFIK_RENK = { 0: "#9ca3af", 1: "#16a34a", 2: "#84cc16", 3: "#f59e0b", 4: "#dc2626", 5: "#7f1d1d" };

// ---------------- Shared Pure Helpers ----------------
export { esc };
// Biçimlendiriciler src/ui/format.js'te; geriye uyumluluk için buradan da dışa aktarılır.
export { bas, metre, saat, renkKod, metrobusMu, hataMesaji };

export const sureEtiket = (k) =>
  `<span class="sure ${k != null && k <= 3 ? "yakin" : ""}">${k == null ? "–" : k <= 1 ? esc(t("eta.arriving")) : "~" + Zaman.kalanYazi(Math.round(k))}</span>`;

export { parseIettGpsTimestamp as iettZaman };

// ---------------- Open Data Overlay Helpers (Top-Up Points & İBB Wi-Fi) ----------------
export function formatDatasetDate(raw) {
  if (!raw || typeof raw !== "string") return "";
  const match = raw.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : raw.slice(0, 10);
}

export function summarizeOpenDataLayer(kind, dataset) {
  const defaultAttr =
    kind === "wifi"
      ? "İBB Açık Veri Portalı — Bilgi İşlem Daire Başkanlığı"
      : "İBB Açık Veri Portalı — BELBİM A.Ş.";
  if (!dataset || typeof dataset !== "object") {
    return {
      kind,
      loaded: false,
      ok: false,
      status: "idle",
      count: 0,
      updatedDate: "",
      ageDays: null,
      isStale: false,
      isMissing: false,
      isSourceError: false,
      attribution: defaultAttr,
      licenseName: "İstanbul Büyükşehir Belediyesi Açık Veri Lisansı",
      licenseUrl: "https://data.ibb.gov.tr/license",
      sourceUrl: "",
      mobileExcludedCount: 0,
      error: null,
    };
  }
  const status = dataset.status || (dataset.ok ? "ok" : "missing");
  const isStale = status === "stale" || Boolean(dataset.freshness?.bayat);
  const isSourceError = status === "source_error";
  const isMissing = !dataset.ok || status === "missing" || status === "corrupt" || isSourceError;
  const count = Array.isArray(dataset.noktalar) ? dataset.noktalar.length : 0;
  const meta = dataset.meta || {};
  return {
    kind,
    loaded: true,
    ok: Boolean(dataset.ok) && count > 0,
    status,
    count,
    updatedDate: formatDatasetDate(meta.guncellemeTarihi || dataset.freshness?.tarih || ""),
    ageDays: Number.isFinite(dataset.freshness?.yasGun) ? dataset.freshness.yasGun : null,
    isStale,
    isMissing,
    isSourceError,
    attribution: meta.kaynak || defaultAttr,
    licenseName: meta.lisans?.ad || "İstanbul Büyükşehir Belediyesi Açık Veri Lisansı",
    licenseUrl: meta.lisans?.url || "https://data.ibb.gov.tr/license",
    sourceUrl: meta.kaynakUrl || "",
    mobileExcludedCount: Number.isFinite(meta.kapsam?.mobilKoordinatsiz) ? meta.kapsam.mobilKoordinatsiz : 0,
    error: dataset.error || null,
  };
}

/** Bu yakınlıktan önce araçlar numaralı hap yerine renkli noktadır. */
export const ARAC_HAP_ZOOM = 13;

/** Takipte nokta, görünür haritanın ortasından bu orandan çok uzaklaşınca harita kayar. */
const TAKIP_BOLGE = 0.32;

export function clusterOverlayPoints(points, bounds, zoom, limit = 240) {
  if (!Array.isArray(points) || !points.length) return [];
  const visible = [];
  for (const pt of points) {
    const lat = Number(pt?.lat);
    const lon = Number(pt?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (bounds && typeof bounds.contains === "function" && !bounds.contains([lat, lon])) continue;
    visible.push({ ...pt, lat, lon });
  }
  if (!visible.length) return [];

  const z = Number.isFinite(zoom) ? zoom : 13;
  if (z >= 14 || visible.length <= 60) {
    return visible.slice(0, limit).map((point) => ({ type: "point", lat: point.lat, lon: point.lon, point }));
  }

  const cellDeg = z <= 10 ? 0.04 : z === 11 ? 0.02 : z === 12 ? 0.01 : 0.005;
  const buckets = new Map();
  for (const pt of visible) {
    const key = `${Math.floor(pt.lat / cellDeg)}:${Math.floor(pt.lon / cellDeg)}`;
    let b = buckets.get(key);
    if (!b) {
      b = { sumLat: 0, sumLon: 0, count: 0, sample: pt };
      buckets.set(key, b);
    }
    b.sumLat += pt.lat;
    b.sumLon += pt.lon;
    b.count++;
  }

  const out = [];
  for (const b of buckets.values()) {
    const lat = b.sumLat / b.count;
    const lon = b.sumLon / b.count;
    if (b.count === 1) {
      out.push({ type: "point", lat: b.sample.lat, lon: b.sample.lon, point: b.sample });
    } else {
      out.push({ type: "cluster", lat, lon, count: b.count });
    }
    if (out.length >= limit) break;
  }
  return out;
}

export function renderOpenDataPopupHTML(kind, point, summary) {
  const isWifi = kind === "wifi";
  const tipLabel = isWifi
    ? point.grup || point.tip || "İBB Wi-Fi"
    : /BILETMATIK/i.test(point.tip || "")
    ? t("map.dolumTypeBiletmatik")
    : t("map.dolumTypeBayi");
  const title = isWifi ? bas(point.ad || "İBB Wi-Fi") : `${tipLabel}${point.ilce ? ` · ${bas(point.ilce)}` : ""}`;
  const subParts = [];
  if (isWifi) {
    if (tipLabel) subParts.push(bas(tipLabel));
    if (point.ilce) subParts.push(bas(point.ilce));
  } else {
    if (point.adet > 1) subParts.push(t("map.dolumTerminals", { n: point.adet }));
    if (point.sonKayit) subParts.push(t("map.popupUpdated", { date: formatDatasetDate(point.sonKayit) }));
    else if (summary?.updatedDate) subParts.push(t("map.popupUpdated", { date: summary.updatedDate }));
  }
  if (isWifi && summary?.updatedDate && !summary.isStale) {
    subParts.push(t("map.popupUpdated", { date: summary.updatedDate }));
  }

  const staleWarn = summary?.isStale
    ? `<div class="popup-uyari">${esc(t("map.popupStale", { date: summary.updatedDate || "?" }))}</div>`
    : "";

  return `
    <div class="acikveri-popup">
      <div class="popup-baslik">${esc(title)}</div>
      ${subParts.length ? `<div class="popup-alt">${esc(subParts.join(" · "))}</div>` : ""}
      ${staleWarn}
      <div class="popup-atif">${esc(t("map.popupAttribution"))} · ${esc(summary?.attribution || "")}</div>
    </div>`;
}

/**
 * Create the interactive map, transit overlays and live vehicle animations.
 */
// Haritada yalnız çevredeki duraklar: tüm İstanbul'un kümeleri göz yoruyordu.
export const ODAK_YARICAP_M = 200;
const ODAK_EN_AZ = 4;
const ODAK_YEDEK = 6;

/**
 * Yakınımda listesinden haritaya basılacak durakları seçer (liste merkeze göre sıralı gelir).
 * 200 m içindekiler gösterilir; orada 4'ten az durak varsa en yakın 6 durak gösterilir.
 */
export function odakDuraklariSec(stops) {
  const valid = (Array.isArray(stops) ? stops : []).filter((d) => Core.gecerliKonum(d));
  const yakin = valid.filter((d) => Number.isFinite(d.m) && d.m <= ODAK_YARICAP_M);
  return yakin.length >= ODAK_EN_AZ ? yakin : valid.slice(0, ODAK_YEDEK);
}

export function createMapController(S, callbacks, mapOptions = {}) {
  const root = document.documentElement;
  let appearance = { theme: root.dataset.theme || "iskele", colorMode: root.dataset.colorMode || "light" };
  const previews = new Set();
  const map = new TransitMap("harita", {
    center: [41.014, 29.001], zoom: 13, theme: appearance.theme,
    mode: appearance.colorMode, detail: S.mapStyle, ...mapOptions,
  });

  /** Geçerli tema/mod için tokens.css'ten çözülmüş harita renkleri. */
  // Araç/durak döngülerinde her çağrıda getComputedStyle çalışmasın diye
  // önbelleğe alınır; tema değişince (onThemeChange) sıfırlanır.
  let tokCache = null;
  const tok = () => (tokCache ||= mapTokens(appearance.theme, appearance.colorMode));

  function updateBaseLayer() {
    const { theme, colorMode } = appearance;
    map.setAppearance(theme, colorMode, S.mapStyle);
    benDaire?.setStyle({ color: tok().highlight });
    for (const preview of previews) preview.update();
  }

  function onThemeChange({ theme, colorMode }) {
    appearance = { theme, colorMode };
    tokCache = null;
    updateBaseLayer();
    map.fire?.("appearancechange", { theme, colorMode });
  }

  function mountStopMap(container, stop) {
    const point = [stop.lat, stop.lon];
    const preview = new TransitMap(container, {
      center: point, zoom: 16, interactive: false, theme: appearance.theme,
      mode: appearance.colorMode, detail: S.mapStyle, ...mapOptions,
    });
    const marker = mapGraphics.circleMarker(point, {
      radius: 7, weight: 2, color: tok().pinStroke, fillOpacity: 1, interactive: false,
    }).addTo(preview);
    const rawAci = Number(stop?.yonAci);
    const hasBearing = stop?.yonAci != null && Number.isFinite(rawAci) && rawAci >= 0;
    let dirMarker = null;
    const renderDirIcon = (accent, stroke) =>
      mapGraphics.divIcon({
        className: "stop-preview-arrow",
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        html: `<svg class="map-heading-34" style="--rot:${Math.round(rawAci)}deg" viewBox="0 0 34 34" aria-hidden="true"><path d="M17 1 L22.5 9.5 H11.5 Z" fill="${esc(accent)}" stroke="${esc(stroke)}" stroke-width="1.8" stroke-linejoin="round"/></svg>`,
      });
    if (hasBearing) {
      const p0 = tok();
      dirMarker = mapGraphics.marker(point, {
        icon: renderDirIcon(p0.highlight, p0.surface),
        interactive: false,
        zIndexOffset: 20,
      }).addTo(preview);
    }
    const entry = {
      update() {
        const { theme, colorMode } = appearance;
        const pal = tok();
        preview.setAppearance(theme, colorMode, S.mapStyle);
        marker.setStyle({ fillColor: pal.highlight, color: pal.pinStroke });
        dirMarker?.setIcon(renderDirIcon(pal.highlight, pal.surface));
      },
    };
    previews.add(entry);
    entry.update();
    return () => {
      previews.delete(entry);
      preview.remove();
    };
  }

  const trafikKatmani = mapGraphics.layerGroup().addTo(map);
  const isparkKatmani = mapGraphics.layerGroup().addTo(map);
  const dolumKatmani = mapGraphics.layerGroup().addTo(map);
  const wifiKatmani = mapGraphics.layerGroup().addTo(map);
  const filoKatmani = mapGraphics.layerGroup().addTo(map);
  const katman = mapGraphics.layerGroup().addTo(map);
  const kesifKatmani = mapGraphics.layerGroup().addTo(map);
  const aracKatmani = mapGraphics.layerGroup().addTo(map);
  const durakKatmani = mapGraphics.layerGroup();
  const hedefKatmani = mapGraphics.layerGroup().addTo(map);
  // Rota detayında adımdaki durak adına dokununca gösterilen tek işaretçi.
  const rotaDurakKatmani = mapGraphics.layerGroup().addTo(map);

  const hedefGor = new Set();
  const hedefAdlar = [];
  const tahminiIsaret = new Map();
  const canliHataSayac = new Map();
  const hiddenInTracking = [kesifKatmani, filoKatmani, isparkKatmani, dolumKatmani, wifiKatmani];
  let benIsaret = null;
  let benDaire = null;
  let tahminiKaynak = null;
  // Kamera takibi (takipArac) ile hat odağı (lineFocus) ayrı durumlardır:
  // sürükleme yalnız kamerayı bırakır, hat izolasyonu exitLineFocus'a kadar sürer.
  let takipArac = null;
  let trackingFocusActive = false;
  let lineFocus = null;
  // Çevrimdışı raylı sistem ekranı açıkken (raysem) keşif katmanları da gizlenir.
  let railMode = false;
  // Hat sayfası açıkken (ör. 13AB) haritada yalnız o hattın güzergâhı, durakları ve araçları kalır.
  let lineView = false;
  let railFocusPoint = null;
  let discoveryHidden = false;

  function kaydetCanliHata(hat, err) {
    if (!hat) return false;
    const count = (canliHataSayac.get(hat) || 0) + 1;
    canliHataSayac.set(hat, count);
    // kind: "timeout" | "offline" | "service_unavailable" | "network"; retryAfter saniyedir (yoksa null).
    const { kind, status, retryAfterSec } = classifyLiveError(err);
    S.canliHata ||= {};
    const prev = S.canliHata[hat];
    S.canliHata[hat] = { kind, status, count, at: Date.now(), retryAfter: retryAfterSec };
    return !prev || prev.kind !== kind;
  }

  // Sunucu Retry-After verdiyse (devre kesici açık, 503) süre dolmadan o hat yeniden istenmez.
  function canliBekliyor(hat, now = Date.now()) {
    const hata = S.canliHata?.[hat];
    if (!hata || hata.retryAfter == null) return false;
    return now < hata.at + Math.min(hata.retryAfter, CANLI_BEKLEME_UST_SN) * 1000;
  }

  function temizleCanliHata(hat) {
    if (!hat) return false;
    canliHataSayac.delete(hat);
    if (S.canliHata && S.canliHata[hat]) {
      delete S.canliHata[hat];
      return true;
    }
    return false;
  }

  function syncTrackingButton(key) {
    if (typeof document === "undefined") return;
    const btn = document.querySelector?.('[data-ak="takip"]');
    if (!btn) return;
    const active = Boolean(key);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
    btn.textContent = active ? t("bus.following") : t("bus.followMap");
  }

  // Durak kümeleri ve keşif katmanlarının görünürlüğünün TEK sahibi: hat odağı, hat sayfası
  // veya raylı sistem modu açıkken gizlenir, hepsi kapanınca geri gelir.
  function syncDiscoveryVisibility() {
    const next = trackingFocusActive || railMode || lineView;
    if (next === discoveryHidden) return;
    discoveryHidden = next;
    map.setStopClustersVisible?.(!next);
    if (next) {
      for (const layer of hiddenInTracking) {
        if (map.hasLayer(layer)) map.removeLayer(layer);
      }
    } else {
      for (const layer of hiddenInTracking) {
        if (!map.hasLayer(layer)) layer.addTo(map);
      }
      if (S.ispark) isparkCiz();
      if (S.dolum) dolumCiz();
      if (S.wifi) wifiCiz();
      if (S.filoRadar) filoRadarCiz();
    }
  }

  function applyTrackingVisibility(active) {
    const next = Boolean(active);
    if (next === trackingFocusActive) return;
    trackingFocusActive = next;
    syncDiscoveryVisibility();
    zoomAyarla();
  }

  /**
   * Hat sayfası görünümü: şehir durak kümeleri, keşif, filo, İSPARK, dolum, Wi-Fi ve
   * ("lineviewchange" olayıyla) pilot katmanlar gizlenir; hattın durakları her zoom'da görünür.
   * Hat sayfasından çıkınca (ana ekran, başka sekme) hepsi geri gelir.
   */
  function setLineView(active) {
    const next = Boolean(active);
    if (next === lineView) return;
    lineView = next;
    syncDiscoveryVisibility();
    zoomAyarla();
    map.fire?.("lineviewchange", { active: next });
  }

  /**
   * Çevrimdışı raylı sistem modu: raylı katmanların sahibi (railOfflineLayer) açıp kapatır.
   * "railmodechange" olayıyla pilot katmanlar da gizlenir. Kapanınca odak noktası silinir.
   */
  function setRailMode(active) {
    const next = Boolean(active);
    if (!next) railFocusPoint = null;
    if (next === railMode) return;
    railMode = next;
    syncDiscoveryVisibility();
    map.setOfflineNoticeHidden?.(next);
    map.fire?.("railmodechange", { active: next });
  }

  // Sürükleme yalnız kamera takibini bırakır; hat odağı (izolasyon) açık kalır.
  map.on("dragstart", () => {
    if (takipArac) {
      setTakipArac(null);
      callbacks?.panelYenile?.();
    }
  });

  // Boş haritaya dokunma (araç/durak isabeti yok, kapanan balon yok) odaktan çıkarır.
  // Çift dokunuş yakınlaştırmadır: ilk dokunuş kısa süre bekletilir, ikincisi çıkışı iptal eder.
  let bosTikZamanlayici = null;
  function bosTikIptal() {
    if (bosTikZamanlayici == null) return false;
    clearTimeout(bosTikZamanlayici);
    bosTikZamanlayici = null;
    return true;
  }
  map.on("click", (event) => {
    if (bosTikIptal() || !lineFocus || !event?.empty) return;
    bosTikZamanlayici = setTimeout(() => {
      bosTikZamanlayici = null;
      if (lineFocus) callbacks?.odakKapat?.();
    }, EMPTY_TAP_EXIT_DELAY_MS);
  });

  function zoomAyarla() {
    const z = map.getZoom();
    const odak = trackingFocusActive || lineView;
    if (odak || z >= MAP_ZOOM.STOP_POINT_MIN) {
      if (!map.hasLayer(durakKatmani)) durakKatmani.addTo(map);
    } else if (map.hasLayer(durakKatmani)) {
      map.removeLayer(durakKatmani);
    }
    map.getContainer()?.classList?.toggle?.("uzak", !odak && z < MAP_ZOOM.STOP_POINT_MIN);
    // Uzaktan bakınca kapı numaralı araç hapları üst üste biniyordu: noktaya iner.
    map.getContainer()?.classList?.toggle?.("arac-nokta", z < ARAC_HAP_ZOOM);
  }
  map.on("zoomend", zoomAyarla);

  function haritaTemizle() {
    // Sayfa değişti: önceki sayfanın açık balonu (ör. rota adımındaki durak) haritada kalmasın.
    map.closePopup?.();
    katman.clearLayers();
    rotaDurakKatmani.clearLayers();
    kesifKatmani.clearLayers();
    durakKatmani.clearLayers();
    hedefKatmani.clearLayers();
    hedefGor.clear();
    hedefAdlar.length = 0;
    for (const a of S.arac.values()) a.isaret = null;
    aracKatmani.clearLayers();
    tahminiIsaret.clear();
    tahminiKaynak = null;
    // Güzergâh silindi: odak açıksa bir sonraki yenilemede yeniden çizilsin.
    if (lineFocus) lineFocus.cizilenYon = null;
  }

  function kesifRenk(stop) {
    if (stop?.renk && !String(stop.renk).startsWith("var(")) return stop.renk;
    return modeColor(stop?.tur);
  }

  let istanbulStopsLoaded = false;

  function stopMapPopup(stop, onSelect) {
    const el = document.createElement("div");
    el.className = "stop-map-popup";
    const resolvedDir = getDirectionForStop(stop, S) || stop;
    const dirLabel = formatStopDirection(resolvedDir);
    const metaParts = [];
    if (stop.kod) metaParts.push(t("common.stopCode", { kod: stop.kod }));
    if (stop.alt) metaParts.push(stop.alt);
    el.innerHTML =
      `<div class="stop-map-popup-title">${esc(bas(stop.ad || t("common.stop")))}</div>` +
      (dirLabel ? `<div class="stop-map-popup-dir"><span aria-hidden="true">→</span><span>${esc(dirLabel)}</span></div>` : "") +
      (metaParts.length ? `<div class="stop-map-popup-meta">${esc(metaParts.join(" · "))}</div>` : "");
    if (typeof onSelect === "function") {
      const wrap = document.createElement("div");
      wrap.className = "stop-map-popup-actions";
      const panoBtn = document.createElement("button");
      panoBtn.type = "button";
      panoBtn.className = "btn kucuk birincil";
      panoBtn.textContent = t("modal.stopBoard");
      panoBtn.onclick = () => {
        map.closePopup();
        onSelect(stop);
      };
      wrap.appendChild(panoBtn);
      el.appendChild(wrap);
    }
    return el;
  }

  // Durak katmanı yalnız odaktaki (çevredeki) durakları taşır; tüm katalog haritaya basılmaz.
  function odakKatmaninaYaz(stops, onSelect) {
    const fc = buildStopsGeoJson(stops, { slim: true });
    // Zoom eşikleri MAP_ZOOM sabitlerinden gelir (src/map/mapTokens.js).
    map.setStopClusterData?.(fc, {
      // Birkaç durak için küme yalnız tam üst üste binenleri birleştirir.
      clusterRadius: 14,
      // Tıklanan noktanın tam bilgisi: özellik kimliği - 1 bu dizideki sıradır.
      stops,
      onStopClick: (stop) => {
        map.openPopup([stop.lat, stop.lon], stopMapPopup(stop, onSelect));
      },
    });
    return fc;
  }

  // Katalog yüklendiğinde (arama için) durak katmanı ona geçer; harita yine yalnız odaktakileri gösterir.
  let odakDuraklari = [];
  let odakSecim = null;
  function setIstanbulStops(stops, onSelect) {
    istanbulStopsLoaded = Array.isArray(stops) && stops.length > 0;
    if (!istanbulStopsLoaded || typeof map.setStopClusterData !== "function") return buildStopsGeoJson([], { slim: true });
    kesifKatmani.clearLayers();
    return odakKatmaninaYaz(odakDuraklari, odakSecim || onSelect);
  }

  function kesifDuraklariCiz(stops, onSelect) {
    odakDuraklari = odakDuraklariSec(stops);
    odakSecim = onSelect;
    kesifKatmani.clearLayers();
    if (typeof map.setStopClusterData === "function") {
      odakKatmaninaYaz(odakDuraklari, onSelect);
      return;
    }
    stops = odakDuraklari;
    if (!stops.length) return;
    const seen = new Set();
    for (const d of stops) {
      if (!Core.gecerliKonum(d)) continue;
      const key = d.kod || d.stopId || d.id || `${d.ad}:${d.lat.toFixed(5)}:${d.lon.toFixed(5)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const isMajor = d.tur === "rayli" || d.tur === "tram" || d.tur === "marmaray" || d.tur === "vapur";
      const dirLabel = formatStopDirection(getDirectionForStop(d, S) || d);
      const tooltipParts = [esc(d.ad)];
      if (dirLabel) tooltipParts.push(esc(dirLabel));
      else if (d.alt) tooltipParts.push(esc(d.alt));
      const marker = mapGraphics.circleMarker([d.lat, d.lon], {
        radius: isMajor ? 7 : 5.5,
        color: tok().pinStroke,
        weight: 2,
        fillColor: kesifRenk(d),
        fillOpacity: 0.96,
      })
        .bindTooltip(tooltipParts.join(" · "))
        .bindPopup(() => stopMapPopup(d, onSelect));
      marker.addTo(kesifKatmani);
    }
  }

  /**
   * Kamerayı kullanıcıya (ya da seçili bölgeye) ve haritadaki çevre duraklarına oturtur.
   * Telefonda alttaki çekmecenin, masaüstünde soldaki panelin kapattığı alan dolgu olarak düşülür.
   */
  function odakaSigdir(merkez) {
    const pts = odakDuraklari.map((d) => [d.lat, d.lon]);
    if (merkez && Core.gecerliKonum(merkez)) pts.push([merkez.lat, merkez.lon]);
    if (!pts.length) return;
    map.fitPoints(pts, 17, panelPadding());
  }

  // Kadraj boşluğu panelin kapladığı alanı hesaba katar: telefonda alt panel, masaüstünde sol panel.
  function panelPadding() {
    // Sağda harita düğmeleri (≈56 px + kenar) var: iğneler altlarında kalmasın.
    const pad = { top: 84, right: 76, bottom: 36, left: 36 };
    const mapRect = map.getContainer?.()?.getBoundingClientRect?.();
    const panelRect = globalThis.document?.querySelector?.("#panel")?.getBoundingClientRect?.();
    // Rota detayı başlığı (geri/paylaş + "A → B") haritanın üstünü kaplar.
    const mastRect = globalThis.document?.querySelector?.(".route-mast")?.getBoundingClientRect?.();
    if (mapRect && mastRect && mastRect.height > 0 && mastRect.bottom > mapRect.top && mastRect.top < mapRect.top + 200
      && mastRect.width >= mapRect.width * 0.9) {
      pad.top = Math.max(pad.top, mastRect.bottom - mapRect.top + 28);
    }
    if (mapRect && panelRect && mapRect.height > 0 && panelRect.height > 0) {
      if (panelRect.width >= mapRect.width * 0.9) {
        const covered = Math.max(0, mapRect.bottom - Math.max(panelRect.top, mapRect.top));
        pad.bottom = Math.min(covered, mapRect.height * 0.6) + 24;
      } else {
        pad.left = Math.max(0, panelRect.right - mapRect.left) + 36;
      }
    }
    return pad;
  }

  function sigdir(noktalar, zoom = 16, padding) {
    const valid = (noktalar || []).filter(Boolean);
    if (!valid.length) return;
    map.fitPoints(valid, zoom, padding ?? panelPadding());
  }

  function benCiz() {
    if (!S.ben) return;
    const ll = [S.ben.lat, S.ben.lon];
    const acc = S.ben.acc || 30;
    if (!benIsaret) {
      benIsaret = mapGraphics.marker(ll, {
        icon: mapGraphics.divIcon({ className: "", html: '<div class="ben-ikon"><i class="ben-yon" hidden></i></div>', iconSize: [22, 22], iconAnchor: [11, 11] }),
        zIndexOffset: 2000,
        interactive: false,
      }).addTo(map);
      benDaire = mapGraphics.circle(ll, {
        radius: S.ben.acc || 30,
        color: tok().highlight,
        weight: 1,
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(map);
      benKayma = createGlide((yer, bitti) => {
        benIsaret.setLatLng(yer);
        // Doğruluk halkası harita katmanıdır; her karede değil saniyede birkaç kez taşınır.
        const t = Date.now();
        if (bitti || t - halkaMs > 200) {
          halkaMs = t;
          benDaire.setLatLng(yer);
        }
      });
      benKayma.to(ll, { atla: true });
      return;
    }
    if (Math.abs((benDaire.options.radius || 0) - acc) > 1) benDaire.setRadius(acc);
    const eski = benKayma.yer();
    const uzak = Core.mesafe({ lat: eski[0], lon: eski[1] }, S.ben) > 400;
    if (eski[0] === ll[0] && eski[1] === ll[1]) return;
    benKayma.to(ll, { atla: uzak || globalThis.document?.hidden === true });
  }
  let benKayma = null;
  let halkaMs = 0;

  /** Kamerayı sana getirir: nokta panelin ve üst başlığın arasında kalan görünür haritanın ortasında durur. */
  function beniOrtala({ zoom, duration = 0.6 } = {}) {
    // Sen yakınlaştırırken kamera araya girmez.
    if (!S.ben || map.native?.isZooming?.()) return;
    const p = panelPadding();
    map.panTo([S.ben.lat, S.ben.lon], { zoom, duration, offset: [(p.left - p.right) / 2, (p.top - p.bottom) / 2] });
  }

  /**
   * Takip: nokta görünür haritanın orta bölgesinde kendi yürür, kenara yaklaşınca harita onu ortaya alır.
   * Nokta ortaya çivilenseydi boş (sokaksız) yerde yürüdüğün hiç görünmezdi.
   */
  function beniTakipEt() {
    const kutu = map.getContainer?.()?.getBoundingClientRect?.();
    const yer = S.ben && kutu?.width ? map.native?.project?.([S.ben.lon, S.ben.lat]) : null;
    if (!yer || map.native.isMoving()) return;
    const p = panelPadding();
    const [w, h] = [kutu.width - p.left - p.right, kutu.height - p.top - p.bottom];
    const [dx, dy] = [yer.x - (p.left + w / 2), yer.y - (p.top + h / 2)];
    if (Math.abs(dx) > w * TAKIP_BOLGE || Math.abs(dy) > h * TAKIP_BOLGE) beniOrtala({ duration: 1 });
  }

  /** Mavi noktanın baktığı yön (pusula ya da yürüyüş yönü). */
  function benYon(derece) {
    const el = benIsaret?.element?.querySelector?.(".ben-yon");
    if (!el) return;
    el.hidden = !Number.isFinite(derece);
    if (!el.hidden) el.style.setProperty("--yon", `${Math.round(derece)}deg`);
  }

  function ucIsaret(ll, tip = "baslangic") {
    const cls = tip === "varis" ? "uc-ikon varis" : "uc-ikon";
    const harf = tip === "varis" ? "B" : "A";
    return mapGraphics.marker(ll, {
      icon: mapGraphics.divIcon({ className: "", html: `<div class="${cls}"><span>${harf}</span></div>`, iconSize: [30, 30], iconAnchor: [15, 30] }),
      zIndexOffset: 1500,
    });
  }

  function aracIkon(tur, renk, aci, etiket, tahmini, takip = false) {
    const iconName = ["otobus", "mb", "metro", "marmaray", "tram", "fun", "tf", "vapur"].includes(tur) ? tur : "otobus";
    const svg = iconSvg(iconName, 14);
    const ok =
      aci == null
        ? ""
        : `<svg class="map-heading-40" style="--rot:${Math.round(aci)}deg" viewBox="0 0 38 38"><path d="M19 1 L24 7 H14 Z" fill="${esc(renk)}" stroke="${esc(tok().pinStroke)}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
    return mapGraphics.divIcon({
      // .takip: takip edilen araç — seçili durak ve güzergâhla aynı vurgu halkası (map.css).
      className: "arac" + (tahmini ? " tahmini" : "") + (takip ? " takip" : ""),
      iconSize: [36, 36],
      iconAnchor: [18, 18],
      html:
        (!tahmini ? '<div class="halka"></div>' : "") +
        ok +
        `<div class="govde u-bg-var" style="--bg:${esc(safeColor(renk))}">${svg}${etiket ? `<span class="yazi">${esc(etiket)}</span>` : ""}</div>`,
    });
  }

  // ---------------- Stops & Route Polylines ----------------
  function durakPopup(hat, d) {
    const el = document.createElement("div");
    el.className = "stop-map-popup";
    const sec = S.durak?.[hat] === d.kod;
    let dirText = "";
    const v = S.hatVeri[hat];
    if (v?.duraklar) {
      for (const l of Object.values(v.duraklar)) {
        if (l.some((x) => x.kod === d.kod)) {
          dirText = t("direction.toward", { hedef: yonHedefTemizle(bas(l[l.length - 1].ad)) });
          break;
        }
      }
    }
    if (!dirText) {
      dirText = formatStopDirection(getDirectionForStop(d, S) || d);
    }
    el.innerHTML =
      `<div class="stop-map-popup-title">${esc(bas(d.ad))}</div>` +
      (dirText ? `<div class="stop-map-popup-dir"><span aria-hidden="true">→</span><span>${esc(dirText)}</span></div>` : "") +
      `<div class="stop-map-popup-meta">${esc(t("common.stopCode", { kod: d.kod }))} · ${esc(hat)}</div>`;
    const wrap = document.createElement("div");
    wrap.className = "stop-map-popup-actions";

    const b = document.createElement("button");
    b.className = "btn kucuk";
    b.textContent = sec ? `${t("nearby.myStop")} ✓ (${t("common.clear")})` : t("nearby.myStop");
    b.onclick = () => {
      if (sec) delete S.durak[hat];
      else S.durak[hat] = d.kod;
      KV.set("durak", S.durak);
      map.closePopup();
      callbacks.ciz();
    };
    wrap.appendChild(b);

    const panoBtn = document.createElement("button");
    panoBtn.className = "btn kucuk birincil";
    panoBtn.textContent = t("modal.stopBoard");
    panoBtn.onclick = () => {
      map.closePopup();
      callbacks.openStopBoard({ ad: bas(d.ad), kod: d.kod, lat: d.lat, lon: d.lon, tur: "otobus" });
    };
    wrap.appendChild(panoBtn);

    el.appendChild(wrap);
    return el;
  }

  /**
   * Rota adımındaki durağı haritada gösterir: önceki işaretçi kalkar, harita durağa gider ve
   * ad + hat bilgili açılır pencere açılır. Rota çizgisi ve bacak vurgusu yerinde kalır.
   */
  function rotaDurakGoster(d, { hat = "", renk } = {}) {
    if (!d || !Number.isFinite(d.lat) || !Number.isFinite(d.lon)) return;
    rotaDurakKatmani.clearLayers();
    const ll = [d.lat, d.lon];
    mapGraphics.circleMarker(ll, {
      radius: 9,
      color: tok().pinStroke,
      weight: 3,
      fillColor: renk || tok().highlight,
      fillOpacity: 1,
      interactive: false,
    }).addTo(rotaDurakKatmani);
    map.setView(ll, Math.max(map.getZoom(), 16));
    const el = document.createElement("div");
    el.className = "stop-map-popup";
    el.innerHTML =
      `<div class="stop-map-popup-title">${esc(bas(d.ad || ""))}</div>` +
      (hat ? `<div class="stop-map-popup-meta">${esc(hat)}</div>` : "");
    map.openPopup(ll, el);
  }

  function durakIsaretle(hat, d, renk) {
    if (hedefGor.has(d.kod)) return;
    hedefGor.add(d.kod);
    const m = mapGraphics.circleMarker([d.lat, d.lon], {
      radius: 8,
      color: tok().pinStroke,
      weight: 3,
      fillColor: renk,
      fillOpacity: 1,
    })
      .bindPopup(() => durakPopup(hat, d))
      .addTo(hedefKatmani);

    if (!hedefAdlar.some((x) => x.ad === d.ad && Core.mesafe(x, d) < 250)) {
      hedefAdlar.push(d);
      m.bindTooltip(esc(bas(d.ad)), {
        permanent: true,
        direction: "top",
        offset: [0, -8],
        className: "durak-etiket",
      });
    }
  }

  function guzergahCiz(hat, sadeceYon) {
    const v = S.hatVeri[hat];
    if (!v?.duraklar) return [];
    const pts = [];
    const renkler = tok();
    const yonler = Object.entries(v.duraklar).filter(([yon]) => !sadeceYon || yon === sadeceYon);
    // Güzergâh vurgusu: zemin renginde kılıf + hat renginde çizgi. Kılıflar önce
    // çizilir ki bir yönün kılıfı diğer yönün çizgisini örtmesin.
    // Gerçek güzergâh (hatHazirla'da yola oturtulur); yoksa durak-durak.
    const cizgi = (yon, liste) => v.sekil?.[yon] || liste.map((d) => [d.lat, d.lon]);
    for (const [yon, liste] of yonler) {
      mapGraphics.polyline(cizgi(yon, liste), {
        color: renkler.surface, weight: ROUTE_LINE_WEIGHT + ROUTE_CASING_EXTRA, opacity: 0.9, interactive: false,
      }).addTo(katman);
    }
    for (const [yon, liste] of yonler) {
      const ll = cizgi(yon, liste);
      pts.push(...liste.map((d) => [d.lat, d.lon]));
      mapGraphics.polyline(ll, { color: v.renk, weight: ROUTE_LINE_WEIGHT, opacity: 0.95, interactive: false }).addTo(katman);
      for (const d of liste) {
        const sec = S.durak?.[hat] === d.kod;
        if (sec) {
          // Seçili durak: harita iğnelerindekiyle aynı halka (zemin boşluğu + vurgu rengi).
          mapGraphics.circleMarker([d.lat, d.lon], {
            radius: 10.5, color: renkler.highlight, weight: 3, fillColor: renkler.surface, fillOpacity: 1, interactive: false,
          }).addTo(katman);
        }
        mapGraphics.circleMarker([d.lat, d.lon], {
          radius: sec ? 6.5 : 4,
          color: v.renk,
          weight: 2,
          fillColor: sec ? v.renk : renkler.pinStroke,
          fillOpacity: 1,
        })
          .bindPopup(() => durakPopup(hat, d))
          .addTo(sec ? katman : durakKatmani);
      }
      zoomAyarla();
    }
    return pts;
  }

  // ---------------- Live İETT Vehicles & Dead-Reckoning ----------------
  async function hatHazirla(hat) {
    let v = S.hatVeri[hat];
    if (!v) v = S.hatVeri[hat] = { renk: renkKod(hat) };
    if (!v.duraklar) {
      const [bilgi, duraklar] = await Promise.all([API.iett.hat(hat).catch(() => null), API.iett.duraklar(hat)]);
      if (!bilgi && !Object.keys(duraklar || {}).length) throw new Error(`${hat} hattı bulunamadı`);
      v.bilgi = bilgi;
      v.duraklar = duraklar;
      v.mb = metrobusMu(bilgi);
      if (v.mb) v.renk = modeColor("mb");
      v.hiz = Core.ortalamaHiz({ uzunlukKm: bilgi?.km, seferSuresiDk: bilgi?.dk });
      if (v.mb) v.hiz = Math.max(v.hiz, 25);
    }
    if (!v.sekil && v.duraklar) {
      const sekil = {};
      await Promise.all(Object.entries(v.duraklar).map(async ([yon, liste]) => {
        if (liste?.length >= 2) sekil[yon] = await busRouteLatLngs(hat, yon, liste).catch(() => null);
      }));
      v.sekil = sekil;
    }
    return v;
  }

  function konumIsle(hat, liste) {
    const v = S.hatVeri[hat];
    let degisti = false;
    const gor = new Set();
    const now = Date.now();
    for (const b of liste || []) {
      if (!Core.gecerliKonum(b) || Math.abs(b.lat) > 90 || Math.abs(b.lon) > 180) continue;
      const k = hat + "/" + b.kapino;
      gor.add(k);
      const ms = parseIettGpsTimestamp(b.zaman, now);
      let a = S.arac.get(k);
      if (!a) {
        a = {
          hat,
          kapino: b.kapino,
          gor: { lat: b.lat, lon: b.lon },
          gercek: { lat: b.lat, lon: b.lon, ms },
          hiz: null,
          eksikTur: 0,
          sonGorulme: false,
        };
        S.arac.set(k, a);
        degisti = true;
      } else {
        if (a.eksikTur || a.sonGorulme) {
          a.eksikTur = 0;
          a.sonGorulme = false;
          degisti = true;
        }
        if (ms == null || a.gercek.ms == null || ms > a.gercek.ms) {
          const dtSec = ms != null && a.gercek.ms != null ? (ms - a.gercek.ms) / 1000 : null;
          if (dtSec != null && dtSec <= STALE_GPS_SEC && now - ms <= STALE_GPS_SEC * 1000) {
            const km = (Core.mesafe(a.gercek, b) / 1000) * 1.15;
            const o = Math.min(70, km / (dtSec / 3600));
            a.hiz = a.hiz == null ? o : a.hiz * 0.5 + o * 0.5;
          } else {
            a.hiz = null;
          }
          a.gercek = { lat: b.lat, lon: b.lon, ms };
          a.gor = { lat: b.lat, lon: b.lon };
          degisti = true;
        }
      }
      if (ms === a.gercek.ms) {
        a.b = b;
        a.yon = b.yon;
      }
    }
    for (const [k, a] of S.arac) {
      if (a.hat === hat && !gor.has(k)) {
        a.eksikTur = (a.eksikTur || 0) + 1;
        if (takipArac === k || focusKey() === k || a.eksikTur < 3) {
          if (!a.sonGorulme) {
            a.sonGorulme = true;
            degisti = true;
          }
          continue;
        }
        if (a.isaret) aracKatmani.removeLayer(a.isaret);
        S.arac.delete(k);
        degisti = true;
      }
    }
    v.otobusler = liste || [];
    v.zaman = Date.now();
    void callbacks.onWidgetVehicles?.(hat);
    return degisti;
  }

  function aracHizi(hat, kapino) {
    const v = S.hatVeri[hat];
    const a = S.arac.get(hat + "/" + kapino);
    const ort = v?.hiz || 15;
    if (!a || a.hiz == null) return ort;
    return Math.max(5, Math.min(45, a.hiz * 0.6 + ort * 0.4));
  }

  function aracYeri(liste, a) {
    const s = Core.siradakiDurak(liste, a.gor);
    if (s < 0) return null;
    const mS = Core.mesafe(a.gor, liste[s]);
    if (mS < 60) return { durakta: s, sonraki: s, metre: mS };
    if (s > 0) {
      const mO = Core.mesafe(a.gor, liste[s - 1]);
      if (mO < 40) return { durakta: s - 1, sonraki: s, metre: mS };
      return { sonraki: s, metre: mS, oran: mO / (mO + mS) };
    }
    return { sonraki: s, metre: mS, oran: 0 };
  }

  function hedefDurak(hat, yon, reference = S.ben) {
    const liste = S.hatVeri[hat]?.duraklar?.[yon];
    if (!liste?.length) return null;
    const secili = S.durak[hat] ? liste.findIndex((d) => d.kod === S.durak[hat]) : -1;
    if (secili >= 0) return { i: secili, d: liste[secili], secili: true };
    if (S.durak[hat]) {
      const tum = Object.values(S.hatVeri[hat].duraklar).flat().find((d) => d.kod === S.durak[hat]);
      if (tum) {
        const r = Core.enYakinIndex(liste, tum);
        if (r.metre < 400) return { i: r.index, d: liste[r.index], secili: true };
      }
    }
    if (reference) {
      const r = Core.enYakinIndex(liste, reference);
      return { i: r.index, d: liste[r.index], metre: r.metre };
    }
    return null;
  }

  function yaklasanOtobusler(hat, yon, hedefIndex, vehicles) {
    const v = S.hatVeri[hat];
    const liste = v?.duraklar?.[yon];
    if (!liste) return [];
    if (vehicles === undefined && S.canliHata?.[hat] && simKoprusu) {
      const sim = simKoprusu.yaklasan(hat, yon, hedefIndex);
      if (sim) return sim;
    }
    const now = Date.now();
    const ctx = {
      hatBilgi: v.bilgi,
      trafficEngine: Trafik.zaman ? TrafficEngine : undefined,
    };
    return (vehicles ?? v.otobusler ?? [])
      .filter((b) => b.yon === yon)
      .map((b) => {
        const a = S.arac.get(hat + "/" + b.kapino);
        const ms = parseIettGpsTimestamp(b.zaman, now);
        const tracked = vehicles === undefined && a && ms != null && ms === a.gercek.ms && Math.round((now - ms) / 1000) <= STALE_GPS_SEC &&
          b.lat === a.gercek.lat && b.lon === a.gercek.lon;
        const p = tracked ? { ...b, lat: a.gor.lat, lon: a.gor.lon } : b;
        const observedSpeedKmH = tracked ? a.hiz : null;
        const eta = EtaEngine.predict(liste, p, hedefIndex, { ...ctx, observedSpeedKmH });
        const gozlenen = Boolean(eta && eta.guven !== "low" && (observedSpeedKmH >= 4 || eta.trafficFactored));
        return { bus: b, t: eta, gozlenen };
      })
      .filter((x) => x.t)
      .sort((a, b) => a.t.metre - b.t.metre);
  }

  function aracCiz(hat) {
    const v = S.hatVeri[hat];
    if (!v) return;
    // Yalnız etkin hatlar çizilir: geç kalan bir konum yanıtı (ör. Yakınımda favorileri)
    // başka bir sayfaya ya da hat odağına araç işareti ekleyemez.
    if (S.aktifHatlar && !S.aktifHatlar.has(hat)) return;
    if (lineFocus) {
      if (hat !== lineFocus.hat) return;
      // Odaktaki aracın yönü yeni geldiyse/değiştiyse güzergâh bir kez yenilenir.
      syncLineFocusRoute();
    }
    for (const a of S.arac.values()) {
      if (a.hat !== hat) continue;
      if (lineFocus && !inLineFocus(a)) {
        if (a.isaret) aracKatmani.removeLayer(a.isaret);
        a.isaret = null;
        continue;
      }
      const liste = v.duraklar?.[a.yon] || [];
      const s = liste.length ? Core.siradakiDurak(liste, a.gor) : -1;
      const aci = s >= 0 ? Core.yonAcisi(a.gor, liste[s]) : null;
      const ikon = aracIkon(v.mb ? "mb" : "otobus", v.renk, aci, hat, Boolean(a.tahmini), takipArac === hat + "/" + a.kapino);
      if (!a.isaret) {
        a.ikonTahmini = Boolean(a.tahmini);
        a.isaret = mapGraphics.marker([a.gor.lat, a.gor.lon], { icon: ikon, zIndexOffset: 500 })
          .on("click", () => callbacks.aracAc(a.hat, a.kapino))
          .addTo(aracKatmani);
        a.aci = aci;
      } else {
        a.isaret.setLatLng([a.gor.lat, a.gor.lon]);
        if (aci == null || a.aci == null || Math.abs(aci - a.aci) > 12 || a.ikonTahmini !== Boolean(a.tahmini)) {
          a.isaret.setIcon(ikon);
          a.aci = aci;
          a.ikonTahmini = Boolean(a.tahmini);
        }
      }
    }
  }

  function aktifHatlarAyarla(hatlar) {
    const yeni = new Set(hatlar);
    for (const a of S.arac.values()) {
      if (!yeni.has(a.hat)) {
        if (a.isaret) aracKatmani.removeLayer(a.isaret);
        a.isaret = null;
      }
    }
    S.aktifHatlar = yeni;
  }

  // Otobüs işaretleri her saniye src/engines/busMotion.js ile konumlanır: son gerçek konumdan,
  // güzergâh çizgisi üzerinde; durak aralığı başına trafik hızı ve durakta bekleme payıyla.
  function hareketHattiAl(v, yon) {
    const liste = v?.duraklar?.[yon];
    if (!liste?.length || liste.length < 2) return null;
    const sekil = v.sekil?.[yon] || null;
    v.hareket ||= {};
    const h = v.hareket[yon];
    if (h && h.liste === liste && h.sekil === sekil) return h.h;
    const yeni = hareketHatti(liste, sekil);
    v.hareket[yon] = { liste, sekil, h: yeni, koridor: new Map(), trafikZaman: 0 };
    return yeni;
  }

  function koridorFn(v, yon) {
    const c = v.hareket?.[yon];
    if (!c || !Trafik.zaman || typeof TrafficEngine?.getCorridorSpeed !== "function") return null;
    if (c.trafikZaman !== Trafik.zaman) {
      c.koridor.clear();
      c.trafikZaman = Trafik.zaman;
    }
    const liste = c.liste;
    return (k) => {
      if (k < 0 || k >= liste.length - 1) return null;
      if (!c.koridor.has(k)) c.koridor.set(k, TrafficEngine.getCorridorSpeed(liste[k], liste[k + 1])?.speedKmH ?? null);
      return c.koridor.get(k);
    };
  }

  /** Durak-durak hesaplanmış konumu güzergâh çizgisine oturtur (kesinti simülasyonu). */
  function yolaOturt(v, yon, p) {
    const h = hareketHattiAl(v, yon);
    const s = h ? yerS(h, p, 400) : null;
    if (s == null) return p;
    const [lat, lon] = noktaS(h, s);
    return { lat, lon };
  }

  /** Aracın şimdiki tahmini konumu; hesaplanamazsa null (son gerçek konumda kalır). */
  function aracTahminiKonum(a, nowMs = Date.now()) {
    const v = S.hatVeri[a.hat];
    if (!v || a.gercek?.ms == null) return null;
    const h = hareketHattiAl(v, a.yon);
    if (!h) return null;
    const s0 = yerS(h, a.gercek);
    if (s0 == null) return null;
    const st = ilerletS(h, {
      s0,
      gecenSn: (nowMs - a.gercek.ms) / 1000,
      gozlenenKmSa: a.hiz,
      // Tarifeden tipik hız durak beklemelerini içerir; yol hızı biraz daha yüksektir.
      tipikKmSa: (v.hiz || 15) * 1.15,
      koridorKmSa: koridorFn(v, a.yon),
    });
    const [lat, lon] = noktaS(h, st.s);
    return { lat, lon };
  }

  function oluHesap() {
    if (S.arac.size) trafikVerisiHazirla();
    const now = Date.now();
    for (const a of S.arac.values()) {
      // Kesinti simülasyonundaki araç simBridge'in konumunda kalır.
      if (!a.isaret || a.tahmini) continue;
      const p = aracTahminiKonum(a, now);
      if (!p) continue;
      a.gor = p;
      a.isaret.setLatLng([p.lat, p.lon]);
    }
    if (takipArac) {
      const t = S.arac.get(takipArac);
      if (t?.isaret) map.panTo([t.gor.lat, t.gor.lon], { animate: true, duration: 0.8 });
    }
  }

  // ---------------- Canlı veri yokken tahmin (simülasyon; src/map/simBridge.js, tembel) ----------------
  let simKoprusu = null;
  let simYukleniyor = null;
  function simYukle() {
    simYukleniyor ||= import("./simBridge.js").then(({ createSimBridge }) => {
      simKoprusu = createSimBridge({ S, Trafik, TrafficEngine, konumIsle, hatHazirla, aracCiz, trafikVerisiHazirla, yolaOturt });
      return simKoprusu;
    });
    return simYukleniyor;
  }
  async function simHazirla(hat) {
    try {
      return await (await simYukle()).hazirla(hat);
    } catch (err) {
      console.error("[simHazirla]", hat, err);
      return false;
    }
  }

  let canliCalisiyor = false;
  async function canliTur() {
    if (canliCalisiyor || document.hidden || !S.aktifHatlar.size) return;
    canliCalisiyor = true;
    let degisti = false;
    try {
      // Hatlar küçük bir havuzla sırayla istenir: çok favori hat varken onlarca SOAP isteği aynı anda gitmez.
      // Hata olan hattın son başarılı konumları silinmez; yalnız S.canliHata işaretlenir.
      await runLimited(S.aktifHatlar, CANLI_ESZAMANLI_ISTEK, async (hat) => {
        if (canliBekliyor(hat)) {
          if (await simHazirla(hat)) degisti = true;
          return;
        }
        let l;
        try {
          await hatHazirla(hat);
          l = await API.iett.konum(hat);
        } catch (err) {
          if (kaydetCanliHata(hat, err)) degisti = true;
          // Canlı veri yok: son gerçek veriden, trafik ve tarifeyle tahmin (src/engines/liveSim.js).
          if (await simHazirla(hat)) degisti = true;
          return;
        }
        if (temizleCanliHata(hat)) degisti = true;
        if (simKoprusu) {
          if (simKoprusu.basarili(hat, l)) degisti = true;
        } else {
          // Tarifeyi canlı veri sağlıklıyken arka planda hazırlar (kesintide simülasyon hazır olsun).
          void simYukle().then((b) => b.basarili(hat, l)).catch(() => {});
        }
        try {
          if (S.aktifHatlar.has(hat) && konumIsle(hat, l)) {
            degisti = true;
            aracCiz(hat);
          }
        } catch (err) {
          // Çizim hatası canlı konum hatası değildir; kullanıcıya "konum alınamıyor" denmez.
          console.error("[canliTur] çizim hatası", hat, err);
        }
      });
    } finally {
      canliCalisiyor = false;
    }
    if (degisti) {
      const p = callbacks.sayfa();
      if (["yakin", "duraklar", "hat", "rdetay", "arac"].includes(p.tur)) callbacks.panelYenile();
    }
  }

  // ---------------- Estimated Rail & Ferry Markers ----------------
  // Tahmini trenler ray, vapurlar deniz ağı üzerinde ilerler (istasyonlar arası düz çizgide değil).
  let rayAgi = null;
  let denizAgi = null;
  let rayAgiIstendi = false;
  let denizAgiIstendi = false;
  const trenAraliklari = new Map();
  function trenAraligi(tur, hat, a, b) {
    const deniz = tur === "vapur";
    const g = deniz ? denizAgi : rayAgi;
    if (!g) return null;
    const k = `${deniz ? "~" : hat}|${a.lat},${a.lon}|${b.lat},${b.lon}`;
    if (!trenAraliklari.has(k)) {
      const p = [a.lat, a.lon];
      const q = [b.lat, b.lon];
      trenAraliklari.set(k, deniz ? seaPath(g, p, q) : railPath(g, p, q, { hat }));
    }
    return trenAraliklari.get(k);
  }
  /** Deniz yolu bulunamayan vapur aralığı: karadan düz geçmek yerine kalkış iskelesinde gösterilir. */
  const vapurYolsuz = (tr, a) => tr.tur === "vapur" && denizAgi && { ll: raydaNokta(denizAgi, [a.lat, a.lon], "", 1500), aci: null };

  function tahminiAyarla(kaynak) {
    tahminiKaynak = kaynak;
    const seferler = kaynak?.seferler || [];
    const agYukle = (yukle, ata) =>
      yukle()
        .then((g) => {
          if (!g) return;
          ata(g);
          tahminiCiz();
        })
        .catch(() => {});
    if (!rayAgiIstendi && seferler.some((s) => s.tur !== "vapur")) {
      rayAgiIstendi = true;
      agYukle(loadRailGraph, (g) => (rayAgi = g));
    }
    if (!denizAgiIstendi && seferler.some((s) => s.tur === "vapur")) {
      denizAgiIstendi = true;
      agYukle(loadSeaGraph, (g) => (denizAgi = g));
    }
    tahminiCiz();
  }

  function tahminiCiz() {
    if (!tahminiKaynak) return;
    const simdi = Zaman.simdi() + new Date().getSeconds() / 60;
    const gor = new Set();
    const koy = (key, ll, tur, renk, aci, etiket, ipucu) => {
      gor.add(key);
      let m = tahminiIsaret.get(key);
      if (!m) {
        m = mapGraphics.marker(ll, { icon: aracIkon(tur, renk, aci, etiket, true), zIndexOffset: 400 })
          .bindPopup(ipucu)
          .addTo(aracKatmani);
        m._aci = aci;
        tahminiIsaret.set(key, m);
      } else {
        m.setLatLng(ll);
        if (Math.abs((m._aci ?? 0) - (aci ?? 0)) > 15) {
          m.setIcon(aracIkon(tur, renk, aci, etiket, true));
          m._aci = aci;
        }
        m.setPopupContent(ipucu);
      }
    };

    for (const tr of tahminiKaynak.seferler || []) {
      const { d, t } = tr;
      if (!d?.length || simdi < t[0] || simdi > t[t.length - 1]) continue;
      let k = 0;
      while (k < t.length - 2 && simdi > t[k + 1]) k++;
      const f = t[k + 1] > t[k] ? (simdi - t[k]) / (t[k + 1] - t[k]) : 0;
      const a = d[k];
      const b = d[k + 1];
      if (!a || !b) continue;
      const yolda = noktaYolda(trenAraligi(tr.tur, String(tr.hat || ""), a, b), f) || vapurYolsuz(tr, a);
      const ll = yolda?.ll || [a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f];
      const ip = `<b>${esc(tr.hat)}</b> → ${esc(tr.hedef)}<br>Sıradaki: ${esc(b.ad)} · ${saat(t[k + 1])}`;
      koy(tr.key, ll, tr.tur, tr.renk, yolda?.aci ?? Core.yonAcisi(a, b), tr.hat, ip);
    }

    for (const [k, m] of tahminiIsaret) {
      if (!gor.has(k)) {
        aracKatmani.removeLayer(m);
        tahminiIsaret.delete(k);
      }
    }
  }

  // Resmî tarifeden tahmini tren seferleri (src/map/railEstimate.js, tembel).
  async function rayliTahminiHazirla(hat, istasyonlar) {
    const { rayliTahminiHazirla: hazirla } = await import("./railEstimate.js");
    return hazirla(hat, istasyonlar);
  }

  // Marmaray için tren bazlı resmî kalkış saati yok; sabit aralıkla "06:00'dan itibaren" sefer
  // üretmek kalkmamış treni yolda göstermek demekti. Tahmini tren çizilmez.
  function marmarayTahminiHazirla() {
    return [];
  }

  // ---------------- Traffic Overlay (Batched 5-Layer Canvas + Incidents) ----------------
  const Trafik = { geo: null, ana: null, spatialIndex: null, veri: null, indeks: null, incidents: [], zaman: 0, yukleniyor: false };

  function trafikBilgiYaz(mesaj) {
    const el = document.querySelector("#trafikBilgi");
    if (!el) return;
    if (!S.trafik) {
      el.innerHTML = "";
      return;
    }
    if (mesaj) {
      el.textContent = mesaj;
      return;
    }
    const i = Trafik.indeks;
    const ti = i ? t("traffic.index", { ti: esc(i.TI) }) : t("traffic.title");
    const bolge = i ? ` · And %${esc(i.TI_An)} · Avr %${esc(i.TI_Av)}` : "";
    const bar = [1, 2, 3, 4, 5].map((k) => `<i class="traffic-swatch" style="--bg:${TRAFIK_RENK[k]}"></i>`).join("");
    el.innerHTML = `<span>${ti}${bolge}</span><span class="u-inline-flex u-gap-2 u-items-center">${bar}</span>`;
  }

  function olayCiz() {
    if (!S.trafik || !Array.isArray(Trafik.incidents) || !Trafik.incidents.length) return;
    const b = map.getBounds().pad(0.15);
    let count = 0;
    for (const inc of Trafik.incidents) {
      const lat = Number(inc.lat);
      const lon = Number(inc.lon);
      if (!isFinite(lat) || !isFinite(lon) || !b.contains([lat, lon])) continue;
      const tip = inc.type || inc.tur || "other";
      const kaza = tip === "accident" || /kaza/i.test(inc.title || inc.description || "");
      const icon = mapGraphics.divIcon({
        className: "",
        iconSize: [28, 28],
        iconAnchor: [14, 14],
        html: `<div class="olay-pin ${kaza ? "kaza" : ""}" title="${esc(inc.title || "")}">!</div>`,
      });
      const tipEtiket = t(`traffic.incidentType.${kaza ? "accident" : tip === "roadwork" ? "roadwork" : tip === "congestion" ? "congestion" : "other"}`);
      const popupHtml = `
        <div class="u-min-w-170">
          <div class="u-extrabold u-mb-4 ${kaza ? "u-text-danger" : "u-text-warning"}">${esc(tipEtiket)}</div>
          ${inc.title || inc.road ? `<div class="u-semibold u-mb-3">${esc(inc.title || inc.road)}</div>` : ""}
          ${inc.description ? `<div class="u-text-xs u-o-85">${esc(inc.description)}</div>` : ""}
          ${inc.time ? `<div class="u-text-xs u-o-65 u-mt-4">${esc(inc.time)}</div>` : ""}
        </div>`;
      mapGraphics.marker([lat, lon], { icon, zIndexOffset: 650 })
        .bindPopup(popupHtml)
        .addTo(trafikKatmani);
      if (++count >= 60) break;
    }
  }

  function trafikCiz() {
    trafikKatmani.clearLayers();
    if (!S.trafik || !Trafik.geo || !Trafik.veri) return;
    const z = map.getZoom();
    const b = map.getBounds().pad(0.15);
    const kalin = z < 12 ? 2.5 : z < 15 ? 4 : 6;

    if (typeof TrafficEngine?.getVisibleBatchedPolylines === "function" && Trafik.spatialIndex) {
      const batches = TrafficEngine.getVisibleBatchedPolylines(Trafik.spatialIndex, Trafik.veri, b, z) || [];
      let drawn = 0;
      for (const batch of batches) {
        const latlngs = batch.latlngs || batch.coords || batch.lines;
        if (!latlngs?.length) continue;
        mapGraphics.polyline(latlngs, {
          color: batch.color || TRAFIK_RENK[batch.level] || "#999",
          weight: kalin,
          opacity: 0.85,
          interactive: false,
        }).addTo(trafikKatmani);
        if (++drawn >= 5) break;
      }
      olayCiz();
      return;
    }

    // Fallback batched by level (max 5 polylines)
    const s = b.getSouth(), w = b.getWest(), n = b.getNorth(), e = b.getEast();
    const sadeceAna = z < 13;
    const adim = z < 12 ? 6 : z < 14 ? 2 : 1;
    const buckets = new Map();
    for (const [id, duz, a, bb, c, d] of Trafik.geo) {
      if (c < s || a > n || d < w || bb > e) continue;
      if (sadeceAna && !Trafik.ana?.has(id)) continue;
      const v = Trafik.veri.get(id);
      if (!v) continue;
      const lvl = Math.min(5, Math.max(1, Number(v[0]) || 1));
      const ll = [];
      for (let i = 0; i < duz.length; i += 2 * adim) ll.push([duz[i], duz[i + 1]]);
      if (duz.length >= 2) ll.push([duz[duz.length - 2], duz[duz.length - 1]]);
      if (!buckets.has(lvl)) buckets.set(lvl, []);
      buckets.get(lvl).push(ll);
    }
    for (const [lvl, multiLatLng] of buckets) {
      mapGraphics.polyline(multiLatLng, {
        color: TRAFIK_RENK[lvl] || "#999",
        weight: kalin,
        opacity: 0.85,
        interactive: false,
      }).addTo(trafikKatmani);
    }
    olayCiz();
  }

  // Trafik verisi (çizimsiz): simülasyon koridor hızlarını trafik katmanı kapalıyken de kullanır.
  async function trafikVerisiHazirla() {
    if (Trafik.yukleniyor || (Trafik.zaman && Date.now() - Trafik.zaman <= 110e3)) return;
    Trafik.yukleniyor = true;
    try {
      await trafikVeriCek(false);
    } catch {
      // Trafik yoksa simülasyon hattın tipik hızıyla devam eder.
    } finally {
      Trafik.yukleniyor = false;
    }
  }

  async function trafikVeriCek(zorla) {
      if (!Trafik.geo) {
        const [g0, g4] = await Promise.all([API.trafik.geometri(0), API.trafik.geometri(4).catch(() => [])]);
        Trafik.geo = g0;
        Trafik.ana = new Set(g4.map((x) => x[0]));
        if (typeof TrafficEngine?.buildSpatialIndex === "function") {
          Trafik.spatialIndex = TrafficEngine.buildSpatialIndex(Trafik.geo, Trafik.ana);
        }
      }
      if (zorla || Date.now() - Trafik.zaman > 110e3) {
        const [veri, indeks, incidents] = await Promise.all([
          API.trafik.veri(),
          API.trafik.indeks(),
          typeof TrafficEngine?.fetchIncidents === "function" ? TrafficEngine.fetchIncidents().catch(() => []) : Promise.resolve([]),
        ]);
        Trafik.veri = veri;
        TrafficEngine.setTrafficData(veri, Trafik.ana);
        Trafik.indeks = indeks;
        Trafik.incidents = Array.isArray(incidents) ? incidents : [];
        Trafik.zaman = Date.now();
      }
  }

  async function trafikYukle(zorla) {
    if (Trafik.yukleniyor) return;
    Trafik.yukleniyor = true;
    trafikBilgiYaz(t("traffic.loading"));
    try {
      await trafikVeriCek(zorla);
      trafikCiz();
      trafikBilgiYaz();
    } catch (e) {
      trafikBilgiYaz(t("traffic.error", { msg: hataMesaji(e) }));
    } finally {
      Trafik.yukleniyor = false;
    }
  }

  // ---------------- İSPARK Live Parking Overlay ----------------
  const Ispark = { liste: null, zaman: 0, yukleniyor: false };

  function normalizeIspark(p) {
    const lat = Number(p.lat ?? p.latitude ?? p.Lat ?? p.LT);
    const lon = Number(p.lon ?? p.lng ?? p.longitude ?? p.Lng ?? p.LN);
    const kapasite = Number(p.kapasite ?? p.capacity ?? p.Capacity ?? 0);
    const bos = Number(p.bos ?? p.emptyCapacity ?? p.EmptyCapacity ?? 0);
    return {
      id: p.id ?? p.parkID ?? p.ParkID,
      ad: p.ad ?? p.parkName ?? p.ParkName ?? "İSPARK Otopark",
      ilce: p.ilce ?? p.district ?? p.District ?? "",
      tip: p.tip ?? p.parkType ?? p.ParkType ?? "",
      kapasite,
      bos,
      saatler: p.saatler ?? p.workHours ?? p.WorkHours ?? "",
      ucretsizDk: Number(p.ucretsizDk ?? p.freeTime ?? p.FreeTime ?? 0),
      isOpen: p.isOpen ?? p.IsOpen ?? 1,
      lat,
      lon,
    };
  }

  function isparkBilgiYaz(mesaj) {
    const el = document.querySelector("#isparkBilgi");
    if (!el) return;
    if (!S.ispark) {
      el.innerHTML = "";
      return;
    }
    if (mesaj) {
      el.textContent = mesaj;
      return;
    }
    const toplam = Ispark.liste?.length || 0;
    const bosOtopark = (Ispark.liste || []).filter((p) => p.bos > 0).length;
    el.innerHTML = `${iconSvg("ispark", 14)} <span>İSPARK · ${bosOtopark}/${toplam} müsait</span>`;
  }

  function isparkCiz() {
    isparkKatmani.clearLayers();
    if (!S.ispark || !Ispark.liste) return;
    const b = map.getBounds().pad(0.2);
    const z = map.getZoom();
    let count = 0;
    const limit = z < 12 ? 120 : 400;

    for (const p of Ispark.liste) {
      if (!isFinite(p.lat) || !isFinite(p.lon)) continue;
      if (!b.contains([p.lat, p.lon])) continue;
      const oran = p.kapasite > 0 ? p.bos / p.kapasite : 0;
      const cls = oran > 0.3 ? "ispark-pin" : oran >= 0.1 ? "ispark-pin az" : "ispark-pin dolu";
      const icon = mapGraphics.divIcon({
        className: "",
        iconSize: [32, 28],
        iconAnchor: [16, 14],
        html: `<div class="${cls}">${p.bos}</div>`,
      });
      mapGraphics.marker([p.lat, p.lon], { icon, zIndexOffset: 350 })
        .on("click", () => callbacks.openIspark(p))
        .addTo(isparkKatmani);
      if (++count >= limit) break;
    }
  }

  async function isparkYukle(zorla = false) {
    if (Ispark.yukleniyor) return;
    Ispark.yukleniyor = true;
    isparkBilgiYaz("İSPARK yükleniyor…");
    try {
      if (zorla || !Ispark.liste || Date.now() - Ispark.zaman > 120e3) {
        const fn = API.ispark?.otoparklar || API.ispark?.liste;
        const raw = fn ? await fn() : [];
        Ispark.liste = (raw || []).map(normalizeIspark).filter((p) => isFinite(p.lat) && isFinite(p.lon) && p.lat && p.lon);
        Ispark.zaman = Date.now();
      }
      isparkCiz();
      isparkBilgiYaz();
    } catch (e) {
      isparkBilgiYaz("İSPARK alınamadı: " + hataMesaji(e));
    } finally {
      Ispark.yukleniyor = false;
    }
  }

  // ---------------- Open Data Overlays: Dolum Noktaları & İBB Wi-Fi ----------------
  const Dolum = { dataset: null, summary: summarizeOpenDataLayer("dolum", null), yukleniyor: false };
  const Wifi = { dataset: null, summary: summarizeOpenDataLayer("wifi", null), yukleniyor: false };

  function buildOpenDataPopupElement(kind, point, summary) {
    const wrap = document.createElement("div");
    wrap.innerHTML = renderOpenDataPopupHTML(kind, point, summary);
    if (typeof callbacks?.setRoutePlace === "function") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn kucuk birincil";
      btn.style.marginTop = "8px";
      btn.textContent = t("map.popupRouteHere");
      btn.onclick = () => {
        map.closePopup();
        const label =
          kind === "wifi"
            ? bas(point.ad || "İBB Wi-Fi")
            : `${/BILETMATIK/i.test(point.tip || "") ? t("map.dolumTypeBiletmatik") : t("map.dolumTypeBayi")}${point.ilce ? " · " + bas(point.ilce) : ""}`;
        callbacks.setRoutePlace("nereye", {
          ad: label,
          alt: kind === "wifi" ? t("settings.layerWifi") : t("settings.layerDolum"),
          lat: point.lat,
          lon: point.lon,
          tur: "yer",
        });
      };
      wrap.querySelector(".acikveri-popup")?.appendChild(btn);
    }
    return wrap;
  }

  function dolumBilgiYaz(mesaj) {
    const el = document.querySelector("#dolumBilgi");
    if (!el) return;
    if (!S.dolum) {
      el.innerHTML = "";
      el.classList.remove("bilgi-uyari");
      return;
    }
    if (mesaj) {
      el.classList.remove("bilgi-uyari");
      el.textContent = mesaj;
      return;
    }
    const s = Dolum.summary;
    if (!s.loaded || s.isMissing) {
      el.classList.add("bilgi-uyari");
      el.innerHTML = `${iconSvg("alert", 14)} <span>${esc(t("map.dolumMissing"))}</span>`;
      return;
    }
    el.classList.toggle("bilgi-uyari", s.isStale);
    const label = s.isStale
      ? t("map.dolumPillStale", { n: s.count, date: s.updatedDate || "?" })
      : t("map.dolumPill", { n: s.count });
    el.innerHTML = `${iconSvg("card", 14)} <span>${esc(label)}</span>`;
  }

  function dolumCiz() {
    dolumKatmani.clearLayers();
    if (!S.dolum || !Dolum.summary.ok || !Dolum.dataset?.noktalar?.length) return;
    const z = map.getZoom();
    const b = map.getBounds().pad(0.15);
    const limit = z < 12 ? 90 : z < 14 ? 180 : 320;
    const items = clusterOverlayPoints(Dolum.dataset.noktalar, b, z, limit);

    for (const item of items) {
      if (item.type === "cluster") {
        const icon = mapGraphics.divIcon({
          className: "",
          iconSize: [34, 34],
          iconAnchor: [17, 17],
          html: `<div class="dolum-kume">${item.count}</div>`,
        });
        mapGraphics.marker([item.lat, item.lon], { icon, zIndexOffset: 310 })
          .on("click", () => map.setView([item.lat, item.lon], Math.min(16, z + 2), { animate: true }))
          .addTo(dolumKatmani);
      } else {
        const pt = item.point;
        const isBayi = !/BILETMATIK/i.test(pt.tip || "");
        const icon = mapGraphics.divIcon({
          className: "",
          iconSize: [28, 28],
          iconAnchor: [14, 14],
          html: `<div class="dolum-pin${isBayi ? " bayi" : ""}">${iconSvg("card", 13)}</div>`,
        });
        mapGraphics.marker([pt.lat, pt.lon], { icon, zIndexOffset: 320 })
          .bindPopup(() => buildOpenDataPopupElement("dolum", pt, Dolum.summary))
          .addTo(dolumKatmani);
      }
    }
  }

  async function dolumYukle(zorla = false) {
    if (Dolum.yukleniyor) return Dolum.summary;
    Dolum.yukleniyor = true;
    dolumBilgiYaz(t("map.dolumLoading"));
    try {
      if (zorla || !Dolum.summary.ok) {
        const res = typeof API.dolum?.liste === "function" ? await API.dolum.liste({ force: zorla }) : null;
        Dolum.dataset = res;
        Dolum.summary = summarizeOpenDataLayer("dolum", res || { ok: false, status: "missing", noktalar: [] });
      }
      dolumCiz();
      dolumBilgiYaz();
    } catch (e) {
      Dolum.summary = summarizeOpenDataLayer("dolum", {
        ok: false,
        status: "source_error",
        noktalar: [],
        error: hataMesaji(e),
      });
      dolumKatmani.clearLayers();
      dolumBilgiYaz();
    } finally {
      Dolum.yukleniyor = false;
    }
    return Dolum.summary;
  }

  function wifiBilgiYaz(mesaj) {
    const el = document.querySelector("#wifiBilgi");
    if (!el) return;
    if (!S.wifi) {
      el.innerHTML = "";
      el.classList.remove("bilgi-uyari");
      return;
    }
    if (mesaj) {
      el.classList.remove("bilgi-uyari");
      el.textContent = mesaj;
      return;
    }
    const s = Wifi.summary;
    if (!s.loaded || s.isMissing) {
      el.classList.add("bilgi-uyari");
      el.innerHTML = `${iconSvg("alert", 14)} <span>${esc(t("map.wifiMissing"))}</span>`;
      return;
    }
    el.classList.toggle("bilgi-uyari", s.isStale);
    const label = s.isStale
      ? t("map.wifiPillStale", { n: s.count, date: s.updatedDate || "?" })
      : t("map.wifiPill", { n: s.count });
    el.innerHTML = `${iconSvg("wifi", 14)} <span>${esc(label)}</span>`;
  }

  function wifiCiz() {
    wifiKatmani.clearLayers();
    if (!S.wifi || !Wifi.summary.ok || !Wifi.dataset?.noktalar?.length) return;
    const z = map.getZoom();
    const b = map.getBounds().pad(0.15);
    const limit = z < 12 ? 90 : z < 14 ? 180 : 320;
    const items = clusterOverlayPoints(Wifi.dataset.noktalar, b, z, limit);

    for (const item of items) {
      if (item.type === "cluster") {
        const icon = mapGraphics.divIcon({
          className: "",
          iconSize: [34, 34],
          iconAnchor: [17, 17],
          html: `<div class="wifi-kume">${item.count}</div>`,
        });
        mapGraphics.marker([item.lat, item.lon], { icon, zIndexOffset: 300 })
          .on("click", () => map.setView([item.lat, item.lon], Math.min(16, z + 2), { animate: true }))
          .addTo(wifiKatmani);
      } else {
        const pt = item.point;
        const staleCls = Wifi.summary.isStale ? " bayat" : "";
        const icon = mapGraphics.divIcon({
          className: "",
          iconSize: [28, 28],
          iconAnchor: [14, 14],
          html: `<div class="wifi-pin${staleCls}">${iconSvg("wifi", 13)}</div>`,
        });
        mapGraphics.marker([pt.lat, pt.lon], { icon, zIndexOffset: 315 })
          .bindPopup(() => buildOpenDataPopupElement("wifi", pt, Wifi.summary))
          .addTo(wifiKatmani);
      }
    }
  }

  async function wifiYukle(zorla = false) {
    if (Wifi.yukleniyor) return Wifi.summary;
    Wifi.yukleniyor = true;
    wifiBilgiYaz(t("map.wifiLoading"));
    try {
      if (zorla || !Wifi.summary.ok) {
        const res = typeof API.wifi?.liste === "function" ? await API.wifi.liste({ force: zorla }) : null;
        Wifi.dataset = res;
        Wifi.summary = summarizeOpenDataLayer("wifi", res || { ok: false, status: "missing", noktalar: [] });
      }
      wifiCiz();
      wifiBilgiYaz();
    } catch (e) {
      Wifi.summary = summarizeOpenDataLayer("wifi", {
        ok: false,
        status: "source_error",
        noktalar: [],
        error: hataMesaji(e),
      });
      wifiKatmani.clearLayers();
      wifiBilgiYaz();
    } finally {
      Wifi.yukleniyor = false;
    }
    return Wifi.summary;
  }

  // ---------------- Live Fleet Radar (Clustered BBox İETT) ----------------
  const Filo = { araclar: [], zaman: 0, yukleniyor: false };

  function filoRadarCiz() {
    filoKatmani.clearLayers();
    if (!S.filoRadar || !Filo.araclar.length) return;
    const z = map.getZoom();
    const b = map.getBounds();
    const visible =
      typeof TrackingEngine?.filterVisibleVehicles === "function"
        ? TrackingEngine.filterVisibleVehicles(Filo.araclar, b)
        : Filo.araclar.filter((v) => isFinite(v.lat) && isFinite(v.lon) && b.contains([v.lat, v.lon]));

    const items =
      typeof TrackingEngine?.clusterVehicles === "function"
        ? TrackingEngine.clusterVehicles(visible, z, b)
        : visible.slice(0, 120).map((v) => ({ type: "vehicle", ...v }));

    for (const item of items || []) {
      if (item.cluster || item.type === "cluster" || (item.count && item.count > 1)) {
        const count = item.count || item.vehicles?.length || 2;
        const icon = mapGraphics.divIcon({
          className: "",
          iconSize: [36, 36],
          iconAnchor: [18, 18],
          html: `<div class="filo-kume">${count}</div>`,
        });
        mapGraphics.marker([item.lat, item.lon], { icon, zIndexOffset: 420 })
          .on("click", () => map.setView([item.lat, item.lon], Math.min(17, z + 2), { animate: true }))
          .addTo(filoKatmani);
      } else {
        const v = item.vehicle || item.bus || item;
        const hat = v.hat || v.hatKodu || "";
        const kapino = v.kapino || v.kapiNo || "";
        const renk = renkKod(hat || kapino);
        const icon = aracIkon("otobus", renk, v.yonAci ?? null, hat, false);
        mapGraphics.marker([v.lat, v.lon], { icon, zIndexOffset: 430 })
          .on("click", () => {
            if (hat && kapino) callbacks.aracAc(hat, kapino);
          })
          .addTo(filoKatmani);
      }
    }
  }

  async function filoRadarYukle(zorla = false) {
    if (!S.filoRadar || Filo.yukleniyor) return;
    if (!zorla && Date.now() - Filo.zaman < 12e3 && Filo.araclar.length) {
      filoRadarCiz();
      return;
    }
    Filo.yukleniyor = true;
    try {
      const b = map.getBounds();
      const bbox = { minLat: b.getSouth(), minLon: b.getWest(), maxLat: b.getNorth(), maxLon: b.getEast() };
      const res = typeof DataProvider?.fetchFleetBbox === "function" ? await DataProvider.fetchFleetBbox(bbox) : [];
      Filo.araclar = Array.isArray(res) ? res : res?.vehicles || [];
      Filo.zaman = Date.now();
      filoRadarCiz();
    } catch {
      // ignore transient fleet radar error
    } finally {
      Filo.yukleniyor = false;
    }
  }

  let overlayRedrawTimer = null;
  function scheduleOverlayRedraw() {
    clearTimeout(overlayRedrawTimer);
    overlayRedrawTimer = setTimeout(() => {
      if (S.trafik) trafikCiz();
      if (trackingFocusActive) return;
      if (S.ispark) isparkCiz();
      if (S.dolum) dolumCiz();
      if (S.wifi) wifiCiz();
      if (S.filoRadar) filoRadarYukle(false);
    }, 200);
  }
  map.on("moveend", scheduleOverlayRedraw);
  map.on("zoomend", scheduleOverlayRedraw);

  // ---------------- Location ----------------
  async function benimKonum(sessiz = false) {
    try {
      const p = await Bridge.call("location");
      if (p && isFinite(p.lat)) {
        S.ben = p;
        benCiz();
        map.fire?.("locationgranted");
        return p;
      }
    } catch (e) {
      if (!sessiz) throw e;
    }
    return null;
  }

  // ---------------- Tracking & Focusing ----------------
  /** Yalnız kamera takibi: hat odağını (katman izolasyonu) açmaz/kapatmaz. */
  function setTakipArac(key) {
    const prev = takipArac;
    takipArac = key || null;
    if (prev !== takipArac) {
      // Vurgu halkasını eski araçtan kaldır, yenisine ekle (ikon yeniden çizilir).
      for (const k of [prev, takipArac]) {
        const a = k ? S.arac.get(k) : null;
        if (!a?.isaret) continue;
        a.aci = null;
        aracCiz(a.hat);
      }
      syncTrackingButton(takipArac);
      map.fire?.("trackingchange", { key: takipArac, active: Boolean(takipArac) });
    }
  }
  function getTakipArac() {
    return takipArac;
  }

  // ---------------- Line focus (hat + yön izolasyonu) ----------------
  function focusKey() {
    return lineFocus?.kapino ? lineFocus.hat + "/" + lineFocus.kapino : null;
  }

  /** Odak yönü: önce odaktaki aracın canlı yönü, yoksa girişte verilen yön, tek yönlü hatta o yön. */
  function resolveFocusYon() {
    if (!lineFocus) return null;
    const duraklar = S.hatVeri[lineFocus.hat]?.duraklar;
    const gecerli = (yon) => Boolean(yon) && (!duraklar || Boolean(duraklar[yon]));
    const canli = S.arac.get(focusKey())?.yon;
    if (gecerli(canli)) return canli;
    if (gecerli(lineFocus.yon)) return lineFocus.yon;
    const yonler = duraklar ? Object.keys(duraklar) : [];
    return yonler.length === 1 ? yonler[0] : null;
  }

  /** Araç odakta görünür mü: aynı hat + aynı yön; yön bilinmiyorken yalnız odaktaki araç. */
  function inLineFocus(a) {
    if (!lineFocus) return true;
    if (a.hat !== lineFocus.hat) return false;
    if (a.kapino === lineFocus.kapino) return true;
    return Boolean(lineFocus.yon) && a.yon === lineFocus.yon;
  }

  /**
   * Odak yönünü günceller ve güzergâhı yalnız yön değiştiğinde (ya da silindiğinde) çizer.
   * Yön bilinmiyorken güzergâh çizilmez; böylece iki yön asla birlikte görünmez.
   */
  function syncLineFocusRoute() {
    if (!lineFocus) return false;
    const yon = resolveFocusYon();
    const yonDegisti = (yon || null) !== (lineFocus.yon || null);
    if (yon) lineFocus.yon = yon;
    const duraklar = S.hatVeri[lineFocus.hat]?.duraklar;
    if (!lineFocus.yon || !duraklar?.[lineFocus.yon] || lineFocus.cizilenYon === lineFocus.yon) return false;
    katman.clearLayers();
    durakKatmani.clearLayers();
    guzergahCiz(lineFocus.hat, lineFocus.yon);
    lineFocus.cizilenYon = lineFocus.yon;
    if (yonDegisti) fireLineFocus();
    return true;
  }

  function fireLineFocus() {
    map.fire?.("linefocuschange", { active: Boolean(lineFocus), focus: getLineFocus() });
  }

  function getLineFocus() {
    return lineFocus ? { hat: lineFocus.hat, kapino: lineFocus.kapino, yon: lineFocus.yon || null } : null;
  }

  /** Odak açıkken güzergâhı (gerekiyorsa) ve yalnız aynı hat+yön araçlarını çizer. */
  function refreshLineFocus() {
    if (!lineFocus) return null;
    aracCiz(lineFocus.hat);
    return getLineFocus();
  }

  /**
   * Hat odağına girer: şehir durak kümeleri, keşif, filo, İSPARK, dolum, Wi-Fi (ve
   * "linefocuschange" olayıyla pilot katmanlar) gizlenir; yalnız bu hattın bu yönü kalır.
   * Tekrar çağrılabilir (araç değiştirme / sayfa yenileme); önceki etkin hat kümesi yalnız
   * ilk girişte saklanır. takip: false kamera takibine dokunmaz.
   */
  function enterLineFocus({ hat, kapino, yon } = {}, { takip = true } = {}) {
    if (!hat) return null;
    const onceki = lineFocus;
    const ayni = Boolean(onceki) && onceki.hat === hat && onceki.kapino === (kapino || null);
    if (!ayni) {
      const oncekiAktif = onceki ? onceki.oncekiAktif : [...(S.aktifHatlar || [])];
      lineFocus = { hat, kapino: kapino || null, yon: yon || null, cizilenYon: null, oncekiAktif };
      if (onceki) {
        // Başka bir araca/hatta geçildi: eski odağın çizimi temizlenir.
        katman.clearLayers();
        durakKatmani.clearLayers();
        hedefKatmani.clearLayers();
        hedefGor.clear();
        hedefAdlar.length = 0;
      }
    } else if (yon && !onceki.yon) {
      onceki.yon = yon;
    }
    applyTrackingVisibility(true);
    aktifHatlarAyarla([hat]);
    if (takip && kapino) setTakipArac(hat + "/" + kapino);
    aracCiz(hat);
    if (!ayni) fireLineFocus();
    return getLineFocus();
  }

  /** Odaktan çıkar: kamera takibi biter, gizlenen katmanlar ve önceki etkin hatlar geri gelir. */
  function exitLineFocus() {
    if (!lineFocus) {
      setTakipArac(null);
      return false;
    }
    const { oncekiAktif } = lineFocus;
    lineFocus = null;
    bosTikIptal();
    setTakipArac(null);
    map.closePopup?.();
    katman.clearLayers();
    durakKatmani.clearLayers();
    hedefKatmani.clearLayers();
    hedefGor.clear();
    hedefAdlar.length = 0;
    applyTrackingVisibility(false);
    aktifHatlarAyarla(oncekiAktif);
    for (const hat of oncekiAktif) aracCiz(hat);
    fireLineFocus();
    return true;
  }

  function aracOdakla(hat, kapino) {
    callbacks.aracAc(hat, kapino);
    const a = S.arac.get(hat + "/" + kapino);
    if (a?.isaret) {
      map.setView(a.isaret.getLatLng(), Math.max(map.getZoom(), 15), { animate: true });
    }
  }

  return {
    map,
    katman,
    kesifKatmani,
    aracKatmani,
    durakKatmani,
    hedefKatmani,
    trafikKatmani,
    isparkKatmani,
    dolumKatmani,
    wifiKatmani,
    filoKatmani,
    updateBaseLayer,
    onThemeChange,
    mountStopMap,
    zoomAyarla,
    haritaTemizle,
    setIstanbulStops,
    kesifDuraklariCiz,
    odakaSigdir,
    sigdir,
    benCiz,
    benYon,
    beniOrtala,
    beniTakipEt,
    ucIsaret,
    durakPopup,
    stopMapPopup,
    durakIsaretle,
    rotaDurakGoster,
    guzergahCiz,
    hatHazirla,
    konumIsle,
    aracHizi,
    aracYeri,
    hedefDurak,
    yaklasanOtobusler,
    aracCiz,
    aktifHatlarAyarla,
    oluHesap,
    canliTur,
    kaydetCanliHata,
    temizleCanliHata,
    tahminiAyarla,
    tahminiCiz,
    rayliTahminiHazirla,
    marmarayTahminiHazirla,
    trafikYukle,
    trafikCiz,
    trafikBilgiYaz,
    getTrafikIndeks: () => Trafik.indeks,
    getTrafikIncidents: () => Trafik.incidents || [],
    isparkYukle,
    isparkCiz,
    isparkBilgiYaz,
    dolumYukle,
    dolumCiz,
    dolumBilgiYaz,
    getDolumDurum: () => Dolum.summary,
    wifiYukle,
    wifiCiz,
    wifiBilgiYaz,
    getWifiDurum: () => Wifi.summary,
    filoRadarYukle,
    filoRadarCiz,
    getFiloCount: () => Filo.araclar.length,
    benimKonum,
    setTakipArac,
    getTakipArac,
    enterLineFocus,
    exitLineFocus,
    refreshLineFocus,
    getLineFocus,
    setRailMode,
    isRailMode: () => railMode,
    setLineView,
    isLineView: () => lineView,
    /** Seçili raylı istasyon; bottom sheet bu noktayı görünür tutar (getFocus). */
    setRailFocusPoint: (point) => {
      railFocusPoint = railMode && point ? point : null;
    },
    getRailFocusPoint: () => railFocusPoint,
    getMapTokens: () => tok(),
    aracOdakla,
  };
}
