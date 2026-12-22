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
/**
 * Tarife kalkışı canlı araçtan en az bu kadar önceyse ayrı bir seferdir ve "Tarife" etiketiyle önce yazılır;
 * daha yakınsa gecikmiş aynı araç sayılır ve yazılmaz.
 */
export const BELIRGIN_GEC_DK = 10;
/** Canlı araçtan sonraki tarife kalkışı en az bu kadar sonraysa sıradaki sefer sayılır. */
const AYNI_ARAC_DK = 3;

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

/**
 * Bir durağın varışlarını kaydeder; önceki kayıt değişir. `koru`: önceki kayıttan kalacak satırların kaynağı
 * ("canli", "tarife" ya da "hepsi"): canlı veri gelince tarife kalkışları silinmesin.
 */
export function varisKaydet(stop, satirlar, now = Date.now(), { koru = "" } = {}) {
  const key = durakAnahtari(stop);
  if (!key) return;
  const temiz = (satirlar || [])
    .filter((r) => r && r.hat && Number.isFinite(r.dk) && r.dk >= 0 && (r.kaynak === "canli" || r.kaynak === "tarife"))
    .map((r) => ({ at: now, hat: String(r.hat), dk: r.dk, kaynak: r.kaynak, veriMs: Number.isFinite(r.veriMs) ? r.veriMs : now, ...(r.hedef && { hedef: String(r.hedef) }), ...(r.son && { son: true }), ...(r.tahmini && { tahmini: true }) }));
  const kalan = koru ? (kayitlar.get(key) || []).filter((r) => koru === "hepsi" || r.kaynak === koru) : [];
  kayitlar.set(key, [...kalan, ...temiz]);
  if (kayitlar.size > 200) kayitlar.delete(kayitlar.keys().next().value);
  for (const fn of dinleyiciler) {
    try {
      fn(key);
    } catch {
      // dinleyici hatası kaydı engellemez
    }
  }
}

/** Süresi geçmemiş satırlar, kalan dakikaları şimdiye indirilmiş ve yakından uzağa sıralı. */
function gecerliler(stop, now) {
  return (kayitlar.get(durakAnahtari(stop)) || [])
    .filter((r) => (r.kaynak === "canli" ? now - r.veriMs <= CANLI_EN_COK_MS : now - r.at <= TARIFE_EN_COK_MS))
    .map((r) => ({ ...r, dk: Math.round(r.dk - (now - r.at) / 60_000), yasSn: Math.max(0, Math.round((now - r.veriMs) / 1000)) }))
    .filter((r) => r.dk >= 0)
    .sort((a, b) => a.dk - b.dk);
}

/** Durakta bu kaynaktan geçerli kaydı olan hatlar. */
export function varisHatlari(stop, kaynak, now = Date.now()) {
  return new Set(gecerliler(stop, now).filter((r) => r.kaynak === kaynak).map((r) => r.hat));
}

const yonAdi = (s) => String(s || "").toLocaleLowerCase("tr").trim();

/** Tarife satırının yön adı canlı satırdakinden farklı yazılmış olabilir; aynı yönse canlı yönün adı döner. */
function yonEsle(yon, canliYonler, tarifeYonler) {
  if (canliYonler.has(yon)) return yon;
  if (canliYonler.size === 1 && tarifeYonler.size === 1) return [...canliYonler][0];
  return [...canliYonler].find((c) => c && yon && (c.startsWith(yon) || yon.startsWith(c))) ?? yon;
}

/** Bir hat + yönün sıradaki kalkışları (kural: BELIRGIN_GEC_DK). */
function kalkisSec(rows, adet) {
  const canli = rows.find((r) => r.kaynak === "canli");
  const erken = canli && rows.find((r) => r.kaynak === "tarife" && canli.dk - r.dk >= BELIRGIN_GEC_DK);
  const out = erken ? [erken] : [];
  for (const r of rows) {
    if (out.length >= adet) break;
    if (canli && r.kaynak === "tarife" && r.dk - canli.dk < AYNI_ARAC_DK) continue;
    const onceki = out.at(-1);
    if (onceki && (onceki.dk === r.dk || (onceki.kaynak !== r.kaynak && r.dk - onceki.dk < AYNI_ARAC_DK))) continue;
    out.push(r);
  }
  return out;
}

function gruplar(stop, now, adet) {
  const rows = gecerliler(stop, now);
  const yonler = (hat, kaynak) => new Set(rows.filter((r) => r.hat === hat && r.kaynak === kaynak).map((r) => yonAdi(r.hedef)));
  const out = new Map();
  for (const r of rows) {
    const yon = r.kaynak === "canli" ? yonAdi(r.hedef) : yonEsle(yonAdi(r.hedef), yonler(r.hat, "canli"), yonler(r.hat, "tarife"));
    const key = `${r.hat}|${yon}`;
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(r);
  }
  return [...out.values()].map((g) => ({ hat: g[0].hat, hedef: (g.find((r) => r.kaynak === "canli") || g[0]).hedef || "", kalkis: kalkisSec(g, adet) }));
}

const ozet = (r) => ({ dk: r.dk, kaynak: r.kaynak, ...(r.son && { son: true }), ...(r.tahmini && { tahmini: true }) });

/**
 * Duraktaki en yakın varışlar (varsayılan 2). Geçmiş ya da bayat olanlar elenir; aynı hattın yalnız en yakını
 * kalır. En yakını tarifeyse ve canlı araç belirgin geçse `sonra` o canlı varıştır.
 * @returns {Array<{hat:string, dk:number, kaynak:"canli"|"tarife", yasSn:number, sonra?:object}>}
 */
export function varisOku(stop, now = Date.now(), adet = 2) {
  const gor = new Set();
  return gruplar(stop, now, 2)
    .map(({ kalkis: [r, s] }) => ({ hat: r.hat, ...ozet(r), yasSn: r.yasSn, ...(r.kaynak === "tarife" && s?.kaynak === "canli" && { sonra: { ...ozet(s), yasSn: s.yasSn } }) }))
    .sort((a, b) => a.dk - b.dk)
    .filter((r) => (gor.has(r.hat) ? false : (gor.add(r.hat), true)))
    .slice(0, adet);
}

/**
 * Aynı kayıttan pano satırları: hat + yön (hedef) başına sıradaki kalkışlar. Aynı araç hem canlı hem tarifeden
 * iki kez yazılmaz.
 * @returns {Array<{hat:string, hedef:string, kalkis:Array<{dk:number, kaynak:string}>}>}
 */
export function varisSatirlari(stop, now = Date.now(), adet = 2) {
  return gruplar(stop, now, adet).map((g) => ({ ...g, kalkis: g.kalkis.map(ozet) }));
}

/** Testler için. */
export function varisOnbellekTemizle() {
  kayitlar.clear();
}
