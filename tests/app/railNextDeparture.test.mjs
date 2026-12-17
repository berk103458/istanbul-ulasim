import test from "node:test";
import assert from "node:assert/strict";
import { siradakiKalkislar } from "../../src/views/railView.js";

const sf = (hedef, bas, k) => ({ hedef, d: [{ ad: bas }], t: [k, k + 30] });

test("her yön için hat başından sıradaki kalkış; geçmiş kalkış sayılmaz", () => {
  const out = siradakiKalkislar([sf("Sultanbeyli", "Üsküdar", 930), sf("Sultanbeyli", "Üsküdar", 942), sf("Üsküdar", "Sultanbeyli", 935), sf("Üsküdar", "Sultanbeyli", 948)], 936);
  assert.deepEqual(out.map((k) => [k.hedef, k.bas, k.dk]), [["Sultanbeyli", "Üsküdar", 942], ["Üsküdar", "Sultanbeyli", 948]]);
});

test("tarife yoksa boş (saat uydurulmaz)", () => {
  assert.deepEqual(siradakiKalkislar([], 600), []);
  assert.deepEqual(siradakiKalkislar(null, 600), []);
});
