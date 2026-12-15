import test from "node:test";
import assert from "node:assert/strict";
import { API } from "../../src/core/api.js";
import { createRouteRefiner } from "../../src/views/route/refine.js";

// Rota grafiği çalışanda (Web Worker) kurulduğunda ana iş parçacığında S.ag yoktur. Eskiden
// inceltme `S.ag.desenler` okurken çöküyor, canlı araç ve tarife hiç uygulanmıyordu; aynı
// aramada cihazdan cihaza farklı rota listesi çıkıyordu.
test("S.ag yokken inceltme bacağın desen ofsetiyle tarifeli kalkışı bulur", async () => {
  const eski = API.iett.seferler;
  API.iett.seferler = async () => ({ G: { I: ["15:00", "15:30"] } });
  try {
    const { rotaInceltme } = createRouteRefiner({
      S: { ag: null, arac: new Map() },
      mc: {},
      network: {
        PLAN_ZAMAN: { canli: false },
        gunTipiPlan: () => "I",
        seferAl: () => null,
        isoDk: () => 0,
      },
    });
    const now = 15 * 60 + 5;
    const r = {
      bacaklar: [
        { tur: "yuru", m: 200, kalkis: 0, varis: 3 },
        {
          tur: "otobus", iett: true, hat: "14BK", yon: "G", desen: 7, i: 4, j: 9,
          desenOfset: 12, durakKodlari: ["A", "B"], durakAdlari: ["A", "X", "Y", "B"],
          kalkis: 10, varis: 30,
        },
      ],
    };
    await rotaInceltme(r, now);
    const otobus = r.bacaklar[1];
    assert.equal(r.gecersiz, undefined);
    // 15:00 seferi biniş durağına 15:12'de gelir; 15:08'de durakta olan yolcu ona yetişir.
    assert.equal(otobus.kalkis, 15 * 60 + 12);
    assert.equal(otobus.varis, 15 * 60 + 32);
    assert.equal(otobus.kaynak, "tarife");
    assert.deepEqual(otobus.araDuraklar, ["X", "Y"]);
  } finally {
    API.iett.seferler = eski;
  }
});
