// mapController ↔ liveSim köprüsü. Yalnız gerektiğinde (canlı veri başarılı geldiğinde tarifeyi
// tazelemek ya da kesintide tahmin üretmek için) tembel yüklenir; açılış paketine girmez.
import { API } from "../core/api.js";
import { KV } from "../core/storage.js";
import { Zaman } from "../core/time.js";
import {
  adaySimule, bacakHizi, duyuruEtkisi, seferAdaylari, yaklasanSimule,
} from "../engines/liveSim.js";

const SON_KONUM_TTL_MS = 45 * 60e3;
const KAYNAK_TTL_MS = 20 * 60e3;
const ILK_TARIFE_BEKLEME_MS = 4000;

/**
 * @param {object} d
 * @param {object} d.S uygulama durumu (arac, hatVeri, canliHata, aktifHatlar)
 * @param {object} d.Trafik mapController trafik önbelleği ({ zaman })
 * @param {object} d.TrafficEngine
 * @param {(hat: string, liste: object[]) => void} d.konumIsle
 * @param {(hat: string) => Promise<void>} d.hatHazirla
 * @param {(hat: string) => void} d.aracCiz
 * @param {() => Promise<void>} d.trafikVerisiHazirla
 * @param {(v: object, yon: string, p: {lat:number, lon:number}) => {lat:number, lon:number}} [d.yolaOturt]
 *   durak-durak tahmini konumu güzergâh çizgisine oturtur
 */
