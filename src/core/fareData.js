import { evaluateFreshness, IBB_OPEN_DATA_LICENSE } from "./openData.js";

export const TARIFE_DEFAULT_MAX_AGE_DAYS = 365;

export const TARIFE_KAYNAKLARI = Object.freeze({
  metroApi: {
    id: "metro-api",
    ad: "Metro İstanbul Bilet Fiyat Listesi Web Servisi (İBB Açık Veri)",
    url: "https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetTicketPrice/TR",
    ckanUrl: "https://data.ibb.gov.tr/dataset/metro-istanbul-bilet-fiyat-listesi-web-servisi",
    lisans: IBB_OPEN_DATA_LICENSE,
  },
  metroWeb: {
    id: "metro-web",
    ad: "Metro İstanbul Resmi Bilet Ücretleri",
    url: "https://www.metro.istanbul/SeferDurumlari/BiletUcretleri",
    lisans: "Metro İstanbul / İBB resmi tarife yayını",
  },
  iett: {
    id: "iett-tarife",
    ad: "İETT Toplu Ulaşım Ücret Tarifesi (17.07.2026 / 813 Sayılı Meclis Kararı)",
    url: "https://iett.istanbul/icerik/iett-toplu-ulasim-ucret-tarifesi",
    lisans: "İETT / İBB resmi kamu tarife duyurusu",
  },
  sehirHatlari: {
    id: "sehir-hatlari",
    ad: "Şehir Hatları Vapur Ücret Tarifesi",
    url: "https://sehirhatlari.istanbul/tr/ucret-tarifeleri",
    lisans: "Şehir Hatları A.Ş. / İBB resmi tarife yayını",
  },
  marmaray: {
    id: "tcdd-marmaray",
    ad: "TCDD Taşımacılık Marmaray Ücretlendirme",
    url: "https://www.tcddtasimacilik.gov.tr/marmaray-ucretlendirme",
    lisans: "TCDD Taşımacılık A.Ş. resmi yayını (otomatik erişim engelli)",
  },
});

/**
 * Verified Istanbul public transport tariff snapshot effective 2026-07-20
 * (IMM Council Decision No. 813 dated 2026-07-17).
 *
 * Verified directly from:
 *  - Metro Istanbul live API (GetTicketPrice/TR) & web page
 *  - IETT official tariff announcement image (iett.istanbul/icerik/iett-toplu-ulasim-ucret-tarifesi)
 *  - Sehir Hatlari live tariff HTML table (sehirhatlari.istanbul/tr/ucret-tarifeleri)
 *
 * Marmaray primary source (tcddtasimacilik.gov.tr/marmaray-ucretlendirme) returns HTTP 302
 * session-cookie redirect / timeout on automated fetch, so Marmaray TL tiers remain explicitly
 * unverified (`dogrulandi: false`, `kademeler: []`) until verified from the operator.
 */
