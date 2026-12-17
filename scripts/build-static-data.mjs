import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  IBB_OPEN_DATA_LICENSE,
  mergeDolumSources,
  normalizeWifiRecords,
  parseCsv,
  validateDolumDataset,
  validateWifiDataset,
} from "../src/core/openData.js";
import {
  DEFAULT_TARIFE,
  TARIFE_KAYNAKLARI,
  mergeVerifiedTarife,
  parseMetroTicketPriceResponse,
  parseSehirHatlariTarifeHtml,
  validateTarife,
} from "../src/core/fareData.js";
import { computeIettStopDirections } from "../src/core/stopDirection.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const defaultDataDir = path.join(root, "public", "data");

const IETT = "https://api.ibb.gov.tr/iett";
const VAPUR = "https://sehirhatlari.istanbul";
const ISPARK = "https://api.ibb.gov.tr/ispark/Park";
const CKAN_BASE = "https://data.ibb.gov.tr/api/3/action";
const UA = "Mozilla/5.0 (Linux; Android 14; Mobile) IstanbulUlasim/5.0";

const DOLUM_PACKAGE_ID = "istanbulkart-dolum-merkezi-bilgileri";
const WIFI_PACKAGE_ID = "ibb-wi-fi-lokasyon";
const DOLUM_INCLUDED_YEARS = [2025, 2024, 2023];

async function fetchWithTimeout(fetchImpl, url, options = {}, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      ...options,
      headers: { "User-Agent": UA, ...(options.headers || {}) },
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function soap(p, method, params = {}, fetchImpl = fetch) {
  const inner = Object.entries(params)
    .map(([k, v]) => `<${k}>${String(v).replace(/[<>&]/g, "")}</${k}>`)
    .join("");
  const body =
    '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    `<soap:Body><${method} xmlns="http://tempuri.org/">${inner}</${method}></soap:Body></soap:Envelope>`;
  const r = await fetchWithTimeout(
    fetchImpl,
    IETT + p,
    {
      method: "POST",
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        SOAPAction: `"http://tempuri.org/${method}"`,
      },
      body,
    },
    25000
  );
  // 429/502 gibi hata yanıtları boş veri sayılmasın: çağıran yeniden dener ya da hatali'ya yazar.
  if (!r.ok) throw new Error(`İETT ${method} HTTP ${r.status}`);
  const text = await r.text();
  const m = new RegExp(`<${method}Result[^>]*>([\\s\\S]*?)</${method}Result>`, "i").exec(text);
  return m ? m[1] : "";
}

