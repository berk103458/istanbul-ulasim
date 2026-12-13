// İETT canlı konum servisi yanıt vermediğinde çalışan tahmin (simülasyon) motoru.
// Yalnız canlı veri düşünce mapController tarafından tembel yüklenir; saf fonksiyonlardır.
//
// İnce çizgi (kalkış kuralı):
//  - Hareket hâlinde görülmüş araç, son gerçek konumundan trafik hızıyla ilerletilir.
//  - Sefer başında (ilk durakta) beklerken görülen araç İLERLETİLMEZ. Tarifedeki kalkış saati
//    gelene kadar "kalkacak" olarak durur; saat geçtiyse ve hâlâ veri yoksa o saatte kalkmış sayılır.
//  - Hiç görülmemiş planlı sefer, kalkış saatinden önce asla yolda gösterilmez. Canlı veri varken
//    görünmeyen (muhtemelen yapılmayan) seferler uydurulmaz: yalnız son başarılı veriden sonra
//    kalkması gereken seferler simüle edilir.
//  - İETT "iptal / sefer yapılmayacak" duyurusu varsa planlı sefer simüle edilmez.
import { Core } from "../core/geo.js";
import { normalizeDisruptions } from "./disruptionEngine.js";

/** Son gerçek veriden bu kadar dakika sonra tahmin bırakılır (belirsizlik anlamsızlaşır). */
export const SIM_MAX_YAS_DK = 45;
/** İlk duraktan bu mesafeye çıkmamış araç "kalkmadı" sayılır. */
export const KALKIS_YARICAP_M = 250;
/** Yaklaşan seferler için ileriye bakılan pencere. */
export const ILERI_PENCERE_DK = 30;
const YOL_KATSAYISI = 1.15;
const DURAK_BEKLEME_DK = 0.35;
const GECIKME_DUYURU_DK = 5;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ara = (a, b, f) => ({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f });

/**
 * Bir bacak için hız (km/sa). Anlık gözlenen hız tek başına güvenilmez; hattın tipik hızıyla
 * harmanlanır. Koridor trafik hızı varsa üst sınırdır (köprü/ana arter yoğunluğu).
 */
export function bacakHizi({ gozlenen = null, tipik = 15, koridor = null } = {}) {
  const base = Number.isFinite(tipik) && tipik > 0 ? tipik : 15;
  let v = Number.isFinite(gozlenen) && gozlenen >= 4 ? gozlenen * 0.4 + base * 0.6 : base;
  if (Number.isFinite(koridor) && koridor > 2) v = Math.min(v, Math.max(5, koridor * 0.72));
  return clamp(v, 5, 45);
}

/**
 * Araç son gözleminde seferine başlamış mı? Sefer başında bekleyen ya da hat sonuna varmış araç
 * ilerletilmez.
 * @returns {{ kalkti: boolean, neden: null|"veri-yok"|"sefer-basi"|"sefer-sonu" }}
 */
export function kalktiMi(liste, konum, { hizKmSa = null } = {}) {
  if (!Array.isArray(liste) || liste.length < 2 || !Core.gecerliKonum(konum)) return { kalkti: false, neden: "veri-yok" };
  const yakin = Core.enYakinIndex(liste, konum);
  const son = liste.length - 1;
  if (yakin.index >= son && yakin.metre < 150) return { kalkti: false, neden: "sefer-sonu" };
  const ilkM = Core.mesafe(liste[0], konum);
  const hareketli = Number.isFinite(hizKmSa) && hizKmSa >= 4;
  if (ilkM < KALKIS_YARICAP_M && !hareketli) return { kalkti: false, neden: "sefer-basi" };
  if (yakin.index === 0 && !hareketli) return { kalkti: false, neden: "sefer-basi" };
  return { kalkti: true, neden: null };
}

