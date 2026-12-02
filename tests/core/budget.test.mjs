// Süre bütçesi: yavaş ikincil veri ilk çizimi en fazla bütçe kadar bekletir.
import assert from "node:assert/strict";
import test from "node:test";
import { withinBudget } from "../../src/core/budget.js";

const later = (ms, value, fail = false) => new Promise((resolve, reject) => setTimeout(() => (fail ? reject(new Error("x")) : resolve(value)), ms));

test("bütçe içinde gelen veri olduğu gibi döner, onLate çağrılmaz", async () => {
  let late = 0;
  assert.equal(await withinBudget(later(5, "veri"), 200, "yedek", () => late++), "veri");
  await later(20);
  assert.equal(late, 0);
});

test("bütçe dolunca yedekle devam edilir; veri sonradan gelince onLate bir kez çağrılır", async () => {
  let late = 0;
  const t0 = Date.now();
  assert.equal(await withinBudget(later(80, "veri"), 20, "yedek", () => late++), "yedek");
  assert.ok(Date.now() - t0 < 70, "bütçeden fazla beklenmez");
  await later(100);
  assert.equal(late, 1);
});

test("bütçe içindeki hata çağırana iletilir; geç gelen hata da onLate'i tetikler", async () => {
  await assert.rejects(withinBudget(later(5, null, true), 200, "yedek"), /x/);
  let late = 0;
  assert.equal(await withinBudget(later(60, null, true), 10, "yedek", () => late++), "yedek");
  await later(80);
  assert.equal(late, 1);
});
