import { Core } from "./geo.js";
import { KV } from "./storage.js";

const DAY_MS = 86400e3;

export const ISTANBUL_BBOX = Object.freeze({
  minLat: 40.65,
  maxLat: 41.65,
  minLon: 27.95,
  maxLon: 29.95,
});

export const IBB_OPEN_DATA_LICENSE = Object.freeze({
  id: "ibb-license",
  ad: "İstanbul Büyükşehir Belediyesi Açık Veri Lisansı",
  url: "https://data.ibb.gov.tr/license",
  atifGerekli: true,
});

export const DOLUM_DEFAULT_MAX_AGE_DAYS = 400;
export const WIFI_DEFAULT_MAX_AGE_DAYS = 365;

/**
 * Parses a decimal coordinate that may use a Turkish comma decimal separator.
 * @param {unknown} value
 * @returns {number}
 */
export function parseCoordinate(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  if (value == null) return NaN;
  const cleaned = String(value).trim().replace(",", ".");
  if (!cleaned) return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

/**
 * Detects placeholder / low-precision coordinates such as "41,0" / "29,0".
 * @param {unknown} rawLat
 * @param {unknown} rawLon
 * @returns {boolean}
 */
export function isCoarseCoordinatePair(rawLat, rawLon) {
  const precision = (raw) => {
    const s = String(raw ?? "").trim().replace(",", ".");
    const parts = s.split(".");
    if (parts.length < 2) return 0;
    return parts[1].replace(/0+$/, "").length;
  };
  return precision(rawLat) < 2 && precision(rawLon) < 2;
}

/**
 * Checks whether a coordinate pair falls within Istanbul's geographic bounding box.
 * @param {number} lat
 * @param {number} lon
 * @returns {boolean}
 */
export function isValidIstanbulCoord(lat, lon) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= ISTANBUL_BBOX.minLat &&
    lat <= ISTANBUL_BBOX.maxLat &&
    lon >= ISTANBUL_BBOX.minLon &&
    lon <= ISTANBUL_BBOX.maxLon
  );
}

/**
 * Evaluates freshness / staleness of a dataset from an ISO date string.
 * @param {string | null | undefined} dateStr
 * @param {{ now?: number, maxAgeDays?: number }} [options]
 * @returns {{ durum: "fresh"|"stale"|"unknown", bayat: boolean, yasGun: number | null, maxYasGun: number, tarih: string | null }}
 */
export function evaluateFreshness(dateStr, { now = Date.now(), maxAgeDays = 365 } = {}) {
  const maxYasGun = Number.isFinite(maxAgeDays) && maxAgeDays > 0 ? maxAgeDays : 365;
  if (!dateStr || typeof dateStr !== "string") {
    return { durum: "unknown", bayat: false, yasGun: null, maxYasGun, tarih: null };
  }
  const ts = Date.parse(dateStr);
  if (!Number.isFinite(ts)) {
    return { durum: "unknown", bayat: false, yasGun: null, maxYasGun, tarih: null };
  }
  const yasGun = Math.max(0, Math.floor((now - ts) / DAY_MS));
  const bayat = yasGun > maxYasGun;
  return {
    durum: bayat ? "stale" : "fresh",
    bayat,
    yasGun,
    maxYasGun,
    tarih: new Date(ts).toISOString(),
  };
}

/**
 * Parses a single CSV line honoring double quotes and escaped quotes.
 * @param {string} line
 * @param {string} [sep=","]
 * @returns {string[]}
 */
export function parseCsvLine(line, sep = ",") {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/**
 * Parses a CSV document into an array of header-keyed objects.
 * @param {string} text
 * @returns {Array<Record<string, string>>}
 */
export function parseCsv(text) {
  if (typeof text !== "string" || !text.trim()) return [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const sep = lines[0].includes(";") && !lines[0].includes(",") ? ";" : ",";
  const headers = parseCsvLine(lines[0], sep).map((h) => h.trim().replace(/^\uFEFF/, ""));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i], sep);
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = (cols[c] ?? "").trim();
    }
    rows.push(obj);
  }
  return rows;
}

