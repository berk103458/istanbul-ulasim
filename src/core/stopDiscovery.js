/**
 * Remote stop discovery, Istanbul district/neighborhood gazetteer, IETT stop-line catalog,
 * and stop announcement matching. Uses only existing local data and IETT/proxy APIs.
 */
import { API } from "./api.js";
import { Core } from "./geo.js";
import { KV } from "./storage.js";
import { t } from "../i18n/index.js";

const DAY_MS = 864e5;

export function normalizeSearchText(value) {
  return String(value || "")
    .replace(/İ/g, "i")
    .replace(/I/g, "i")
    .replace(/ı/g, "i")
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function compactText(value) {
  return normalizeSearchText(value).replace(/\s+/g, "");
}

function titleCaseTr(value) {
  return String(value || "")
    .toLocaleLowerCase("tr")
    .replace(/(^|[\s/(.\-])([^\s/(.\-])/g, (_, a, b) => a + b.toLocaleUpperCase("tr"))
    .trim();
}

function compareLineCodes(a, b) {
  return String(a).localeCompare(String(b), "tr", { numeric: true, sensitivity: "base" });
}

export const ISTANBUL_AREAS = [
  // Anadolu Yakası — Kadıköy & çevresi
  { ad: "Kadıköy", ilce: "Kadıköy", lat: 40.9904, lon: 29.0235, zoom: 15, aliases: ["Rıhtım", "Kadıköy İskele", "Kadıköy Merkez"] },
  { ad: "Moda", ilce: "Kadıköy", lat: 40.9826, lon: 29.0282, zoom: 15, aliases: ["Caferağa Moda", "Moda Sahil"] },
  { ad: "Bahariye", ilce: "Kadıköy", lat: 40.9882, lon: 29.0289, zoom: 16 },
  { ad: "Altıyol", ilce: "Kadıköy", lat: 40.9903, lon: 29.0296, zoom: 16, aliases: ["Boğa"] },
  { ad: "Caferağa", ilce: "Kadıköy", lat: 40.9866, lon: 29.0258, zoom: 15 },
  { ad: "Yeldeğirmeni", ilce: "Kadıköy", lat: 40.9963, lon: 29.0273, zoom: 16, aliases: ["Rasimpaşa"] },
  { ad: "Söğütlüçeşme", ilce: "Kadıköy", lat: 40.9909, lon: 29.0376, zoom: 15 },
  { ad: "Ayrılık Çeşmesi", ilce: "Kadıköy", lat: 41.0001, lon: 29.0301, zoom: 15 },
  { ad: "Hasanpaşa", ilce: "Kadıköy", lat: 40.9951, lon: 29.0419, zoom: 15 },
  { ad: "Fikirtepe", ilce: "Kadıköy", lat: 40.9959, lon: 29.0543, zoom: 15 },
  { ad: "Acıbadem", ilce: "Kadıköy", lat: 41.0033, lon: 29.0468, zoom: 15 },
  { ad: "Fenerbahçe", ilce: "Kadıköy", lat: 40.9718, lon: 29.0365, zoom: 15 },
  { ad: "Kalamış", ilce: "Kadıköy", lat: 40.9772, lon: 29.0417, zoom: 15 },
  { ad: "Feneryolu", ilce: "Kadıköy", lat: 40.9787, lon: 29.049, zoom: 15 },
  { ad: "Göztepe", ilce: "Kadıköy", lat: 40.9792, lon: 29.0626, zoom: 15 },
  { ad: "Caddebostan", ilce: "Kadıköy", lat: 40.9647, lon: 29.0642, zoom: 15, aliases: ["Bağdat Caddesi"] },
  { ad: "Erenköy", ilce: "Kadıköy", lat: 40.9714, lon: 29.0765, zoom: 15 },
  { ad: "Suadiye", ilce: "Kadıköy", lat: 40.9605, lon: 29.0844, zoom: 15 },
  { ad: "Bostancı", ilce: "Kadıköy", lat: 40.9538, lon: 29.0951, zoom: 15 },
  { ad: "Kozyatağı", ilce: "Kadıköy", lat: 40.9737, lon: 29.0972, zoom: 15 },

  // Anadolu Yakası — Üsküdar, Ümraniye, Çekmeköy, Ataşehir, Maltepe, Kartal, Pendik, Beykoz
  { ad: "Üsküdar", ilce: "Üsküdar", lat: 41.0258, lon: 29.0152, zoom: 15, aliases: ["Üsküdar Meydan", "Üsküdar İskele"] },
  { ad: "Altunizade", ilce: "Üsküdar", lat: 41.0221, lon: 29.0424, zoom: 15 },
  { ad: "Kuzguncuk", ilce: "Üsküdar", lat: 41.0355, lon: 29.0315, zoom: 15 },
  { ad: "Beylerbeyi", ilce: "Üsküdar", lat: 41.0441, lon: 29.0405, zoom: 15 },
  { ad: "Çengelköy", ilce: "Üsküdar", lat: 41.0507, lon: 29.0528, zoom: 15 },
  { ad: "Çamlıca", ilce: "Üsküdar", lat: 41.0273, lon: 29.0686, zoom: 15 },
  { ad: "Ümraniye", ilce: "Ümraniye", lat: 41.0254, lon: 29.0972, zoom: 15 },
  { ad: "Çekmeköy", ilce: "Çekmeköy", lat: 41.0341, lon: 29.1749, zoom: 15, aliases: ["Mimar Sinan", "Köy İçi"] },
  { ad: "Madenler", ilce: "Ümraniye", lat: 41.0153, lon: 29.1819, zoom: 15 },
  { ad: "Taşdelen", ilce: "Çekmeköy", lat: 41.0341, lon: 29.2225, zoom: 15 },
  { ad: "Ataşehir", ilce: "Ataşehir", lat: 40.9923, lon: 29.1244, zoom: 15 },
  { ad: "Sancaktepe", ilce: "Sancaktepe", lat: 41.0028, lon: 29.2314, zoom: 15 },
  { ad: "Sultanbeyli", ilce: "Sultanbeyli", lat: 40.9685, lon: 29.2665, zoom: 15 },
  { ad: "Maltepe", ilce: "Maltepe", lat: 40.9247, lon: 29.1311, zoom: 15 },
  { ad: "Küçükyalı", ilce: "Maltepe", lat: 40.9463, lon: 29.1068, zoom: 15 },
  { ad: "Kartal", ilce: "Kartal", lat: 40.8886, lon: 29.1912, zoom: 15 },
  { ad: "Pendik", ilce: "Pendik", lat: 40.8783, lon: 29.2336, zoom: 15 },
  { ad: "Tuzla", ilce: "Tuzla", lat: 40.8162, lon: 29.3007, zoom: 15 },
  { ad: "Beykoz", ilce: "Beykoz", lat: 41.1355, lon: 29.0919, zoom: 15 },
  { ad: "Kavacık", ilce: "Beykoz", lat: 41.0897, lon: 29.0914, zoom: 15 },
  { ad: "Büyükada", ilce: "Adalar", lat: 40.8744, lon: 29.1286, zoom: 15, aliases: ["Adalar"] },
  { ad: "Heybeliada", ilce: "Adalar", lat: 40.8764, lon: 29.0977, zoom: 15 },

  // Avrupa Yakası — Merkez & Boğaz
  { ad: "Beşiktaş", ilce: "Beşiktaş", lat: 41.0422, lon: 29.0067, zoom: 15, aliases: ["Beşiktaş Meydan", "Beşiktaş İskele"] },
  { ad: "Ortaköy", ilce: "Beşiktaş", lat: 41.0478, lon: 29.0267, zoom: 15 },
  { ad: "Bebek", ilce: "Beşiktaş", lat: 41.0772, lon: 29.0439, zoom: 15 },
  { ad: "Arnavutköy", ilce: "Beşiktaş", lat: 41.0672, lon: 29.0431, zoom: 15 },
  { ad: "Etiler", ilce: "Beşiktaş", lat: 41.0811, lon: 29.0332, zoom: 15 },
  { ad: "Levent", ilce: "Beşiktaş", lat: 41.0778, lon: 29.0124, zoom: 15 },
  { ad: "Taksim", ilce: "Beyoğlu", lat: 41.037, lon: 28.9851, zoom: 15, aliases: ["Taksim Meydanı", "İstiklal"] },
  { ad: "Beyoğlu", ilce: "Beyoğlu", lat: 41.0369, lon: 28.9775, zoom: 15 },
  { ad: "Karaköy", ilce: "Beyoğlu", lat: 41.0226, lon: 28.9762, zoom: 15 },
  { ad: "Kabataş", ilce: "Beyoğlu", lat: 41.0345, lon: 28.9924, zoom: 15 },
  { ad: "Cihangir", ilce: "Beyoğlu", lat: 41.0318, lon: 28.9845, zoom: 16 },
  { ad: "Galata", ilce: "Beyoğlu", lat: 41.0256, lon: 28.9742, zoom: 16 },
  { ad: "Mecidiyeköy", ilce: "Şişli", lat: 41.0669, lon: 28.9958, zoom: 15 },
  { ad: "Şişli", ilce: "Şişli", lat: 41.0602, lon: 28.9877, zoom: 15 },
  { ad: "Nişantaşı", ilce: "Şişli", lat: 41.0503, lon: 28.9936, zoom: 16 },
  { ad: "Osmanbey", ilce: "Şişli", lat: 41.0537, lon: 28.9874, zoom: 16 },
  { ad: "Maslak", ilce: "Sarıyer", lat: 41.1095, lon: 29.0211, zoom: 15 },
  { ad: "Sarıyer", ilce: "Sarıyer", lat: 41.1667, lon: 29.0505, zoom: 15 },
  { ad: "İstinye", ilce: "Sarıyer", lat: 41.1145, lon: 29.0562, zoom: 15 },
  { ad: "Kağıthane", ilce: "Kağıthane", lat: 41.0811, lon: 28.9729, zoom: 15 },

  // Avrupa Yakası — Tarihi Yarımada & Batı
  { ad: "Eminönü", ilce: "Fatih", lat: 41.0175, lon: 28.9708, zoom: 15, aliases: ["Eminönü İskele"] },
  { ad: "Sirkeci", ilce: "Fatih", lat: 41.0136, lon: 28.9771, zoom: 15 },
  { ad: "Sultanahmet", ilce: "Fatih", lat: 41.0054, lon: 28.9768, zoom: 15 },
  { ad: "Beyazıt", ilce: "Fatih", lat: 41.0103, lon: 28.9639, zoom: 15 },
  { ad: "Aksaray", ilce: "Fatih", lat: 41.0117, lon: 28.9516, zoom: 15 },
  { ad: "Yenikapı", ilce: "Fatih", lat: 41.0048, lon: 28.9496, zoom: 15 },
  { ad: "Fatih", ilce: "Fatih", lat: 41.0186, lon: 28.9396, zoom: 15 },
  { ad: "Balat", ilce: "Fatih", lat: 41.0312, lon: 28.9488, zoom: 15 },
  { ad: "Eyüpsultan", ilce: "Eyüpsultan", lat: 41.0476, lon: 28.9333, zoom: 15, aliases: ["Eyüp"] },
  { ad: "Bayrampaşa", ilce: "Bayrampaşa", lat: 41.0422, lon: 28.9022, zoom: 15 },
  { ad: "Gaziosmanpaşa", ilce: "Gaziosmanpaşa", lat: 41.0642, lon: 28.9125, zoom: 15 },
  { ad: "Zeytinburnu", ilce: "Zeytinburnu", lat: 40.9944, lon: 28.9041, zoom: 15 },
  { ad: "Bakırköy", ilce: "Bakırköy", lat: 40.9803, lon: 28.8723, zoom: 15 },
  { ad: "Ataköy", ilce: "Bakırköy", lat: 40.9802, lon: 28.8562, zoom: 15 },
  { ad: "Yeşilköy", ilce: "Bakırköy", lat: 40.9627, lon: 28.8249, zoom: 15 },
  { ad: "Florya", ilce: "Bakırköy", lat: 40.973, lon: 28.7875, zoom: 15 },
  { ad: "Bahçelievler", ilce: "Bahçelievler", lat: 41.0019, lon: 28.8599, zoom: 15 },
  { ad: "Şirinevler", ilce: "Bahçelievler", lat: 40.9935, lon: 28.8489, zoom: 15 },
  { ad: "Bağcılar", ilce: "Bağcılar", lat: 41.039, lon: 28.8567, zoom: 15 },
  { ad: "Esenler", ilce: "Esenler", lat: 41.0434, lon: 28.8763, zoom: 15 },
  { ad: "Güngören", ilce: "Güngören", lat: 41.0199, lon: 28.8806, zoom: 15 },
  { ad: "Küçükçekmece", ilce: "Küçükçekmece", lat: 40.9999, lon: 28.7782, zoom: 15 },
  { ad: "Halkalı", ilce: "Küçükçekmece", lat: 41.0334, lon: 28.7959, zoom: 15 },
  { ad: "Avcılar", ilce: "Avcılar", lat: 40.9792, lon: 28.7214, zoom: 15 },
  { ad: "Beylikdüzü", ilce: "Beylikdüzü", lat: 41.0011, lon: 28.6417, zoom: 15 },
  { ad: "Esenyurt", ilce: "Esenyurt", lat: 41.0343, lon: 28.6801, zoom: 15 },
  { ad: "Başakşehir", ilce: "Başakşehir", lat: 41.0933, lon: 28.8021, zoom: 15 },
  { ad: "Büyükçekmece", ilce: "Büyükçekmece", lat: 41.0209, lon: 28.5855, zoom: 15 },
];

const AREA_INDEX = ISTANBUL_AREAS.map((area) => ({
  ...area,
  _norm: normalizeSearchText(area.ad),
  _compact: compactText(area.ad),
  _ilceNorm: normalizeSearchText(area.ilce),
  _aliasNorms: (area.aliases || []).map((a) => normalizeSearchText(a)),
}));

let catalogCache = null;
let catalogPromise = null;

/**
 * Build an in-memory IETT stop catalog from raw `iett-ag.json` data.
 * Pure function suitable for direct unit testing.
 */
export function buildIettStopCatalog(rawAg) {
  const stops = [];
  const byCode = new Map();
  const stopLinesIndex = new Map();
  if (!rawAg || typeof rawAg !== "object" || !rawAg.duraklar) {
    return { stops, byCode, stopLinesIndex };
  }

  for (const h of rawAg.hatlar || []) {
    const hatKod = String(h?.kod || "").trim();
    if (!hatKod) continue;
    for (const codes of Object.values(h.yon || {})) {
      for (const rawKod of codes || []) {
        const kod = String(rawKod);
        let set = stopLinesIndex.get(kod);
        if (!set) {
          set = new Set();
          stopLinesIndex.set(kod, set);
        }
        set.add(hatKod);
      }
    }
  }

  for (const [kod, set] of stopLinesIndex) {
    stopLinesIndex.set(kod, [...set].sort(compareLineCodes));
  }

  for (const [rawKod, tuple] of Object.entries(rawAg.duraklar)) {
    if (!Array.isArray(tuple) || tuple.length < 3) continue;
    const lat = Number(tuple[0]);
    const lon = Number(tuple[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const kod = String(rawKod);
    const ad = titleCaseTr(tuple[2] || t("common.stop"));
    const hatlar = stopLinesIndex.get(kod) || [];
    const entry = {
      tur: "otobus",
      kod,
      ad,
      lat,
      lon,
      hatlar,
      _norm: normalizeSearchText(ad),
      _compact: compactText(ad),
    };
    stops.push(entry);
    byCode.set(kod, entry);
  }

  return { stops, byCode, stopLinesIndex };
}

export function resetIettStopCatalogCache() {
  catalogCache = null;
  catalogPromise = null;
}

/**
 * Load the bundled/cached IETT stop catalog (13k stops + passing lines) without triggering
 * live SOAP scraping. Populates `state.stopLinesIndex` if missing.
 */
export async function loadIettStopCatalog(state = null) {
  if (catalogCache) {
    if (state && !state.stopLinesIndex && catalogCache.stopLinesIndex.size) {
      state.stopLinesIndex = catalogCache.stopLinesIndex;
    }
    return catalogCache;
  }
  if (catalogPromise) return catalogPromise;

  catalogPromise = (async () => {
    try {
      let raw = await KV.get("iett.ag.v1", 7 * DAY_MS).catch(() => null);
      if (!raw?.duraklar && typeof fetch === "function" && typeof window !== "undefined") {
        const res = await fetch("./data/iett-ag.json").catch(() => null);
        if (res?.ok) {
          raw = await res.json().catch(() => null);
          if (raw?.duraklar && raw?.hatlar?.length > 100) {
            KV.set("iett.ag.v1", raw).catch(() => {});
          }
        }
      }
      if (raw?.duraklar) {
        catalogCache = buildIettStopCatalog(raw);
        if (state && !state.stopLinesIndex && catalogCache.stopLinesIndex.size) {
          state.stopLinesIndex = catalogCache.stopLinesIndex;
        }
        return catalogCache;
      }
    } catch {
      // ignore static catalog load errors
    } finally {
      catalogPromise = null;
    }
    return { stops: [], byCode: new Map(), stopLinesIndex: new Map() };
  })();

  return catalogPromise;
}

export function getLinesForStop(stop, state = null, catalog = catalogCache) {
  const set = new Set();
  for (const h of stop?.hatlar || []) {
    if (h) set.add(String(h).trim());
  }
  const kod = stop?.kod ? String(stop.kod) : "";
  if (kod) {
    const fromState = state?.stopLinesIndex
      ? typeof state.stopLinesIndex.get === "function"
        ? state.stopLinesIndex.get(kod)
        : state.stopLinesIndex[kod]
      : null;
    for (const h of fromState || []) {
      if (h) set.add(String(h).trim());
    }
    const fromCatalog = catalog?.stopLinesIndex?.get(kod);
    for (const h of fromCatalog || []) {
      if (h) set.add(String(h).trim());
    }
    if (!set.size && state?.ag?.duraklar) {
      const idx = state.ag.duraklar.findIndex((d) => String(d.kod) === kod);
      if (idx >= 0) {
        const dd = state.ag.desenDurak?.[idx] || [];
        for (let q = 0; q < dd.length; q += 2) {
          const p = state.ag.desenler?.[dd[q]];
          if (p?.hat) set.add(String(p.hat).trim());
        }
      }
    }
  }
  return [...set].sort(compareLineCodes);
}

export function formatPassingLinesPreview(lines, maxShow = 4) {
  const list = Array.isArray(lines) ? lines.filter(Boolean) : [];
  if (!list.length) return "";
  const shown = list.slice(0, maxShow).join(" · ");
  return list.length > maxShow ? `${shown} +${list.length - maxShow}` : shown;
}

export function inferAreaName(center, fallbackLabel = "") {
  if (!Core.gecerliKonum(center)) return fallbackLabel || t("nearby.thisArea");
  let best = null;
  let bestDist = Infinity;
  for (const area of ISTANBUL_AREAS) {
    const d = Core.mesafe(center, area);
    if (d < bestDist) {
      bestDist = d;
      best = area;
    }
  }
  if (best && bestDist <= 2800) return best.ad;
  return fallbackLabel || t("nearby.thisArea");
}

function insideBounds(bounds, lat, lon) {
  if (!bounds) return true;
  if (typeof bounds.contains === "function") return bounds.contains([lat, lon]);
  if (
    Number.isFinite(bounds.south) &&
    Number.isFinite(bounds.north) &&
    Number.isFinite(bounds.west) &&
    Number.isFinite(bounds.east)
  ) {
    return lat >= bounds.south && lat <= bounds.north && lon >= bounds.west && lon <= bounds.east;
  }
  return true;
}

/**
 * Collect transit stops (IETT bus/metrobus, Metro/Tram/Funicular, Marmaray, Vapur)
 * around any reference point or map bounds in Istanbul.
 */
export async function collectAreaStops(center, options = {}) {
  if (!Core.gecerliKonum(center)) return [];
  const {
    bounds = null,
    radiusM = 950,
    railRadiusM = 1500,
    limit = 20,
    state = null,
    includeTransitous = true,
  } = options;

  const [iettCatalog, trStops, metroIst, metroHat, mrIst, iskeleler] = await Promise.all([
    options.iettCatalog !== undefined ? Promise.resolve(options.iettCatalog) : loadIettStopCatalog(state),
    options.trStops !== undefined
      ? Promise.resolve(options.trStops)
      : includeTransitous && API.transitous?.yakinDuraklar
      ? API.transitous.yakinDuraklar(center.lat, center.lon, Math.min(1200, Math.max(650, radiusM))).catch(() => [])
      : Promise.resolve([]),
    options.metroIst !== undefined ? Promise.resolve(options.metroIst) : API.metro.istasyonlar().catch(() => []),
    options.metroHat !== undefined ? Promise.resolve(options.metroHat) : API.metro.hatlar().catch(() => []),
    options.mrIst !== undefined
      ? Promise.resolve(options.mrIst)
      : typeof API.marmaray?.istasyonlar === "function"
      ? API.marmaray.istasyonlar().catch(() => [])
      : Promise.resolve(API.marmaray?.istasyonlar || []),
    options.iskeleler !== undefined ? Promise.resolve(options.iskeleler) : API.iskeleler().catch(() => []),
  ]);

  const busStopsByCode = new Map();
  const busStopsList = [];

  // 1) IETT bus stops from catalog (fast bounding-box prefilter before Haversine)
  const effectiveBusRadius = bounds ? Math.max(radiusM, 2500) : radiusM;
  const latPad = effectiveBusRadius / 111000;
  const lonPad = effectiveBusRadius / (111000 * Math.max(0.2, Math.cos((center.lat * Math.PI) / 180)));

  for (const st of iettCatalog?.stops || []) {
    if (bounds) {
      if (!insideBounds(bounds, st.lat, st.lon)) continue;
    } else if (Math.abs(st.lat - center.lat) > latPad || Math.abs(st.lon - center.lon) > lonPad) {
      continue;
    }
    const m = Core.mesafe(center, st);
    if (!bounds && m > radiusM) continue;
    const hatlar = st.hatlar || [];
    const linesPreview = formatPassingLinesPreview(hatlar, 4);
    const item = {
      tur: "otobus",
      ad: st.ad,
      kod: st.kod,
      stopId: "",
      lat: st.lat,
      lon: st.lon,
      hatlar,
      m,
      alt: linesPreview || t("nav.otobus"),
      renk: "var(--mod-otobus)",
    };
    busStopsByCode.set(st.kod, item);
    busStopsList.push(item);
  }

  // 2) Merge Transitous stops (enriching stopId on matching IETT stops, adding uncatalogued stops)
  const extraStops = [];
  for (const st of trStops || []) {
    const lat = Number(st.lat);
    const lon = Number(st.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (bounds && !insideBounds(bounds, lat, lon)) continue;
    const m = Core.mesafe(center, { lat, lon });
    if (!bounds && m > Math.max(radiusM, 1200)) continue;

    const isFerry = st.modlar?.includes("FERRY");
    const kod = String(st.code || st.kod || "").trim();
    const stopId = String(st.stopId || st.id || "").trim();
    const ad = titleCaseTr(st.name || st.ad || t("common.stop"));

    if (!isFerry && kod && busStopsByCode.has(kod)) {
      const existing = busStopsByCode.get(kod);
      if (stopId && !existing.stopId) existing.stopId = stopId;
      continue;
    }

    if (!isFerry) {
      const normName = normalizeSearchText(ad);
      const nearMatch = busStopsList.find(
        (b) => !b.stopId && Core.mesafe(b, { lat, lon }) < 45 && normalizeSearchText(b.ad) === normName
      );
      if (nearMatch) {
        if (stopId) nearMatch.stopId = stopId;
        continue;
      }
    }

    extraStops.push({
      tur: isFerry ? "vapur" : "otobus",
      ad,
      kod,
      stopId,
      lat,
      lon,
      hatlar: kod ? getLinesForStop({ kod }, state, iettCatalog) : [],
      m,
      alt: t(isFerry ? "nav.vapur" : "nav.otobus"),
      renk: isFerry ? "var(--mod-vapur)" : "var(--mod-otobus)",
    });
  }

  // 3) Metro / Tram / Funicular / Cable Car
  const hatMap = new Map((metroHat || []).map((h) => [h.id, h]));
  for (const s of metroIst || []) {
    if (!Core.gecerliKonum(s)) continue;
    if (bounds && !insideBounds(bounds, s.lat, s.lon)) continue;
    const m = Core.mesafe(center, s);
    if (!bounds && m > railRadiusM) continue;
    const h = hatMap.get(s.hatId);
    extraStops.push({
      tur: "rayli",
      id: s.id,
      stopId: `metro:${s.id}`,
      hatId: s.hatId,
      ad: s.ad,
      hat: s.hat,
      lat: s.lat,
      lon: s.lon,
      m,
      alt: `${s.hat} · ${t("nav.rayli")}`,
      renk: h?.renk || "var(--mod-metro)",
    });
  }

  // 4) Marmaray
  for (const s of mrIst || []) {
    if (!Core.gecerliKonum(s)) continue;
    if (bounds && !insideBounds(bounds, s.lat, s.lon)) continue;
    const m = Core.mesafe(center, s);
    if (!bounds && m > railRadiusM) continue;
    extraStops.push({
      tur: "marmaray",
      id: "mr:" + s.ad,
      stopId: "mr:" + s.ad,
      idx: s.idx,
      ad: s.ad,
      hat: "MR",
      lat: s.lat,
      lon: s.lon,
      m,
      alt: "Marmaray",
      renk: "var(--mod-marmaray)",
    });
  }

  // 5) Vapur piers (deduplicate against Transitous FERRY stops within 80 m with similar name)
  const ferryTransitous = extraStops.filter((s) => s.tur === "vapur");
  for (const pier of iskeleler || []) {
    if (!Core.gecerliKonum(pier)) continue;
    if (bounds && !insideBounds(bounds, pier.lat, pier.lon)) continue;
    const m = Core.mesafe(center, pier);
    if (!bounds && m > railRadiusM) continue;
    const pierNorm = normalizeSearchText(pier.ad);
    const existingFerry = ferryTransitous.find(
      (f) => Core.mesafe(f, pier) < 100 && (normalizeSearchText(f.ad).includes(pierNorm) || pierNorm.includes(normalizeSearchText(f.ad)))
    );
    if (existingFerry) {
      existingFerry.op = pier.op || existingFerry.op || "Şehir Hatları";
      existingFerry.alt = existingFerry.op;
      continue;
    }
    extraStops.push({
      tur: "vapur",
      ad: pier.ad,
      hat: t("nav.vapur"),
      op: pier.op || "Şehir Hatları",
      lat: pier.lat,
      lon: pier.lon,
      m,
      alt: pier.op || "Şehir Hatları",
      renk: "var(--mod-vapur)",
    });
  }

  const all = [...busStopsList, ...extraStops];
  all.sort((a, b) => a.m - b.m);
  return limit > 0 ? all.slice(0, limit) : all;
}

/**
 * Search Istanbul districts/neighborhoods and transit stops (bus, rail, marmaray, ferry).
 * Pure scoring over provided datasets.
 */
export function searchAreasAndStops(query, options = {}) {
  const qNorm = normalizeSearchText(query);
  const qCompact = compactText(query);
  if (!qNorm) return { areas: [], stops: [], results: [] };

  const {
    iettCatalog = null,
    metroIst = [],
    metroHat = [],
    mrIst = [],
    iskeleler = [],
    maxAreas = 5,
    maxStops = 8,
  } = options;

  // 1) District / neighborhood matches
  const areaScored = [];
  for (const area of AREA_INDEX) {
    let score = 0;
    if (area._norm === qNorm || area._compact === qCompact) score = 100;
    else if (area._norm.startsWith(qNorm) || area._compact.startsWith(qCompact)) score = 85;
    else if (area._aliasNorms.some((a) => a === qNorm)) score = 82;
    else if (area._aliasNorms.some((a) => a.startsWith(qNorm) || a.includes(qNorm))) score = 70;
    else if (area._norm.includes(qNorm) || area._compact.includes(qCompact)) score = 62;
    else if (area._ilceNorm.startsWith(qNorm)) score = 50;
    if (score > 0) {
      areaScored.push({
        kind: "area",
        ad: area.ad,
        ilce: area.ilce,
        lat: area.lat,
        lon: area.lon,
        zoom: area.zoom || 15,
        alt: area.ilce === area.ad ? t("discovery.districtLabel") : `${area.ilce} · ${t("discovery.neighborhoodLabel")}`,
        score,
      });
    }
  }
  areaScored.sort((a, b) => b.score - a.score || a.ad.localeCompare(b.ad, "tr"));
  const areas = areaScored.slice(0, maxAreas);

  // 2) Stop matches across Metro, Marmaray, Vapur, and IETT bus stops
  const stopScored = [];
  const hatMap = new Map((metroHat || []).map((h) => [h.id, h]));

  for (const s of metroIst || []) {
    if (!Core.gecerliKonum(s)) continue;
    const norm = normalizeSearchText(s.ad);
    const comp = compactText(s.ad);
    const hatNorm = normalizeSearchText(s.hat);
    let score = 0;
    if (norm === qNorm || comp === qCompact) score = 96;
    else if (norm.startsWith(qNorm) || comp.startsWith(qCompact)) score = 80;
    else if (norm.includes(qNorm) || comp.includes(qCompact)) score = 64;
    else if (hatNorm === qNorm) score = 55;
    if (score > 0) {
      const h = hatMap.get(s.hatId);
      stopScored.push({
        kind: "stop",
        tur: "rayli",
        id: s.id,
        stopId: `metro:${s.id}`,
        hatId: s.hatId,
        hat: s.hat,
        ad: s.ad,
        lat: s.lat,
        lon: s.lon,
        alt: `${s.hat} · ${t("nav.rayli")}`,
        renk: h?.renk || "var(--mod-metro)",
        score,
      });
    }
  }

  for (const s of mrIst || []) {
    if (!Core.gecerliKonum(s)) continue;
    const norm = normalizeSearchText(s.ad);
    const comp = compactText(s.ad);
    let score = 0;
    if (norm === qNorm || comp === qCompact) score = 95;
    else if (norm.startsWith(qNorm) || comp.startsWith(qCompact)) score = 79;
    else if (norm.includes(qNorm) || comp.includes(qCompact)) score = 63;
    if (score > 0) {
      stopScored.push({
        kind: "stop",
        tur: "marmaray",
        id: "mr:" + s.ad,
        stopId: "mr:" + s.ad,
        idx: s.idx,
        hat: "MR",
        ad: s.ad,
        lat: s.lat,
        lon: s.lon,
        alt: "Marmaray",
        renk: "var(--mod-marmaray)",
        score,
      });
    }
  }

  for (const pier of iskeleler || []) {
    if (!Core.gecerliKonum(pier)) continue;
    const norm = normalizeSearchText(pier.ad);
    const comp = compactText(pier.ad);
    let score = 0;
    if (norm === qNorm || comp === qCompact) score = 94;
    else if (norm.startsWith(qNorm) || comp.startsWith(qCompact)) score = 78;
    else if (norm.includes(qNorm) || comp.includes(qCompact)) score = 62;
    if (score > 0) {
      stopScored.push({
        kind: "stop",
        tur: "vapur",
        ad: pier.ad,
        op: pier.op || "Şehir Hatları",
        lat: pier.lat,
        lon: pier.lon,
        alt: `${pier.op || "Şehir Hatları"} · ${t("nav.vapur")}`,
        renk: "var(--mod-vapur)",
        score,
      });
    }
  }

  for (const st of iettCatalog?.stops || []) {
    const codeMatch = st.kod === qCompact || (qCompact.length >= 4 && st.kod.startsWith(qCompact));
    const norm = st._norm || normalizeSearchText(st.ad);
    const comp = st._compact || compactText(st.ad);
    let score = 0;
    if (codeMatch) score = 98;
    else if (norm === qNorm || comp === qCompact) score = 92;
    else if (norm.startsWith(qNorm) || comp.startsWith(qCompact)) score = 76;
    else if (norm.includes(qNorm) || comp.includes(qCompact)) score = 58;
    if (score > 0) {
      const lineBoost = Math.min(8, (st.hatlar?.length || 0) * 0.5);
      const preview = formatPassingLinesPreview(st.hatlar, 4);
      stopScored.push({
        kind: "stop",
        tur: "otobus",
        kod: st.kod,
        stopId: "",
        ad: st.ad,
        lat: st.lat,
        lon: st.lon,
        hatlar: st.hatlar || [],
        alt: preview ? `${t("common.stopCode", { kod: st.kod })} · ${preview}` : t("common.stopCode", { kod: st.kod }),
        renk: "var(--mod-otobus)",
        score: score + lineBoost,
      });
    }
  }

  stopScored.sort((a, b) => b.score - a.score || a.ad.localeCompare(b.ad, "tr"));
  const stops = stopScored.slice(0, maxStops);

  // Merge: exact/prefix area match rises to the top so typing "Kadıköy", "Moda", "Üsküdar" opens the area first;
  // exact stop code or stop name without an exact area match rises to the top for stop queries.
  const results = [...areas, ...stops].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.kind !== b.kind) return a.kind === "area" ? -1 : 1;
    return a.ad.localeCompare(b.ad, "tr");
  });

  return { areas, stops, results: results.slice(0, maxAreas + maxStops) };
}

/**
 * Filter IETT service announcements relevant to a stop (by passing lines or stop name/code).
 */
export function filterStopAnnouncements(duyurular, stop, lines = []) {
  if (!Array.isArray(duyurular) || !duyurular.length) return [];
  const lineSet = new Set((lines || []).map((h) => String(h || "").trim().toUpperCase()).filter(Boolean));
  const stopNameNorm = normalizeSearchText(stop?.ad || "");
  const stopKod = String(stop?.kod || "").trim();
  const checkName = stopNameNorm.length >= 4;

  const out = [];
  const seen = new Set();
  for (const item of duyurular) {
    if (!item) continue;
    const hatKod = String(item.hatKod || item.hat || item.HATKODU || "").trim().toUpperCase();
    const mesaj = String(item.mesaj || item.MESAJ || "").trim();
    if (!mesaj) continue;
    const msgNorm = normalizeSearchText(mesaj);
    const matchesLine = Boolean(hatKod && lineSet.has(hatKod));
    const matchesStop =
      (stopKod && mesaj.includes(stopKod)) ||
      (checkName && msgNorm.includes(stopNameNorm));
    if (!matchesLine && !matchesStop) continue;
    const key = `${hatKod}|${mesaj}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      hat: hatKod,
      tip: String(item.tip || item.TIP || "").trim(),
      saat: String(item.saat || item.GUNCELLEME_SAATI || "").trim(),
      mesaj,
      matchesStop,
    });
  }
  // Stop-mentioning announcements first, then line announcements
  out.sort((a, b) => Number(b.matchesStop) - Number(a.matchesStop));
  return out;
}
