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