export const DEFAULT_TARIFE = Object.freeze({
  meta: {
    surum: "2026-07-20.1",
    paraBirimi: "TRY",
    kararTarihi: "2026-07-17",
    kararNo: "813",
    yururlukTarihi: "2026-07-20",
    guncellemeTarihi: "2026-07-20T00:00:00.000Z",
    dogrulamaTarihi: "2026-11-27",
    maxYasGun: TARIFE_DEFAULT_MAX_AGE_DAYS,
    kaynaklar: [
      {
        id: "metro-api",
        ad: TARIFE_KAYNAKLARI.metroApi.ad,
        url: TARIFE_KAYNAKLARI.metroApi.url,
        erisim: "ok",
        dogrulandi: true,
        lisans: IBB_OPEN_DATA_LICENSE.id,
        kapsam: "Anonim İstanbulkart, Mavi Kart aylık abonman ve elektronik bilet fiyatları",
      },
      {
        id: "iett-tarife",
        ad: TARIFE_KAYNAKLARI.iett.ad,
        url: TARIFE_KAYNAKLARI.iett.url,
        erisim: "verified_notice_image",
        dogrulandi: true,
        lisans: TARIFE_KAYNAKLARI.iett.lisans,
        kapsam: "İETT/ÖHO/Raylı taban ücret, 1-5 aktarma, Mavi Kart aylık, Metrobüs 9 kademe + iade kuralları",
      },
      {
        id: "sehir-hatlari",
        ad: TARIFE_KAYNAKLARI.sehirHatlari.ad,
        url: TARIFE_KAYNAKLARI.sehirHatlari.url,
        erisim: "ok",
        dogrulandi: true,
        lisans: TARIFE_KAYNAKLARI.sehirHatlari.lisans,
        kapsam: "Merkez, Boğaz, Haliç, Adalar vapur hatları, vapur aktarma, abonman limitleri ve gece tarifesi",
      },
      {
        id: "tcdd-marmaray",
        ad: TARIFE_KAYNAKLARI.marmaray.ad,
        url: TARIFE_KAYNAKLARI.marmaray.url,
        erisim: "blocked_302_cookie_timeout",
        dogrulandi: false,
        lisans: TARIFE_KAYNAKLARI.marmaray.lisans,
        kapsam: "Birincil TCDD sayfasına otomatik erişim engelli; yalnızca 6 kademeli çıkış iade modeli aktif, TL tutarları doğrulanmadı",
      },
    ],
  },
  standart: {
    dogrulandi: true,
    tam: 46.2,
    ogrenci: 22.55,
    ogrenci30: 41.58,
    sosyal: 33.08,
  },
  aktarma: {
    dogrulandi: true,
    sureDk: 120,
    ayniNoktaBeklemeDk: 30,
    kisisellestirmeGerekli: true,
    maxAktarma: 5,
    standart: [
      { sira: 1, tam: 34.4, ogrenci: 11.21, ogrenci30: 30.96, sosyal: 21.16 },
      { sira: 2, tam: 26.42, ogrenci: 10.62, ogrenci30: 23.78, sosyal: 16.5 },
      { sira: 3, tam: 17.18, ogrenci: 9.26, ogrenci30: 15.46, sosyal: 11.21 },
      { sira: 4, tam: 17.18, ogrenci: 9.26, ogrenci30: 15.46, sosyal: 11.21 },
      { sira: 5, tam: 17.18, ogrenci: 9.26, ogrenci30: 15.46, sosyal: 11.21 },
    ],
  },
  abonman: {
    dogrulandi: true,
    aylik: {
      tam: { ad: "Tam Mavi Kart", ucret: 3628, gecis: 180, dogrulandi: true, gecisDogrulandi: true },
      ogrenci: { ad: "Öğrenci Mavi Kart", ucret: 653, gecis: 200, dogrulandi: true, gecisDogrulandi: true },
      ogrenci30: { ad: "30 Yaş Üstü Öğrenci Mavi Kart", ucret: 3265, gecis: null, dogrulandi: true, gecisDogrulandi: false },
      sosyal: { ad: "Sosyal Mavi Kart", ucret: 2256, gecis: 200, dogrulandi: true, gecisDogrulandi: true },
    },
    gecisLimitleri: {
      standart: 1,
      metrobusKisa: 1, // 1-3 durak
      metrobusUzun: 2, // 4+ durak
      vapurIcHat: 1,
      vapurKarakoyBostanci: 2,
      vapurAdalar: 4,
      marmaray: null,
    },
  },
  elektronikBilet: {
    dogrulandi: true,
    adalarHaric: true,
    tek: 65,
    iki: 120,
    uc: 185,
    dort: 230,
    bes: 275,
    on: 530,
  },
  metrobus: {
    dogrulandi: true,
    iadeMekanizmasi: "cikis_iade_cihazi",
    iadeSuresiDk: 120,
    ayniDurakIadeYok: true,
    aktarmaGirisIndirimi: false,
    aktarmaCikisIndirimi: true,
    geceDuzTarife: {
      baslangicDk: 60, // 01:00
      bitisDk: 360, // 06:00
      enUzunKademe: true,
    },
    kademeler: [
      { minDurak: 1, maxDurak: 1, tam: 33.08, ogrenci: 14.58, ogrenci30: 29.77, sosyal: 20.47, abonmanGecis: 1, sinirliBilet: 2 },
      { minDurak: 2, maxDurak: 2, tam: 39.57, ogrenci: 15.87, ogrenci30: 35.61, sosyal: 24.46, abonmanGecis: 1, sinirliBilet: 2 },
      { minDurak: 3, maxDurak: 3, tam: 46.2, ogrenci: 18.48, ogrenci30: 41.58, sosyal: 28.35, abonmanGecis: 1, sinirliBilet: 2 },
      { minDurak: 4, maxDurak: 9, tam: 52.81, ogrenci: 21.09, ogrenci30: 47.53, sosyal: 33.08, abonmanGecis: 2, sinirliBilet: 2 },
      { minDurak: 10, maxDurak: 15, tam: 58.0, ogrenci: 22.55, ogrenci30: 52.2, sosyal: 33.54, abonmanGecis: 2, sinirliBilet: 2 },
      { minDurak: 16, maxDurak: 21, tam: 60.69, ogrenci: 22.55, ogrenci30: 54.62, sosyal: 35.66, abonmanGecis: 2, sinirliBilet: 2 },
      { minDurak: 22, maxDurak: 27, tam: 62.67, ogrenci: 22.55, ogrenci30: 56.4, sosyal: 35.66, abonmanGecis: 2, sinirliBilet: 2 },
      { minDurak: 28, maxDurak: 33, tam: 64.03, ogrenci: 22.55, ogrenci30: 57.63, sosyal: 37.61, abonmanGecis: 2, sinirliBilet: 2 },
      { minDurak: 34, maxDurak: 99, tam: 68.59, ogrenci: 22.55, ogrenci30: 61.73, sosyal: 37.61, abonmanGecis: 2, sinirliBilet: 2 },
    ],
  },
  vapur: {
    dogrulandi: true,
    aktarmaSuresiDk: 120,
    iadeSuresiDk: 120,
    kisisellestirmeGerekli: true,
    adalarAktarmaIndirimi: false,
    geceTarife: {
      baslangicDk: 30, // 00:30
      bitisDk: 330, // 05:30
      carpan: 2,
      aktarmaIndirimiYok: true,
    },
    varsayilanHat: {
      ad: "Karaköy / Eminönü / Beşiktaş - Kadıköy",
      tam: 65.21,
      ogrenci: 31.76,
      ogrenci30: 58.68,
      sosyal: 46.79,
      abonmanGecis: 1,
      adalar: false,
    },
    hatlar: [
      { anahtar: "karakoy-kadikoy", ad: "Karaköy - Kadıköy", tam: 65.21, ogrenci: 31.76, ogrenci30: 58.68, sosyal: 46.79, abonmanGecis: 1, iadeVar: false },
      { anahtar: "eminonu-kadikoy", ad: "Eminönü - Kadıköy", tam: 65.21, ogrenci: 31.76, ogrenci30: 58.68, sosyal: 46.79, abonmanGecis: 1, iadeVar: false },
      { anahtar: "besiktas-kadikoy", ad: "Beşiktaş - Kadıköy", tam: 65.21, ogrenci: 31.76, ogrenci30: 58.69, sosyal: 46.79, abonmanGecis: 1, iadeVar: false },
      { anahtar: "kadikoy-kabatas", ad: "Kadıköy - Kabataş", tam: 62.7, ogrenci: 30.94, ogrenci30: 56.43, sosyal: 45.14, abonmanGecis: 1, iadeVar: true },
      { anahtar: "uskudar-eminonu", ad: "Üsküdar - Eminönü", tam: 58.52, ogrenci: 28.44, ogrenci30: 52.66, sosyal: 41.79, abonmanGecis: 1, iadeVar: false },
      { anahtar: "bogaz", ad: "Boğaz Hattı", tam: 76.9, ogrenci: 37.61, ogrenci30: 69.2, sosyal: 55.17, abonmanGecis: 1, iadeVar: true },
      { anahtar: "ortakoy-uskudar", ad: "Ortaköy - Üsküdar", tam: 51.81, ogrenci: 25.08, ogrenci30: 46.62, sosyal: 36.77, abonmanGecis: 1, iadeVar: true },
      { anahtar: "ortakoy-kadikoy", ad: "Ortaköy - Kadıköy", tam: 71.07, ogrenci: 34.27, ogrenci30: 63.95, sosyal: 50.97, abonmanGecis: 1, iadeVar: true },
      { anahtar: "uskudar-kadikoy", ad: "Üsküdar - Kadıköy", tam: 62.7, ogrenci: 30.94, ogrenci30: 56.43, sosyal: 45.14, abonmanGecis: 1, iadeVar: true },
      { anahtar: "beykoz-sariyer", ad: "Beykoz - Sarıyer", tam: 61.04, ogrenci: 30.1, ogrenci30: 54.93, sosyal: 43.44, abonmanGecis: 1, iadeVar: true },
      { anahtar: "cengelkoy-kabatas", ad: "Çengelköy - Kuzguncuk - Beşiktaş - Kabataş", tam: 61.85, ogrenci: 30.1, ogrenci30: 55.66, sosyal: 44.3, abonmanGecis: 1, iadeVar: true },
      { anahtar: "halic", ad: "Haliç Hattı", tam: 76.9, ogrenci: 37.61, ogrenci30: 69.2, sosyal: 55.17, abonmanGecis: 1, iadeVar: true },
      { anahtar: "bostanci-kabatas", ad: "Bostancı - Moda - Karaköy - Kabataş", tam: 76.9, ogrenci: 37.61, ogrenci30: 69.2, sosyal: 55.17, abonmanGecis: 2, iadeVar: true },
      { anahtar: "uskudar-asiyan", ad: "Üsküdar - Aşiyan", tam: 68.53, ogrenci: 33.45, ogrenci30: 61.67, sosyal: 49.31, abonmanGecis: 1, iadeVar: false },
      { anahtar: "asiyan-kucuksu", ad: "Aşiyan - Anadolu Hisarı - Küçüksu", tam: 50.15, ogrenci: 24.43, ogrenci30: 45.13, sosyal: 35.92, abonmanGecis: 1, iadeVar: true },
      { anahtar: "istinye-cubuklu", ad: "İstinye - Çubuklu", tam: 50.15, ogrenci: 24.43, ogrenci30: 45.13, sosyal: 35.92, abonmanGecis: 1, iadeVar: false },
      { anahtar: "adalar", ad: "Adalar Hattı", tam: 151.23, adakartTam: 90.7, ogrenci: 75.64, ogrenci30: 136.1, sosyal: 105.85, abonmanGecis: 4, adalar: true, iadeVar: false },
    ],
    aktarma: [
      { sira: 1, tam: 41.43, ogrenci: 12.03, ogrenci30: 37.28, sosyal: 22.85 },
      { sira: 2, tam: 34.28, ogrenci: 11.42, ogrenci30: 30.85, sosyal: 17.77 },
      { sira: 3, tam: 29.92, ogrenci: 9.94, ogrenci30: 26.93, sosyal: 12.03 },
      { sira: 4, tam: 29.92, ogrenci: 9.94, ogrenci30: 26.93, sosyal: 12.03 },
      { sira: 5, tam: 29.92, ogrenci: 9.94, ogrenci30: 26.93, sosyal: 12.03 },
    ],
  },
  marmaray: {
    dogrulandi: false,
    kaynakDurumu: "unverified",
    kaynakUrl: TARIFE_KAYNAKLARI.marmaray.url,
    dogrulamaNotu:
      "TCDD Taşımacılık marmaray-ucretlendirme kaynağı HTTP 302 oturum çerezi/zaman aşımı nedeniyle otomatik doğrulanamadı; TL kademeleri birincil kaynaktan doğrulanana kadar boş tutulur.",
    aktarmaIndirimi: false,
    iadeMekanizmasi: "cikis_iade_cihazi",
    iadeSuresiDk: null,
    kademeAraliklari: [
      { minDurak: 1, maxDurak: 7, etiket: "1-7" },
      { minDurak: 8, maxDurak: 14, etiket: "8-14" },
      { minDurak: 15, maxDurak: 21, etiket: "15-21" },
      { minDurak: 22, maxDurak: 28, etiket: "22-28" },
      { minDurak: 29, maxDurak: 35, etiket: "29-35" },
      { minDurak: 36, maxDurak: 43, etiket: "36-43" },
    ],
    kademeler: [],
  },
});

