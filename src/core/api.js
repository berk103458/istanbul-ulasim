import { Bridge } from "./bridge.js";
import { polylineCoz } from "./geo.js";
import { kayitliSaatler, saatleriSakla } from "./railTimesStore.js";
import { FIRST_PAINT_BUDGET_MS, withinBudget } from "./budget.js";
import { perfSpan } from "./perfMarks.js";
import { KV } from "./storage.js";
import { Zaman } from "./time.js";
import { OpenData } from "./openData.js";
import { mergeVerifiedTarife, parseMetroTicketPriceResponse, validateTarife } from "./fareData.js";
import { setActiveTarife } from "./fareEngine.js";
import { isIstanbulProvince } from "./addressSearch.js";
import { getLang, t } from "../i18n/index.js";
import { MARMARAY_STATIONS, marmarayStationList } from "./marmaray.js";

/** "14BK-1" / "18K-1" ya da D0 dışı güzergâh kodu ("14BK_G_D1") → varyant güzergâh. */
export function isVariantRoute(hat, hatKodu, guzergahKodu) {
  if (/-\d+$/.test(String(hatKodu || hat || "").trim())) return true;
  const parca = String(guzergahKodu || "").split("_")[2];
  return Boolean(parca) && /^D\d+$/i.test(parca) && parca.toUpperCase() !== "D0";
}

/** İETT GetHatOtoKonum_json satırları (proxy SSE "vehicles" olayı da aynı biçimi taşır) → araç listesi. */
export function normalizeIettKonum(rows, kod) {
  return (Array.isArray(rows) ? rows : [])
    .filter((b) => b && typeof b === "object")
    .map((b) => ({
      kapino: b.kapino,
      lat: +b.enlem,
      lon: +b.boylam,
      yon: (b.guzergahkodu || "").split("_")[1] || "",
      hatKodu: b.hatkodu || null,
      guzergahKodu: b.guzergahkodu || null,
      varyant: isVariantRoute(kod, b.hatkodu, b.guzergahkodu),
      yonAdi: b.yon,
      zaman: b.son_konum_zamani,
      yakinDurak: b.yakinDurakKodu,
    }))
    .filter((b) => isFinite(b.lat) && isFinite(b.lon));
}

// Geriye dönük uyumluluk: liste artık core/marmaray.js içinde tutulur.
export { MARMARAY_STATIONS };

const IETT = "https://api.ibb.gov.tr/iett";
const METRO = "https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/";
const VAPUR = "https://sehirhatlari.istanbul";
const TKM = "https://tkmservices.ibb.gov.tr/web/api/";
const TR = "https://api.transitous.org/api/v1/";
/** Yürüme planına gidecek koordinat: ~1 m hassasiyet. */
const koordinat = (x) => Number(x).toFixed(5);
const ISPARK_URL = "https://api.ibb.gov.tr/ispark/Park";
const GUN = 864e5;
// Proxy İETT'yi 20 sn bekler (server/proxyCore.js); istemci biraz daha uzun bekler ki proxy'nin
// eski kopyası ya da yapılandırılmış hata yanıtı istemciye ulaşabilsin.
export const LIVE_POSITION_TIMEOUT_MS = 25000;
const mem = new Map();


async function http(url, { strict = false, ...opt } = {}) {
  const r = await Bridge.http({ url, ...opt });
  if (!r || (r.status >= 400 && (strict || r.status !== 500))) {
    const err = new Error(`Sunucu hatası (${r && r.status})`);
    err.status = r?.status ?? 0;
    err.retryAfter = r?.retryAfter ?? null;
    err.code = httpErrorCode(r);
    throw err;
  }
  return r.text;
}

// Proxy hata gövdesi genel bir kod taşır ({ "error": "upstream_timeout" } gibi); ham hata metni taşımaz.
function httpErrorCode(r) {
  if (!r) return "network";
  if (r.status === 503) return "service_unavailable";
  if (r.status === 502 || r.status === 504) {
    try {
      if (JSON.parse(r.text)?.error === "upstream_timeout") return "timeout";
    } catch {
      // Gövde JSON değilse durum koduna göre sınıflandırılır.
    }
    return r.status === 504 ? "timeout" : "upstream";
  }
  return "http";
}

function extractTagText(xml, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i");
  const m = re.exec(xml);
  return m ? m[1] : "";
}

async function soap(path, method, params = {}, strict = false, timeoutMs) {
  const inner = Object.entries(params)
    .map(([k, v]) => `<${k}>${String(v).replace(/[<>&]/g, "")}</${k}>`)
    .join("");
  const body =
    '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    `<soap:Body><${method} xmlns="http://tempuri.org/">${inner}</${method}></soap:Body></soap:Envelope>`;
  const text = await http(IETT + path, {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      SOAPAction: `"http://tempuri.org/${method}"`,
    },
    body,
    strict,
    ...(timeoutMs ? { timeoutMs } : {}),
  });

  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(text, "text/xml");
    const node = doc.getElementsByTagName(method + "Result")[0];
    if (!node) {
      const f = doc.getElementsByTagName("faultstring")[0];
      throw new Error("İETT: " + (f ? f.textContent : "beklenmeyen cevap"));
    }
    return { node, text: node.textContent || "" };
  }

  const raw = extractTagText(text, method + "Result");
  if (!raw) throw new Error("İETT: beklenmeyen cevap");
  return { node: null, text: raw };
}

const staticMem = new Map();
async function fetchStaticJson(relPath) {
  if (typeof fetch !== "function" || typeof window === "undefined") return null;
  if (staticMem.has(relPath)) return staticMem.get(relPath);
  const p = fetch("./data/" + relPath)
    .then((r) => (r.ok ? r.text() : null))
    .then((text) => (text == null ? null : perfSpan(`data:parse:${relPath}`, () => JSON.parse(text))))
    .catch(() => null);
  staticMem.set(relPath, p);
  return p;
}

