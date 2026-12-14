import assert from "node:assert/strict";
import test from "node:test";

import { cached } from "../../src/core/api.js";
import { KV } from "../../src/core/storage.js";
import { createPwaInstall } from "../../src/app/pwa.js";

const SAAT = 60 * 60e3;

function kvStub(t, records) {
  const { get, set } = KV;
  KV.get = async (key, maxAge) => {
    const rec = records.get(key);
    if (!rec || (maxAge && Date.now() - rec.t > maxAge)) return null;
    return rec.d;
  };
  KV.set = async (key, d) => { records.set(key, { t: Date.now(), d }); return true; };
  t.after(() => Object.assign(KV, { get, set }));
}

test("bağlantı yokken süresi dolmuş hat verisi telefondaki son kopyadan döner", async (t) => {
  const records = new Map([["test.hat.1", { t: Date.now() - 3 * 24 * SAAT, d: [{ kod: "131Y" }] }]]);
  kvStub(t, records);
  const d = await cached("test.hat.1", 24 * SAAT, async () => { throw new Error("çevrimdışı"); });
  assert.deepEqual(d, [{ kod: "131Y" }]);
});

test("kısa ömürlü canlı veri eski kopyaya düşmez", async (t) => {
  const records = new Map([["test.canli.1", { t: Date.now() - SAAT, d: [{ plaka: "34 X" }] }]]);
  kvStub(t, records);
  await assert.rejects(cached("test.canli.1", 2 * 60e3, async () => { throw new Error("çevrimdışı"); }));
});

test("canlı yanıt gelince telefona yazılır", async (t) => {
  const records = new Map();
  kvStub(t, records);
  assert.deepEqual(await cached("test.hat.2", 24 * SAAT, async () => [1, 2]), [1, 2]);
  assert.deepEqual(records.get("test.hat.2").d, [1, 2]);
});

test("Android uygulamasında service worker kurulmaz, eskisi ve önbellekleri silinir", async () => {
  let registered = 0;
  let unregistered = 0;
  const silinen = [];
  const win = {
    Capacitor: { isNativePlatform: () => true },
    location: { protocol: "https:", hostname: "localhost" },
    caches: { keys: async () => ["ulasim-shell-v9", "ulasim-data-v9"], delete: async (k) => silinen.push(k) },
    addEventListener() {},
    matchMedia: () => ({ matches: false }),
  };
  const nav = {
    userAgent: "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36",
    serviceWorker: {
      controller: null,
      addEventListener() {},
      register: async () => { registered += 1; return null; },
      getRegistrations: async () => [{ unregister: async () => { unregistered += 1; return true; } }],
    },
  };
  createPwaInstall({}, { win, nav, doc: { querySelectorAll: () => [] } }).bind();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(registered, 0);
  assert.equal(unregistered, 1);
  assert.deepEqual(silinen.sort(), ["ulasim-data-v9", "ulasim-shell-v9"]);
});
