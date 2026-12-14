import { test } from "node:test";
import assert from "node:assert/strict";
import { DURAK_BEKLEME_SN, MAX_ILERLETME_SN, hareketHatti, ilerletS, noktaS, yerS } from "../../src/engines/busMotion.js";

// Doğu yönünde düz yol, duraklar 0, ~840, ~1680, ~2520 m.
const DURAKLAR = [0, 1, 2, 3].map((i) => ({ lat: 41.0, lon: 29.0 + i * 0.01 }));
const h = hareketHatti(DURAKLAR);
const D = h.durakS;

test("hareket hattı: durakların çizgi üzerindeki yeri artan sırada", () => {
  assert.equal(D.length, 4);
  assert.equal(D[0], 0);
  assert.ok(D[1] > 800 && D[1] < 900);
  assert.ok(D[3] > D[2] && D[2] > D[1]);
  const p = noktaS(h, D[1]);
  assert.ok(Math.abs(p[1] - 29.01) < 1e-6);
  assert.ok(Math.abs(yerS(h, { lat: 41.0, lon: 29.015 }) - (D[1] + D[2]) / 2) < 2);
  assert.equal(yerS(h, { lat: 41.05, lon: 29.015 }), null, "güzergâhtan uzak konum");
});

test("hız trafikle sınırlanır: sıkışık yolda daha az ilerler", () => {
  const s0 = 100;
  const serbest = ilerletS(h, { s0, gecenSn: 60, gozlenenKmSa: 30, tipikKmSa: 30 });
  const sikisik = ilerletS(h, { s0, gecenSn: 60, gozlenenKmSa: 30, tipikKmSa: 30, koridorKmSa: () => 8 });
  assert.ok(serbest.s > sikisik.s + 200, `${serbest.s} > ${sikisik.s}`);
  // Sıkışık yolda ~5,8 km/sa (8 × 0,72) → 60 sn'de ~100 m.
  assert.ok(sikisik.s - s0 < 130 && sikisik.s - s0 > 70);
});

test("durakta bekleme süresi uygulanır", () => {
  // Bir sonraki durağa 30 km/sa ile ~28 sn kala; 40 sn sonra durakta beklemede olmalı.
  const s0 = D[1] - 230;
  const st = ilerletS(h, { s0, gecenSn: 40, gozlenenKmSa: 30, tipikKmSa: 30 });
  assert.equal(st.s, D[1]);
  assert.equal(st.durakta, true);
  // Bekleme bittikten sonra tekrar yola çıkar.
  const sonra = ilerletS(h, { s0, gecenSn: 28 + DURAK_BEKLEME_SN + 20, gozlenenKmSa: 30, tipikKmSa: 30 });
  assert.ok(sonra.s > D[1] + 50);
});

test("durmuş görülen araç önce bekler, son konumdaki hızla sürüklenmez", () => {
  const s0 = D[1] + 300; // yolda, durak dışında
  assert.equal(ilerletS(h, { s0, gecenSn: 10, gozlenenKmSa: 0, tipikKmSa: 20 }).s, s0);
  assert.ok(ilerletS(h, { s0, gecenSn: 60, gozlenenKmSa: 0, tipikKmSa: 20 }).s > s0);
});

test("uzun veri kesintisinde ilerletme sınırlı; son durakta biter", () => {
  const a = ilerletS(h, { s0: 0, gecenSn: MAX_ILERLETME_SN, tipikKmSa: 15 });
  const b = ilerletS(h, { s0: 0, gecenSn: MAX_ILERLETME_SN * 10, tipikKmSa: 15 });
  assert.equal(a.s, b.s);
  const son = ilerletS(h, { s0: D[3] - 10, gecenSn: 120, tipikKmSa: 30 });
  assert.equal(son.bitti, true);
  assert.equal(son.s, D[3]);
});

test("güzergâh çizgisi verilirse araç çizgi üzerinde (köşede) ilerler", () => {
  const duraklar = [{ lat: 41.0, lon: 29.0 }, { lat: 41.01, lon: 29.01 }];
  const sekil = [[41.0, 29.0], [41.0, 29.01], [41.01, 29.01]];
  const hk = hareketHatti(duraklar, sekil);
  const st = ilerletS(hk, { s0: 0, gecenSn: 120, gozlenenKmSa: 36, tipikKmSa: 36 });
  const [lat, lon] = noktaS(hk, st.s);
  assert.ok(Math.abs(lat - 41.0) < 1e-6 || Math.abs(lon - 29.01) < 1e-6, "köşeli yolun üstünde");
});
