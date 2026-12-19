import assert from "node:assert/strict";
import test from "node:test";
import { createPositionFilter } from "../../src/core/positionFilter.js";
import { createGlide } from "../../src/map/glide.js";
import { yolParcasi } from "../../src/engines/walkGuide.js";
import { Core } from "../../src/core/geo.js";

const M = 1 / 111_195;
const sifir = { lat: 41, lon: 29 };

test("süzgeç: dururken oynamaz, yürürken geride kalmaz, tek sıçramayı yok sayar", () => {
  const f = createPositionFilter();
  f.next({ ...sifir, acc: 10, hiz: 0 }, 0);
  for (let s = 1; s < 30; s++) {
    const p = f.next({ lat: 41 + (s % 2 ? 8 : -8) * M, lon: 29, acc: 12, hiz: 0.1 }, s * 1000);
    assert.equal(Core.mesafe(sifir, p), 0);
  }
  assert.equal(Core.mesafe(sifir, f.next({ lat: 41 + 600 * M, lon: 29, acc: 10, hiz: 0 }, 30_000)), 0);
  const y = createPositionFilter();
  let p;
  for (let s = 0; s <= 60; s++) p = y.next({ lat: 41 + s * 1.3 * M, lon: 29, acc: 8, hiz: 1.3 }, s * 1000);
  assert.ok(Math.abs(Core.mesafe(sifir, p) - 78) < 6);
});

test("süzgeç: uzun aradan sonra (uygulama arka plandaydı) yeni yer hemen kabul edilir", () => {
  const f = createPositionFilter();
  f.next({ ...sifir, acc: 10 }, 0);
  const p = f.next({ lat: 41.05, lon: 29, acc: 10 }, 60_000);
  assert.equal(p.lat, 41.05);
});

test("kayma: nokta ara karelerden geçer, yeni hedef göründüğü yerden sürer, atla doğrudan yerleşir", () => {
  let t = 0;
  const kareler = [];
  const cizilen = [];
  const g = createGlide((p, bitti) => cizilen.push([p[0], bitti]), { raf: (f) => kareler.push(f), now: () => t });
  const oynat = (ms) => {
    t += ms;
    const f = kareler.splice(0);
    assert.ok(f.length <= 1, "aynı anda tek kare döngüsü");
    f.forEach((x) => x());
  };
  assert.equal(g.to([0, 0]), 0);
  t = 1000;
  assert.equal(g.to([10, 0]), 1000);
  oynat(500);
  assert.equal(g.yer()[0], 5);
  oynat(400);
  assert.equal(g.yer()[0], 9);
  t = 2000;
  g.to([20, 0]);
  oynat(0);
  assert.equal(g.yer()[0], 9);
  oynat(500);
  assert.equal(g.yer()[0], 14.5);
  oynat(500);
  assert.deepEqual(cizilen.at(-1), [20, true]);
  assert.equal(kareler.length, 0);
  g.to([500, 0], { atla: true });
  assert.equal(g.yer()[0], 500);
});

test("yürünen kısım: çizginin başından istenen metreye kadar", () => {
  const yol = [[41, 29], [41 + 100 * M, 29], [41 + 200 * M, 29]];
  assert.deepEqual(yolParcasi(yol, 0), []);
  const p = yolParcasi(yol, 150);
  assert.equal(p.length, 3);
  assert.ok(Math.abs(p[2][0] - (41 + 150 * M)) < 2 * M);
  assert.equal(yolParcasi(yol, 999).length, 3);
});