/** `{konum, siradaki}` noktasından `dk` dakika ilerletir; durakta bekleme payı dahildir. */
export function ilerlet(liste, { konum, siradaki }, dk, hizFn) {
  let pos = konum;
  let i = siradaki;
  let kalan = Math.max(0, dk);
  while (i < liste.length) {
    const hedef = liste[i];
    const m = Core.mesafe(pos, hedef) * YOL_KATSAYISI;
    const bacakDk = (m / 1000 / hizFn(pos, hedef)) * 60;
    if (kalan < bacakDk) {
      return { konum: ara(pos, hedef, bacakDk > 0 ? kalan / bacakDk : 0), siradaki: i, bitti: false };
    }
    kalan -= bacakDk + DURAK_BEKLEME_DK;
    pos = { lat: hedef.lat, lon: hedef.lon };
    i++;
    if (kalan < 0) return { konum: pos, siradaki: i, bitti: i >= liste.length };
  }
  return { konum: pos, siradaki: liste.length, bitti: true };
}

/** Simüle konumdan hedef durağa kalan süre; hedef geçildiyse null. */
export function kalanSure(liste, { konum, siradaki }, hedefIndex, hizFn) {
  if (!Number.isInteger(hedefIndex) || hedefIndex < 0 || hedefIndex >= liste.length || siradaki > hedefIndex) return null;
  let pos = konum;
  let dk = 0;
  let metre = 0;
  for (let i = siradaki; i <= hedefIndex; i++) {
    const m = Core.mesafe(pos, liste[i]) * YOL_KATSAYISI;
    metre += m;
    dk += (m / 1000 / hizFn(pos, liste[i])) * 60;
    if (i < hedefIndex) dk += DURAK_BEKLEME_DK;
    pos = liste[i];
  }
  return { dk, metre: Math.round(metre), durakSayisi: hedefIndex - siradaki };
}

/** Belirsizlik aralığı: son veriden geçen süre ve kalan yol büyüdükçe genişler. */
export function aralik(merkezDk, belirsizDk) {
  const b = 1 + 0.25 * Math.max(0, belirsizDk) + 0.12 * Math.max(0, merkezDk);
  return { alt: Math.max(0, Math.round(merkezDk - b * 0.5)), ust: Math.max(1, Math.round(merkezDk + b)) };
}

/** İETT hat duyurularının tahmine etkisi (disruptionEngine sınıflandırmasıyla). */
export function duyuruEtkisi(rows) {
  const list = normalizeDisruptions("iett", Array.isArray(rows) ? rows : []);
  const pick = (kind) => list.find((d) => d.kind === kind) || null;
  const iptal = pick("cancellation") || pick("interruption");
  const guzergah = pick("reroute");
  const gecikme = pick("delay");
  return {
    iptal: Boolean(iptal),
    guzergah: Boolean(guzergah),
    gecikmeDk: gecikme ? GECIKME_DUYURU_DK : 0,
    mesaj: (iptal || guzergah || gecikme)?.message || "",
  };
}

const dkFark = (k, simdiDk) => {
  let d = k - simdiDk;
  if (d < -720) d += 1440;
  if (d > 720) d -= 1440;
  return d;
};

/**
 * Bir hat yönü için sefer adayları: kalkmış araçlar, sefer başında bekleyen araçlar ve tarifedeki
 * planlı seferler eşleştirilir.
 * @param {object} p
 * @param {Array<{lat:number, lon:number}>} p.liste yönün durak dizisi
 * @param {Array<{kapino:string, gercek:{lat:number, lon:number, ms:number}, hiz:number|null, bus?:object}>} p.araclar bu yöndeki son gözlemler
 * @param {number[]} p.kalkislarDk o günün planlı kalkışları (hizmet dakikası)
 * @param {number} p.simdiDk Zaman.simdi()
 * @param {number} p.nowMs
 * @param {number|null} p.sonBasariMs son başarılı canlı veri zamanı (yoksa null)
 * @param {number} p.tipikHiz hattın tipik hızı (km/sa)
 * @param {{ iptal: boolean }} [p.duyuru]
 */
