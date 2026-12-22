/**
 * Gömülü İETT tarifesinden durak varışları: hattın ilk durağından kalkış saatine, o durağa kadarki
 * tahmini yol süresi (rota motoruyla aynı hesap) eklenir. İstek atmaz; sonuç her zaman "tarife"dir.
 */
import { seferGunTablosu } from "./api.js";
import { Zaman, hizmetGunu } from "./time.js";
import { Plan } from "./router.js";
import { lineClosure } from "../../shared/lineClosures.js";

/** Bundan uzak kalkış listede gösterilmez. */
export const TARIFE_UFUK_DK = 60;

const hatDizini = new WeakMap();
function hatBul(ag, kod) {
  let m = hatDizini.get(ag);
  if (!m) hatDizini.set(ag, (m = new Map(ag.hatlar.map((h) => [h.kod, h]))));
  return m.get(kod);
}

let tablo = null;
function gunTablosu(sefer, gunTipi) {
  if (tablo?.sefer !== sefer || tablo.gunTipi !== gunTipi) tablo = { sefer, gunTipi, veri: seferGunTablosu(sefer, gunTipi) };
  return tablo.veri;
}

/** Durak sırası → o durağa tahmini dakika (hattın ilk durağından). Son durak ya da eksik konumda null. */
function durakOfseti(ag, h, kodlar, kod, dk, haftaIci) {
  const i = kodlar.findIndex((k) => String(k) === String(kod));
  // Son durakta binilmez.
  if (i < 0 || i === kodlar.length - 1) return null;
  const noktalar = kodlar.slice(0, i + 1).map((k) => ag.duraklar?.[k]);
  if (noktalar.some((d) => !Array.isArray(d))) return null;
  return Plan.durakSureleri(noktalar.map(([lat, lon]) => ({ lat, lon })), Boolean(h.mb), Plan.otobusHiz(dk, haftaIci ? 1 : 0)).at(-1);
}

/** Günün son kalkışı (hat başından). Gece boyu süren hatta (ertesi ilk sefere 2 saatten az) null. */
function gununSonu(kalkislar) {
  const son = Math.max(...kalkislar);
  return Math.min(...kalkislar) + 1440 - son >= 120 ? son : null;
}

/**
 * Hat başından bundan uzak durakta kendi yol süresi tahminimiz kullanılmaz: 19 Aralık 2026'da 49 durakta
 * yayınlanmış durak saatleriyle karşılaştırmada sapma 20 dakikadan sonra 11-20 dakikaya çıkıyordu.
 */
export const GUVENILIR_OFSET_DK = 20;

/** Son sefere bu kadar kala uyarı gösterilir. */
export const SON_SEFER_UFUK_DK = 90;

/**
 * Günün son seferi yaklaşan hatlar: [{ hat, kalkisDk, cikti }]. `kalkisDk` İETT'nin yayınladığı, hattın ilk
 * durağından son kalkıştır (durağa varış tahmini değil); `cikti`: araç yola çıktı, bu durağı henüz geçmemiş olabilir.
 */
export function sonSeferler({ ag, sefer, kod, hatlar, simdi, gunTipi, now = new Date() }) {
  if (!ag?.hatlar || !sefer?.hatlar || !hatlar?.length || !Number.isFinite(simdi)) return [];
  const gun = gunTablosu(sefer, gunTipi);
  const out = new Map();
  for (const hat of hatlar) {
    if (lineClosure(hat, now)) continue;
    const h = hatBul(ag, hat);
    for (const [yon, kodlar] of Object.entries(h?.yon || {})) {
      const kalkislar = gun[hat]?.[yon];
      const son = kalkislar?.length ? gununSonu(kalkislar) : null;
      const ofset = son == null ? null : durakOfseti(ag, h, kodlar, kod, simdi, gunTipi === "I");
      if (ofset == null || son - simdi > SON_SEFER_UFUK_DK || son + ofset < simdi) continue;
      // İki yönde de geçen durakta geç olan yazılır: erken uyarı yolcuyu yanıltmasın.
      if (!out.has(hat) || out.get(hat).kalkisDk < son) out.set(hat, { hat, kalkisDk: son, cikti: son < simdi });
    }
  }
  return [...out.values()].sort((a, b) => a.kalkisDk - b.kalkisDk);
}

/** Yayınlanmış durak saatlerini (Transitous durakSaatleri) widget tarifesi biçimine çevirir. */
export function yayinTarifesi(saatler, now = Date.now()) {
  const gelecek = (saatler || [])
    .map((x) => ({ hat: String(x?.hat || ""), ms: Date.parse(x?.kalkisISO) }))
    .filter((x) => x.hat && x.ms > now && !lineClosure(x.hat, new Date(now)))
    .sort((a, b) => a.ms - b.ms);
  if (!gelecek.length) return null;
  const baseMs = Math.floor(now / 60000) * 60000;
  const lines = [...new Set(gelecek.map((x) => x.hat))];
  return { baseMs, lines, items: gelecek.map((x) => [Math.round((x.ms - baseMs) / 60000), lines.indexOf(x.hat)]) };
}

