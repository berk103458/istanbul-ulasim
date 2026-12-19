/**
 * Yürüyüş tarifi (saf): sokak çizgisinden dönüşleri çıkarır. Kaynak (Transitous) yalnız çizgi ve sokak
 * adı verir, dönüş yönü vermez; dönüş çizginin açısından hesaplanır. Canlı ilerleme Android'de
 * WalkGuide.java'dadır (ekran kapalıyken de çalışır); burada onun çıktısı metne çevrilir.
 */
const YER = 6_371_000;
const rad = (d) => (d * Math.PI) / 180;

export function metreArasi(a, b) {
  const x = rad(b[1] - a[1]) * Math.cos(rad((a[0] + b[0]) / 2));
  return YER * Math.hypot(x, rad(b[0] - a[0]));
}

/** a → b yönü, kuzeyden saat yönünde derece [0, 360). */
export function yonAcisi(a, b) {
  const x = (b[1] - a[1]) * Math.cos(rad((a[0] + b[0]) / 2));
  return ((Math.atan2(x, b[0] - a[0]) * 180) / Math.PI + 360) % 360;
}

/** İki yön arasındaki işaretli fark (-180, 180]; artı = sağ. */
export function aciFarki(once, sonra) {
  const f = (((sonra - once) % 360) + 360) % 360;
  return f > 180 ? f - 360 : f;
}

const BAKIS_M = 14; // köşedeki küçük kırıklar yerine biraz geriye/ileriye bakılır
const KUME_M = 22; // aynı köşenin birkaç noktası tek dönüştür
const UC_M = 10; // başlangıç ve varışın dibindeki kıvrım tarif edilmez

function yonAdi(fark) {
  const m = Math.abs(fark);
  if (m > 160) return "uturn";
  const taraf = fark > 0 ? "right" : "left";
  return m < 50 ? `slight-${taraf}` : m > 125 ? `sharp-${taraf}` : taraf;
}

/** Çizgi üzerinde `m` metredeki nokta. */
function noktaAt(yol, mesafe, m) {
  const h = Math.max(0, Math.min(mesafe[mesafe.length - 1], m));
  let i = 1;
  while (i < mesafe.length - 1 && mesafe[i] < h) i++;
  const uz = mesafe[i] - mesafe[i - 1];
  const f = uz > 0 ? (h - mesafe[i - 1]) / uz : 0;
  return [yol[i - 1][0] + f * (yol[i][0] - yol[i - 1][0]), yol[i - 1][1] + f * (yol[i][1] - yol[i - 1][1])];
}

/**
 * @param {number[][]} noktalar [lat, lon] sokak çizgisi
 * @param {{m:number, ad:string}[]} [sokaklar] her parçanın başladığı metre ve sokak adı (sıralı)
 * @returns {null | {path:number[][], turns:{m:number, dir:string, name:string}[], toplam:number}}
 */
export function yuruyusTarifi(noktalar, sokaklar = []) {
  const path = [];
  for (const p of noktalar || []) {
    if (!Number.isFinite(p?.[0]) || !Number.isFinite(p?.[1])) continue;
    if (!path.length || metreArasi(path[path.length - 1], p) > 0.5) path.push([p[0], p[1]]);
  }
  if (path.length < 2) return null;
  const mesafe = [0];
  for (let i = 1; i < path.length; i++) mesafe.push(mesafe[i - 1] + metreArasi(path[i - 1], path[i]));
  const toplam = mesafe[mesafe.length - 1];
  const adaylar = [];
  for (let i = 1; i < path.length - 1; i++) {
    const m = mesafe[i];
    if (m < UC_M || toplam - m < UC_M) continue;
    const fark = aciFarki(
      yonAcisi(noktaAt(path, mesafe, m - BAKIS_M), path[i]),
      yonAcisi(path[i], noktaAt(path, mesafe, m + BAKIS_M))
    );
    if (Math.abs(fark) >= 32) adaylar.push({ m, fark });
  }
  const turns = [];
  for (let i = 0; i < adaylar.length; ) {
    let en = adaylar[i];
    let j = i + 1;
    while (j < adaylar.length && adaylar[j].m - adaylar[j - 1].m <= KUME_M && Math.sign(adaylar[j].fark) === Math.sign(en.fark)) {
      if (Math.abs(adaylar[j].fark) > Math.abs(en.fark)) en = adaylar[j];
      j++;
    }
    // Dönüşten hemen sonraki adlı sokak.
    const ad = sokaklar.filter((s) => s.m <= en.m + KUME_M).pop()?.ad || "";
    turns.push({ m: Math.round(en.m), dir: yonAdi(en.fark), name: ad });
    i = j;
  }
  return { path, turns, toplam };
}