export function seferAdaylari({ liste, araclar = [], kalkislarDk = [], simdiDk, nowMs, sonBasariMs = null, tipikHiz = 15, duyuru = null }) {
  const adaylar = [];
  const toplamM = liste.reduce((s, d, i) => (i ? s + Core.mesafe(liste[i - 1], d) * YOL_KATSAYISI : 0), 0);
  const seferDk = (toplamM / 1000 / tipikHiz) * 60 + liste.length * DURAK_BEKLEME_DK;
  const kalkmis = [];
  const bekleyen = [];
  for (const a of araclar) {
    if (!a?.gercek?.ms || !Core.gecerliKonum(a.gercek)) continue;
    const yasDk = (nowMs - a.gercek.ms) / 60000;
    if (!(yasDk >= 0) || yasDk > SIM_MAX_YAS_DK) continue;
    const k = kalktiMi(liste, a.gercek, { hizKmSa: a.hiz });
    if (k.kalkti) {
      // Gözlemden geriye: aracın ilk duraktan çıktığı tahmini dakika (planlı seferle eşleştirmek için).
      const yolM = Core.mesafe(liste[0], a.gercek) * YOL_KATSAYISI;
      const gozlemDk = simdiDk - yasDk;
      kalkmis.push({ ...a, tahminiKalkisDk: gozlemDk - (yolM / 1000 / tipikHiz) * 60 });
    } else if (k.neden === "sefer-basi") {
      bekleyen.push({ ...a, gozlemDk: simdiDk - yasDk });
    }
  }
  for (const a of kalkmis) adaylar.push({ tur: "arac", kapino: a.kapino, gercek: a.gercek, hiz: a.hiz, bus: a.bus || null });

  const planlar = [...new Set(kalkislarDk)]
    .map((k) => ({ k, fark: dkFark(k, simdiDk) }))
    .filter(({ fark }) => fark >= -(seferDk + 5) && fark <= ILERI_PENCERE_DK)
    .sort((x, y) => x.fark - y.fark);
  const aralikDk = planlar.length > 1 ? Math.max(4, (planlar[planlar.length - 1].fark - planlar[0].fark) / (planlar.length - 1)) : 10;
  const tolerans = Math.max(4, aralikDk / 2);
  const kullanildi = new Set();
  // 1) Kalkmış araçların karşıladığı planlı seferler tekrar simüle edilmez.
  for (const a of kalkmis) {
    let en = null;
    for (const p of planlar) {
      if (kullanildi.has(p.k)) continue;
      const d = Math.abs(dkFark(p.k, simdiDk) - (a.tahminiKalkisDk - simdiDk));
      if (d <= tolerans && (!en || d < en.d)) en = { p, d };
    }
    if (en) kullanildi.add(en.p.k);
  }
  // 2) Sefer başında bekleyen araç, gözlemden sonraki ilk boş planlı kalkışı yapacaktır.
  const bekleyenEslesme = new Map();
  for (const a of bekleyen.sort((x, y) => x.gozlemDk - y.gozlemDk)) {
    const p = planlar.find((q) => !kullanildi.has(q.k) && q.fark >= dkFark(a.gozlemDk, simdiDk) - 2);
    if (!p) continue;
    kullanildi.add(p.k);
    bekleyenEslesme.set(p.k, a);
  }
  // 3) Planlı seferler: iptal duyurusu varsa hiçbiri; veri varken görülmemiş geçmiş seferler uydurulmaz.
  const sonBasariDk = Number.isFinite(sonBasariMs) ? simdiDk - (nowMs - sonBasariMs) / 60000 : null;
  for (const p of planlar) {
    const bekleyenArac = bekleyenEslesme.get(p.k) || null;
    if (kullanildi.has(p.k) && !bekleyenArac) continue;
    if (duyuru?.iptal) continue;
    const kalkisMs = nowMs + p.fark * 60000;
    if (!bekleyenArac && sonBasariDk != null && p.fark < 0 && simdiDk + p.fark < sonBasariDk - 1) continue;
    adaylar.push({ tur: "plan", kalkisDk: p.k, kalkisMs, kapino: bekleyenArac?.kapino || "", bus: bekleyenArac?.bus || null });
  }
  return adaylar;
}

/**
 * Adayın şimdiki simüle durumu. Planlı sefer kalkış saatinden önce `bekliyor` döner (ilerletilmez).
 * @returns {null | { bekliyor: true, kalkisMs: number } | { konum, siradaki, belirsizDk, kaynak }}
 */