const BOS_TTL_MS = 5 * 60e3;
/** Boş canlı yanıt ({} / []) geçici bir hatadır; önbelleğe yazılırsa yerel kopyanın önüne geçer. */
export function bosVeri(d) {
  if (d == null) return true;
  if (Array.isArray(d)) return d.length === 0;
  if (d instanceof Map) return d.size === 0;
  return typeof d === "object" && Object.keys(d).length === 0;
}

/** Bu süreden uzun ömürlü veri (hat/durak/tarife/ağ) bağlantı yokken cihazdaki son kopyadan döner. */
const ESKI_KOPYA_MIN_TTL_MS = 60 * 60e3;

export async function cached(key, maxAge, fn) {
  const m = mem.get(key);
  if (m && Date.now() - m.t < maxAge) return m.d;
  let d = await KV.get(key, maxAge);
  if (bosVeri(d)) {
    let hata = null;
    try {
      d = await fn();
    } catch (e) {
      hata = e;
      d = null;
    }
    if (bosVeri(d) && maxAge >= ESKI_KOPYA_MIN_TTL_MS) {
      // Çevrimdışı/servis hatası: süresi dolmuş olsa da telefonda kayıtlı son kopya kullanılır.
      const eski = await KV.get(key);
      if (!bosVeri(eski)) {
        mem.set(key, { t: Date.now() - maxAge + Math.min(maxAge, BOS_TTL_MS), d: eski });
        return eski;
      }
    }
    if (hata) throw hata;
    if (bosVeri(d)) {
      // Yalnız bellekte ve kısa süre tutulur: her çağrıda yeniden istek atılmaz, KV'ye yazılmaz.
      mem.set(key, { t: Date.now() - maxAge + Math.min(maxAge, BOS_TTL_MS), d });
      return d;
    }
    KV.set(key, d);
  }
  mem.set(key, { t: Date.now(), d });
  return d;
}

/**
 * Yerel veri önce (hız + İBB erişilemezken dayanıklılık): canlı veri önbellekte (bellek/KV) varsa
 * o döner. Yoksa uygulamadaki yerel kopya hemen döner ve canlı veri arka planda alınıp önbelleğe
 * yazılır; bir sonraki açılışta canlı veri kullanılır. Yerel kopya yoksa (Node testleri, bilinmeyen
 * kayıt) eski davranış: canlı istek beklenir.
 */
const tazeleniyor = new Set();
async function staticFirst(key, maxAge, live, fromStatic) {
  const m = mem.get(key);
  // Boş canlı yanıt bellekte kısa süre tutulur ama yerel kopyanın önüne geçmez.
  if (m && Date.now() - m.t < maxAge && !bosVeri(m.d)) return m.d;
  const kv = await KV.get(key, maxAge);
  if (!bosVeri(kv)) {
    mem.set(key, { t: Date.now(), d: kv });
    return kv;
  }
  const yerel = await Promise.resolve().then(fromStatic).catch(() => null);
  if (yerel != null) {
    if (!tazeleniyor.has(key)) {
      tazeleniyor.add(key);
      Promise.resolve()
        .then(live)
        .then((d) => {
          if (bosVeri(d)) return;
          KV.set(key, d);
          mem.set(key, { t: Date.now(), d });
        })
        .catch(() => {})
        .finally(() => tazeleniyor.delete(key));
    }
    return yerel;
  }
  return cached(key, maxAge, live);
}

/**
 * Uygulamadaki İETT ağı (public/data/iett-ag.json, ~1,7 MB): tek indirme, tek ayrıştırma; durak
 * kataloğu, rota ağı ve hat durakları aynı nesneyi paylaşır. IndexedDB'ye kopyalanmaz: dosya
 * service worker önbelleğinden gelir ve JSON.parse, büyük nesnenin IndexedDB'ye yazılıp
 * okunmasından (yapılandırılmış kopyalama, ana iş parçacığında) çok daha ucuzdur.
 */
export function loadIettAg() {
  return fetchStaticJson("iett-ag.json");
}

let eskiAgKopyalariSilindi = false;
/** Eski sürümlerin IndexedDB'ye yazdığı iki büyük kopyayı bir kez siler (yer açar). */
export function eskiIettAgKopyalariniSil() {
  if (eskiAgKopyalariSilindi) return;
  eskiAgKopyalariSilindi = true;
  void KV.del?.("iett.ag.v1");
  void KV.del?.("iett.ag.v2");
}

async function staticIettHatDuraklari(kod) {
  const agData = await loadIettAg();
  const h = agData?.hatlar?.find((x) => x.kod === kod);
  if (!h || !agData.duraklar) return null;
  const yon = {};
  for (const [y, codes] of Object.entries(h.yon || {})) {
    yon[y] = codes
      .map((k, idx) => {
        const info = agData.duraklar[k];
        return info ? { sira: idx + 1, kod: k, ad: info[2], lat: info[0], lon: info[1] } : null;
      })
      .filter(Boolean);
  }
  return Object.keys(yon).length ? yon : null;
}

async function iettAnnouncements(strict = false) {
  const res = await soap("/UlasimDinamikVeri/Duyurular.asmx", "GetDuyurular_json", {}, strict);
  return JSON.parse(strict ? res.text : res.text || "[]").filter(Boolean).map((d) => ({
    hat: String(d.HATKODU || "").trim(),
    hatKod: String(d.HATKODU || "").trim(),
    hatAdi: String(d.HAT || "").trim(),
    tip: String(d.TIP || "Duyuru").trim(),
    saat: String(d.GUNCELLEME_SAATI || "").trim(),
    mesaj: String(d.MESAJ || "").trim(),
  }));
}

const SEFER_TTL_MS = 2 * 60 * 60e3;
const SEFER_CANLI_TTL_MS = 20 * 60e3;

