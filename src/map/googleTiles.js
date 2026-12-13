// Google Haritalar altlığı (Map Tiles API, 2D roadmap karoları) — MapLibre üstünde raster kaynak.
// Anahtar yalnız derleme ortamından gelir (VITE_GOOGLE_MAPS_TILES_KEY); kodda/depoda tutulmaz.
// Anahtar yoksa ya da oturum açılamazsa harita OpenFreeMap altlığıyla çalışmaya devam eder.
// Politika: karolar önbelleğe alınmaz (service worker yalnız TILE_HOSTS'u önbellekler),
// "Google Maps" atfı her zaman görünür, veri atfı (copyright) görünüm alanına göre güncellenir.

import { GOOGLE_HOST, GOOGLE_SOURCE, googleSource } from "./basemapStyle.js";

export { GOOGLE_HOST, GOOGLE_SOURCE, googleSource };
const SESSION_KEY = "ulasim.googleTiles";
// Oturum iki hafta geçerli; bitimine bir saatten az kaldıysa yenisi alınır.
const SESSION_MARGIN_MS = 60 * 60 * 1000;

const envKey = () => {
  try {
    return import.meta.env?.VITE_GOOGLE_MAPS_TILES_KEY || "";
  } catch {
    return "";
  }
};

/** Altlıkta bizim hat/durak katmanlarımızla çakışan Google öğeleri gizlenir. */
const HIDE_CLUTTER = [
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "poi.park", stylers: [{ visibility: "on" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
];
const DARK = [
  { elementType: "geometry", stylers: [{ color: "#1f2a33" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#b7c3cc" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#1f2a33" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#34424d" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#4a5864" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#18324a" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#22383a" }] },
];

export function googleStyles(mode) {
  return mode === "dark" ? [...DARK, ...HIDE_CLUTTER] : HIDE_CLUTTER;
}

export function googleTilesConfigured(key = envKey()) {
  return Boolean(key);
}

function readCache(storage, variant, now) {
  try {
    const cached = JSON.parse(storage?.getItem(SESSION_KEY) || "null");
    const entry = cached?.[variant];
    if (entry?.session && Number(entry.expiry) * 1000 - now > SESSION_MARGIN_MS) return entry;
  } catch {
    /* bozuk önbellek yok sayılır */
  }
  return null;
}

function writeCache(storage, variant, entry) {
  try {
    const cached = JSON.parse(storage?.getItem(SESSION_KEY) || "null") || {};
    cached[variant] = entry;
    storage?.setItem(SESSION_KEY, JSON.stringify(cached));
  } catch {
    /* depolama kapalıysa her açılışta yeni oturum alınır */
  }
}

/**
 * Google 2D karo oturumu açar (ya da önbellektekini döndürür).
 * @returns {Promise<{session:string, expiry:string, key:string}|null>} başarısızsa null
 */
export async function googleSession({
  mode = "light", language = "tr", key = envKey(), fetchImpl = globalThis.fetch,
  storage = globalThis.localStorage, now = Date.now(),
} = {}) {
  if (!key || typeof fetchImpl !== "function") return null;
  const lang = language === "en" ? "en-US" : "tr-TR";
  const variant = `${mode === "dark" ? "dark" : "light"}-${lang}`;
  const cached = readCache(storage, variant, now);
  if (cached) return { ...cached, key };
  try {
    const response = await fetchImpl(`${GOOGLE_HOST}/v1/createSession?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mapType: "roadmap", language: lang, region: "TR",
        scale: "scaleFactor2x", highDpi: true, styles: googleStyles(mode),
      }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data?.session) return null;
    const entry = { session: data.session, expiry: String(data.expiry || "") };
    writeCache(storage, variant, entry);
    return { ...entry, key };
  } catch {
    return null;
  }
}

/** Görünüm alanının veri atfı ("Map data ©2026 Google"). Başarısızsa boş dize. */
export async function googleCopyright({ session, key }, { north, south, east, west, zoom }, fetchImpl = globalThis.fetch) {
  const params = new URLSearchParams({
    session, key, zoom: String(Math.max(0, Math.min(22, Math.round(zoom)))),
    north: north.toFixed(5), south: south.toFixed(5), east: east.toFixed(5), west: west.toFixed(5),
  });
  try {
    const response = await fetchImpl(`${GOOGLE_HOST}/tile/v1/viewport?${params}`);
    if (!response.ok) return "";
    const data = await response.json();
    return typeof data?.copyright === "string" ? data.copyright : "";
  } catch {
    return "";
  }
}

/**
 * Her zaman görünen Google atfı: "Google Maps" + görünüme göre veri atfı.
 * MapLibre IControl olarak sol alt köşeye eklenir (ATTRIBUTION_POSITION ile aynı yer).
 */
export class GoogleAttribution {
  constructor(credentials, fetchImpl = globalThis.fetch) {
    this.credentials = credentials;
    this.fetchImpl = fetchImpl;
    this.timer = 0;
    this.request = 0;
  }

  onAdd(map) {
    this.map = map;
    const el = document.createElement("div");
    el.className = "maplibregl-ctrl map-google-attrib";
    const brand = document.createElement("span");
    brand.className = "map-google-attrib__brand";
    brand.textContent = "Google Maps";
    brand.setAttribute("aria-label", "Google Maps");
    this.data = document.createElement("span");
    this.data.className = "map-google-attrib__data";
    el.append(brand, this.data);
    this.el = el;
    this.onMove = () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.refresh(), 600);
    };
    map.on("moveend", this.onMove);
    this.refresh();
    return el;
  }

  async refresh() {
    if (!this.map) return;
    const b = this.map.getBounds();
    const id = ++this.request;
    const text = await googleCopyright(this.credentials, {
      north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest(), zoom: this.map.getZoom(),
    }, this.fetchImpl);
    if (id === this.request && this.data) this.data.textContent = text;
  }

  onRemove() {
    clearTimeout(this.timer);
    this.map?.off("moveend", this.onMove);
    this.el?.remove();
    this.map = null;
  }
}