function decodeHtml(s) {
  return String(s || "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function stripTags(s) {
  return decodeHtml(String(s || "").replace(/<[^>]*>/g, " "));
}

function dkVal(s) {
  const m = /(\d{1,2})[:.](\d{2})/.exec(s || "");
  if (!m) return null;
  let v = +m[1] * 60 + +m[2];
  if (+m[1] < 4) v += 1440;
  return v;
}

async function fetchCkanJson(fetchImpl, action, params = {}) {
  const qs = new URLSearchParams(params).toString();
  const url = `${CKAN_BASE}/${action}?${qs}`;
  const res = await fetchWithTimeout(fetchImpl, url, { method: "GET" }, 30000);
  if (!res.ok) throw new Error(`CKAN ${action} HTTP ${res.status}`);
  const json = await res.json();
  if (!json?.success || !json?.result) {
    throw new Error(`CKAN ${action} başarısız yanıt döndürdü`);
  }
  return json.result;
}

async function fetchDatastoreAll(fetchImpl, resourceId, pageSize = 10000) {
  const records = [];
  let offset = 0;
  let total = Infinity;
  while (offset < total) {
    const result = await fetchCkanJson(fetchImpl, "datastore_search", {
      resource_id: resourceId,
      limit: String(pageSize),
      offset: String(offset),
    });
    const batch = Array.isArray(result.records) ? result.records : [];
    total = Number.isFinite(result.total) ? result.total : batch.length;
    records.push(...batch);
    if (!batch.length) break;
    offset += batch.length;
  }
  return records;
}

function extractResourceYear(resource) {
  const text = `${resource?.name || ""} ${resource?.url || ""}`;
  const m = /\b(202[0-9])\b/.exec(text);
  return m ? Number(m[1]) : 0;
}

/**
 * Fetches and normalizes Istanbulkart top-up points from İBB Open Data (BELBİM).
 */
export async function buildDolumData({ fetchImpl = fetch, now = Date.now(), years = DOLUM_INCLUDED_YEARS } = {}) {
  const fetchedAt = new Date(now).toISOString();
  const pkg = await fetchCkanJson(fetchImpl, "package_show", { id: DOLUM_PACKAGE_ID });
  const resources = Array.isArray(pkg.resources) ? pkg.resources : [];
  const wantedYears = new Set(years);

  const selected = resources
    .filter((r) => r?.datastore_active && wantedYears.has(extractResourceYear(r)))
    .sort((a, b) => extractResourceYear(b) - extractResourceYear(a));

  if (!selected.length) {
    throw new Error("İBB Açık Veri dolum paketinde uygun datastore kaynağı bulunamadı.");
  }

  const sources = [];
  const errors = [];
  for (const rs of selected) {
    const yil = extractResourceYear(rs);
    try {
      const records = await fetchDatastoreAll(fetchImpl, rs.id, 10000);
      sources.push({
        yil,
        resourceId: rs.id,
        guncelleme: rs.last_modified || rs.created || null,
        records,
      });
    } catch (err) {
      errors.push({ yil, resourceId: rs.id, error: String(err?.message || err) });
    }
  }

  if (!sources.length) {
    throw new Error(`Dolum kaynakları alınamadı: ${errors.map((e) => e.error).join("; ")}`);
  }

  const payload = mergeDolumSources(sources, { fetchedAt, packageMeta: pkg });
  if (errors.length) {
    payload.meta.kismiHatalar = errors;
  }
  const validation = validateDolumDataset(payload, { now });
  if (!validation.ok) {
    throw new Error(validation.error || "Dolum veri doğrulaması başarısız.");
  }

  return { payload, validation };
}

/**
 * Fetches and normalizes İBB Wi-Fi fixed hotspot locations from İBB Open Data.
 */
export async function buildWifiData({ fetchImpl = fetch, now = Date.now() } = {}) {
  const fetchedAt = new Date(now).toISOString();
  const pkg = await fetchCkanJson(fetchImpl, "package_show", { id: WIFI_PACKAGE_ID });
  const resource = (pkg.resources || []).find((r) => r?.url || r?.datastore_active);
  if (!resource) {
    throw new Error("İBB Açık Veri Wi-Fi paketinde kaynak bulunamadı.");
  }

  let records = null;
  if (resource.url && String(resource.format || "").toUpperCase() === "CSV") {
    try {
      const res = await fetchWithTimeout(fetchImpl, resource.url, { method: "GET" }, 30000);
      if (res.ok) {
        records = parseCsv(await res.text());
      }
    } catch {
      records = null;
    }
  }
  if (!records || !records.length) {
    if (!resource.datastore_active) {
      throw new Error("İBB Wi-Fi CSV indirilemedi ve datastore aktif değil.");
    }
    records = await fetchDatastoreAll(fetchImpl, resource.id, 5000);
  }

  const payload = normalizeWifiRecords(records, {
    fetchedAt,
    guncellemeTarihi: resource.last_modified || pkg.metadata_modified || null,
    resourceId: resource.id || null,
    resourceUrl: resource.url || null,
  });

  const validation = validateWifiDataset(payload, { now });
  if (!validation.ok) {
    throw new Error(validation.error || "İBB Wi-Fi veri doğrulaması başarısız.");
  }

  return { payload, validation };
}

/**
 * Fetches and merges authoritative fare sources (Metro Istanbul live API, Şehir Hatları live HTML,
 * IETT notice verification, TCDD Marmaray reachability probe).
 */
export async function buildTarifeData({ fetchImpl = fetch, now = Date.now(), probeMarmaray = false } = {}) {
  const fetchedAt = new Date(now).toISOString();
  const sourceReports = [];
  let metroApi = null;
  let sehirHatlari = null;

  // 1) Metro Istanbul live Ticket Price API
  try {
    const res = await fetchWithTimeout(fetchImpl, TARIFE_KAYNAKLARI.metroApi.url, { method: "GET" }, 15000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = parseMetroTicketPriceResponse(await res.json());
    if (!parsed) throw new Error("Beklenen bilet fiyat yapısı ayrıştırılamadı");
    metroApi = parsed;
    sourceReports.push({
      id: "metro-api",
      ad: TARIFE_KAYNAKLARI.metroApi.ad,
      url: TARIFE_KAYNAKLARI.metroApi.url,
      erisim: "ok",
      dogrulandi: true,
      lisans: IBB_OPEN_DATA_LICENSE.id,
      guncelleme: fetchedAt,
      kapsam: "Anonim İstanbulkart, Mavi Kart aylık abonman ve elektronik bilet fiyatları",
    });
  } catch (err) {
    sourceReports.push({
      id: "metro-api",
      ad: TARIFE_KAYNAKLARI.metroApi.ad,
      url: TARIFE_KAYNAKLARI.metroApi.url,
      erisim: "source_error",
      dogrulandi: false,
      lisans: IBB_OPEN_DATA_LICENSE.id,
      hata: String(err?.message || err),
      kapsam: "Canlı API erişilemedi; doğrulanmış 2026-07-20 tabanı korundu",
    });
  }

  // 2) Şehir Hatları live HTML tariff table
  try {
    const res = await fetchWithTimeout(fetchImpl, TARIFE_KAYNAKLARI.sehirHatlari.url, { method: "GET" }, 15000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = parseSehirHatlariTarifeHtml(await res.text());
    if (!parsed) throw new Error("Şehir Hatları tarife tablosu ayrıştırılamadı");
    sehirHatlari = parsed;
    sourceReports.push({
      id: "sehir-hatlari",
      ad: TARIFE_KAYNAKLARI.sehirHatlari.ad,
      url: TARIFE_KAYNAKLARI.sehirHatlari.url,
      erisim: "ok",
      dogrulandi: true,
      lisans: TARIFE_KAYNAKLARI.sehirHatlari.lisans,
      guncelleme: fetchedAt,
      kapsam: `${parsed.hatlar.length} vapur hattı ve ${parsed.aktarma.length} aktarma kademesi`,
    });
  } catch (err) {
    sourceReports.push({
      id: "sehir-hatlari",
      ad: TARIFE_KAYNAKLARI.sehirHatlari.ad,
      url: TARIFE_KAYNAKLARI.sehirHatlari.url,
      erisim: "source_error",
      dogrulandi: false,
      lisans: TARIFE_KAYNAKLARI.sehirHatlari.lisans,
      hata: String(err?.message || err),
      kapsam: "Canlı HTML erişilemedi; doğrulanmış 2026-07-20 tabanı korundu",
    });
  }

  // 3) IETT official tariff page (notice image — non-tabular HTML; verified manually from 813 sayılı karar)
  sourceReports.push({
    id: "iett-tarife",
    ad: TARIFE_KAYNAKLARI.iett.ad,
    url: TARIFE_KAYNAKLARI.iett.url,
    erisim: "verified_notice_image",
    dogrulandi: true,
    lisans: TARIFE_KAYNAKLARI.iett.lisans,
    guncelleme: DEFAULT_TARIFE.meta.yururlukTarihi,
    kapsam: "17.07.2026 / 813 sayılı Meclis Kararı (20.07.2026 yürürlük): taban, 1-5 aktarma, Mavi Kart, Metrobüs 9 kademe ve iade kuralları",
  });

  // 4) TCDD Taşımacılık Marmaray (cookie/302 gate — never bypass; mark honestly)
  let marmarayStatus = "blocked_302_cookie_timeout";
  let marmarayError = "TCDD marmaray-ucretlendirme otomatik erişimde HTTP 302 oturum yönlendirmesi/zaman aşımı veriyor.";
  if (probeMarmaray) {
    try {
      const r = await fetchWithTimeout(
        fetchImpl,
        TARIFE_KAYNAKLARI.marmaray.url,
        { method: "GET", redirect: "manual" },
        8000
      );
      marmarayStatus = r.status === 302 ? "blocked_302_cookie" : `http_${r.status}`;
      marmarayError = `TCDD yanıtı HTTP ${r.status} (otomatik doğrulanamadı).`;
    } catch (err) {
      marmarayStatus = "timeout_or_error";
      marmarayError = String(err?.message || err);
    }
  }
  sourceReports.push({
    id: "tcdd-marmaray",
    ad: TARIFE_KAYNAKLARI.marmaray.ad,
    url: TARIFE_KAYNAKLARI.marmaray.url,
    erisim: marmarayStatus,
    dogrulandi: false,
    lisans: TARIFE_KAYNAKLARI.marmaray.lisans,
    hata: marmarayError,
    kapsam: "6 kademeli çıkış iade modeli aktif; güncel TCDD TL tutarları birincil kaynaktan doğrulanamadı",
  });

  if (!metroApi && !sehirHatlari) {
    throw new Error("Hiçbir canlı yetkili tarife kaynağına (Metro API / Şehir Hatları) ulaşılamadı.");
  }

  const payload = mergeVerifiedTarife({
    metroApi,
    sehirHatlari,
    baseTarife: DEFAULT_TARIFE,
    fetchedAt,
    sourceReports,
  });

  const validation = validateTarife(payload, { now, allowFallback: false });
  if (!validation.ok) {
    throw new Error(validation.error || "Tarife veri doğrulaması başarısız.");
  }

  return { payload, validation };
}

/**
 * Atomically writes validated JSON artifacts into `outDir`.
 * If validation fails for a file, any existing file on disk is preserved untouched.
 * @param {string} outDir
 * @param {Record<string, any>} artifacts
 * @param {Record<string, (data: any) => { ok: boolean, error?: string | null }>} [validators]
 */
export function writeValidatedArtifacts(outDir, artifacts, validators = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  const results = {};

  for (const [filename, data] of Object.entries(artifacts)) {
    const validator = validators[filename];
    if (validator) {
      const check = validator(data);
      if (!check?.ok) {
        results[filename] = { written: false, error: check?.error || "Doğrulama başarısız" };
        continue;
      }
    }
    const serialized = JSON.stringify(data);
    if (!serialized || serialized.length < 2) {
      results[filename] = { written: false, error: "Boş JSON çıktısı" };
      continue;
    }
    const targetPath = path.join(outDir, filename);
    const tmpPath = path.join(outDir, `.${filename}.${process.pid}.${Date.now()}.tmp`);
    try {
      fs.writeFileSync(tmpPath, serialized, "utf8");
      fs.renameSync(tmpPath, targetPath);
      results[filename] = { written: true, bytes: Buffer.byteLength(serialized, "utf8") };
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {}
      results[filename] = { written: false, error: String(err?.message || err) };
    }
  }

  return results;
}

async function buildLegacyTransitLayers(outDir, fetchImpl = fetch) {
  console.log("1. Fetching İETT hatlar & duyurular...");
  const hatlarRaw = JSON.parse(
    (await soap("/UlasimAnaVeri/HatDurakGuzergah.asmx", "GetHat_json", { HatKodu: "" }, fetchImpl)) || "[]"
  );
  const hatlar = hatlarRaw.map((h) => ({
    kod: h.SHATKODU,
    ad: h.SHATADI,
    tarife: h.TARIFE,
    km: h.HAT_UZUNLUGU,
    dk: h.SEFER_SURESI,
  }));
  writeValidatedArtifacts(outDir, { "iett-hatlar.json": hatlar }, {
    "iett-hatlar.json": (d) => ({ ok: Array.isArray(d) && d.length > 0, error: "İETT hat listesi boş" }),
  });
  console.log(`   -> ${hatlar.length} lines`);

  let duyurular = [];
  try {
    const dRaw = JSON.parse(
      (await soap("/UlasimDinamikVeri/Duyurular.asmx", "GetDuyurular_json", {}, fetchImpl)) || "[]"
    );
    duyurular = dRaw.map((d) => ({
      hat: String(d.HATKODU || "").trim(),
      hatKod: String(d.HATKODU || "").trim(),
      hatAdi: String(d.HAT || "").trim(),
      tip: String(d.TIP || "Duyuru").trim(),
      saat: String(d.GUNCELLEME_SAATI || "").trim(),
      mesaj: String(d.MESAJ || "").trim(),
    }));
  } catch {}
  writeValidatedArtifacts(outDir, { "iett-duyurular.json": duyurular });
  console.log(`   -> ${duyurular.length} announcements`);

  console.log("2. Fetching full İETT bus stop network (DurakDetay_GYY)...");
  const ob = { duraklar: {}, hatlar: [], zaman: Date.now() };
  let hi = 0;
  let hDone = 0;
  async function agWorker() {
    while (hi < hatlar.length) {
      const h = hatlar[hi++];
      try {
        const xml = await soap("/ibb/ibb.asmx", "DurakDetay_GYY", { hat_kodu: h.kod }, fetchImpl);
        const yon = {};
        const rows = [];
        const tableRe = /<Table>([\s\S]*?)<\/Table>/g;
        let tm;
        while ((tm = tableRe.exec(xml))) {
          const block = tm[1];
          const tag = (name) => {
            const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(block);
            return m ? decodeHtml(m[1]) : "";
          };
          const d = {
            sira: +tag("SIRANO"),
            kod: tag("DURAKKODU"),
            ad: tag("DURAKADI"),
            lat: +tag("YKOORDINATI"),
            lon: +tag("XKOORDINATI"),
            yon: tag("YON"),
          };
          if (!isFinite(d.lat) || !isFinite(d.lon) || !d.kod) continue;
          rows.push(d);
        }
        const byYon = {};
        for (const r of rows) (byYon[r.yon] ||= []).push(r);
        for (const [y, list] of Object.entries(byYon)) {
          list.sort((a, b) => a.sira - b.sira);
          yon[y] = list.map((d) => {
            ob.duraklar[d.kod] = [Math.round(d.lat * 1e5) / 1e5, Math.round(d.lon * 1e5) / 1e5, d.ad];
            return d.kod;
          });
        }
        if (Object.keys(yon).length) {
          ob.hatlar.push({ kod: h.kod, mb: /METROBÜS/i.test(h.tarife || ""), yon });
        }
      } catch {}
      hDone++;
      if (hDone % 150 === 0 || hDone === hatlar.length) {
        console.log(`   -> ${hDone}/${hatlar.length} lines`);
      }
    }
  }
  await Promise.all(Array.from({ length: 30 }, agWorker));
  const iettStopYon = await fetchIettStopDirectionsMap(fetchImpl).catch(() => null);
  const { yonler, stats } = computeIettStopDirections(ob, { hatlarMeta: hatlar, iettStopYon });
  ob.yonler = yonler;
  ob.yonMeta = { generatedAt: new Date().toISOString(), ...stats };
  writeValidatedArtifacts(outDir, { "iett-ag.json": ob }, {
    "iett-ag.json": (d) => ({
      ok: Array.isArray(d?.hatlar) && d.hatlar.length > 0 && d?.yonler && Object.keys(d.yonler).length > 0,
      error: "İETT ağı veya yön verisi boş",
    }),
  });
  console.log(
    `   -> Saved iett-ag.json (${ob.hatlar.length} lines, ${Object.keys(ob.duraklar).length} stops, ${stats.resolved}/${stats.total} directions [${stats.coveragePct}%])`
  );

  console.log("4. Fetching Şehir Hatları (Vapur) schedules...");
  const vHtml = await (await fetchWithTimeout(fetchImpl, VAPUR + "/tr/seferler")).text();
  const seenV = new Set();
  const vHatlar = [];
  const linkRe = /<a[^>]+href="([^"]*\/seferler\/ic-hatlar\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let lm;
  while ((lm = linkRe.exec(vHtml))) {
    const href = lm[1];
    const parca = href.split("/").filter(Boolean);
    if (parca.length < 5 || seenV.has(href)) continue;
    seenV.add(href);
    const grup =
      {
        "istanbul-ici-hatlar": "İstanbul İçi",
        "bogaz-hatlari": "Boğaz",
        "adalar-hatlari": "Adalar",
      }[parca[3]] || "Diğer";
    vHatlar.push({ ad: stripTags(lm[2]), url: VAPUR + href, grup });
  }
  const vTarifeler = {};
  let vi = 0;
  async function vapurWorker() {
    while (vi < vHatlar.length) {
      const h = vHatlar[vi++];
      try {
        const html = await (await fetchWithTimeout(fetchImpl, h.url)).text();
        const tablolar = [];
        let baslik = "";
        const elRe = /<(h2|table)[^>]*>([\s\S]*?)<\/\1>/gi;
        let em;
        while ((em = elRe.exec(html))) {
          if (em[1].toLowerCase() === "h2") {
            baslik = stripTags(em[2]);
            continue;
          }
          const satirlar = [];
          const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
          let trm;
          while ((trm = trRe.exec(em[2]))) {
            const cells = [];
            const tdRe = /<(t[dh])[^>]*>([\s\S]*?)<\/\1>/gi;
            let tdm;
            while ((tdm = tdRe.exec(trm[1]))) cells.push(stripTags(tdm[2]));
            if (cells.length) satirlar.push(cells);
          }
          if (!satirlar.length) continue;
          const ilkVeri = satirlar.findIndex((r) => r.some((c) => /^\d{1,2}[:.]\d{2}/.test(c)));
          if (ilkVeri < 0) continue;
          const ust = satirlar.slice(0, ilkVeri);
          const not = ust.filter((r) => r.length === 1).map((r) => r[0]).join(" ");
          const basliklar = ust.filter((r) => r.length > 1);
          tablolar.push({ baslik, not, basliklar, satirlar: satirlar.slice(ilkVeri) });
        }
        vTarifeler[h.url] = tablolar;
      } catch {}
    }
  }
  await Promise.all(Array.from({ length: 8 }, vapurWorker));
  writeValidatedArtifacts(outDir, { "vapur.json": { meta: { olusturma: new Date().toISOString() }, hatlar: vHatlar, tarifeler: vTarifeler } }, {
    "vapur.json": (d) => ({ ok: Array.isArray(d?.hatlar) && d.hatlar.length > 0, error: "Vapur hat listesi boş" }),
  });
  console.log(`   -> Saved ${vHatlar.length} ferry lines`);

  console.log("5. Fetching İSPARK parking lots...");
  const isparkRaw = await (await fetchWithTimeout(fetchImpl, ISPARK)).json();
  const ispark = (Array.isArray(isparkRaw) ? isparkRaw : [])
    .map((p) => ({
      id: p.parkID,
      ad: p.parkName,
      lat: +p.lat,
      lon: +p.lng,
      kapasite: +p.capacity || 0,
      bos: Math.max(0, +p.emptyCapacity || 0),
      saat: p.workHours || "",
      tip: p.parkType || "",
      ilce: p.district || "",
      ucretsizDk: +p.freeTime || 0,
    }))
    .filter((p) => isFinite(p.lat) && isFinite(p.lon) && p.lat > 40 && p.lon > 27);
  writeValidatedArtifacts(outDir, { "ispark.json": ispark }, {
    "ispark.json": (d) => ({ ok: Array.isArray(d) && d.length > 0, error: "İSPARK listesi boş" }),
  });
  console.log(`   -> Saved ${ispark.length} İSPARK lots`);
}

/**
 * Attempts to fetch stop-level explicit direction fields (`SYON`) from İETT `GetDurak_json`.
 * Returns a `{ [kod]: syon }` map or `null` if unavailable.
 */
async function fetchIettStopDirectionsMap(fetchImpl = fetch) {
  const raw = await soap("/UlasimAnaVeri/HatDurakGuzergah.asmx", "GetDurak_json", { DurakKodu: "" }, fetchImpl);
  if (!raw) return null;
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows) || !rows.length) return null;
  const map = {};
  for (const row of rows) {
    const kod = String(row?.SDURAKKODU || "").trim();
    const syon = String(row?.SYON || "").trim();
    if (kod && syon) map[kod] = syon;
  }
  return Object.keys(map).length ? map : null;
}

