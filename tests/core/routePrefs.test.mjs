import test from "node:test";
import assert from "node:assert/strict";
import { degisenTercihSayisi, tercihFiltresi, tercihNormalize, tercihSuz, varsayilanTercih } from "../../src/core/routePrefs.js";

const rota = (turler, yurumeM = 200, extra = {}) => ({ bacaklar: turler.map((tur) => ({ tur })), yurumeM, ...extra });

test("bozuk/eski kayıt varsayılana döner; hepsi kapalı araç seti hepsi açık sayılır", () => {
  assert.deepEqual(tercihNormalize(null), varsayilanTercih());
  const n = tercihNormalize({ sirala: "cheapest", tercih: "x", yurumeSiniri: 123, araclar: { otobus: false, metrobus: false, rayli: false, marmaray: false, vapur: false } });
  assert.equal(n.sirala, "onerilen", "ücrete göre sıralama tercihi kabul edilmez");
  assert.equal(n.tercih, "yok");
  assert.equal(n.yurumeSiniri, null);
  assert.ok(Object.values(n.araclar).every(Boolean));
});

test("tercih filtresi: öncelik sıralamanın önüne geçer", () => {
  assert.equal(tercihFiltresi({ sirala: "earliest" }), "earliest");
  assert.equal(tercihFiltresi({ sirala: "earliest", tercih: "least_walking" }), "least_walking");
  assert.equal(degisenTercihSayisi({ sirala: "fastest", araclar: { vapur: false }, yurumeSiniri: 500 }), 3);
});

test("süzgeç: kapalı araç ve yürüme sınırı gizler, gizlenen sayılır; sefersiz seçenek kalır", () => {
  const liste = [rota(["yuru", "otobus", "yuru"]), rota(["yuru", "metro"], 1200), rota(["vapur"]), { gecersiz: "sefer yok", bacaklar: [] }];
  const { uygun, gizlenen } = tercihSuz(liste, { araclar: { otobus: false }, yurumeSiniri: 1000 });
  assert.equal(gizlenen, 2);
  assert.equal(uygun.length, 2);
  assert.equal(uygun[0].bacaklar[0].tur, "vapur");
  assert.equal(tercihSuz(liste, null).gizlenen, 0);
});