/** Çizginin başından `m` metreye kadar olan kısmı (haritada yürünen yol); 0 ise boş. */
export function yolParcasi(path, m) {
  if (!(m > 0) || !(path?.length > 1)) return [];
  const out = [path[0]];
  let gidilen = 0;
  for (let i = 1; i < path.length; i++) {
    const uz = metreArasi(path[i - 1], path[i]);
    if (gidilen + uz >= m) {
      const f = uz > 0 ? (m - gidilen) / uz : 0;
      out.push([path[i - 1][0] + f * (path[i][0] - path[i - 1][0]), path[i - 1][1] + f * (path[i][1] - path[i - 1][1])]);
      return out;
    }
    gidilen += uz;
    out.push(path[i]);
  }
  return out;
}

/** Okun ekrandaki açısı: dönüş yönü (pusula yokken). 0 = düz. */
export const DONUS_ACI = Object.freeze({
  "slight-left": -45, left: -90, "sharp-left": -135, "slight-right": 45, right: 90, "sharp-right": 135, uturn: 180,
});

/**
 * Takip çıktısındaki yürüyüş (`progress.walk`) → metin anahtarları: { key, vars } (journey.walk.*).
 * Android bildirimi aynı kuralları JourneyText.java'da uygular.
 */
export function yuruyusYonergesi(w, hedefDurak = true) {
  if (!w) return null;
  if (w.offPath) return { key: "walk.offPath", vars: { m: Math.round(w.remainingM) } };
  const turn = w.turn;
  if (turn && turn.m <= 20) return { key: `walk.now.${turn.dir}`, vars: {} };
  if (turn && turn.m <= 250) return { key: `walk.in.${turn.dir}`, vars: { m: yuvarla(turn.m) } };
  if (!turn && w.remainingM <= 60) return { key: hedefDurak ? "walk.stopAhead" : "walk.destAhead", vars: {} };
  return { key: "walk.straight", vars: { m: yuvarla(turn ? turn.m : w.remainingM) } };
}

/** Okun dönüşü: pusula varsa yolun gerçek yönü telefona göre, yoksa sıradaki dönüş; ikisi de yoksa null (ok gizlenir). */
export function okAcisi(w, bakis = null) {
  if (!w) return null;
  if (Number.isFinite(bakis) && Number.isFinite(w.bearing)) return Math.round(aciFarki(bakis, w.bearing));
  if (w.exact === false || w.offPath) return null;
  return w.turn && w.turn.m <= 250 ? DONUS_ACI[w.turn.dir] ?? 0 : 0;
}

const YURUME_MS = 1.33;
export const yuruDk = (m) => Math.max(1, Math.round(m / YURUME_MS / 60));

/** Panel şeridi: sıradaki adım (bas) ve altında kalan yol (alt). */
export function seritYonergesi(state) {
  const p = state?.progress;
  if (!p) return null;
  const durak = p.destination?.name || "";
  if (p.legKind === "walk") {
    const w = p.walk;
    if (!w || state.gpsStatus === "stale") return { bas: { key: "walk.to", vars: { stop: durak } }, alt: { key: "walk.gps", vars: {} }, ok: false };
    const yon = w.exact === false ? { key: "walk.to", vars: { stop: durak } } : yuruyusYonergesi(w);
    return { bas: yon, alt: { key: "walk.left", vars: { stop: durak, m: Math.round(w.remainingM), n: yuruDk(w.remainingM) } }, ok: true };
  }
  const binildi = (state.boardedLegs || []).includes(p.legIndex);
  if (!binildi && !p.stopIndex) return { bas: { key: "strip.wait", vars: {} }, alt: { key: "strip.tapBoard", vars: {} }, ok: false };
  const n = p.remainingStops;
  const bas = !Number.isFinite(n) ? { key: "walk.gps", vars: {} }
    : n <= 0 ? { key: "strip.alightNow", vars: {} }
    : n === 1 ? { key: "strip.alightNext", vars: {} } : { key: "strip.alightIn", vars: { n } };
  return { bas, alt: { key: "strip.alightAt", vars: { stop: durak } }, ok: false };
}

/** 200 metreye kadar 5, uzakta 10 metreye yuvarlanır: sayı okunur hızda değişsin. */
export function yuvarla(m) {
  return m < 200 ? Math.max(5, Math.round(m / 5) * 5) : Math.round(m / 10) * 10;
}
