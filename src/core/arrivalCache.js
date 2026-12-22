/**
 * Durak başına son bilinen varışlar (yalnız bellekte). Yakınımda listesi durak satırında en yakın
 * 1-2 varışı bu önbellekten gösterir: liste için yeni canlı istek BAŞLATILMAZ (İETT istek bütçesi,
 * server/iettBudget.js). Kaynaklar: açılmış durak panosunun hesapladığı kalkışlar, haritada zaten
 * çekilmiş hat konumları ve gömülü İETT tarifesi (scheduledArrivals.js). Veri yoksa ya da bayatsa hiçbir şey gösterilmez (uydurma yok).
 *
 * Kayıt: { hat, dk (kayıt anındaki kalan dakika), kaynak: "canli" | "tarife", veriMs (verinin
 * kendi zamanı: GPS ya da hesap anı) }.
 */

/** Canlı tahmin bu kadar eskiyse gösterilmez. */
export const CANLI_EN_COK_MS = 3 * 60_000;
/** Tarife satırı (saat sabittir) bu kadar süre geçerli sayılır. */
export const TARIFE_EN_COK_MS = 30 * 60_000;

const kayitlar = new Map();
const dinleyiciler = new Set();

/** Yeni varış kaydı olunca çağrılır (Yakınımda listesi kendini yeniler). Abonelikten çıkış döner. */
export function varisDinle(fn) {
  dinleyiciler.add(fn);
  return () => dinleyiciler.delete(fn);
}

/** Durak anahtarı: İETT durak kodu, yoksa ad + yaklaşık konum. */
export function durakAnahtari(stop) {
  if (!stop) return "";
  if (stop.kod) return `k:${stop.kod}`;
  if (stop.stopId) return `s:${stop.stopId}`;
  if (Number.isFinite(stop.lat) && Number.isFinite(stop.lon)) return `p:${String(stop.ad || "").toLocaleLowerCase("tr")}:${stop.lat.toFixed(4)}:${stop.lon.toFixed(4)}`;
  return "";
}

/** Bir durağın varışlarını kaydeder (önceki kayıt değişir). */
export function varisKaydet(stop, satirlar, now = Date.now()) {
  const key = durakAnahtari(stop);
  if (!key) return;
  const temiz = (satirlar || [])
    .filter((r) => r && r.hat && Number.isFinite(r.dk) && r.dk >= 0 && (r.kaynak === "canli" || r.kaynak === "tarife"))
    .map((r) => ({ hat: String(r.hat), dk: r.dk, kaynak: r.kaynak, veriMs: Number.isFinite(r.veriMs) ? r.veriMs : now, ...(r.hedef && { hedef: String(r.hedef) }), ...(r.son && { son: true }), ...(r.tahmini && { tahmini: true }) }));
  kayitlar.set(key, { at: now, satirlar: temiz });
  if (kayitlar.size > 200) kayitlar.delete(kayitlar.keys().next().value);
  for (const fn of dinleyiciler) {
    try {
      fn(key);
    } catch {
      // dinleyici hatası kaydı engellemez
    }
  }
}

/**
 * Duraktaki en yakın varışlar (varsayılan 2), kayıttan bu yana geçen süre düşülmüş olarak.
 * Geçmiş ya da bayat olanlar elenir; aynı hattın yalnız en yakını kalır.
 * @returns {Array<{hat:string, dk:number, kaynak:"canli"|"tarife", yasSn:number}>}
 */
export function varisOku(stop, now = Date.now(), adet = 2) {
  const e = kayitlar.get(durakAnahtari(stop));
  if (!e) return [];
  const gecenDk = (now - e.at) / 60_000;
  const gor = new Set();
  return e.satirlar
    .filter((r) => (r.kaynak === "canli" ? now - r.veriMs <= CANLI_EN_COK_MS : now - e.at <= TARIFE_EN_COK_MS))
    .map((r) => ({ hat: r.hat, dk: Math.round(r.dk - gecenDk), kaynak: r.kaynak, yasSn: Math.max(0, Math.round((now - r.veriMs) / 1000)), ...(r.son && { son: true }), ...(r.tahmini && { tahmini: true }) }))
    .filter((r) => r.dk >= 0)
    .sort((a, b) => a.dk - b.dk)
    .filter((r) => (gor.has(r.hat) ? false : (gor.add(r.hat), true)))
    .slice(0, adet);
}

/**
 * Aynı kayıttan pano satırları: hat + yön (hedef) başına sıradaki kalkışlar, yakından uzağa. Canlı
 * dakika bilinen yönde, aynı aracın tarife satırı ikinci kalkış gibi yazılmasın diye en az 3 dakika
 * sonraki tarife kalkışı alınır.
 * @returns {Array<{hat:string, hedef:string, kalkis:Array<{dk:number, kaynak:string}>}>}
 */
export function varisSatirlari(stop, now = Date.now(), adet = 2) {
  const e = kayitlar.get(durakAnahtari(stop));
  if (!e) return [];
  const gecenDk = (now - e.at) / 60_000;
  const gruplar = new Map();
  const sirali = e.satirlar
    .filter((r) => (r.kaynak === "canli" ? now - r.veriMs <= CANLI_EN_COK_MS : now - e.at <= TARIFE_EN_COK_MS))
    .map((r) => ({ ...r, dk: Math.round(r.dk - gecenDk) }))
    .filter((r) => r.dk >= 0)
    .sort((a, b) => a.dk - b.dk);
  for (const r of sirali) {
    const key = `${r.hat}|${String(r.hedef || "").toLocaleLowerCase("tr")}`;
    if (!gruplar.has(key)) gruplar.set(key, { hat: r.hat, hedef: r.hedef || "", kalkis: [] });
    const { kalkis } = gruplar.get(key);
    const onceki = kalkis.at(-1);
    if (kalkis.length >= adet || (onceki && onceki.kaynak !== r.kaynak && r.dk - onceki.dk < 3) || (onceki && onceki.dk === r.dk)) continue;
    kalkis.push({ dk: r.dk, kaynak: r.kaynak, ...(r.son && { son: true }), ...(r.tahmini && { tahmini: true }) });
  }
  return [...gruplar.values()];
}

/** Testler için. */
export function varisOnbellekTemizle() {
  kayitlar.clear();
}