/** GetPlanlananSeferSaati_json yanıtı → { [yön]: { [günTipi]: ["HH:MM", …] } }. */
export function seferAyristir(text) {
  const out = {};
  for (const s of JSON.parse(text || "[]")) {
    const y = s.SYON;
    const g = s.SGUNTIPI;
    if (!y || !g || !s.DT) continue;
    ((out[y] ||= {})[g] ||= []).push(s.DT);
  }
  for (const y of Object.values(out)) {
    for (const g of Object.keys(y)) {
      y[g] = [...new Set(y[g])].sort(Zaman.siraKarsilastir);
    }
  }
  return out;
}

const iett = {
  hatlar: () =>
    staticFirst("iett.hatlar", GUN, () => iett.hatlarCanli(), async () => {
      const st = await fetchStaticJson("iett-hatlar.json");
      return Array.isArray(st) && st.length ? st : null;
    }),

  hatlarCanli: () =>
    cached("iett.hatlar", GUN, async () => {
      try {
        const res = await soap("/UlasimAnaVeri/HatDurakGuzergah.asmx", "GetHat_json", { HatKodu: "" });
        return JSON.parse(res.text || "[]").map((h) => ({
          kod: h.SHATKODU,
          ad: h.SHATADI,
          tarife: h.TARIFE,
          km: h.HAT_UZUNLUGU,
          dk: h.SEFER_SURESI,
        }));
      } catch (e) {
        const st = await fetchStaticJson("iett-hatlar.json");
        if (st && st.length) return st;
        throw e;
      }
    }),

  async hat(kod) {
    return (await iett.hatlar()).find((h) => h.kod === kod) || null;
  },

  /**
   * Varyant güzergâh: "14BK-1" gibi tire-rakamlı hat kodu ya da güzergâh kodunun son parçası
   * "D0" dışında (ör. "14BK_G_D1"). Varyantın İETT'de ayrı durak dizisi yok; ETA ana hattın
   * durak dizisiyle hesaplanır, bu yüzden uzaklık "güzergâh dışı" sayılmamalıdır.
   */
  konum: async (kod) => {
    const res = await soap("/FiloDurum/SeferGerceklesme.asmx", "GetHatOtoKonum_json", { HatKodu: kod }, true, LIVE_POSITION_TIMEOUT_MS);
    return normalizeIettKonum(JSON.parse(res.text || "[]"), kod);
  },

  duraklar: (kod) => staticFirst("iett.durak." + kod, 7 * GUN, () => iett.duraklarCanli(kod), () => staticIettHatDuraklari(kod)),

  duraklarCanli: (kod) =>
    cached("iett.durak." + kod, 7 * GUN, async () => {
      try {
        const res = await soap("/ibb/ibb.asmx", "DurakDetay_GYY", { hat_kodu: kod });
        const yon = {};
        if (res.node) {
          for (const t of res.node.getElementsByTagName("Table")) {
            const g = (x) => (t.getElementsByTagName(x)[0]?.textContent || "").trim();
            const d = {
              sira: +g("SIRANO"),
              kod: g("DURAKKODU"),
              ad: g("DURAKADI"),
              lat: +g("YKOORDINATI"),
              lon: +g("XKOORDINATI"),
            };
            if (!isFinite(d.lat) || !isFinite(d.lon)) continue;
            (yon[g("YON")] ||= []).push(d);
          }
        }
        Object.values(yon).forEach((l) => l.sort((a, b) => a.sira - b.sira));
        return yon;
      } catch (e) {
        const yon = await staticIettHatDuraklari(kod);
        if (yon) return yon;
        throw e;
      }
    }),

  // Tarife gün içinde değişebilir (İETT sefer ekler/çıkarır): önbellek 2 saatte tazelenir.
  seferler: (kod) =>
    cached("iett.sefer." + kod, SEFER_TTL_MS, async () => {
      try {
        const res = await soap("/UlasimAnaVeri/PlanlananSeferSaati.asmx", "GetPlanlananSeferSaati_json", {
          HatKodu: kod,
        });
        return seferAyristir(res.text);
      } catch {
        const gomulu = seferGomuluHat(await fetchStaticJson("iett-sefer.json"), kod);
        if (gomulu) return gomulu;
        // Query Transitous near the first stop of each direction, or synthesize daytime fallback
        try {
          const dr = await iett.duraklar(kod);
          const out = {};
          for (const [y, list] of Object.entries(dr || {})) {
            if (!list?.length) continue;
            const stops = await transitous.yakinDuraklar(list[0].lat, list[0].lon, 150).catch(() => []);
            const match = stops.find((s) => s.kod === list[0].kod) || stops[0];
            if (match) {
              const st = await transitous.durakSaatleri(match.stopId, 40).catch(() => []);
              const times = st
                .filter((x) => x.hat === kod && x.kalkisISO)
                .map((x) => Zaman.saatDakika(new Date(x.kalkisISO)))
                .filter(Boolean);
              if (times.length) {
                const uniq = [...new Set(times)].sort(Zaman.siraKarsilastir);
                out[y] = { I: uniq, C: uniq, P: uniq };
              }
            }
          }
          if (Object.keys(out).length) return out;
        } catch {}
        return {};
      }
    }),

  /**
   * Simülasyon için canlı tarife: İETT'den doğrudan (20 dk önbellek). Başarılı yanıt günlük tarife
   * önbelleğini de günceller; böylece saat değişikliği tüm ekranlara yansır. Hata fırlatır —
   * çağıran önbellekteki tarifeye düşer.
   */
  seferlerCanli: (kod) =>
    cached("iett.seferCanli." + kod, SEFER_CANLI_TTL_MS, async () => {
      const res = await soap("/UlasimAnaVeri/PlanlananSeferSaati.asmx", "GetPlanlananSeferSaati_json", { HatKodu: kod }, true);
      const out = seferAyristir(res.text);
      if (Object.keys(out).length) {
        mem.set("iett.sefer." + kod, { t: Date.now(), d: out });
        KV.set("iett.sefer." + kod, out);
      }
      return out;
    }),

  // Canlı duyuru alınamazsa boş liste döner. Pakete gömülü iett-duyurular.json yedeği kullanılmaz:
  // kayıtlarda tarih yok ("Kayit Saati: 14:01"), günler önceki "20:40 seferi yapılamayacak"
  // uyarısı bugünkü gibi görünürdü (PRODUCT ilke 3). Kesinti sekmesi liveOnly ile hatayı gösterir.
  duyurular: ({ liveOnly = false } = {}) =>
    liveOnly ? iettAnnouncements(true) : cached("iett.duyurular", 3 * 60e3, async () => {
      try {
        return await iettAnnouncements();
      } catch {
        return [];
      }
    }),

  async hatDuyurulari(kod) {
    const all = await iett.duyurular();
    const k = String(kod || "").trim().toUpperCase();
    return all.filter((d) => d.hatKod.toUpperCase() === k);
  },
};