function roundCoord(n) {
  return Math.round(n * 1e5) / 1e5;
}

function cleanText(v) {
  return String(v ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTerminalId(v) {
  return cleanText(v).replace(/\.0$/, "");
}

/**
 * Normalizes and deduplicates Istanbulkart top-up (dolum) records across yearly IBB Open Data resources.
 * Newer resource years take precedence when multiple terminals share the same 5-decimal coordinate.
 * @param {Array<{ yil: number, resourceId?: string, guncelleme?: string, records: Array<object> }>} sources
 * @param {{ fetchedAt?: string, packageMeta?: object }} [options]
 */
export function mergeDolumSources(sources = [], { fetchedAt = new Date().toISOString(), packageMeta = null } = {}) {
  const sortedSources = [...(Array.isArray(sources) ? sources : [])].sort((a, b) => (b.yil || 0) - (a.yil || 0));
  const byCoord = new Map();
  const seenTerminals = new Set();

  let toplamHamKayit = 0;
  let gecerliTerminal = 0;
  let elenenKaba = 0;
  let elenenBbox = 0;
  let elenenGecersiz = 0;
  let yinelenenTerminal = 0;

  const kaynakOzeti = [];

  for (const src of sortedSources) {
    const records = Array.isArray(src?.records) ? src.records : [];
    toplamHamKayit += records.length;
    let srcValid = 0;

    for (const r of records) {
      if (!r || typeof r !== "object") {
        elenenGecersiz++;
        continue;
      }
      const rawLat = r.latitude ?? r.LATITUDE ?? r.lat;
      const rawLon = r.longitude ?? r.LONGITUDE ?? r.lon;
      const lat = parseCoordinate(rawLat);
      const lon = parseCoordinate(rawLon);

      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        elenenGecersiz++;
        continue;
      }
      if (isCoarseCoordinatePair(rawLat, rawLon)) {
        elenenKaba++;
        continue;
      }
      if (!isValidIstanbulCoord(lat, lon)) {
        elenenBbox++;
        continue;
      }

      const terminalId = normalizeTerminalId(r.terminal_id ?? r.TERMINAL_ID ?? r.id ?? "");
      if (terminalId) {
        if (seenTerminals.has(terminalId)) {
          yinelenenTerminal++;
          continue;
        }
        seenTerminals.add(terminalId);
      }

      gecerliTerminal++;
      srcValid++;

      const rLat = roundCoord(lat);
      const rLon = roundCoord(lon);
      const coordKey = `${rLat.toFixed(5)},${rLon.toFixed(5)}`;
      const ilce = cleanText(r.town_id ?? r.COUNTY_NAME ?? r.ilce ?? "");
      const adres = cleanText(r.ADDRESS ?? r.ADRESS ?? r.adres ?? "");
      const tip = cleanText(r.terminal_subtype_definition_desc_cd ?? r.tip ?? "") || "DOLUM_NOKTASI";
      const insertDt = cleanText(r.insert_dt ?? r.sonKayitTarihi ?? "");
      const yil = Number(src.yil) || 0;

      const existing = byCoord.get(coordKey);
      if (!existing) {
        byCoord.set(coordKey, {
          id: terminalId || `coord:${coordKey}`,
          tip,
          ilce,
          ...(adres ? { adres } : {}),
          lat: rLat,
          lon: rLon,
          adet: 1,
          yil,
          ...(insertDt ? { sonKayit: insertDt.slice(0, 10) } : {}),
        });
      } else {
        existing.adet += 1;
        if (existing.tip === "DOLUM_NOKTASI" && tip !== "DOLUM_NOKTASI") existing.tip = tip;
        if (!existing.ilce && ilce) existing.ilce = ilce;
        if (!existing.adres && adres) existing.adres = adres;
        if (yil > existing.yil) existing.yil = yil;
        if (insertDt && (!existing.sonKayit || insertDt.slice(0, 10) > existing.sonKayit)) {
          existing.sonKayit = insertDt.slice(0, 10);
        }
      }
    }

    kaynakOzeti.push({
      yil: src.yil || null,
      resourceId: src.resourceId || null,
      guncelleme: src.guncelleme || null,
      hamKayit: records.length,
      gecerliKayit: srcValid,
    });
  }

  const noktalar = [...byCoord.values()].sort((a, b) => (b.yil - a.yil) || a.ilce.localeCompare(b.ilce, "tr") || a.lat - b.lat);
  const guncellemeTarihi =
    packageMeta?.metadata_modified ||
    kaynakOzeti.map((k) => k.guncelleme).filter(Boolean).sort().at(-1) ||
    null;

  return {
    meta: {
      katman: "dolum-noktalari",
      kaynak: "İBB Açık Veri Portalı — BELBİM A.Ş. (istanbulkart-dolum-merkezi-bilgileri)",
      kaynakUrl: "https://data.ibb.gov.tr/dataset/istanbulkart-dolum-merkezi-bilgileri",
      lisans: IBB_OPEN_DATA_LICENSE,
      guncellemeTarihi,
      olusturmaTarihi: fetchedAt,
      maxYasGun: DOLUM_DEFAULT_MAX_AGE_DAYS,
      kaynaklar: kaynakOzeti,
      kapsam: {
        toplamHamKayit,
        gecerliTerminal,
        tekilKonum: noktalar.length,
        yinelenenTerminal,
        elenenKabaKoordinat: elenenKaba,
        elenenBboxDisi: elenenBbox,
        elenenGecersiz,
      },
    },
    noktalar,
  };
}

/**
 * Normalizes IBB Wi-Fi location records, separating fixed map points from (0,0) mobile hotspots.
 * @param {Array<object>} records
 * @param {{ fetchedAt?: string, guncellemeTarihi?: string | null, resourceId?: string | null, resourceUrl?: string | null }} [options]
 */
export function normalizeWifiRecords(
  records = [],
  { fetchedAt = new Date().toISOString(), guncellemeTarihi = null, resourceId = null, resourceUrl = null } = {}
) {
  const list = Array.isArray(records) ? records : [];
  const byKey = new Map();
  const grupSayilari = Object.create(null);

  let mobilKoordinatsiz = 0;
  let gecersizKoordinat = 0;
  let sabitGecerli = 0;

  for (const r of list) {
    if (!r || typeof r !== "object") {
      gecersizKoordinat++;
      continue;
    }
    const grup = cleanText(r.location_group ?? r.grup ?? "Diğer") || "Diğer";
    const tip = cleanText(r.location_type ?? r.tip ?? "");
    const kod = cleanText(r.location_code ?? r.kod ?? r.ad ?? "");
    const lokasyon = cleanText(r.location ?? r.ilce ?? "");
    grupSayilari[grup] = (grupSayilari[grup] || 0) + 1;

    const lat = parseCoordinate(r.latitude ?? r.LATITUDE ?? r.lat);
    const lon = parseCoordinate(r.longitude ?? r.LONGITUDE ?? r.lon);

    if (lat === 0 && lon === 0) {
      mobilKoordinatsiz++;
      continue;
    }
    if (!isValidIstanbulCoord(lat, lon)) {
      gecersizKoordinat++;
      continue;
    }

    sabitGecerli++;
    const rLat = roundCoord(lat);
    const rLon = roundCoord(lon);
    const key = kod ? `k:${kod}` : `c:${rLat.toFixed(5)},${rLon.toFixed(5)}`;
    if (!byKey.has(key)) {
      byKey.set(key, {
        id: kod || `wifi:${rLat.toFixed(5)},${rLon.toFixed(5)}`,
        ad: kod || lokasyon || tip || "İBB Wi-Fi",
        grup,
        tip,
        ilce: lokasyon,
        lat: rLat,
        lon: rLon,
      });
    }
  }

  const noktalar = [...byKey.values()].sort((a, b) => a.grup.localeCompare(b.grup, "tr") || a.ad.localeCompare(b.ad, "tr"));

  return {
    meta: {
      katman: "ibb-wifi",
      kaynak: "İBB Açık Veri Portalı — Bilgi İşlem Daire Başkanlığı (ibb-wi-fi-lokasyon)",
      kaynakUrl: "https://data.ibb.gov.tr/dataset/ibb-wi-fi-lokasyon",
      resourceId,
      resourceUrl,
      lisans: IBB_OPEN_DATA_LICENSE,
      guncellemeTarihi,
      olusturmaTarihi: fetchedAt,
      maxYasGun: WIFI_DEFAULT_MAX_AGE_DAYS,
      kapsam: {
        toplamHamKayit: list.length,
        sabitKonumlu: noktalar.length,
        sabitGecerliKayit: sabitGecerli,
        mobilKoordinatsiz,
        gecersizKoordinat,
        gruplar: grupSayilari,
      },
    },
    noktalar,
  };
}

function validatePointDataset(raw, { katman, defaultMaxAgeDays, now = Date.now(), maxAgeDays } = {}) {
  const warnings = [];
  if (raw == null) {
    return {
      ok: false,
      status: "missing",
      noktalar: [],
      meta: null,
      freshness: evaluateFreshness(null, { now, maxAgeDays: maxAgeDays ?? defaultMaxAgeDays }),
      warnings: ["missing_data"],
      error: `${katman} verisi bulunamadı.`,
    };
  }
  if (typeof raw !== "object" || Array.isArray(raw) || !Array.isArray(raw.noktalar)) {
    return {
      ok: false,
      status: "corrupt",
      noktalar: [],
      meta: null,
      freshness: evaluateFreshness(null, { now, maxAgeDays: maxAgeDays ?? defaultMaxAgeDays }),
      warnings: ["corrupt_data"],
      error: `${katman} verisi bozuk veya beklenen şemaya uymuyor.`,
    };
  }

  const validPoints = [];
  let dropped = 0;
  for (const item of raw.noktalar) {
    if (!item || typeof item !== "object") {
      dropped++;
      continue;
    }
    const lat = parseCoordinate(item.lat);
    const lon = parseCoordinate(item.lon);
    if (!isValidIstanbulCoord(lat, lon)) {
      dropped++;
      continue;
    }
    validPoints.push({ ...item, lat, lon });
  }

  if (dropped > 0) warnings.push(`dropped_invalid_points:${dropped}`);
  if (!validPoints.length) {
    warnings.push("empty_dataset");
    return {
      ok: false,
      status: "missing",
      noktalar: [],
      meta: raw.meta || null,
      freshness: evaluateFreshness(raw.meta?.guncellemeTarihi, {
        now,
        maxAgeDays: maxAgeDays ?? raw.meta?.maxYasGun ?? defaultMaxAgeDays,
      }),
      warnings,
      error: `${katman} içinde geçerli konumlu kayıt yok.`,
    };
  }

  const effectiveMaxAge = maxAgeDays ?? raw.meta?.maxYasGun ?? defaultMaxAgeDays;
  const freshness = evaluateFreshness(raw.meta?.guncellemeTarihi, { now, maxAgeDays: effectiveMaxAge });
  if (freshness.bayat) warnings.push("stale_data");
  else if (freshness.durum === "unknown") warnings.push("unknown_freshness");

  return {
    ok: true,
    status: freshness.bayat ? "stale" : "ok",
    noktalar: validPoints,
    meta: raw.meta || null,
    freshness,
    warnings,
    error: null,
  };
}

export function validateDolumDataset(raw, options = {}) {
  return validatePointDataset(raw, {
    katman: "dolum-noktalari",
    defaultMaxAgeDays: DOLUM_DEFAULT_MAX_AGE_DAYS,
    ...options,
  });
}

export function validateWifiDataset(raw, options = {}) {
  return validatePointDataset(raw, {
    katman: "ibb-wifi",
    defaultMaxAgeDays: WIFI_DEFAULT_MAX_AGE_DAYS,
    ...options,
  });
}

/**
 * Finds points within `maxM` meters of `origin`, sorted by distance ascending.
 * @param {Array<{ lat: number, lon: number }>} points
 * @param {{ lat: number, lon: number }} origin
 * @param {{ maxM?: number, limit?: number, filter?: (item: any) => boolean }} [options]
 */
export function queryNearbyPoints(points, origin, { maxM = 1500, limit = 25, filter } = {}) {
  if (!Array.isArray(points) || !Core.gecerliKonum(origin)) return [];
  const radLimit = Number.isFinite(maxM) && maxM > 0 ? maxM : 1500;
  const maxCount = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 25;
  const out = [];
  for (const p of points) {
    if (!Core.gecerliKonum(p)) continue;
    if (filter && !filter(p)) continue;
    const metre = Math.round(Core.mesafe(origin, p));
    if (metre <= radLimit) out.push({ ...p, metre });
  }
  out.sort((a, b) => a.metre - b.metre);
  return out.slice(0, maxCount);
}

/**
 * Creates stateful cached loaders for static/remote open-data point layers.
 * @param {{ fetcher?: (relPath: string) => Promise<any>, kv?: { get: Function, set: Function } }} [deps]
 */
export function createOpenDataClient({ fetcher, kv = KV } = {}) {
  const mem = new Map();

  async function defaultFetcher(relPath) {
    if (typeof fetch !== "function" || typeof window === "undefined") return null;
    const res = await fetch("./data/" + relPath);
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status} (${relPath})`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  const readJson = fetcher || defaultFetcher;

  async function loadLayer(cacheKey, relPath, validator, { force = false, now = Date.now(), maxAgeDays } = {}) {
    if (!force && mem.has(cacheKey)) {
      const cached = mem.get(cacheKey);
      return validator(cached, { now, maxAgeDays });
    }

    try {
      const raw = await readJson(relPath);
      if (raw != null) {
        const res = validator(raw, { now, maxAgeDays });
        if (res.ok) {
          mem.set(cacheKey, raw);
          try {
            kv?.set?.(cacheKey, raw);
          } catch {}
        }
        return res;
      }
    } catch (err) {
      // Fall back to KV cache if a previous valid snapshot exists
      try {
        const fallback = await kv?.get?.(cacheKey);
        if (fallback != null) {
          const res = validator(fallback, { now, maxAgeDays });
          if (res.ok) {
            return {
              ...res,
              warnings: [...new Set([...res.warnings, "source_error_kv_fallback"])],
              error: String(err?.message || err),
            };
          }
        }
      } catch {}
      return {
        ok: false,
        status: "source_error",
        noktalar: [],
        meta: null,
        freshness: evaluateFreshness(null, { now, maxAgeDays }),
        warnings: ["source_error"],
        error: String(err?.message || err),
      };
    }

    // Null response: try KV fallback before reporting missing
    try {
      const fallback = await kv?.get?.(cacheKey);
      if (fallback != null) {
        const res = validator(fallback, { now, maxAgeDays });
        if (res.ok) {
          return { ...res, warnings: [...new Set([...res.warnings, "kv_fallback"])] };
        }
      }
    } catch {}

    return validator(null, { now, maxAgeDays });
  }

  return {
    dolumNoktalari: (opts = {}) => loadLayer("opendata.dolum.v1", "dolum-noktalari.json", validateDolumDataset, opts),
    ibbWifi: (opts = {}) => loadLayer("opendata.wifi.v1", "ibb-wifi.json", validateWifiDataset, opts),
    async yakinDolum(pt, opts = {}) {
      const ds = await loadLayer("opendata.dolum.v1", "dolum-noktalari.json", validateDolumDataset, opts);
      return { ...ds, noktalar: queryNearbyPoints(ds.noktalar, pt, opts) };
    },
    async yakinWifi(pt, opts = {}) {
      const ds = await loadLayer("opendata.wifi.v1", "ibb-wifi.json", validateWifiDataset, opts);
      return { ...ds, noktalar: queryNearbyPoints(ds.noktalar, pt, opts) };
    },
    clearCache() {
      mem.clear();
    },
  };
}

export const OpenData = createOpenDataClient();