/**
 * Widget için durağın önümüzdeki günlerdeki tüm tarifeli kalkışları. Uygulama açılmadan da doğru saat
 * gösterilebilsin diye sıkışık biçimdedir: items = [[baseMs'ten dakika, lines dizini], …], zamana göre sıralı.
 */
export function durakTarifesi({ ag, sefer, kod, now = Date.now(), gun = 7, enCok = 4000 }) {
  const bugun = hizmetGunu(new Date(now));
  if (!ag?.hatlar || !sefer?.hatlar || !kod || !bugun) return null;
  const gecen = ag.hatlar.flatMap((h) =>
    lineClosure(h.kod, new Date(now)) ? [] : Object.entries(h.yon || {}).filter(([, l]) => l.some((k) => String(k) === String(kod))).map(([yon, l]) => ({ h, yon, l }))
  );
  if (!gecen.length) return null;
  const gunBasi = Date.parse(`${bugun.tarih}T00:00:00+03:00`);
  const simdiDk = (now - gunBasi) / 60000;
  const lines = [];
  const items = [];
  const ofsetler = new Map();
  for (let g = 0; g < gun; g++) {
    const gunTipi = Zaman.gunTipi(new Date(gunBasi + g * 86400000 + 12 * 3600000));
    const tabloGun = gunTablosu(sefer, gunTipi);
    for (const [s, { h, yon, l }] of gecen.entries()) {
      for (const k of tabloGun[h.kod]?.[yon] || []) {
        const hiz = Plan.otobusHiz(k, gunTipi === "I" ? 1 : 0);
        const key = `${s}|${hiz.sehir}|${hiz.yol}`;
        if (!ofsetler.has(key)) ofsetler.set(key, durakOfseti(ag, h, l, kod, k, gunTipi === "I"));
        const ofset = ofsetler.get(key);
        if (ofset == null || ofset > GUVENILIR_OFSET_DK) continue;
        const dk = Math.round(g * 1440 + k + ofset);
        if (dk < simdiDk) continue;
        let n = lines.indexOf(h.kod);
        if (n < 0) n = lines.push(h.kod) - 1;
        items.push([dk, n]);
      }
    }
  }
  if (!items.length) return null;
  items.sort((a, b) => a[0] - b[0]);
  return { baseMs: gunBasi, lines, items: items.slice(0, enCok) };
}

/**
 * @param {{ag:object, sefer:object, kod:string, hatlar:string[], simdi:number, gunTipi:string, ufuk?:number}} g
 *   `simdi`: hizmet günü dakikası (Zaman.simdi()).
 * @returns {Array<{hat:string, dk:number, kaynak:"tarife", tahmini:true, son?:true}>} yakından uzağa, hat başına en
 *   yakın sefer (`yonBasina` verilirse her yönün o kadar seferi, `hedef` = son durak adıyla); `son`: o yönde günün son seferi; `tahmini`: yol süresi bizim hesabımız ("~")
 */
export function tarifeVarislari({ ag, sefer, kod, hatlar, simdi, gunTipi, ufuk = TARIFE_UFUK_DK, yonBasina = 0 }) {
  if (!ag?.hatlar || !sefer?.hatlar || !hatlar?.length || !Number.isFinite(simdi)) return [];
  const gun = gunTablosu(sefer, gunTipi);
  const out = [];
  for (const hat of hatlar) {
    // Uzun süreli kapalı hattın (T3) tarifesi durur ama seferi yoktur.
    if (lineClosure(hat)) continue;
    const h = hatBul(ag, hat);
    let en = null;
    let enSon = false;
    for (const [yon, kodlar] of Object.entries(h?.yon || {})) {
      const kalkislar = gun[hat]?.[yon];
      if (!kalkislar?.length) continue;
      const ofset = durakOfseti(ag, h, kodlar, kod, simdi, gunTipi === "I");
      if (ofset == null || ofset > GUVENILIR_OFSET_DK) continue;
      const son = gununSonu(kalkislar);
      if (yonBasina) {
        const hedef = ag.duraklar?.[kodlar.at(-1)]?.[2] || "";
        out.push(...kalkislar
          .map((k) => ({ k, v: k + ofset - simdi < -720 ? k + ofset - simdi + 1440 : k + ofset - simdi }))
          .filter(({ v }) => v >= 0 && v <= ufuk)
          .sort((a, b) => a.v - b.v)
          .slice(0, yonBasina)
          .map(({ k, v }) => ({ hat, dk: Math.round(v), kaynak: "tarife", tahmini: true, hedef, ...(k === son && { son: true }) })));
        continue;
      }
      for (const k of kalkislar) {
        let v = k + ofset - simdi;
        if (v < -720) v += 1440;
        if (v >= 0 && v <= ufuk && (en == null || v < en)) {
          en = v;
          enSon = k === son;
        }
      }
    }
    if (en != null) out.push({ hat, dk: Math.round(en), kaynak: "tarife", tahmini: true, ...(enSon && { son: true }) });
  }
  return out.sort((a, b) => a.dk - b.dk);
}