// Metro İstanbul hata metni (ör. .NET "Index was out of range…") ekrana taşınmaz; konsola yazılır.
function metroHatasi(j) {
  if (j?.Error?.Message) console.warn("[Metro İstanbul]", j.Error.Message);
  const err = new Error(t("rail.serviceNoData"));
  err.code = "upstream";
  return err;
}

// GetLines "FirstTime" bazı hatlarda gece yarısı sonrası saat döner (M4 "00:30"); İstanbul'da hiçbir
// raylı hat 04:00'ten önce açılmaz. Bu değer ilk sefer değildir: 06:00 kabul edilir (router.js ile aynı).
function ilkSeferDuzelt(s) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(s || ""));
  if (!m) return s;
  return Number(m[1]) < 4 ? "06:00" : s;
}

async function metroGet(p, strict = false) {
  const j = JSON.parse(await http(METRO + p, { strict }));
  if (!j.Success) throw metroHatasi(j);
  return j.Data;
}

/**
 * Metro İstanbul API'si erişilemezse (ör. Cloudflare'den 522, zaman aşımı) uygulama içindeki
 * doğrulanmış statik envanter (public/data/metro-ag.json, API ile aynı biçim) kullanılır.
 * Yedek KV'ye yazılmaz: servis dönünce canlı veri yeniden alınır.
 */
async function metroStatic(key) {
  const data = await fetchStaticJson("metro-ag.json");
  const list = Array.isArray(data?.[key]) ? data[key] : [];
  if (!list.length) throw new Error(t("route.metroUnavailable"));
  return list;
}

/**
 * Yeni açılan hat (metro-ag.json `yeni: true`, ör. M12): Metro İstanbul API'si hattı bir süre kapalı
 * (IsActive: false) ve istasyonsuz döndürüyor. Canlı listede yoksa yerel kayıttan tamamlanır; API
 * hattı ve istasyonlarını yayımlayınca canlı kayıt geçerli olur.
 */
async function yeniHatlarla(liste, key) {
  if (!Array.isArray(liste)) return liste;
  const data = await fetchStaticJson("metro-ag.json");
  const alan = key === "hatlar" ? "id" : "hatId";
  const eksik = new Set(
    (data?.hatlar || []).filter((h) => h.yeni && !liste.some((x) => x[alan] === h.id)).map((h) => h.id)
  );
  if (!eksik.size) return liste;
  const sonuc = liste.concat((data[key] || []).filter((x) => eksik.has(x[alan])));
  return key === "hatlar" ? sonuc.sort((a, b) => a.sira - b.sira) : sonuc;
}

// Yerel kayıttaki yeni hat istasyonlarının kimliği geçicidir (API'de karşılığı yok); tarife sorulmaz.
const GECICI_ISTASYON_ID = 912000;
export const tarifesizIstasyon = (id) => Number(id) >= GECICI_ISTASYON_ID;

const metro = {
  // Yerel envanter önce; canlı liste arka planda alınıp önbelleğe yazılır.
  hatlar: async () =>
    yeniHatlarla(await staticFirst("metro.hatlar", GUN, () => metroLive.hatlar(), () => metroStatic("hatlar")), "hatlar"),
  istasyonlar: async () =>
    yeniHatlarla(
      await staticFirst("metro.istasyonlar.2", GUN, () => metroLive.istasyonlar(), () => metroStatic("istasyonlar")),
      "istasyonlar"
    ),
  // Metro İstanbul API'sinde olmayan hatlar (M11, T6, F2, F3): istasyonlar İBB Açık Veri'den.
  // Sefer saati doğrulanmamıştır; uydurulmaz, yalnız istasyon listesi gösterilir. Marmaray ayrı ele alınır.
  ekHatlar: async () => {
    try {
      const data = await fetchStaticJson("metro-ag.json");
      return (Array.isArray(data?.ekHatlar) ? data.ekHatlar : [])
        .filter((h) => h.id !== "MR" && Array.isArray(h.istasyonlar) && h.istasyonlar.length)
        .map((h) => ({ ...h, ek: true }));
    } catch {
      return [];
    }
  },
};