/**
 * Parses Turkish/standard currency strings like "46,20 ₺", "3.628 ₺", "65.21".
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parseTurkishPrice(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? raw : null;
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[₺TL\s]/gi, "").trim();
  if (!cleaned) return null;
  // Handle both "3.628,50" / "3.628" (dot thousands) and "65.21" (dot decimal)
  let normalized = cleaned;
  if (normalized.includes(",")) {
    normalized = normalized.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(normalized)) {
    normalized = normalized.replace(/\./g, "");
  }
  const value = Number(normalized);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : null;
}

/**
 * Parses live JSON from Metro Istanbul's official GetTicketPrice/TR endpoint.
 * @param {any} json
 */
export function parseMetroTicketPriceResponse(json) {
  if (!json || typeof json !== "object" || json.Success !== true || !Array.isArray(json.Data)) {
    return null;
  }

  const standart = {};
  const aylik = {};
  const elektronikBilet = {};

  for (const group of json.Data) {
    const type = String(group?.Type || "").toLocaleLowerCase("tr");
    const items = Array.isArray(group?.TicketPrices) ? group.TicketPrices : [];
    for (const item of items) {
      const name = String(item?.Name || "").toLocaleLowerCase("tr");
      const price = parseTurkishPrice(item?.Price);
      if (price == null) continue;

      if (type.includes("anonim") || type.includes("anonymous")) {
        if (name.includes("30")) standart.ogrenci30 = price;
        else if (name.includes("öğrenci") || name.includes("student")) standart.ogrenci = price;
        else if (name.includes("sosyal") || name.includes("social")) standart.sosyal = price;
        else if (name.includes("tam") || name.includes("full")) standart.tam = price;
      } else if (type.includes("mavi") || type.includes("blue")) {
        const passMatch = /(\d+)\s*(?:geçiş|usage)/i.exec(item?.Name || "");
        const gecis = passMatch ? Number(passMatch[1]) : null;
        const rec = { ucret: price, gecis, dogrulandi: true, gecisDogrulandi: gecis != null };
        if (name.includes("30")) aylik.ogrenci30 = rec;
        else if (name.includes("öğrenci") || name.includes("student")) aylik.ogrenci = rec;
        else if (name.includes("sosyal") || name.includes("social")) aylik.sosyal = rec;
        else if (name.includes("tam") || name.includes("full")) aylik.tam = rec;
      } else if (type.includes("elektronik") || type.includes("electronic")) {
        if (name.includes("bir") || name.includes("one")) elektronikBilet.tek = price;
        else if (name.includes("iki") || name.includes("two")) elektronikBilet.iki = price;
        else if (name.includes("üç") || name.includes("three")) elektronikBilet.uc = price;
        else if (name.includes("dört") || name.includes("four")) elektronikBilet.dort = price;
        else if (name.includes("beş") || name.includes("five")) elektronikBilet.bes = price;
        else if (name.includes("on") || name.includes("ten")) elektronikBilet.on = price;
      }
    }
  }

  if (standart.tam == null || standart.ogrenci == null) return null;
  return { standart, aylik, elektronikBilet };
}

