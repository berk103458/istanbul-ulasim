// Canlı otobüsün iki GPS konumu arasındaki tahmini hareketi (haritadaki işaret ve varış tahmini).
//
// Son gözlenen hızı sabit sürdürmek yerine:
//  - Araç son görüldüğü noktadan, güzergâh çizgisi üzerinde ilerler.
//  - Her durak aralığında hız: hattın tipik hızı + son gözlenen hız harmanı, o yoldaki canlı
//    trafik hızı üst sınırdır (liveSim.bacakHizi ile aynı kural).
//  - Her durakta bekleme payı (yolcu indirme/bindirme) uygulanır.
//  - Son konumda durmuş görülen araç önce bekler (durakta: kalan bekleme, yolda: trafik/ışık).
//  - Son veriden çok uzun süre geçtiyse araç daha fazla ilerletilmez (belirsizlik büyür).
// Saf fonksiyonlardır; zaman ve trafik dışarıdan verilir.
import { metre, project } from "../core/routeShapes.js";
import { bacakHizi } from "./liveSim.js";

/** Ara durakta ortalama bekleme (sn). */
export const DURAK_BEKLEME_SN = 18;
/** Durmuş görülen aracın yoldaki tahmini bekleme süresi (ışık / sıkışıklık, sn). */
export const YOLDA_DURMA_SN = 20;
/** Son gerçek konumdan bu kadar saniye sonra araç ilerletilmez. */
export const MAX_ILERLETME_SN = 300;
/** Bu mesafede araç "durakta" sayılır (m). */
const DURAKTA_M = 45;

/**
 * Hat yönü için hareket hattı: çizgi, kümülatif mesafeler ve durakların çizgi üzerindeki yeri.
 * @param {Array<{lat:number, lon:number}>} duraklar
 * @param {[number, number][]|null} sekil güzergâh çizgisi; yoksa durak-durak
 */
export function hareketHatti(duraklar, sekil = null) {
  const line = sekil?.length >= 2 ? sekil : duraklar.map((d) => [d.lat, d.lon]);
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + metre(line[i - 1], line[i]));
  // Duraklar sırayla izdüşürülür (ring hatlarda aynı noktaya iki kez dönen çizgi için).
  const durakS = [];
  let from = 0;
  for (const d of duraklar) {
    const pr = project(line, [d.lat, d.lon], from, 150);
    durakS.push(pr.s);
    from = pr.i;
  }
  for (let i = 1; i < durakS.length; i++) if (durakS[i] < durakS[i - 1]) durakS[i] = durakS[i - 1];
  return { line, cum, durakS, toplam: cum[cum.length - 1] };
}

/** Çizgi üzerinde baştan `s` metredeki nokta. */
export function noktaS(h, s) {
  const { line, cum } = h;
  if (s <= 0) return line[0];
  if (s >= h.toplam) return line[line.length - 1];
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (cum[m] <= s) lo = m;
    else hi = m;
  }
  const seg = cum[hi] - cum[lo];
  const t = seg ? (s - cum[lo]) / seg : 0;
  const a = line[lo];
  const b = line[hi];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Konumun çizgi üzerindeki yeri (m); çizgiden uzaksa null. */
export function yerS(h, p, maxSapmaM = 250) {
  const pr = project(h.line, [p.lat, p.lon]);
  return pr.d <= maxSapmaM ? pr.s : null;
}

/**
 * Son gerçek konumdan `gecenSn` saniye sonraki tahmini yer.
 * @param {ReturnType<typeof hareketHatti>} h
 * @param {object} p
 * @param {number} p.s0 son gerçek konumun çizgi üzerindeki yeri (m)
 * @param {number} p.gecenSn son gerçek konumdan bu yana geçen süre
 * @param {number|null} [p.gozlenenKmSa] son ölçülen hız
 * @param {number} [p.tipikKmSa] hattın tipik hızı
 * @param {(k: number) => number|null} [p.koridorKmSa] k→k+1 durak aralığındaki trafik hızı
 * @returns {{ s: number, siradaki: number, durakta: boolean, bitti: boolean }}
 */
export function ilerletS(h, { s0, gecenSn, gozlenenKmSa = null, tipikKmSa = 15, koridorKmSa = null }) {
  const { durakS } = h;
  const son = durakS.length - 1;
  let s = Math.max(0, Math.min(h.toplam, s0));
  let t = Math.max(0, Math.min(MAX_ILERLETME_SN, gecenSn));
  // Sıradaki durak: araçtan ileride kalan ilk durak.
  let k = durakS.findIndex((x) => x > s + 5);
  if (k < 0) return { s: Math.min(s, durakS[son] ?? s), siradaki: son + 1, durakta: true, bitti: true };
  const oncekiM = k > 0 ? s - durakS[k - 1] : Infinity;
  const sonrakiM = durakS[k] - s;
  const duraktaGoruldu = Math.min(oncekiM, sonrakiM) <= DURAKTA_M;
  const durmus = Number.isFinite(gozlenenKmSa) && gozlenenKmSa < 3;

  // Durmuş görülen araç önce bekler.
  if (durmus) t -= duraktaGoruldu ? DURAK_BEKLEME_SN : YOLDA_DURMA_SN;
  else if (duraktaGoruldu && sonrakiM <= DURAKTA_M) {
    // Durağa varmak üzere görülmüş: durağa gelir, bekler.
    const v = hizMs(gozlenenKmSa, tipikKmSa, koridorKmSa?.(k - 1));
    t -= sonrakiM / v + DURAK_BEKLEME_SN;
    s = durakS[k];
    k++;
  }
  if (t <= 0) return { s, siradaki: k, durakta: duraktaGoruldu, bitti: k > son };

  while (k <= son) {
    const v = hizMs(gozlenenKmSa, tipikKmSa, koridorKmSa?.(k - 1));
    const gap = durakS[k] - s;
    const sure = gap / v;
    if (t < sure) return { s: s + v * t, siradaki: k, durakta: false, bitti: false };
    t -= sure;
    s = durakS[k];
    k++;
    if (k > son) break;
    if (t < DURAK_BEKLEME_SN) return { s, siradaki: k, durakta: true, bitti: false };
    t -= DURAK_BEKLEME_SN;
  }
  return { s: durakS[son], siradaki: son + 1, durakta: true, bitti: true };
}

function hizMs(gozlenen, tipik, koridor) {
  return (bacakHizi({ gozlenen, tipik, koridor }) * 1000) / 3600;
}