const metroLive = {
  hatlar: () =>
    cached("metro.hatlar", GUN, async () =>
      (await metroGet("GetLines"))
        .filter((l) => l.IsActive !== false)
        .map((l) => ({
          id: l.Id,
          ad: l.Name,
          uzun: (l.LongDescription || l.ShortDescription || "").trim(),
          sira: l.Order,
          renk: l.Color ? `rgb(${l.Color.Color_R},${l.Color.Color_G},${l.Color.Color_B})` : "#666",
          ilk: ilkSeferDuzelt(l.FirstTime),
          son: l.LastTime,
        }))
        .sort((a, b) => a.sira - b.sira)
    ),

  istasyonlar: () =>
    cached("metro.istasyonlar.2", GUN, async () =>
      (await metroGet("GetStations"))
        .map((s) => {
          const EK = { 253: [40.9792, 29.2445], 254: [40.9727, 29.2566], 255: [40.9655, 29.269] };
          let lat = +s.DetailInfo?.Latitude;
          let lon = +s.DetailInfo?.Longitude;
          if ((!lat || !lon) && EK[s.Id]) [lat, lon] = EK[s.Id];
          return {
            id: s.Id,
            ad: s.Description || s.Name,
            hatId: s.LineId,
            hat: s.LineName,
            sira: s.Order,
            lat,
            lon,
          };
        })
        .filter((s) => isFinite(s.lat) && isFinite(s.lon) && s.lat && s.lon)
    ),

  yonler: (hatId) =>
    cached("metro.yon." + hatId, GUN, async () =>
      (await metroGet("GetDirectionById/" + hatId)).map((d) => ({
        id: d.DirectionId,
        ad: d.DirectionName,
      }))
    ),

  async saatler(istId, hatId, yonId) {
    if (tarifesizIstasyon(istId)) throw metroHatasi();
    try {
      const canli = await metroLive.saatlerCanli(istId, hatId, yonId);
      void saatleriSakla({ istId, yonId, ...canli }).catch(() => {});
      return canli;
    } catch (e) {
      const kayitli = await kayitliSaatler({ istId, yonId });
      if (kayitli) return kayitli;
      throw e;
    }
  },

  async saatlerCanli(istId, hatId, yonId) {
    const j = JSON.parse(
      await http(METRO + "GetTimeTable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          BoardingStationId: istId,
          LineId: hatId,
          DirectionId: yonId,
          DateTime: Zaman.yerelISO(),
        }),
      })
    );
    if (!j.Success) throw metroHatasi(j);
    const d = (j.Data || [])[0];
    return d ? { hedef: d.LastStation, saatler: d.TimeInfos?.Times || [] } : { hedef: "", saatler: [] };
  },

  durum: async ({ liveOnly = false } = {}) => {
    try {
      return (await metroGet("GetServiceStatuses", liveOnly))
        .filter((s) => s?.IsActive)
        .map((s) => ({
          hatId: s.LineId,
          hat: s.LineName,
          metin: typeof s.Description === "string" ? s.Description.trim() : "",
          ...(liveOnly && { saat: s.UpdateDate }),
        }));
    } catch (error) {
      if (liveOnly) throw error;
      return [];
    }
  },
};
// Diğer Metro uçları (yönler, sefer saatleri…) canlıdır; yalnız hat ve istasyon listesinin yedeği var.
for (const [key, fn] of Object.entries(metroLive)) if (!(key in metro)) metro[key] = fn;

const marmaray = {
  hatBilgi() {
    return {
      id: "MR",
      ad: "Marmaray",
      uzun: "Gebze – Halkalı Banliyö Hattı",
      renk: "#0ea5e9",
      ilk: "05:58",
      son: "00:00",
    };
  },

  async istasyonlar() {
    return marmarayStationList();
  },

  saatler(istIdx, simdiDk = Zaman.simdi()) {
    const idx = Math.max(0, Math.min(MARMARAY_STATIONS.length - 1, Number(istIdx) || 0));
    const pendikIdx = 11;
    const atakoyIdx = 35;
    const toplam = MARMARAY_STATIONS[MARMARAY_STATIONS.length - 1][3];
    const istDk = MARMARAY_STATIONS[idx][3];
    const inner = idx >= pendikIdx && idx <= atakoyIdx;

    const genTimes = (dir) => {
      const out = [];
      const start = 360; // 06:00
      const end = 1438; // 23:58
      const step = inner ? 8 : 15;
      for (let dep = start; dep <= end; dep += step) {
        const isFull = (dep - start) % 15 === 0;
        if (!inner && !isFull) continue;
        let pass;
        if (dir === "halkali") {
          const originDk = isFull ? 0 : MARMARAY_STATIONS[pendikIdx][3];
          pass = dep + (istDk - originDk);
        } else {
          const originDk = isFull ? toplam : MARMARAY_STATIONS[atakoyIdx][3];
          pass = dep + (originDk - istDk);
        }
        if (pass >= simdiDk - 1 && pass <= simdiDk + 180) {
          out.push(Zaman.saatFormat(pass));
        }
      }
      return [...new Set(out)].slice(0, 12);
    };

    return [
      {
        hedef: idx === MARMARAY_STATIONS.length - 1 ? "Halkalı (Son Durak)" : "Halkalı Yönü",
        saatler: idx === MARMARAY_STATIONS.length - 1 ? [] : genTimes("halkali"),
      },
      {
        hedef: idx === 0 ? "Gebze (Son Durak)" : "Gebze Yönü",
        saatler: idx === 0 ? [] : genTimes("gebze"),
      },
    ];
  },

  aktifTrenler(simdiDk = Zaman.simdi()) {
    const seferler = [];
    const pendikIdx = 11;
    const atakoyIdx = 35;
    const fullStations = MARMARAY_STATIONS.map(([ad, lat, lon]) => ({ ad, lat, lon }));
    const fullT = MARMARAY_STATIONS.map((s) => s[3]);
    const innerStations = fullStations.slice(pendikIdx, atakoyIdx + 1);
    const innerT = fullT.slice(pendikIdx, atakoyIdx + 1).map((x) => x - fullT[pendikIdx]);

    const addTrips = (prefix, hedef, d, t, step, originStart, originEnd) => {
      const dur = t[t.length - 1];
      for (let dep = Math.max(originStart, Math.floor((simdiDk - dur) / step) * step); dep <= Math.min(originEnd, simdiDk + 15); dep += step) {
        if (simdiDk < dep || simdiDk > dep + dur) continue;
        seferler.push({
          key: `${prefix}@${dep}`,
          hat: "Marmaray",
          renk: "#0ea5e9",
          tur: "marmaray",
          hedef,
          d,
          t: t.map((x) => dep + x),
        });
      }
    };

    addTrips("MR-H", "Halkalı", fullStations, fullT, 15, 360, 1425);
    addTrips("MR-G", "Gebze", fullStations.slice().reverse(), fullT.slice().reverse().map((x) => fullT[fullT.length - 1] - x), 15, 360, 1425);
    addTrips("MR-A", "Ataköy", innerStations, innerT, 16, 368, 1400);
    addTrips("MR-P", "Pendik", innerStations.slice().reverse(), innerT.slice().reverse().map((x) => innerT[innerT.length - 1] - x), 16, 368, 1400);
    return seferler;
  },
};

