// Canlı hava kaynakları: havalimanı gözlemi (METAR) ve yağış radarı. Yalnız tembel yüklenen
// hava temasında kullanılır; ana pakete girmesin diye src/core/weather.js'ten ayrı.
import { STORM_GUST_KMH } from "./weather.js";

// ---- Canlı gözlem: havalimanı METAR raporları (yarım saatte bir, gerçek ölçüm) ----
// Model (Open-Meteo) sağanağı kaçırabiliyor; en yakın istasyon o an yağış görüyorsa o esas alınır.
export const METAR_STATIONS = [
  { id: "LTBA", lat: 40.982, lon: 28.821 }, // Atatürk
  { id: "LTFM", lat: 41.262, lon: 28.74 }, // İstanbul Havalimanı
  { id: "LTFJ", lat: 40.899, lon: 29.309 }, // Sabiha Gökçen
];
export const METAR_URL =
  `https://aviationweather.gov/api/data/metar?ids=${METAR_STATIONS.map((s) => s.id).join(",")}&format=json`;
export const METAR_MAX_KM = 40;
export const METAR_MAX_AGE_MS = 90 * 60 * 1000;
export const METAR_TTL_MS = 5 * 60 * 1000;

export function distanceKm(a, b) {
  const r = Math.PI / 180;
  const x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  const y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
}

/** METAR hava grubu ("-SHRA", "TSRA", "BR FG") → tür. Civar (VC) ve geçmiş (RE) olaylar sayılmaz. */
export function kindFromMetar(wx) {
  const tokens = String(wx || "").toUpperCase().split(/\s+/).filter((t) => t && !t.startsWith("VC") && !t.startsWith("RE"));
  const has = (re) => tokens.some((t) => re.test(t));
  if (has(/TS/)) return "storm";
  if (has(/SN|SG|PL/)) return "snow";
  if (has(/RA|DZ|SH|GR|GS/)) return "rain";
  if (has(/FG/)) return "fog";
  return null;
}

/** Konuma en yakın, yeterince yakın ve taze gözlem. */
export function nearestMetar(list, point, now = Date.now()) {
  let best = null;
  for (const m of Array.isArray(list) ? list : []) {
    const st = METAR_STATIONS.find((s) => s.id === m?.icaoId);
    if (!st) continue;
    const km = distanceKm(point, st);
    const age = now - Number(m.obsTime) * 1000;
    if (km > METAR_MAX_KM || !(age <= METAR_MAX_AGE_MS)) continue;
    if (!best || km < best.km) best = { km, metar: m };
  }
  return best?.metar || null;
}

/** Model + canlı gözlem: gözlenen yağış/sis/fırtına modeli ezer; gözlem "olay yok" diyorsa model kalır. */
export function combineWeather(model, metar) {
  const observed = metar ? kindFromMetar(metar.wxString) : null;
  if (!model && !metar) return null;
  const temp = Number.isFinite(Number(metar?.temp)) && metar?.temp !== null ? Math.round(Number(metar.temp)) : model?.temp ?? null;
  const base = model || { kind: "cloudy", isDay: true, temp, lodos: false, code: null };
  if (!observed) return model ? { ...model, temp } : null;
  const gustKmh = (Number(metar.wgst) || Number(metar.wspd) || 0) * 1.852;
  let kind = observed;
  if (kind === "rain" && (gustKmh >= STORM_GUST_KMH || base.kind === "storm")) kind = "storm";
  if (kind === "fog" && ["rain", "snow", "storm"].includes(base.kind)) kind = base.kind;
  return { ...base, kind, temp, observed: true };
}

export async function fetchMetar({ httpImpl, storage = globalThis.localStorage, now = Date.now() } = {}) {
  const KEY = "havaGozlem";
  try {
    const cached = JSON.parse(storage?.getItem(KEY) || "null");
    if (cached && now - cached.t < METAR_TTL_MS && Array.isArray(cached.list)) return cached.list;
  } catch {
    // bozuk önbellek
  }
  try {
    const res = await httpImpl({ url: METAR_URL, timeoutMs: 8000 });
    if (!res || res.status >= 400) return null;
    const list = JSON.parse(res.text);
    if (!Array.isArray(list)) return null;
    try { storage?.setItem(KEY, JSON.stringify({ t: now, list })); } catch { /* depolama dolu */ }
    return list;
  } catch {
    return null;
  }
}

// ---- Yağış radarı (RainViewer, anahtarsız, 10 dakikada bir yeni kare) ----
// Tam bulunduğun noktada şu an yağış var mı sorusunu en iyi radar yanıtlar; türü (kar/fırtına/sis)
// gözlem ve model belirler.
export const RADAR_INDEX_URL = "https://api.rainviewer.com/public/weather-maps.json";
export const RADAR_ZOOM = 7; // ücretsiz katmanın en yüksek yakınlığı (~1 km/piksel)
export const RADAR_MAX_AGE_MS = 40 * 60 * 1000;
export const RADAR_WINDOW = 2; // ±2 piksel ≈ 2 km

/** Konum → RainViewer karo adresi ve karo içindeki piksel. */
export function radarTile(index, { lat, lon }, now = Date.now()) {
  const frames = index?.radar?.past;
  const frame = Array.isArray(frames) ? frames[frames.length - 1] : null;
  if (!frame?.path || !index.host || now - frame.time * 1000 > RADAR_MAX_AGE_MS) return null;
  const n = 2 ** RADAR_ZOOM;
  const fx = ((lon + 180) / 360) * n;
  const fy = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  return {
    url: `${index.host}${frame.path}/256/${RADAR_ZOOM}/${x}/${y}/2/0_0.png`,
    px: Math.floor((fx - x) * 256),
    py: Math.floor((fy - y) * 256),
    time: frame.time,
  };
}

/**
 * Pencere pikselleri (RGBA düz dizi) → { wet, trace }. Renk şemasında yarı saydam bej tonlar
 * yere ulaşmayan çok zayıf yankıdır; tam opak (mavi/sarı) pikseller gerçek yağıştır.
 */
export function radarFromPixels(rgba) {
  let solid = 0;
  let faint = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] >= 250) solid++;
    else if (rgba[i] > 0) faint++;
  }
  return { wet: solid >= 3, trace: solid + faint > 0 };
}

/** Radar en yereldir: yağış varsa yağmur (soğukta kar); hiç yankı yoksa yağış temaları kalkar. */
export function applyRadar(data, radar) {
  if (!data || !radar) return data;
  const wetKinds = ["rain", "snow", "storm"];
  if (radar.wet) {
    if (wetKinds.includes(data.kind)) return { ...data, radar: true };
    const kind = Number.isFinite(data.temp) && data.temp <= 0 ? "snow" : "rain";
    return { ...data, kind, radar: true };
  }
  if (!radar.trace && wetKinds.includes(data.kind)) {
    return { ...data, kind: data.isDay ? "cloudy" : "night", radar: true };
  }
  return data;
}
