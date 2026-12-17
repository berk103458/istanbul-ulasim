/**
 * Kalıcı rota tercihleri: sıralama, tercih (az aktarma / az yürüme), araç türleri ve yürüme sınırı.
 * Yalnız cihazda saklanır (KV → localStorage "ulasim.rotaTercih"); sunucuya gönderilmez.
 * Ücrete göre sıralama bilerek yok: ücret verisinin her hat için doğrulanmış olması gerekmez.
 *
 * Tercihler rota motorunu değiştirmez: motorun bulduğu seçenekler cihazda süzülür ve sıralanır.
 * Süzgeç bir seçeneği gizlerse kullanıcıya söylenir (sessiz kayıp yok).
 */

export const SIRALAMA = ["onerilen", "fastest", "earliest"];
export const TERCIH = ["yok", "fewest_transfers", "least_walking"];
/** Kapatılabilen araç grupları ve rota bacağı türlerinin karşılığı. */
export const ARAC_GRUPLARI = {
  otobus: ["otobus", "dolmus", "minibus"],
  metrobus: ["mb"],
  rayli: ["metro", "tram", "fun", "tf", "teleferik", "rayli"],
  marmaray: ["marmaray", "banliyo", "tren"],
  vapur: ["vapur", "deniz"],
};
export const YURUME_SINIRLARI = [null, 500, 1000, 1500];

export function varsayilanTercih() {
  return {
    sirala: "onerilen",
    tercih: "yok",
    araclar: Object.fromEntries(Object.keys(ARAC_GRUPLARI).map((k) => [k, true])),
    yurumeSiniri: null,
  };
}

/** Saklanan (eski/bozuk olabilir) değeri güvenli tercih nesnesine çevirir. */
export function tercihNormalize(v) {
  const d = varsayilanTercih();
  if (!v || typeof v !== "object") return d;
  const araclar = { ...d.araclar };
  for (const k of Object.keys(araclar)) if (typeof v.araclar?.[k] === "boolean") araclar[k] = v.araclar[k];
  // Hepsi kapalı anlamsız: hepsi açık sayılır.
  if (!Object.values(araclar).some(Boolean)) for (const k of Object.keys(araclar)) araclar[k] = true;
  return {
    sirala: SIRALAMA.includes(v.sirala) ? v.sirala : d.sirala,
    tercih: TERCIH.includes(v.tercih) ? v.tercih : d.tercih,
    araclar,
    yurumeSiniri: YURUME_SINIRLARI.includes(v.yurumeSiniri) ? v.yurumeSiniri : null,
  };
}

/** Yeni aramada sonuç listesinin başlangıç sıralaması (R.filtre). */
export function tercihFiltresi(p) {
  const n = tercihNormalize(p);
  return n.tercih !== "yok" ? n.tercih : n.sirala;
}

/** Varsayılandan farklı tercih sayısı (düğme rozetinde gösterilir). */
export function degisenTercihSayisi(p) {
  const n = tercihNormalize(p);
  const d = varsayilanTercih();
  let k = 0;
  if (n.sirala !== d.sirala) k++;
  if (n.tercih !== d.tercih) k++;
  if (n.yurumeSiniri != null) k++;
  k += Object.values(n.araclar).filter((x) => !x).length;
  return k;
}

function bacakGrubu(tur) {
  for (const [g, turler] of Object.entries(ARAC_GRUPLARI)) if (turler.includes(tur)) return g;
  return null;
}

/**
 * Tercihe uymayan seçenekleri ayırır. `gecersiz` (sefer yok) seçenekler olduğu gibi kalır.
 * @returns {{ uygun: object[], gizlenen: number }}
 */
export function tercihSuz(sonuclar, p) {
  const n = tercihNormalize(p);
  const uygun = [];
  let gizlenen = 0;
  for (const r of sonuclar || []) {
    if (r?.gecersiz) {
      uygun.push(r);
      continue;
    }
    const kapali = (r?.bacaklar || []).some((b) => {
      if (b.tur === "yuru") return false;
      const g = bacakGrubu(b.tur);
      return g && n.araclar[g] === false;
    });
    const uzunYuru = n.yurumeSiniri != null && (r?.yurumeM || 0) > n.yurumeSiniri;
    if (kapali || uzunYuru) gizlenen++;
    else uygun.push(r);
  }
  return { uygun, gizlenen };
}
