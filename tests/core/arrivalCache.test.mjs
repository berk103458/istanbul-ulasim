import test from "node:test";
import assert from "node:assert/strict";
import { CANLI_EN_COK_MS, varisKaydet, varisOku, varisOnbellekTemizle } from "../../src/core/arrivalCache.js";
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
