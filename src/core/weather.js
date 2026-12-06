// Hava durumu → tema eşlemesi (saf fonksiyonlar; DOM'a dokunmaz).
// Veri: Open-Meteo (anahtarsız), WMO hava kodları. Konum ~1 km'ye yuvarlanarak gönderilir;
// konum izni yoksa İstanbul merkezi kullanılır.

export const WEATHER_KINDS = ["clear", "cloudy", "rain", "snow", "fog", "storm", "night"];

// Her havanın görsel dili (src/styles/weather.css içindeki [data-wx] blokları).
export const WEATHER_LOOK = {
  clear: "tramvay",
  cloudy: "afis",
  fog: "bilet",
  rain: "standart",
  snow: "standart",
  storm: "konsol",
  night: "konsol",
};

export const WEATHER_LABEL = {
  tr: { clear: "Açık", cloudy: "Bulutlu", rain: "Yağmurlu", snow: "Karlı", fog: "Sisli", storm: "Fırtına", night: "Açık gece", lodos: "Lodos" },
  en: { clear: "Clear", cloudy: "Cloudy", rain: "Rain", snow: "Snow", fog: "Fog", storm: "Storm", night: "Clear night", lodos: "Lodos wind" },
};

export const WEATHER_NOTE = {
  tr: {
    fog: "Boğaz'da sis olabilir; vapur seferleri gecikebilir.",
    storm: "Kuvvetli rüzgâr; vapur seferleri iptal edilebilir.",
    snow: "Karda yürüme süreleri uzayabilir.",
  },
  en: {
    fog: "Fog on the Bosphorus may delay ferries.",
    storm: "Strong wind; ferry services may be cancelled.",
    snow: "Walking may take longer in snow.",
  },
};

const RAIN = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82]);
const SNOW = new Set([71, 73, 75, 77, 85, 86]);
const STORM = new Set([95, 96, 99]);
const FOG = new Set([45, 48]);
export const STORM_GUST_KMH = 62;

/** WMO kodu + gündüz/gece + rüzgâr → tema türü. Bilinmeyen kod null döner (normal tema). */
export function kindFromWmo({ code, isDay = true, gust = 0 } = {}) {
  const c = Number(code);
  if (!Number.isFinite(c)) return null;
  if (STORM.has(c)) return "storm";
  if (Number(gust) >= STORM_GUST_KMH && (RAIN.has(c) || c === 3)) return "storm";
  if (SNOW.has(c)) return "snow";
  if (RAIN.has(c)) return "rain";
  if (FOG.has(c)) return "fog";
  if (c >= 0 && c <= 3) {
    if (!isDay) return "night";
    return c <= 1 ? "clear" : "cloudy";
  }
  return null;
}

/** Güneybatı (lodos) rüzgârı: 200–250°. */
export const isLodos = (dir, gust) => Number(gust) >= 40 && Number(dir) >= 200 && Number(dir) <= 250;

/** Hava türü koyu arayüz gerektirir mi (gece, fırtına, gündüz olmayan saat). */
export const weatherIsDark = (kind, isDay = true) => kind === "night" || kind === "storm" || !isDay;

// İstanbul merkezi: konum izni yokken kullanılır.
export const ISTANBUL_CENTER = { lat: 41.015, lon: 28.979 };

// Konum ~1 km'ye yuvarlanır: hem önbellek anahtarı hem gizlilik için.
export const roundCoord = (v) => Math.round(Number(v) * 100) / 100;

export function openMeteoUrl({ lat, lon } = ISTANBUL_CENTER) {
  return "https://api.open-meteo.com/v1/forecast" +
    `?latitude=${roundCoord(lat)}&longitude=${roundCoord(lon)}` +
    "&current=temperature_2m,weather_code,is_day,precipitation,rain,showers,snowfall,wind_gusts_10m,wind_direction_10m" +
    "&timezone=Europe%2FIstanbul";
}

// Open-Meteo "current" değerleri 15 dakikada bir yenilenir; 10 dk önbellek yeterince güncel.
export const WEATHER_TTL_MS = 10 * 60 * 1000;

export function parseOpenMeteo(json) {
  const cur = json?.current;
  if (!cur) return null;
  const isDay = cur.is_day !== 0;
  const gust = Number(cur.wind_gusts_10m) || 0;
  const dir = Number(cur.wind_direction_10m);
  let kind = kindFromWmo({ code: cur.weather_code, isDay, gust });
  if (!kind) return null;
  // Hava kodu bazen gecikir: o an ölçülen yağış varsa onu esas al.
  const snow = Number(cur.snowfall) || 0;
  const wet = (Number(cur.rain) || 0) + (Number(cur.showers) || 0) || Number(cur.precipitation) || 0;
  if (kind !== "storm") {
    if (snow > 0) kind = "snow";
    else if (wet >= 0.1 && kind !== "snow") kind = gust >= STORM_GUST_KMH ? "storm" : "rain";
  }
  const temp = Number(cur.temperature_2m);
  return {
    kind,
    isDay,
    temp: Number.isFinite(temp) ? Math.round(temp) : null,
    lodos: isLodos(dir, gust),
    code: Number(cur.weather_code),
  };
}