/**
 * Precomputes static stop direction metadata (`yonler` & `yonMeta`) into `iett-ag.json`.
 */
export async function buildStopDirectionsData({
  outDir = defaultDataDir,
  fetchImpl = fetch,
  now = Date.now(),
  tryLiveIett = false,
} = {}) {
  const agPath = path.join(outDir, "iett-ag.json");
  if (!fs.existsSync(agPath)) {
    throw new Error(`iett-ag.json bulunamadı: ${agPath}`);
  }
  const ag = JSON.parse(fs.readFileSync(agPath, "utf8"));
  const hatlarPath = path.join(outDir, "iett-hatlar.json");
  const hatlarMeta = fs.existsSync(hatlarPath) ? JSON.parse(fs.readFileSync(hatlarPath, "utf8")) : [];
  const iettStopYon = tryLiveIett ? await fetchIettStopDirectionsMap(fetchImpl).catch(() => null) : null;

  const { yonler, stats } = computeIettStopDirections(ag, { hatlarMeta, iettStopYon });
  const payload = {
    ...ag,
    yonler,
    yonMeta: {
      generatedAt: new Date(now).toISOString(),
      ...stats,
    },
  };
  const writeRes = writeValidatedArtifacts(
    outDir,
    { "iett-ag.json": payload },
    {
      "iett-ag.json": (d) => ({
        ok:
          d?.duraklar &&
          Object.keys(d.duraklar).length > 0 &&
          d?.yonler &&
          Object.keys(d.yonler).length > 0,
        error: "Durak yön verisi üretilemedi",
      }),
    }
  );
  return { payload, stats, writeRes: writeRes["iett-ag.json"] };
}