const vapur = {
  /** Uygulamayla gelen tarife: { hatlar, tarifeler }. Canlı istek atmaz. */
  paket: () => fetchStaticJson("vapur.json"),

  hatlar: () =>
    cached("vapur.hatlar", GUN, async () => {
      try {
        const doc = new DOMParser().parseFromString(await http(VAPUR + "/tr/seferler"), "text/html");
        const seen = new Set();
        const out = [];
        for (const a of doc.querySelectorAll('a[href*="/seferler/ic-hatlar/"]')) {
          const href = a.getAttribute("href");
          const parca = href.split("/").filter(Boolean);
          if (parca.length < 5 || seen.has(href)) continue;
          seen.add(href);
          const grup =
            {
              "istanbul-ici-hatlar": "İstanbul İçi",
              "bogaz-hatlari": "Boğaz",
              "adalar-hatlari": "Adalar",
            }[parca[3]] || "Diğer";
          out.push({ ad: a.textContent.trim().replace(/\s+/g, " "), url: VAPUR + href, grup });
        }
        return out;
      } catch (e) {
        const st = await fetchStaticJson("vapur.json");
        if (st?.hatlar?.length) return st.hatlar;
        throw e;
      }
    }),

  tarife: (url) =>
    cached("vapur.t." + url, 6 * 36e5, async () => {
      try {
        const doc = new DOMParser().parseFromString(await http(url), "text/html");
        const tablolar = [];
        let baslik = "";
        for (const el of doc.querySelectorAll("h2, table")) {
          if (el.tagName === "H2") {
            baslik = el.textContent.trim().replace(/\s+/g, " ");
            continue;
          }
          const satirlar = [...el.querySelectorAll("tr")].map((tr) =>
            [...tr.children].map((c) => c.textContent.trim().replace(/\s+/g, " "))
          );
          if (!satirlar.length) continue;
          const ilkVeri = satirlar.findIndex((r) => r.some((c) => /^\d{1,2}[:.]\d{2}/.test(c)));
          if (ilkVeri < 0) continue;
          const ust = satirlar.slice(0, ilkVeri);
          const not = ust
            .filter((r) => r.length === 1)
            .map((r) => r[0])
            .join(" ");
          const basliklar = ust.filter((r) => r.length > 1);
          tablolar.push({ baslik, not, basliklar, satirlar: satirlar.slice(ilkVeri) });
        }
        return tablolar;
      } catch (e) {
        const st = await fetchStaticJson("vapur.json");
        if (st?.tarifeler?.[url]) return st.tarifeler[url];
        throw e;
      }
    }),

  async tumu() {
    const hatlar = await vapur.hatlar();
    const out = new Array(hatlar.length);
    let i = 0;
    async function isci() {
      while (i < hatlar.length) {
        const k = i++;
        try {
          out[k] = { ad: hatlar[k].ad, tablolar: await vapur.tarife(hatlar[k].url) };
        } catch {
          out[k] = null;
        }
      }
    }
    await Promise.all([isci(), isci(), isci(), isci()]);
    return out.filter(Boolean);
  },
};

const trafik = {
  geometri: (seviye) =>
    cached("trafik.geo." + seviye, 7 * GUN, async () => {
      const l = JSON.parse(await http(TKM + "TrafficData/v3/Segments/" + seviye));
      return l
        .map((s) => {
          let g;
          try {
            g = JSON.parse(s.G);
          } catch {
            return null;
          }
          // Bozuk tek segment ("null", nesne) tüm geometri yüklemesini düşürmesin.
          if (!Array.isArray(g)) return null;
          const duz = [];
          let a = 90;
          let b = 180;
          let c = -90;
          let d = -180;
          for (const pt of g) {
            if (!Array.isArray(pt)) continue;
            const [la, lo] = pt;
            duz.push(Math.round(la * 1e5) / 1e5, Math.round(lo * 1e5) / 1e5);
            if (la < a) a = la;
            if (lo < b) b = lo;
            if (la > c) c = la;
            if (lo > d) d = lo;
          }
          return [s.S, duz, a, b, c, d];
        })
        .filter(Boolean);
    }),

  async veri() {
    const m = mem.get("trafik.veri");
    if (m && Date.now() - m.t < 90e3) return m.d;
    const j = JSON.parse(await http(TKM + "TrafficData/v4/SegmentData"));
    const d = new Map((j.Data || []).map((x) => [x.S, [x.C, x.V]]));
    mem.set("trafik.veri", { t: Date.now(), d });
    return d;
  },

  async indeks() {
    try {
      return JSON.parse(await http(TKM + "TrafficData/v1/TrafficIndex_Sc1_Cont"));
    } catch {
      return null;
    }
  },
};

const iskeleler = () =>
  cached("iskeleler", 30 * GUN, async () =>
    JSON.parse(await http(TKM + "IntensityMap/v2/Piers"))
      .map((p) => ({ ad: p.NM, lat: +p.LT, lon: +p.LN, op: p.OP }))
      .filter((p) => p.lat && p.lon)
  );

