/**
 * Adım sayıcı: telefonun ivme ölçerinden yürüyüş ritmini bulur (izin gerektirmez, veri cihazdan çıkmaz).
 * Ekrana bakarak yürürken sarsıntı zayıftır, eşik bu yüzden düşüktür; yanlış sayımı ritim önler: art arda en az
 * dört vuruş ve birbirine yakın aralıklar gerekir, sonra her vuruş bir adımdır.
 */
const ESIK = 0.4; // m/s², yerçekimi çıkarılmış ve yumuşatılmış ivme
const BIRAK = 0.05; // yeni adım için ivme önce bunun altına inmeli
const EN_AZ_ARA_MS = 280;
const EN_COK_ARA_MS = 1100;
const RITIM = 4;
const ARALIK_OYNAMA = 0.4; // ardışık adım aralıkları en çok bu oranda farklı olur

export function createStepDetector(onStep) {
  let yercekimi = null;
  let yumusak = 0;
  let sonOlcum = 0;
  let sonVurus = -Infinity;
  let hazir = true;
  let seri = 0;
  let sonAra = 0;

  /** @param {number} buyukluk toplam ivme (yerçekimi dâhil), m/s² */
  return function olcum(buyukluk, t) {
    if (!Number.isFinite(buyukluk)) return;
    const dt = Math.min(0.2, Math.max(0, (t - sonOlcum) / 1000));
    sonOlcum = t;
    if (yercekimi == null) {
      yercekimi = buyukluk;
      return;
    }
    yercekimi += (1 - Math.exp(-dt / 1.2)) * (buyukluk - yercekimi);
    yumusak += (1 - Math.exp(-dt / 0.06)) * (buyukluk - yercekimi - yumusak);
    if (yumusak < BIRAK) hazir = true;
    if (!hazir || yumusak < ESIK || t - sonVurus < EN_AZ_ARA_MS) return;
    hazir = false;
    const ara = t - sonVurus;
    const duzenli = !sonAra || Math.abs(ara - sonAra) <= ARALIK_OYNAMA * sonAra;
    if (ara > EN_COK_ARA_MS) {
      seri = 1;
      sonAra = 0;
    } else {
      seri = duzenli ? seri + 1 : 1;
      sonAra = ara;
    }
    sonVurus = t;
    if (seri >= RITIM) onStep(t);
  };
}

/** Sayfa görünürken ve dinleyen varken sensörü açar; dönen işlev kapatır. */
export function adimDinle(onStep) {
  if (typeof window === "undefined" || typeof document === "undefined" || !("ondevicemotion" in window)) return () => {};
  const olcum = createStepDetector(onStep);
  const olay = (e) => {
    const a = e.accelerationIncludingGravity;
    if (a && a.x != null) olcum(Math.hypot(a.x, a.y, a.z), performance.now());
  };
  window.addEventListener("devicemotion", olay);
  return () => window.removeEventListener("devicemotion", olay);
}
