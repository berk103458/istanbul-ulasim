/**
 * Raylı sistem istasyon giriş/çıkış kapıları.
 *
 * Veri derleme zamanında OpenStreetMap'ten çekilir (scripts/build-station-entrances.mjs →
 * public/data/istasyon-girisleri.json, © OpenStreetMap katkıcıları, ODbL). Bu modül:
 *  - Overpass öğelerini istasyon başına gruplayan saf derleyici (girisVerisiniDerle),
 *  - bir rota bacağı için "hangi kapıdan gir / çık" seçimini yapan saf fonksiyonları içerir.
 * Etiketsiz (ref/ad yok) kapı seçilirse ya da istasyonda tek kapı haritalanmışsa öneri yapılmaz:
 * eksik veride yanlış kapı göstermektense hiç göstermemek.
 */

const R = 6371000;
const RAD = Math.PI / 180;

/** İki nokta arası metre (haversine). */
export function metreArasi(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** İstasyon adını karşılaştırma için sadeleştirir ("Altunizade Metro İstasyonu" → "altunizade"). */
export function adSadelestir(ad) {
  return String(ad || "")
    .toLocaleLowerCase("tr")
    .replace(/\(.*?\)/g, " ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/\b(metro|istasyonu|istasyon|station|marmaray|funikuler|tunel|m\d+[ab]?)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const ISTASYON_UZAK_M = 450; // stop_area dışı eşlemede kapı–istasyon üst sınırı
const STOP_AREA_UZAK_M = 700;

/**
 * Kapının kullanıcıya gösterilecek etiketi: { ref } ("2", "A") ya da { ad } ("Kuzey Çıkışı").
 * İstasyon adının tekrarı ya da boş etiket → null.
 */
export function kapiEtiketi(tags, istasyonAdi) {
  const ref = String(tags?.ref || "").trim();
  if (ref && ref.length <= 6) return { ref };
  const ad = String(tags?.name || "").trim();
  if (!ad) return null;
  if (/^[0-9]{1,2}[a-z]?$/i.test(ad)) return { ref: ad.toLocaleUpperCase("tr") };
  const m = ad.match(/(?:^|\s)(?:giriş|çıkış|giris|cikis|entrance|exit)(?:\s*(?:no\.?\s*)?:?\s*([0-9]{1,2}[a-z]?)|\s+([a-zç-ü]))$/i);
  if (m) return { ref: (m[1] || m[2]).toLocaleUpperCase("tr") };
  const sade = adSadelestir(ad);
  if (!sade || sade === adSadelestir(istasyonAdi)) return null;
  return { ad };
}

const yuvarla = (x) => Math.round(x * 1e5) / 1e5;

/**
 * Overpass `elements` dizisini istasyon başına gruplar.
 * Eşleme önceliği: kapıyı içeren public_transport=stop_area ilişkisindeki istasyon düğümü;
 * yoksa ISTASYON_UZAK_M içindeki en yakın railway=station/halt düğümü.
 */
export function girisVerisiniDerle(elements, { olusturma = null, kaynakUrl = null } = {}) {
  const kapilar = [];
  const istasyonlar = new Map();
  const iliskiler = [];
  for (const el of elements || []) {
    const tg = el.tags || {};
    if (el.type === "node" && (tg.railway === "subway_entrance" || tg.railway === "train_station_entrance")) kapilar.push(el);
    else if (el.type === "node" && (tg.railway === "station" || tg.railway === "halt") && tg.name) istasyonlar.set(el.id, el);
    else if (el.type === "relation" && tg.public_transport === "stop_area") iliskiler.push(el);
  }
  const kapiIliski = new Map();
  for (const r of iliskiler) {
    const ist = r.members?.find((m) => m.type === "node" && istasyonlar.has(m.ref));
    if (!ist) continue;
    for (const m of r.members) if (m.type === "node" && !kapiIliski.has(m.ref)) kapiIliski.set(m.ref, ist.ref);
  }
  const istListe = [...istasyonlar.values()];
  const gruplar = new Map();
  let eslenmeyen = 0;
  for (const k of kapilar) {
    const p = { lat: k.lat, lon: k.lon };
    let istId = kapiIliski.get(k.id);
    if (istId != null && metreArasi(p, istasyonlar.get(istId)) > STOP_AREA_UZAK_M) istId = null;
    if (istId == null) {
      let enIyi = null;
      let enD = ISTASYON_UZAK_M;
      for (const s of istListe) {
        const d = metreArasi(p, s);
        if (d < enD) {
          enD = d;
          enIyi = s;
        }
      }
      istId = enIyi?.id ?? null;
    }
    if (istId == null) {
      eslenmeyen++;
      continue;
    }
    if (!gruplar.has(istId)) gruplar.set(istId, []);
    gruplar.get(istId).push(k);
  }
  let etiketli = 0;
  const cikti = [];
  for (const [istId, liste] of gruplar) {
    const s = istasyonlar.get(istId);
    const etiketler = liste.map((k) => kapiEtiketi(k.tags, s.tags.name));
    // Aynı adı taşıyan birden çok kapı ("M2, Şişhane Metro İstasyon Girişi") ayırt edici değil.
    const adSayisi = {};
    for (const et of etiketler) if (et?.ad) adSayisi[et.ad] = (adSayisi[et.ad] || 0) + 1;
    const etiketOf = new Map(liste.map((k, i) => [k, etiketler[i]?.ad && adSayisi[etiketler[i].ad] > 1 ? null : etiketler[i]]));
    const g = liste
      .sort((a, b) => a.id - b.id)
      .map((k) => {
        const et = etiketOf.get(k);
        if (et) etiketli++;
        const o = { lat: yuvarla(k.lat), lon: yuvarla(k.lon), osm: k.id };
        if (et?.ref) o.ref = et.ref;
        if (et?.ad) o.ad = et.ad;
        if (k.tags?.wheelchair === "yes") o.asansor = true;
        return o;
      });
    cikti.push({ ad: s.tags.name, lat: yuvarla(s.lat), lon: yuvarla(s.lon), osm: s.id, g });
  }
  cikti.sort((a, b) => a.osm - b.osm);
  return {
    schemaVersion: 1,
    olusturma,
    kaynak: {
      ad: "OpenStreetMap (Overpass API)",
      url: kaynakUrl,
      atif: "© OpenStreetMap katkıcıları",
      lisans: "Open Database License (ODbL) 1.0",
      lisansUrl: "https://www.openstreetmap.org/copyright",
    },
    ozet: { kapi: kapilar.length, eslenmeyen, etiketli },
    istasyonlar: cikti,
  };
}

/** Rota durağına (lat, lon, ad) karşılık gelen OSM istasyonu: ad eşleşmesi öncelikli, yoksa çok yakın olan. */
export function istasyonBul(veri, durak) {
  if (!durak || !Number.isFinite(durak.lat) || !Number.isFinite(durak.lon)) return null;
  const hedefAd = adSadelestir(durak.ad);
  let adli = null;
  let adliD = 400;
  let yakin = null;
  let yakinD = 150;
  for (const s of veri?.istasyonlar || []) {
    const d = metreArasi(durak, s);
    if (d > 400) continue;
    const sAd = adSadelestir(s.ad);
    if (hedefAd && sAd && (sAd === hedefAd || sAd.includes(hedefAd) || hedefAd.includes(sAd)) && d < adliD) {
      adliD = d;
      adli = s;
    }
    if (d < yakinD) {
      yakinD = d;
      yakin = s;
    }
  }
  return adli || yakin;
}

/**
 * İstasyonun `hedef` noktasına en yakın kapısı. Öneri yalnız şu koşullarda döner:
 * istasyonda en az iki kapı haritalanmış ve seçilen kapının etiketi (ref/ad) var.
 */
export function kapiSec(istasyon, hedef) {
  const g = istasyon?.g || [];
  if (g.length < 2 || !hedef || !Number.isFinite(hedef.lat) || !Number.isFinite(hedef.lon)) return null;
  let enIyi = null;
  let enD = Infinity;
  for (const k of g) {
    const d = metreArasi(hedef, k);
    if (d < enD) {
      enD = d;
      enIyi = k;
    }
  }
  if (!enIyi || (!enIyi.ref && !enIyi.ad)) return null;
  return { ...enIyi, istasyon: istasyon.ad, mesafe: Math.round(enD) };
}

/** Girişi/çıkışı sokaktan yapılan raylı türler (tramvay/teleferik açık peronlu, kapısı yok). */
export const KAPILI_TURLER = new Set(["metro", "marmaray", "fun"]);

/**
 * Rota bacakları için kapı önerileri: { [bacakIndeksi]: { giris?, cikis? } }.
 * Biniş: önceki bacak yürüyüşse onun başlangıcına en yakın kapı. Öncesinde başka bir kapılı
 * raylı bacak varsa (istasyon içi aktarma) öneri yok. İniş: sonraki yürüyüşün hedefine göre, simetrik.
 */
export function rotaKapilari(bacaklar, veri) {
  const sonuc = {};
  if (!veri?.istasyonlar?.length || !Array.isArray(bacaklar)) return sonuc;
  const kapili = (b) => b && KAPILI_TURLER.has(b.tur);
  bacaklar.forEach((b, i) => {
    if (!kapili(b)) return;
    const once = bacaklar[i - 1];
    const sonra = bacaklar[i + 1];
    const oncekiArac = once?.tur === "yuru" ? bacaklar[i - 2] : once;
    const sonrakiArac = sonra?.tur === "yuru" ? bacaklar[i + 2] : sonra;
    const o = {};
    if (once?.tur === "yuru" && !kapili(oncekiArac)) {
      const k = kapiSec(istasyonBul(veri, b.from), once.from);
      if (k) o.giris = k;
    }
    if (sonra?.tur === "yuru" && !kapili(sonrakiArac)) {
      const k = kapiSec(istasyonBul(veri, b.to), sonra.to);
      if (k) o.cikis = k;
    }
    if (o.giris || o.cikis) sonuc[i] = o;
  });
  return sonuc;
}

/**
 * Türkçe ayrılma hâli eki ("2'den", "3'ten", "6'dan", "A'dan"). Okunuşun son ünlüsü ve son
 * ünsüzün sertliğine göre seçilir. Bilinmeyen biçimde null (çağıran ek gerektirmeyen metne düşer).
 */
export function ayrilmaEki(ref) {
  const s = String(ref || "")
    .trim()
    .toLocaleUpperCase("tr");
  // Sayının okunuşunda son kelime: son basamak (sıfır değilse) yoksa onlar/yüzler.
  const RAKAM = { 1: "bir", 2: "iki", 3: "üç", 4: "dört", 5: "beş", 6: "altı", 7: "yedi", 8: "sekiz", 9: "dokuz" };
  const ONLAR = { 1: "on", 2: "yirmi", 3: "otuz", 4: "kırk", 5: "elli", 6: "altmış", 7: "yetmiş", 8: "seksen", 9: "doksan" };
  let okunus = null;
  const m = s.match(/^(\d{1,2})([A-ZÇĞİÖŞÜ])?$/);
  if (m && m[2]) okunus = harfOkunus(m[2]);
  else if (m) {
    const n = Number(m[1]);
    if (n === 0) okunus = "sıfır";
    else if (n % 10) okunus = RAKAM[n % 10];
    else okunus = ONLAR[n / 10];
  } else if (/^[A-ZÇĞİÖŞÜ]$/.test(s)) okunus = harfOkunus(s);
  if (!okunus) return null;
  const unluler = okunus.match(/[aeıioöuü]/g);
  const son = unluler[unluler.length - 1];
  const kalin = "aıou".includes(son);
  const sert = /[çfhkpsşt]$/.test(okunus);
  return `'${sert ? "t" : "d"}${kalin ? "a" : "e"}n`;
}

function harfOkunus(h) {
  const OZEL = { A: "a", E: "e", I: "ı", İ: "i", O: "o", Ö: "ö", U: "u", Ü: "ü", Ğ: "yumuşak ge" };
  return OZEL[h] || `${h.toLocaleLowerCase("tr")}e`;
}

let veriP = null;
/** public/data/istasyon-girisleri.json: tek indirme, oturum boyunca önbellekte. Hata → null (öneri gösterilmez). */
export function girisVerisiYukle() {
  if (typeof fetch !== "function") return Promise.resolve(null);
  veriP ||= fetch("./data/istasyon-girisleri.json")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  return veriP;
}