const ispark = {
  liste: () =>
    cached("ispark.liste", 2 * 60e3, async () => {
      try {
        const l = JSON.parse(await http(ISPARK_URL));
        return (Array.isArray(l) ? l : [])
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
      } catch (e) {
        const st = await fetchStaticJson("ispark.json");
        if (st && st.length) return st;
        throw e;
      }
    }),

  async yakinlar(pt, maxM = 1500) {
    const list = await ispark.liste();
    const rad = (d) => (d * Math.PI) / 180;
    const dist = (a, b) => {
      const dLat = rad(b.lat - a.lat);
      const dLon = rad(b.lon - a.lon);
      const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
      return 2 * 6371000 * Math.asin(Math.sqrt(h));
    };
    return list
      .map((p) => ({ ...p, metre: dist(pt, p) }))
      .filter((p) => p.metre <= maxM)
      .sort((a, b) => a.metre - b.metre);
  },
};

const transitous = {
  async plan(a, b, zamanISO) {
    const u = `${TR}plan?fromPlace=${a.lat},${a.lon}&toPlace=${b.lat},${b.lon}&time=${encodeURIComponent(
      zamanISO
    )}&numItineraries=5&maxPreTransitTime=1200&maxPostTransitTime=1200`;
    const j = JSON.parse(await http(u));
    return j.itineraries || [];
  },

  /** Sokak sokak yürüyüş: çizgi ve her parçanın sokak adı. Yol yoksa null. */
  async yuru(a, b) {
    const u = `${TR}plan?fromPlace=${koordinat(a.lat)},${koordinat(a.lon)}&toPlace=${koordinat(b.lat)},${koordinat(b.lon)}&transitModes=&directModes=WALK&maxDirectTime=5400`;
    const leg = JSON.parse(await http(u)).direct?.[0]?.legs?.find((l) => l.mode === "WALK");
    if (!leg?.legGeometry?.points) return null;
    let m = 0;
    const sokaklar = [];
    for (const s of leg.steps || []) {
      if (s.streetName && sokaklar[sokaklar.length - 1]?.ad !== s.streetName) sokaklar.push({ m, ad: s.streetName });
      m += Number(s.distance) || 0;
    }
    return { noktalar: polylineCoz(leg.legGeometry.points, leg.legGeometry.precision || 7), sokaklar };
  },

  async yerAra(metin, yakin) {
    const l = await transitous.geocode(metin, yakin, getLang(), false, true);
    return l.map((x) => {
      const typeKey =
        x.type === "STOP"
          ? "discovery.typeStop"
          : x.type === "ADDRESS"
          ? "discovery.typeAddress"
          : x.type === "STREET"
          ? "discovery.typeStreet"
          : "discovery.typePlace";
      const district = (x.areas || []).find((a) => a?.adminLevel === 6)?.name || "";
      const typeLabel = t(typeKey);
      const alt = district && district.toLocaleLowerCase("tr") !== String(x.name || "").toLocaleLowerCase("tr")
        ? `${district} · ${typeLabel}`
        : typeLabel;
      return {
        ad: x.name,
        alt,
        placeType: x.type || "PLACE",
        areas: x.areas || [],
        lat: x.lat,
        lon: x.lon,
        tur: x.type === "STOP" ? "durak" : "yer",
      };
    });
  },

  async geocode(metin, yakin, language = "tr", useProxyFallback = false, istanbulOnly = true, options = {}) {
    const fetchOne = async (type) => {
      const u =
        `${TR}geocode?text=${encodeURIComponent(metin)}&language=${language === "en" ? "en" : "tr"}` +
        (yakin ? `&place=${yakin.lat},${yakin.lon}` : "&place=41.01,28.98") +
        (type ? `&type=${encodeURIComponent(type)}` : "");
      const direct = () => http(u, { strict: useProxyFallback }).then(JSON.parse);
      const l = useProxyFallback && Bridge.runtime !== "node" ? await direct().catch(async () =>
        JSON.parse(await http(u, { forceProxy: true, strict: true }))) : await direct();
      return Array.isArray(l) ? l : [];
    };

    let rows;
    if (Array.isArray(options?.types) && options.types.length) {
      const settled = await Promise.allSettled(options.types.map((type) => fetchOne(type)));
      const fulfilled = settled.filter((s) => s.status === "fulfilled");
      if (!fulfilled.length) throw settled[0]?.reason || new Error("Geocode failed");
      rows = fulfilled.flatMap((s) => s.value);
    } else {
      rows = await fetchOne(options?.type || "");
    }

    return rows.filter((x) =>
      Number.isFinite(x?.lat) &&
      Number.isFinite(x?.lon) &&
      (!istanbulOnly ||
        (x.lat > 40.78 &&
          x.lat < 41.36 &&
          x.lon > 28.0 &&
          x.lon < 29.95 &&
          isIstanbulProvince(x.areas)))
    );
  },

  async yakinDuraklar(lat, lon, yaricapM = 650) {
    const dLat = yaricapM / 111000;
    const dLon = yaricapM / (111000 * Math.cos((lat * Math.PI) / 180));
    const min = `${(lat - dLat).toFixed(5)},${(lon - dLon).toFixed(5)}`;
    const max = `${(lat + dLat).toFixed(5)},${(lon + dLon).toFixed(5)}`;
    const l = JSON.parse(await http(`${TR}map/stops?min=${min}&max=${max}`));
    const rad = (d) => (d * Math.PI) / 180;
    const dist = (aLat, aLon) => {
      const la = rad(aLat - lat);
      const lo = rad(aLon - lon);
      const h =
        Math.sin(la / 2) ** 2 +
        Math.cos(rad(lat)) * Math.cos(rad(aLat)) * Math.sin(lo / 2) ** 2;
      return 2 * 6371000 * Math.asin(Math.sqrt(h));
    };
    return (Array.isArray(l) ? l : [])
      .map((s) => ({
        stopId: s.stopId,
        kod: s.stopCode || "",
        ad: s.name,
        lat: s.lat,
        lon: s.lon,
        yonBilgi: (s.description || "").replace(/^direction:\s*/i, "").trim(),
        modlar: s.modes || [],
        metre: Math.round(dist(s.lat, s.lon)),
      }))
      .filter((s) => s.metre <= yaricapM)
      .sort((a, b) => a.metre - b.metre);
  },

  async durakSaatleri(stopId, adet = 12) {
    const j = JSON.parse(await http(`${TR}stoptimes?stopId=${encodeURIComponent(stopId)}&n=${adet}`));
    return (j.stopTimes || []).map((st) => ({
      hat: st.routeShortName || st.displayName || "",
      yon: st.headsign || st.tripTo?.name || "",
      kalkisISO: st.place?.departure || st.place?.scheduledDeparture || "",
      canli: !!st.realTime,
      mod: st.mode || "BUS",
    }));
  },
};

