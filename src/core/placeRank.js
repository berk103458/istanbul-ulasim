/**
 * Yer/durak arama sonuçlarının TEK sıralama kuralı. Yakınımda araması (stopDiscovery) ile Rota
 * "Nereden/Nereye" önerileri (router.yerAra + Transitous) aynı fonksiyondan geçer; eskiden iki
 * ekran "Halkalı" için farklı sıra veriyordu (Rota'da 5 aynı adlı otobüs durağı, Marmaray 8. sıra).
 *
 * Sıra anahtarları (soldan sağa):
 *  1. Durak kodu birebir ("212345") en üstte.
 *  2. Eşleşme gücü: ad sorguyla birebir ya da sorguyla başlıyor (güçlü) > içinde geçiyor > diğer.
 *  3. Yer sınıfı: bölge/semt/yer > raylı istasyon/iskele > metrobüs > otobüs durağı > dolmuş > cadde/adres.
 *  4. Aynı adın tekrarı (aynı adlı otobüs durağının diğer yönleri) sınıfının sonuna.
 *  5. Aynı sınıfta birebir ad, "ile başlayan"dan önce.
 *  6. Geldiği sıra (kararlı).
 */

/** Türkçe harfleri katlayıp boşluk/noktalama atan karşılaştırma biçimi. */
export function aramaNorm(s) {
  return String(s || "")
    .replace(/[İIı]/g, "i")
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]/g, "");
}

const RAYLI = new Set(["metro", "marmaray", "tram", "fun", "tf", "rayli", "teleferik", "vapur", "deniz"]);

/** 0 bölge/yer · 1 raylı/iskele · 2 metrobüs · 3 otobüs durağı · 4 dolmuş · 5 cadde/adres · 6 bilinmeyen. */
export function yerSinifi(x) {
  if (!x) return 6;
  const pt = String(x.placeType || "").toUpperCase();
  if (pt === "ADDRESS" || pt === "STREET") return 5;
  if (x.kind === "area" || x.tur === "yer") return 0;
  if (RAYLI.has(x.tur)) return 1;
  if (x.tur === "mb") return 2;
  if (x.tur === "durak" || x.tur === "otobus") return 3;
  if (x.tur === "minibus") return 4;
  return 6;
}

/** 0 birebir · 1 ile başlıyor · 2 içinde · 3 eşleşmiyor (ör. yalnız hat adıyla bulunan). */
export function eslesmeDerecesi(q, ad, norm = aramaNorm) {
  const nq = norm(q);
  const n = norm(ad);
  if (!nq) return 3;
  if (n === nq) return 0;
  if (n.startsWith(nq)) return 1;
  if (n.includes(nq)) return 2;
  return 3;
}

/**
 * Listeyi yukarıdaki kurala göre sıralar; girdiyi değiştirmez.
 * @param {string} q sorgu
 * @param {Array<{ad:string, tur?:string, kind?:string, placeType?:string, kod?:string}>} list
 * @param {(s:string)=>string} [norm]
 */
export function yerSirala(q, list, norm = aramaNorm) {
  const nq = norm(q);
  const kodQ = String(q || "").replace(/\s+/g, "");
  const ilkAd = new Map();
  const satirlar = (list || []).map((x, i) => {
    const d = eslesmeDerecesi(q, x?.ad, norm);
    const sinif = yerSinifi(x);
    const adAnahtar = `${sinif}|${norm(x?.ad)}`;
    const tekrar = ilkAd.has(adAnahtar) ? 1 : 0;
    if (!tekrar) ilkAd.set(adAnahtar, i);
    return {
      x,
      i,
      kod: nq && /^\d{3,}$/.test(kodQ) && String(x?.kod || "") === kodQ ? 0 : 1,
      grup: d <= 1 ? 0 : d === 2 ? 1 : 2,
      sinif,
      tam: d === 0 ? 0 : 1,
      tekrar,
    };
  });
  return satirlar
    .sort((a, b) => a.kod - b.kod || a.grup - b.grup || a.sinif - b.sinif || a.tekrar - b.tekrar || a.tam - b.tam || a.i - b.i)
    .map((s) => s.x);
}
