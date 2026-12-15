/**
 * Etkin Canlı Yolculuk: hangi rota, hangi bacak bilgileri. Sayfa değişince ya da uygulama
 * yeniden açılınca kaybolmasın diye bellekte ve localStorage'da tutulur. Yalnız kullanıcı
 * "İptal" dediğinde ya da yolculuk bittiğinde silinir.
 */
const KEY = "ulasim.aktifYolculuk.v1";
let bellek;

function depo() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

/** Rotayı JSON'a çevirir; çevrilemeyen alanlar (döngü, işlev) atlanır. */
function duzRota(route) {
  if (!route) return null;
  try {
    return JSON.parse(JSON.stringify(route));
  } catch {
    return null;
  }
}

export function aktifYolculukKaydet({ route = null, legMeta = [], legs = [] } = {}) {
  bellek = { route: duzRota(route), legMeta, legs, startedAt: Date.now() };
  try {
    depo()?.setItem(KEY, JSON.stringify(bellek));
  } catch {
    // Kota dolu: rota olmadan dene (adımlar yine geri gelir).
    try {
      depo()?.setItem(KEY, JSON.stringify({ ...bellek, route: null }));
    } catch {
      // yalnız bellekte kalır
    }
  }
  return bellek;
}

export function aktifYolculuk() {
  if (bellek !== undefined) return bellek;
  try {
    const raw = depo()?.getItem(KEY);
    bellek = raw ? JSON.parse(raw) : null;
  } catch {
    bellek = null;
  }
  return bellek;
}

export function aktifYolculukSil() {
  bellek = null;
  try {
    depo()?.removeItem(KEY);
  } catch {
    // ignore
  }
}