export function adaySimule(liste, aday, { nowMs, hizFn }) {
  if (aday.tur === "arac") {
    const gecenDk = (nowMs - aday.gercek.ms) / 60000;
    if (!(gecenDk >= 0) || gecenDk > SIM_MAX_YAS_DK) return null;
    const s = Core.siradakiDurak(liste, aday.gercek);
    if (s < 0) return null;
    const st = ilerlet(liste, { konum: aday.gercek, siradaki: s }, gecenDk, (a, b) => hizFn(a, b, aday.hiz));
    return st.bitti ? null : { ...st, belirsizDk: gecenDk, kaynak: "arac" };
  }
  const gecenDk = (nowMs - aday.kalkisMs) / 60000;
  if (gecenDk < 0) return { bekliyor: true, kalkisMs: aday.kalkisMs };
  if (gecenDk > SIM_MAX_YAS_DK + 30) return null;
  const st = ilerlet(liste, { konum: liste[0], siradaki: 0 }, gecenDk, (a, b) => hizFn(a, b, null));
  // Planlı sefer zamanında kalktı mı bilinmiyor: belirsizlik kalkıştan itibaren + 3 dk.
  return st.bitti ? null : { ...st, belirsizDk: gecenDk + 3, kaynak: "plan" };
}

/**
 * Hedef durağa yaklaşan simüle seferler; yaklasanOtobusler ile aynı biçim ({bus, t}).
 * `t.durumKod` "SIMULATED" (yolda, tahmini) ya da kalkmamış planlı seferde tarife bilgisi taşır.
 */
export function yaklasanSimule({ liste, adaylar, hedefIndex, nowMs, hizFn, yon, duyuru = null, cezaFn = null }) {
  const out = [];
  for (const aday of adaylar) {
    const st = adaySimule(liste, aday, { nowMs, hizFn });
    if (!st) continue;
    const baseBus = { ...(aday.bus || {}), kapino: aday.kapino || "", yon, simule: true };
    if (st.bekliyor) {
      // Kalkmamış sefer: yalnız tarife (kalkış + yol süresi). Asla "yolda" gösterilmez.
      const yol = kalanSure(liste, { konum: liste[0], siradaki: 0 }, hedefIndex, (a, b) => hizFn(a, b, null));
      if (!yol) continue;
      const bekleDk = (st.kalkisMs - nowMs) / 60000;
      const dakika = Math.max(0, Math.round(bekleDk + yol.dk + (duyuru?.gecikmeDk || 0)));
      out.push({
        bus: { ...baseBus, kalkisMs: st.kalkisMs },
        scheduled: true,
        t: { dakika, metre: yol.metre, durakSayisi: yol.durakSayisi, kaynak: "tarife", scheduled: true, kalkisMs: st.kalkisMs },
      });
      continue;
    }
    const kalan = kalanSure(liste, st, hedefIndex, (a, b) => hizFn(a, b, aday.hiz ?? null));
    if (!kalan) continue;
    const ceza = Number(cezaFn?.(st.konum, liste[hedefIndex])) || 0;
    const merkez = kalan.dk + ceza + (duyuru?.gecikmeDk || 0);
    const { alt, ust } = aralik(merkez, st.belirsizDk);
    out.push({
      bus: { ...baseBus, simKonum: st.konum },
      t: {
        durakSayisi: kalan.durakSayisi,
        metre: kalan.metre,
        dakika: Math.round(merkez),
        saniye: Math.round(merkez * 60),
        altDk: alt,
        ustDk: ust,
        kazaEtkisiDk: ceza,
        trafficFactored: true,
        durumKod: "SIMULATED",
        guven: "low",
        // Planlı (tarifeden) seferin GPS'i yoktur: "GPS 1 sa önce" gibi bir yaş gösterilmez.
        sonGuncellemeSn: st.kaynak === "arac" ? Math.round(st.belirsizDk * 60) : null,
        kaynak: st.kaynak,
        guzergahUyarisi: Boolean(duyuru?.guzergah),
      },
    });
  }
  return out.sort((a, b) => a.t.dakika - b.t.dakika);
}