/**
 * Orchestrates static data generation with per-layer fault isolation and atomic validation.
 */
/**
 * Tüm İETT hatlarının planlanan sefer saatleri (İETT PlanlananSeferSaati), sıkıştırılmış:
 * hatlar[kod][yon][gunTipi] = "390,580,750" (hattın ilk durağından kalkış, gün dakikası). Rota motoru beklemeyi bundan hesaplar; canlı tarife gelince o kullanılır.
 */
export async function buildSeferData({ fetchImpl = fetch, now = Date.now(), kodlar, eszamanli = 12 } = {}) {
  const hatlar = {};
  const hatali = [];
  let i = 0;
  async function isci() {
    while (i < kodlar.length) {
      const kod = kodlar[i++];
      let json = null;
      for (let deneme = 0; deneme < 3 && json == null; deneme++) {
        try {
          json = await soap("/UlasimAnaVeri/PlanlananSeferSaati.asmx", "GetPlanlananSeferSaati_json", { HatKodu: kod }, fetchImpl);
        } catch {
          json = null;
        }
      }
      if (json == null) {
        hatali.push(kod);
        continue;
      }
      const out = {};
      for (const sf of JSON.parse(json || "[]")) {
        const dk = dkVal(sf.DT);
        if (!sf.SYON || !sf.SGUNTIPI || dk == null) continue;
        ((out[sf.SYON] ||= {})[sf.SGUNTIPI] ||= new Set()).add(dk);
      }
      const yonler = {};
      for (const [y, gunler] of Object.entries(out)) {
        yonler[y] = {};
        for (const [g, set] of Object.entries(gunler)) {
          // Gün dakikası (0–1439); gece yarısı sonrası seferler sona dizilir (hizmet günü sırası).
          const l = [...set].sort((a, b) => a - b).map((d) => d % 1440);
          yonler[y][g] = l.join(",");
        }
      }
      if (Object.keys(yonler).length) hatlar[kod] = yonler;
    }
  }
  await Promise.all(Array.from({ length: eszamanli }, isci));
  return { meta: { olusturma: new Date(now).toISOString(), hatSayisi: Object.keys(hatlar).length, hatali }, hatlar };
}

