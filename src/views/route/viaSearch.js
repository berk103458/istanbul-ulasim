/** Ara duraklı rota (A → ara → B): iki parça ayrı aranır, ikincisi birincinin varışında başlar. Saf birleştirme. */

const binis = (r) => r.bacaklar.filter((b) => b.tur !== "yuru").length;
const siraErisim = { verified: 0, unknown: 1, blocked: 2 };

/** İki parçayı tek rotaya çevirir; ara durağa varılan bacak `araVaris` ile işaretlenir. */
export function rotaBirlestir(r1, r2, ara) {
  const ilk = r1.bacaklar.map((b) => ({ ...b }));
  const ikinci = r2.bacaklar.map((b) => ({ ...b }));
  const son = ilk[ilk.length - 1];
  if (son.tur === "yuru") son.to = { ...son.to, ad: ara.ad };
  if (ikinci[0].tur === "yuru") ikinci[0].from = { ...ikinci[0].from, ad: ara.ad };
  son.araVaris = ara.ad;
  const bacaklar = ilk.concat(ikinci);
  const erisim = [r1.accessibility, r2.accessibility].filter(Boolean);
  return {
    ...r1,
    bacaklar,
    varis: r2.varis,
    sure: r2.varis - r1.kalkis,
    aktarma: Math.max(0, binis({ bacaklar }) - 1),
    yurumeM: (r1.yurumeM || 0) + (r2.yurumeM || 0),
    imza: `${r1.imza}|ara|${r2.imza}`,
    ...(erisim.length && {
      accessibility: erisim.reduce((a, b) => ((siraErisim[b.status] ?? 1) > (siraErisim[a.status] ?? 1) ? b : a)),
    }),
  };
}

/**
 * @param {(a:object, b:object, basla:number) => Promise<object[]>} parca geçerli rotalar, en iyisi önce
 */
export async function araDurakliRotalar(a, ara, b, t0, parca) {
  const ilkler = (await parca(a, ara, t0)).slice(0, 2);
  const hepsi = [];
  for (const r1 of ilkler) {
    for (const r2 of (await parca(ara, b, r1.varis)).slice(0, 3)) hepsi.push(rotaBirlestir(r1, r2, ara));
  }
  const gor = new Set();
  return hepsi
    .sort((x, y) => x.varis + x.aktarma * 12 - (y.varis + y.aktarma * 12))
    .filter((r) => (gor.has(r.imza) ? false : (gor.add(r.imza), true)))
    .slice(0, 5);
}
