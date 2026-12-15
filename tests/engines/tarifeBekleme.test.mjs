import test from "node:test";
import assert from "node:assert/strict";
import { Plan } from "../../src/core/router.js";

const p = { iett: true, hat: "SEYREK", yon: "G", t: [0, 10, 20] };

test("seyrek hat: bekleme bir sonraki tarifeli sefere kadar", () => {
  const seferler = { SEYREK: { G: [7 * 60, 12 * 60, 17 * 60, 21 * 60] } };
  // 08:00'de 2. durak (ofset 10 dk): sonraki sefer 12:00 → durakta 12:10 → 250 dk bekleme
  assert.equal(Plan.tarifeBekleme(seferler, p, 1, 8 * 60), 250);
  // 22:00 sonrası: ertesi sabahın ilk seferi (07:10) → 550 dk
  assert.equal(Plan.tarifeBekleme(seferler, p, 1, 22 * 60), 550);
});

test("tarifesi yüklenmemiş hat aralık varsayımına bırakılır", () => {
  assert.equal(Plan.tarifeBekleme({}, p, 0, 600), undefined);
  assert.equal(Plan.tarifeBekleme(undefined, p, 0, 600), undefined);
  assert.equal(Plan.tarifeBekleme({ SEYREK: { G: [600] } }, { ...p, iett: false }, 0, 600), undefined);
  // yüklü ama o yönde sefer yok → null
  assert.equal(Plan.tarifeBekleme({ SEYREK: { D: [600] } }, p, 0, 500), null);
});

test("gömülü tarife: günde 5 seferlik hat aralık varsayımıyla önerilmez", async () => {
  const { seferGunTablosu, seferGomuluHat } = await import("../../src/core/api.js");
  const veri = { hatlar: { SEYREK: { G: { I: "390,580,750,935,1170" } }, GECE: { G: { I: "1380,15" } } } };
  const tablo = seferGunTablosu(veri, "I");
  assert.deepEqual(tablo.SEYREK.G, [390, 580, 750, 935, 1170]);
  // Gece yarısından sonraki sefer hizmet gününün sonuna (1440+) düşer.
  assert.deepEqual(tablo.GECE.G, [1380, 1455]);
  // Pazar seferi yok → boş liste (o gün hat kullanılmaz).
  assert.deepEqual(seferGunTablosu(veri, "P").SEYREK.G, []);
  assert.deepEqual(seferGomuluHat(veri, "SEYREK").G.I, ["06:30", "09:40", "12:30", "15:35", "19:30"]);

  // 2 duraklı yapay hat: ilk durak → 49 dk sonra durak; 10:45'te sonraki araç 12:30 kalkışı (13:19).
  const g = {
    otobus: {
      duraklar: { a: [41.0, 29.0, "A"], b: [41.05, 29.05, "B"] },
      hatlar: [{ kod: "SEYREK", mb: false, yon: { G: ["a", "b"] } }],
    },
    vapur: [],
    saat: 645,
    gun: 2,
    seferler: tablo,
  };
  const ag = Plan.kur(g);
  const p = ag.desenler.find((x) => x.hat === "SEYREK");
  assert.deepEqual(p.sefer, [390, 580, 750, 935, 1170]);
});