export async function runStaticDataBuild({
  outDir = defaultDataDir,
  only = null,
  fetchImpl = fetch,
  now = Date.now(),
  probeMarmaray = false,
  tryLiveIett = false,
} = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  const selected = only && only.length ? new Set(only) : new Set(["legacy", "sefer", "dolum", "wifi", "tarife"]);
  const summary = { ok: true, layers: {} };

  if (selected.has("legacy")) {
    try {
      await buildLegacyTransitLayers(outDir, fetchImpl);
      summary.layers.legacy = { ok: true };
    } catch (err) {
      summary.ok = false;
      summary.layers.legacy = { ok: false, error: String(err?.message || err) };
    }
  }

  if (selected.has("directions")) {
    console.log("2b. Precomputing stop directions into iett-ag.json...");
    try {
      const { stats, writeRes } = await buildStopDirectionsData({ outDir, fetchImpl, now, tryLiveIett });
      summary.layers.directions = {
        ok: Boolean(writeRes?.written),
        bytes: writeRes?.bytes || 0,
        ...stats,
      };
      console.log(
        `   -> Saved stop directions (${stats.resolved}/${stats.total} stops, ${stats.coveragePct}%, sources=${JSON.stringify(stats.bySource)})`
      );
    } catch (err) {
      summary.ok = false;
      summary.layers.directions = { ok: false, error: String(err?.message || err) };
      console.error(`   -> stop directions failed: ${err?.message || err}`);
    }
  }

  if (selected.has("sefer")) {
    console.log("3. Fetching İETT planned timetables for every line...");
    try {
      const ag = JSON.parse(fs.readFileSync(path.join(outDir, "iett-ag.json"), "utf8"));
      const kodlar = [...new Set((ag.hatlar || []).map((h) => h.kod))];
      const payload = await buildSeferData({ fetchImpl, now, kodlar });
      const writeRes = writeValidatedArtifacts(outDir, { "iett-sefer.json": payload }, {
        "iett-sefer.json": (d) => ({
          ok: d.meta.hatSayisi >= kodlar.length * 0.9,
          error: `Sefer verisi eksik (${d.meta.hatSayisi}/${kodlar.length})`,
        }),
      });
      summary.layers.sefer = { ok: Boolean(writeRes["iett-sefer.json"]?.written), lines: payload.meta.hatSayisi, failed: payload.meta.hatali.length };
      console.log(`   -> Saved iett-sefer.json (${payload.meta.hatSayisi}/${kodlar.length} lines)`);
    } catch (err) {
      summary.ok = false;
      summary.layers.sefer = { ok: false, error: String(err?.message || err) };
      console.error(`   -> sefer failed (existing file preserved): ${err?.message || err}`);
    }
  }

  if (selected.has("dolum")) {
    console.log("6. Fetching İstanbulkart top-up points (İBB Açık Veri)...");
    try {
      const { payload, validation } = await buildDolumData({ fetchImpl, now });
      const writeRes = writeValidatedArtifacts(
        outDir,
        { "dolum-noktalari.json": payload },
        { "dolum-noktalari.json": (d) => validateDolumDataset(d, { now }) }
      );
      summary.layers.dolum = {
        ok: Boolean(writeRes["dolum-noktalari.json"]?.written),
        status: validation.status,
        count: payload.noktalar.length,
        bytes: writeRes["dolum-noktalari.json"]?.bytes || 0,
        warnings: validation.warnings,
      };
      console.log(
        `   -> Saved dolum-noktalari.json (${payload.noktalar.length} locations, status=${validation.status})`
      );
    } catch (err) {
      summary.ok = false;
      summary.layers.dolum = { ok: false, status: "source_error", error: String(err?.message || err) };
      console.error(`   -> dolum-noktalari failed (existing file preserved): ${err?.message || err}`);
    }
  }

  if (selected.has("wifi")) {
    console.log("7. Fetching İBB Wi-Fi locations (İBB Açık Veri)...");
    try {
      const { payload, validation } = await buildWifiData({ fetchImpl, now });
      const writeRes = writeValidatedArtifacts(
        outDir,
        { "ibb-wifi.json": payload },
        { "ibb-wifi.json": (d) => validateWifiDataset(d, { now }) }
      );
      summary.layers.wifi = {
        ok: Boolean(writeRes["ibb-wifi.json"]?.written),
        status: validation.status,
        count: payload.noktalar.length,
        mobileExcluded: payload.meta.kapsam.mobilKoordinatsiz,
        bytes: writeRes["ibb-wifi.json"]?.bytes || 0,
        warnings: validation.warnings,
      };
      console.log(
        `   -> Saved ibb-wifi.json (${payload.noktalar.length} fixed points, ${payload.meta.kapsam.mobilKoordinatsiz} mobile excluded, status=${validation.status})`
      );
    } catch (err) {
      summary.ok = false;
      summary.layers.wifi = { ok: false, status: "source_error", error: String(err?.message || err) };
      console.error(`   -> ibb-wifi failed (existing file preserved): ${err?.message || err}`);
    }
  }

  if (selected.has("tarife")) {
    console.log("8. Fetching authoritative fare sources (Metro API + Şehir Hatları + İETT verified base)...");
    try {
      const { payload, validation } = await buildTarifeData({ fetchImpl, now, probeMarmaray });
      const writeRes = writeValidatedArtifacts(
        outDir,
        { "tarife.json": payload },
        { "tarife.json": (d) => validateTarife(d, { now, allowFallback: false }) }
      );
      summary.layers.tarife = {
        ok: Boolean(writeRes["tarife.json"]?.written),
        status: validation.status,
        yururlukTarihi: payload.meta.yururlukTarihi,
        bytes: writeRes["tarife.json"]?.bytes || 0,
        warnings: validation.warnings,
      };
      console.log(
        `   -> Saved tarife.json (effective=${payload.meta.yururlukTarihi}, status=${validation.status}, warnings=${validation.warnings.join(",") || "none"})`
      );
    } catch (err) {
      summary.ok = false;
      summary.layers.tarife = { ok: false, status: "source_error", error: String(err?.message || err) };
      console.error(`   -> tarife failed (existing file preserved): ${err?.message || err}`);
    }
  }

  return summary;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const onlyArg = process.argv.find((a) => a.startsWith("--only="));
  const only = onlyArg ? onlyArg.slice("--only=".length).split(",").map((s) => s.trim()).filter(Boolean) : null;
  const strict = process.argv.includes("--strict");
  const probeMarmaray = process.argv.includes("--probe-marmaray");

  const summary = await runStaticDataBuild({ only, probeMarmaray });
  console.log("Static data build summary:", JSON.stringify(summary, null, 2));
  if (strict && !summary.ok) {
    process.exit(1);
  }
}