export function createSimBridge({ S, Trafik, TrafficEngine, konumIsle, hatHazirla, aracCiz, trafikVerisiHazirla, yolaOturt = (v, yon, p) => p }) {
  const sonKonumYazim = new Map();
  const kaynaklar = new Map();

  // Tarife ve duyurular veri sağlıklıyken arka planda tazelenir (20 dk): canlı veri kesildiğinde
  // simülasyon İETT'nin o günkü güncel saatleriyle çalışır. Kesinti sırasında da 20 dk'da bir denenir.
  function kaynakTazele(hat) {
    const k = kaynaklar.get(hat) || { at: 0, seferler: null, duyurular: [], yukleniyor: null };
    kaynaklar.set(hat, k);
    if (k.yukleniyor || (k.at && Date.now() - k.at < KAYNAK_TTL_MS)) return k;
    k.at = Date.now();
    k.yukleniyor = Promise.all([
      API.iett.seferlerCanli(hat).catch(() => API.iett.seferler(hat)).catch(() => null),
      API.iett.hatDuyurulari(hat).catch(() => []),
    ]).then(([seferler, duyurular]) => {
      if (seferler && Object.keys(seferler).length) k.seferler = seferler;
      k.duyurular = Array.isArray(duyurular) ? duyurular : [];
    }).finally(() => { k.yukleniyor = null; });
    return k;
  }

  function hizFn(v) {
    return (from, to, gozlenen) => bacakHizi({
      gozlenen,
      tipik: v.hiz || 15,
      koridor: Trafik.zaman ? TrafficEngine.getCorridorSpeed?.(from, to)?.speedKmH : null,
    });
  }

  /** Canlı veri başarılı geldi: son konumu diske yaz (dakikada bir), tarifeyi tazele, tahmini kaldır. */
  function basarili(hat, liste) {
    const now = Date.now();
    if (now - (sonKonumYazim.get(hat) || 0) >= 60e3) {
      sonKonumYazim.set(hat, now);
      void KV.set("sonKonum." + hat, { ms: now, liste: Array.isArray(liste) ? liste : [] });
    }
    kaynakTazele(hat);
    return temizle(hat);
  }

  function temizle(hat) {
    const v = S.hatVeri[hat];
    let degisti = Boolean(v?.sim);
    if (v) v.sim = null;
    for (const a of S.arac.values()) {
      if (a.hat !== hat || !a.tahmini) continue;
      a.tahmini = false;
      a.gor = { lat: a.gercek.lat, lon: a.gercek.lon };
      degisti = true;
    }
    return degisti;
  }

  /** Canlı veri yok: son gerçek veriden, güncel tarife, duyuru ve trafikle sefer adaylarını kurar. */
  async function hazirla(hat) {
    const v = S.hatVeri[hat];
    if (!v) return false;
    if (!v.duraklar) await hatHazirla(hat);
    if (!v.duraklar) return false;
    if (!v.otobusler) {
      // Bu oturumda hiç canlı veri gelmedi: diskteki son gerçek konumlar (en çok 45 dk).
      const kayit = await KV.get("sonKonum." + hat, SON_KONUM_TTL_MS);
      if (kayit?.liste?.length) {
        konumIsle(hat, kayit.liste);
        v.zaman = kayit.ms;
      }
    }
    void trafikVerisiHazirla();
    const kaynak = kaynakTazele(hat);
    if (!kaynak.seferler && kaynak.yukleniyor) {
      await Promise.race([kaynak.yukleniyor, new Promise((r) => setTimeout(r, ILK_TARIFE_BEKLEME_MS))]);
    }
    const seferler = kaynak.seferler || v.seferler || {};
    const duyuru = duyuruEtkisi(kaynak.duyurular);
    const nowMs = Date.now();
    const simdiDk = Zaman.simdi();
    const gun = Zaman.gunTipi();
    const adaylar = {};
    for (const [yon, liste] of Object.entries(v.duraklar)) {
      if (!liste?.length) continue;
      const araclar = [...S.arac.values()]
        .filter((a) => a.hat === hat && a.yon === yon)
        .map((a) => ({ kapino: a.kapino, gercek: a.gercek, hiz: a.hiz, bus: a.b || null }));
      const kalkislarDk = (seferler?.[yon]?.[gun] || []).map((x) => Zaman.dk(x)).filter((x) => Number.isFinite(x));
      adaylar[yon] = seferAdaylari({
        liste, araclar, kalkislarDk, simdiDk, nowMs,
        sonBasariMs: Number.isFinite(v.zaman) ? v.zaman : null,
        tipikHiz: v.hiz || 15,
        duyuru,
      });
    }
    v.sim = { at: nowMs, duyuru, adaylar };
    // Harita: kalkmış araçlar simüle konuma kayar ("tahmini" görünüm); sefer başında bekleyen yerinde kalır.
    const hf = hizFn(v);
    for (const [yon, list] of Object.entries(adaylar)) {
      for (const aday of list) {
        const a = aday.kapino ? S.arac.get(hat + "/" + aday.kapino) : null;
        if (!a) continue;
        const st = adaySimule(v.duraklar[yon], aday, { nowMs, hizFn: hf });
        if (!st || st.bekliyor) continue;
        a.gor = yolaOturt(v, yon, { lat: st.konum.lat, lon: st.konum.lon });
        a.tahmini = true;
      }
    }
    if (S.aktifHatlar.has(hat)) aracCiz(hat);
    return true;
  }

  /** yaklasanOtobusler'in kesinti hâli; simülasyon kurulmadıysa null. */
  function yaklasan(hat, yon, hedefIndex) {
    const v = S.hatVeri[hat];
    const liste = v?.duraklar?.[yon];
    if (!liste || !v.sim?.adaylar?.[yon]) return null;
    return yaklasanSimule({
      liste,
      adaylar: v.sim.adaylar[yon],
      hedefIndex,
      nowMs: Date.now(),
      hizFn: hizFn(v),
      yon,
      duyuru: v.sim.duyuru,
      cezaFn: Trafik.zaman ? (a, b) => TrafficEngine.getIncidentPenalty?.(a, b)?.penaltyMin : null,
    }).map((x) => ({ ...x, gozlenen: false }));
  }

  return { hazirla, basarili, temizle, yaklasan };
}
