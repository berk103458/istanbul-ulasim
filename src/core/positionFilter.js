/**
 * GPS oynamasını süzer: her ölçüm doğruluğu kadar ağırlık alır, dururken nokta yerinde kalır, tek seferlik
 * uzak sıçrama yok sayılır. Android yolculuk takibi aynı kuralları FixFilter.java'da uygular.
 */
import { Core } from "./geo.js";

const EN_AZ_HIZ_MS = 3; // iki ölçüm arasında en az bu kadar hareket beklenir (belirsizlik artışı)
const ADIMLI_HIZ_MS = 1; // adımlar konumu zaten ilerletiyorsa belirsizlik daha az büyür
// Hız 0 "duruyor" demek değildir: telefon bilmediği hızı da 0 bildirir. Yakındaki ölçüm yok sayılır, ama
// uzaklaşan ölçüm noktayı serbest bırakır ve bir süre (HAREKET_MS) yeniden tutulmaz.
const TUTMA_ORANI = 0.7;
const HAREKET_MS = 6000;
const ADIM_TAZE_MS = 2500;
const DURUYOR_MS = 0.4;
const EN_COK_HIZ_MS = 45;
const SICRAMA_ONAY = 3;
const UNUT_MS = 30_000;

export function createPositionFilter() {
  let son = null; // { lat, lon, varyans, at }
  let sicrama = 0;
  let adimMs = -Infinity;
  let hareketMs = -Infinity;

  return {
    /** Adım: konumu `derece` yönünde `metre` ilerletir; sonraki GPS ölçümü düzeltir. İlk ölçümden önce null. */
    step(derece, metre, at) {
      if (!son || at - son.at > UNUT_MS) return null;
      const r = (derece * Math.PI) / 180;
      son.lat += (metre * Math.cos(r)) / 111_195;
      son.lon += (metre * Math.sin(r)) / (111_195 * Math.cos((son.lat * Math.PI) / 180));
      adimMs = at;
      return { lat: son.lat, lon: son.lon };
    },
    /** @returns {{lat:number, lon:number}} süzülmüş konum */
    next({ lat, lon, acc, hiz }, at) {
      const dogruluk = Math.max(3, Number.isFinite(acc) ? acc : 50);
      const basla = () => {
        son = { lat, lon, varyans: dogruluk ** 2, at };
        sicrama = 0;
        return { lat, lon };
      };
      if (!son || at - son.at > UNUT_MS) return basla();
      const dt = Math.max(0, at - son.at) / 1000;
      const m = Core.mesafe(son, { lat, lon });
      if (m > EN_COK_HIZ_MS * dt + 2 * dogruluk + 20) {
        if (++sicrama >= SICRAMA_ONAY) return basla();
        return { lat: son.lat, lon: son.lon };
      }
      sicrama = 0;
      son.at = at;
      const adimli = at - adimMs < ADIM_TAZE_MS;
      if (Number.isFinite(hiz) && hiz < DURUYOR_MS && !adimli && at - hareketMs > HAREKET_MS) {
        if (m < Math.max(5, dogruluk * TUTMA_ORANI)) return { lat: son.lat, lon: son.lon };
        hareketMs = at;
      }
      son.varyans += dt * Math.max(adimli ? ADIMLI_HIZ_MS : EN_AZ_HIZ_MS, Number.isFinite(hiz) ? hiz : 0) ** 2;
      const k = son.varyans / (son.varyans + dogruluk ** 2);
      son.lat += k * (lat - son.lat);
      son.lon += k * (lon - son.lon);
      son.varyans *= 1 - k;
      return { lat: son.lat, lon: son.lon };
    },
  };
}
