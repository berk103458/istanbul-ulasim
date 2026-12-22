import test from "node:test";
import assert from "node:assert/strict";
import { CANLI_EN_COK_MS, varisHatlari, varisKaydet, varisOku, varisOnbellekTemizle, varisSatirlari } from "../../src/core/arrivalCache.js";
import { panoVarislari } from "../../src/views/stopDetail/bus.js";

const durak = { kod: "214432", ad: "Köyiçi" };

test("geçen süre düşülür, aynı hattın yalnız en yakını, en çok 2 satır", () => {
  varisOnbellekTemizle();
  const t0 = 1_000_000;
  varisKaydet(durak, [
    { hat: "131Y", dk: 7, kaynak: "canli", veriMs: t0 - 20_000 },
    { hat: "131Y", dk: 19, kaynak: "canli", veriMs: t0 },
    { hat: "11ÇB", dk: 10, kaynak: "tarife" },
    { hat: "9S", dk: 25, kaynak: "tarife" },
  ], t0);
  const out = varisOku(durak, t0 + 60_000);
  assert.deepEqual(out.map((r) => [r.hat, r.dk, r.kaynak]), [["131Y", 6, "canli"], ["11ÇB", 9, "tarife"]]);
  assert.equal(out[0].yasSn, 80);
});

test("bayat canlı veri ve geçmiş varış gösterilmez; veri yoksa boş", () => {
  varisOnbellekTemizle();
  const t0 = 5_000_000;
  varisKaydet(durak, [{ hat: "131Y", dk: 30, kaynak: "canli", veriMs: t0 }, { hat: "9S", dk: 1, kaynak: "tarife" }], t0);
  assert.deepEqual(varisOku(durak, t0 + CANLI_EN_COK_MS + 1000), []);
  assert.deepEqual(varisOku({ kod: "999" }, t0), []);
});

test("pano satırları: simülasyon/bayat/güzergâh dışı ve vapur alınmaz, tarife ve canlı ayrılır", () => {
  const now = 10_000_000;
  const rows = panoVarislari([
    { hat: "131Y", kalan: 4, scheduled: false, eta: { dakika: 4, sonGuncellemeSn: 30 } },
    { hat: "11ÇB", kalan: 9, scheduled: true },
    { hat: "9S", kalan: 3, scheduled: false, eta: { durumKod: "SIMULATED" } },
    { hat: "500T", kalan: 5, scheduled: false, eta: { durumKod: "STALE" } },
    { hat: "Kadıköy", kalan: 2, scheduled: true, ferry: true },
  ], now);
  assert.deepEqual(rows, [
    { hat: "131Y", dk: 4, kaynak: "canli", veriMs: now - 30_000 },
    { hat: "11ÇB", dk: 9, kaynak: "tarife", veriMs: now },
  ]);
});

test("varisDinle: kayıt yazılınca dinleyici çağrılır, çıkıştan sonra çağrılmaz", async () => {
  const { varisDinle, varisKaydet } = await import("../../src/core/arrivalCache.js");
  const gelen = [];
  const cik = varisDinle((k) => gelen.push(k));
  varisKaydet({ kod: "999" }, [{ hat: "34", dk: 3, kaynak: "canli" }], 1_000);
  cik();
  varisKaydet({ kod: "999" }, [{ hat: "34", dk: 2, kaynak: "canli" }], 2_000);
  assert.deepEqual(gelen, ["k:999"]);
});

const kalkislar = (stop, now) => varisSatirlari(stop, now).map((r) => r.kalkis.map((k) => [k.dk, k.kaynak]));

test("belirgin geç canlı araç erken tarife kalkışını gizlemez: tarife önce, canlı ikinci", () => {
  varisOnbellekTemizle();
  const t0 = 9_000_000;
  const t1 = t0 + 60_000;
  varisKaydet(durak, [6, 21, 36].map((dk) => ({ hat: "14ES", hedef: "Kadıköy", dk, kaynak: "tarife", tahmini: true })), t0);
  // Canlı veri tarifeyi silmez; yön adı farklı yazılsa da aynı satırdır.
  varisKaydet(durak, [{ hat: "14ES", hedef: "KADIKÖY RIHTIM", dk: 40, kaynak: "canli", veriMs: t1 }], t1, { koru: "tarife" });
  assert.deepEqual(kalkislar(durak, t1), [[[5, "tarife"], [40, "canli"]]]);
  const [ilk] = varisOku(durak, t1);
  assert.deepEqual([ilk.dk, ilk.kaynak, ilk.tahmini, ilk.sonra.dk, ilk.sonra.kaynak], [5, "tarife", true, 40, "canli"]);
  assert.deepEqual([...varisHatlari(durak, "canli", t1)], ["14ES"]);
  // Canlı veri bayatlayınca tarife kalkışları durur.
  assert.deepEqual(kalkislar(durak, t0 + 5 * 60_000), [[[1, "tarife"], [16, "tarife"]]]);
});

test("tarifeye yakın canlı araç aynı seferdir: iki kez yazılmaz", () => {
  const t0 = 20_000_000;
  const yaz = (canli, tarife) => {
    varisOnbellekTemizle();
    varisKaydet(durak, [
      { hat: "14ES", hedef: "Kadıköy", dk: canli, kaynak: "canli", veriMs: t0 },
      ...tarife.map((dk) => ({ hat: "14ES", hedef: "Kadıköy", dk, kaynak: "tarife" })),
    ], t0);
    return kalkislar(durak, t0)[0];
  };
  assert.deepEqual(yaz(5, [4, 20]), [[5, "canli"], [20, "tarife"]], "bir dakika gecikmiş");
  assert.deepEqual(yaz(5, [6, 20]), [[5, "canli"], [20, "tarife"]], "erken gelen");
  assert.deepEqual(yaz(11, [2, 22]), [[11, "canli"], [22, "tarife"]], "9 dk: gecikmiş aynı araç");
  assert.deepEqual(yaz(12, [2, 22]), [[2, "tarife"], [12, "canli"]], "10 dk: ayrı sefer");
  assert.deepEqual(yaz(8, []), [[8, "canli"]], "tarife yoksa uydurulmaz");
});

test("karşı yönün tarifesi canlı yöne karışmaz", () => {
  varisOnbellekTemizle();
  const t0 = 30_000_000;
  varisKaydet(durak, [
    { hat: "14ES", hedef: "Kadıköy", dk: 30, kaynak: "canli", veriMs: t0 },
    { hat: "14ES", hedef: "Kadıköy", dk: 8, kaynak: "tarife" },
    { hat: "14ES", hedef: "Sarıgazi", dk: 3, kaynak: "tarife" },
  ], t0);
  assert.deepEqual(varisSatirlari(durak, t0).map((r) => [r.hedef, r.kalkis.map((k) => k.dk)]), [["Sarıgazi", [3]], ["Kadıköy", [8, 30]]]);
});