/** Konuma göre önbellekli getirme. Hata/çevrimdışı → null (sessizce normal tema). */
export async function fetchWeather({
  fetchImpl = globalThis.fetch, storage = globalThis.localStorage, now = Date.now(), point = ISTANBUL_CENTER, force = false,
} = {}) {
  const KEY = "havaDurumu";
  const where = `${roundCoord(point.lat)},${roundCoord(point.lon)}`;
  if (!force) {
    try {
      const cached = JSON.parse(storage?.getItem(KEY) || "null");
      if (cached && cached.where === where && now - cached.t < WEATHER_TTL_MS && cached.data) return cached.data;
    } catch {
      // bozuk önbellek: yeniden getir
    }
  }
  try {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl && setTimeout(() => ctrl.abort(), 6000);
    const res = await fetchImpl(openMeteoUrl(point), ctrl ? { signal: ctrl.signal } : undefined);
    if (timer) clearTimeout(timer);
    if (!res.ok) return null;
    const data = parseOpenMeteo(await res.json());
    if (data) {
      try { storage?.setItem(KEY, JSON.stringify({ t: now, where, data })); } catch { /* depolama dolu */ }
    }
    return data;
  } catch {
    return null;
  }
}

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

// ---- Harita altlığı: her görünüm için açık/koyu taban + havaya göre ayar ----
const MAP = {
  tramvay: {
    light: { land: "#efe3c8", park: "#dcd9b2", water: "#a9c7c4", street: "#fffaf0", edge: "#d4c19b", road: "#fff6e4", text: "#4a3a2f", nautical: "#2f5a5a" },
    dark: { land: "#22191a", park: "#262620", water: "#10222a", street: "#33282a", edge: "#1b1414", road: "#4d3d3a", text: "#d9cbb8", nautical: "#9cc1c4" },
  },
  afis: {
    light: { land: "#ebdfc2", park: "#d8d3a6", water: "#5f9a96", street: "#f8f2e4", edge: "#d0c09b", road: "#fbf5e8", text: "#2c2a26", nautical: "#f3ecda" },
    dark: { land: "#172826", park: "#1c2f29", water: "#0a1817", street: "#233a37", edge: "#122120", road: "#3a504c", text: "#dcd6c5", nautical: "#9fd0cb" },
  },
  bilet: {
    light: { land: "#e7e8ec", park: "#d5ddd2", water: "#a9bfdb", street: "#ffffff", edge: "#c6cad6", road: "#ffffff", text: "#2b3557", nautical: "#13204a" },
    dark: { land: "#161d36", park: "#18262d", water: "#0a1128", street: "#232c4a", edge: "#121831", road: "#36406a", text: "#c9cfe6", nautical: "#9fb3e6" },
  },
  konsol: {
    light: { land: "#1d2125", park: "#20282a", water: "#0f1417", street: "#2b3036", edge: "#181c20", road: "#3e454c", text: "#b9c0c6", nautical: "#7d8d97" },
    dark: { land: "#15181b", park: "#182022", water: "#090c0e", street: "#23282d", edge: "#121518", road: "#363c42", text: "#aeb5bb", nautical: "#6f7f89" },
  },
  standart: {
    light: { land: "#eef0ee", park: "#d6e8d0", water: "#a9d0ea", street: "#ffffff", edge: "#d5d9dc", road: "#ffffff", text: "#3c4448", nautical: "#2f5d7f" },
    dark: { land: "#1c1f22", park: "#1d2a24", water: "#0c1a27", street: "#2c3034", edge: "#17191c", road: "#43484d", text: "#c8ccd0", nautical: "#86a9c6" },
  },
};

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const mix = (a, b, t) =>
  "#" + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, "0")).join("");

/** Havaya göre altlık paleti. Hat renklerine dokunmaz (onlar transit katmanlarında sabittir). */
export function weatherMapPalette(kind, dark) {
  const look = WEATHER_LOOK[kind];
  if (!look) return null;
  const m = { ...MAP[look][dark ? "dark" : "light"] };
  if (dark) return m;
  if (kind === "rain") {
    m.land = mix(m.land, "#56646a", 0.26);
    m.park = mix(m.park, "#56646a", 0.22);
    m.water = mix(m.water, "#284652", 0.4);
    m.edge = mix(m.edge, "#56646a", 0.3);
    m.road = "#ffffff";
  } else if (kind === "snow") {
    m.land = mix(m.land, "#f4f7f8", 0.7);
    m.park = mix(m.park, "#eef2f2", 0.7);
    m.water = mix(m.water, "#7d9fb0", 0.35);
    m.edge = mix(m.edge, "#c7d3d9", 0.5);
  } else if (kind === "fog") {
    for (const k of ["land", "park", "water", "street", "edge", "road"]) m[k] = mix(m[k], "#e3e4e6", 0.45);
  } else if (kind === "cloudy") {
    for (const k of ["land", "park", "water", "street", "edge"]) m[k] = mix(m[k], "#d6d7d3", 0.15);
  }
  return m;
}
