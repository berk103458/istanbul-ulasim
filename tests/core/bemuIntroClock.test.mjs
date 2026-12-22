import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Yazı tipleri Vite'ta "?url" ile gelir; Node'da boş adresle yüklenir.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.endsWith(".woff2?url") ? { url: "data:text/javascript,export default ''", shortCircuit: true } : next(specifier, context),
});
const { createIntroClock, INTRO_TOTAL_MS } = await import("../../src/app/bemuIntroDraw.js");

test("takılma yoksa intro tam süresinde biter", () => {
  const clock = createIntroClock();
  let now = 0;
  while (!clock(now).over) now += 10;
  assert.equal(now, INTRO_TOTAL_MS);
});

test("donmadan sonra animasyon sıçramaz, kaldığı yerden sürer", () => {
  const clock = createIntroClock();
  clock(0);
  const before = clock(16).ms;
  assert.ok(clock(516).ms - before <= 63);
});

test("atılan süre sınırlıdır: çok yavaş cihazda intro en çok 1 sn uzar", () => {
  const clock = createIntroClock();
  let now = 0;
  while (!clock(now).over) now += 400;
  assert.ok(now <= INTRO_TOTAL_MS + 1000 + 400, `süre: ${now}`);
});

test("hareket azaltmada hep son kare, 700 ms", () => {
  const clock = createIntroClock(true);
  assert.deepEqual(clock(0), { ms: 2600, over: false });
  assert.deepEqual(clock(700), { ms: 2600, over: true });
});