function decodeHtmlEntities(s) {
  return String(s || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&rsquo;/gi, "'")
    .replace(/&ouml;/g, "ö")
    .replace(/&Ouml;/g, "Ö")
    .replace(/&uuml;/g, "ü")
    .replace(/&Uuml;/g, "Ü")
    .replace(/&ccedil;/g, "ç")
    .replace(/&Ccedil;/g, "Ç")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function slugifyTr(s) {
  return String(s || "")
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Parses live HTML from sehirhatlari.istanbul/tr/ucret-tarifeleri.
 * @param {string} html
 */
export function parseSehirHatlariTarifeHtml(html) {
  if (typeof html !== "string" || !html.includes("<table")) return null;
  const tableMatch = /<table[\s\S]*?<\/table>/i.exec(html);
  if (!tableMatch) return null;

  const rows = [];
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trm;
  while ((trm = trRe.exec(tableMatch[0]))) {
    const cells = [...trm[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => decodeHtmlEntities(c[1]));
    if (cells.length) rows.push(cells);
  }
  if (!rows.length) return null;

  const hatlar = [];
  const aktarma = [];
  let section = "merkez";

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const first = (r[0] || "").toLocaleLowerCase("tr");
    if (first === "aktarma" && r.length >= 4) {
      section = "aktarma";
      continue;
    }
    if (first.includes("adalar hatt")) {
      section = "adalar";
      continue;
    }
    if (first.includes("merkez hatlar") || first.startsWith("tam (tl)") || first.includes("adakartsız")) {
      continue;
    }

    if (section === "aktarma") {
      const m = /^(\d+)\.\s*aktarma/i.exec(r[0] || "");
      if (m && r.length >= 5) {
        const tam = parseTurkishPrice(r[1]);
        const ogrenci30 = parseTurkishPrice(r[2]);
        const ogrenci = parseTurkishPrice(r[3]);
        const sosyal = parseTurkishPrice(r[4]);
        if (tam != null && ogrenci != null) {
          aktarma.push({ sira: Number(m[1]), tam, ogrenci, ogrenci30, sosyal });
        }
      }
      continue;
    }

    if (section === "adalar" && r.length >= 5 && !first.startsWith("aktarma")) {
      const tamParts = String(r[1] || "").split("/");
      const tam = parseTurkishPrice(tamParts[0]);
      const adakartTam = tamParts[1] ? parseTurkishPrice(tamParts[1]) : null;
      const ogrenci30 = parseTurkishPrice(r[2]);
      const ogrenci = parseTurkishPrice(r[3]);
      const sosyal = parseTurkishPrice(r[4]);
      if (tam != null && ogrenci != null) {
        hatlar.push({
          anahtar: "adalar",
          ad: "Adalar Hattı",
          tam,
          ...(adakartTam != null ? { adakartTam } : {}),
          ogrenci,
          ogrenci30,
          sosyal,
          abonmanGecis: 4,
          adalar: true,
          iadeVar: false,
        });
      }
      continue;
    }

    if (section === "merkez" && r.length >= 5) {
      const rawName = r[0];
      const iadeVar = rawName.includes("*");
      const cleanName = rawName.replace(/\*/g, "").replace(/\s+/g, " ").trim();
      const tam = parseTurkishPrice(r[1]);
      const ogrenci30 = parseTurkishPrice(r[2]);
      const ogrenci = parseTurkishPrice(r[3]);
      const sosyal = parseTurkishPrice(r[4]);
      if (tam != null && ogrenci != null && cleanName) {
        const slug = slugifyTr(cleanName);
        hatlar.push({
          anahtar: slug,
          ad: cleanName,
          tam,
          ogrenci,
          ogrenci30,
          sosyal,
          abonmanGecis: slug.includes("bostanci") && slug.includes("karakoy") ? 2 : 1,
          iadeVar,
        });
        // Rowspan companion row: Karaköy-Kadıköy shares prices with Eminönü-Kadıköy
        const next = rows[i + 1];
        const nextSlug = next && next.length === 1 ? slugifyTr(next[0]) : "";
        if (nextSlug.includes("eminonu") && nextSlug.includes("kadikoy")) {
          const nextName = next[0].replace(/\*/g, "").trim();
          hatlar.push({
            anahtar: nextSlug,
            ad: nextName,
            tam,
            ogrenci,
            ogrenci30,
            sosyal,
            abonmanGecis: 1,
            iadeVar: false,
          });
        }
      }
    }
  }

  if (!hatlar.length || !aktarma.length) return null;
  return { hatlar, aktarma };
}

/**
 * Merges live fetched tariff fragments onto the verified base tariff structure.
 * Never fabricates missing fields; records exact per-source status in meta.kaynaklar.
 */
export function mergeVerifiedTarife({
  metroApi = null,
  sehirHatlari = null,
  marmaray = null,
  baseTarife = DEFAULT_TARIFE,
  fetchedAt = new Date().toISOString(),
  sourceReports = [],
} = {}) {
  const out = structuredClone(baseTarife);
  out.meta.olusturmaTarihi = fetchedAt;
  out.meta.dogrulamaTarihi = fetchedAt.slice(0, 10);

  if (metroApi) {
    out.standart = { ...out.standart, ...metroApi.standart, dogrulandi: true };
    if (metroApi.aylik) {
      for (const [k, v] of Object.entries(metroApi.aylik)) {
        if (v && out.abonman.aylik[k]) {
          out.abonman.aylik[k] = { ...out.abonman.aylik[k], ...v };
        }
      }
    }
    if (metroApi.elektronikBilet) {
      out.elektronikBilet = { ...out.elektronikBilet, ...metroApi.elektronikBilet, dogrulandi: true };
    }
  }

  if (sehirHatlari) {
    out.vapur = {
      ...out.vapur,
      dogrulandi: true,
      hatlar: sehirHatlari.hatlar,
      aktarma: sehirHatlari.aktarma,
    };
    const central = sehirHatlari.hatlar.find((h) => h.anahtar.includes("karakoy-kadikoy")) || sehirHatlari.hatlar[0];
    if (central) {
      out.vapur.varsayilanHat = {
        ad: central.ad,
        tam: central.tam,
        ogrenci: central.ogrenci,
        ogrenci30: central.ogrenci30,
        sosyal: central.sosyal,
        abonmanGecis: central.abonmanGecis ?? 1,
        adalar: false,
      };
    }
  }

  if (marmaray && Array.isArray(marmaray.kademeler) && marmaray.kademeler.length) {
    out.marmaray = {
      ...out.marmaray,
      ...marmaray,
      dogrulandi: true,
      kaynakDurumu: "verified",
    };
  }

  if (Array.isArray(sourceReports) && sourceReports.length) {
    out.meta.kaynaklar = sourceReports;
  }

  return out;
}

/**
 * Validates a loaded tariff payload, reporting missing/corrupt/stale states cleanly.
 * Always supplies a fallback tariff (`DEFAULT_TARIFE`) when `allowFallback !== false`.
 */
export function validateTarife(raw, { now = Date.now(), maxAgeDays, allowFallback = true } = {}) {
  const warnings = [];
  if (raw == null) {
    return {
      ok: false,
      status: "missing",
      tarife: allowFallback ? structuredClone(DEFAULT_TARIFE) : null,
      freshness: evaluateFreshness(DEFAULT_TARIFE.meta.guncellemeTarihi, {
        now,
        maxAgeDays: maxAgeDays ?? TARIFE_DEFAULT_MAX_AGE_DAYS,
      }),
      warnings: ["missing_tariff_fallback"],
      error: "Tarife verisi bulunamadı.",
    };
  }

  const valid =
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    Number.isFinite(raw?.standart?.tam) &&
    raw.standart.tam > 0 &&
    Number.isFinite(raw?.standart?.ogrenci) &&
    raw.standart.ogrenci > 0 &&
    Array.isArray(raw?.aktarma?.standart) &&
    raw.aktarma.standart.length > 0 &&
    Array.isArray(raw?.metrobus?.kademeler) &&
    raw.metrobus.kademeler.length > 0;

  if (!valid) {
    return {
      ok: false,
      status: "corrupt",
      tarife: allowFallback ? structuredClone(DEFAULT_TARIFE) : null,
      freshness: evaluateFreshness(DEFAULT_TARIFE.meta.guncellemeTarihi, {
        now,
        maxAgeDays: maxAgeDays ?? TARIFE_DEFAULT_MAX_AGE_DAYS,
      }),
      warnings: ["corrupt_tariff_fallback"],
      error: "Tarife verisi bozuk veya zorunlu alanlar eksik.",
    };
  }

  const refDate = raw.meta?.guncellemeTarihi || raw.meta?.yururlukTarihi || null;
  const effectiveMaxAge = maxAgeDays ?? raw.meta?.maxYasGun ?? TARIFE_DEFAULT_MAX_AGE_DAYS;
  const freshness = evaluateFreshness(refDate, { now, maxAgeDays: effectiveMaxAge });
  if (freshness.bayat) warnings.push("stale_tariff");
  else if (freshness.durum === "unknown") warnings.push("unknown_tariff_freshness");
  if (!raw.marmaray?.dogrulandi) warnings.push("marmaray_tarife_dogrulanamadi");

  return {
    ok: true,
    status: freshness.bayat ? "stale" : "ok",
    tarife: raw,
    freshness,
    warnings,
    error: null,
  };
}