/** Gün dakikası → "SS:DD" (uygulamanın hizmet günü kuralı Zaman.dk ile çözülür). */
const dkSaat = (d) => String(Math.floor(d / 60) % 24).padStart(2, "0") + ":" + String(d % 60).padStart(2, "0");

/** Gömülü tarifeden (public/data/iett-sefer.json) bir hattı canlı tarifeyle aynı biçimde açar. */
export function seferGomuluHat(veri, kod) {
  const h = veri?.hatlar?.[kod];
  if (!h) return null;
  const out = {};
  for (const [y, gunler] of Object.entries(h)) {
    out[y] = {};
    for (const [g, s] of Object.entries(gunler)) out[y][g] = s ? s.split(",").map((x) => dkSaat(+x)) : [];
  }
  return out;
}

/**
 * Gömülü tarifeden bir gün tipinin tablosu: { hat: { yon: [hizmet dakikası, …] } }. Hatta o gün
 * o yönde sefer yoksa boş dizi (rota motoru hattı kullanmaz); verisi olmayan hat tabloda yoktur.
 */
export function seferGunTablosu(veri, gunTipi) {
  const out = {};
  for (const [kod, h] of Object.entries(veri?.hatlar || {})) {
    const o = {};
    for (const [y, gunler] of Object.entries(h)) {
      const s = gunler[gunTipi];
      o[y] = s ? s.split(",").map((x) => Zaman.dk(dkSaat(+x))).filter((x) => x != null).sort((a, b) => a - b) : [];
    }
    out[kod] = o;
  }
  return out;
}

const ag = {
  /** Tüm İETT hatlarının planlanan sefer saatleri (gömülü; canlı tarife gelince o kullanılır). */
  sefer() {
    return fetchStaticJson("iett-sefer.json");
  },

  async temel() {
    // TKM iskele listesi (dış servis, 25 sn'ye kadar sürebilir) rota ağının kurulmasını en fazla
    // bütçe kadar bekletir; önbelleğe girince sonraki kurulumda kullanılır.
    const [hatlar, istasyonlar, mb, isk] = await Promise.all([
      metro.hatlar(),
      metro.istasyonlar(),
      iett.duraklar("34G").catch(() => ({})),
      withinBudget(iskeleler().catch(() => []), FIRST_PAINT_BUDGET_MS, []),
    ]);
    return { hatlar, istasyonlar, metrobus: mb, iskeleler: isk };
  },

  async otobus(ilerleme, zorla) {
    const ANAHTAR = "iett.ag.v1";
    if (!zorla) {
      const st = await loadIettAg();
      if (st && st.hatlar && st.hatlar.length > 100) {
        eskiIettAgKopyalariniSil();
        return st;
      }
      const c = await KV.get(ANAHTAR, 7 * GUN);
      if (c && c.hatlar && c.hatlar.length > 100) return c;
    }
    const hatlar = await iett.hatlar();
    const ob = { duraklar: {}, hatlar: [], zaman: Date.now() };
    let i = 0;
    let bitti = 0;
    async function isci() {
      while (i < hatlar.length) {
        const h = hatlar[i++];
        try {
          const yonler = await iett.duraklar(h.kod);
          const yon = {};
          for (const [y, l] of Object.entries(yonler)) {
            yon[y] = l.map((d) => {
              ob.duraklar[d.kod] = [Math.round(d.lat * 1e5) / 1e5, Math.round(d.lon * 1e5) / 1e5, d.ad];
              return d.kod;
            });
          }
          if (Object.keys(yon).length) {
            ob.hatlar.push({ kod: h.kod, mb: /METROBÜS/i.test(h.tarife || ""), yon });
          }
        } catch {}
        bitti++;
        if (ilerleme && (bitti % 10 === 0 || bitti === hatlar.length)) {
          ilerleme(bitti, hatlar.length, ob);
        }
      }
    }
    await Promise.all(Array.from({ length: 6 }, isci));
    if (ob.hatlar.length > 100) KV.set(ANAHTAR, ob);
    return ob;
  },
};

const tarife = {
  async canliMetro() {
    try {
      const json = JSON.parse(await http(METRO + "GetTicketPrice/TR"));
      return parseMetroTicketPriceResponse(json);
    } catch {
      return null;
    }
  },

  async yukle({ canli = false, now = Date.now() } = {}) {
    const statik = await fetchStaticJson("tarife.json");
    let checked = validateTarife(statik, { now, allowFallback: true });
    if (canli) {
      const liveMetro = await tarife.canliMetro();
      if (liveMetro) {
        const merged = mergeVerifiedTarife({
          metroApi: liveMetro,
          baseTarife: checked.tarife,
          fetchedAt: new Date(now).toISOString(),
        });
        checked = validateTarife(merged, { now, allowFallback: true });
      }
    }
    setActiveTarife(checked.tarife, { now });
    return checked;
  },
};

const dolum = {
  liste: (opts) => OpenData.dolumNoktalari(opts),
  yakinlar: (pt, opts) => OpenData.yakinDolum(pt, opts),
};

const wifi = {
  liste: (opts) => OpenData.ibbWifi(opts),
  yakinlar: (pt, opts) => OpenData.yakinWifi(pt, opts),
};

export const API = { iett, metro, marmaray, vapur, trafik, iskeleler, ispark, transitous, ag, tarife, dolum, wifi, http, loadIettAg };
