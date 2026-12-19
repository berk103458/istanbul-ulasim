import assert from "node:assert/strict";
import test from "node:test";
import { createTileStore, depoIstegi } from "../../src/map/tileStore.js";
import { BOSLUK_DK, kayitliSaatler, saatleriSakla } from "../../src/core/railTimesStore.js";
import { izlenecekHatlar } from "../../src/app/lineAlerts.js";
import { createOfflineStrip } from "../../src/app/offlineStrip.js";
import { readFileSync } from "node:fs";

const TANIM = "https://tiles.openfreemap.org/backup_planet";
const KARO = "kayitli://tiles.openfreemap.org/p/1/14/1/1.pbf";

function sahteDepo() {
  const m = new Map();
  const c = {
    match: async (k) => m.get(k)?.clone(), put: async (k, r) => void m.set(k, r),
    keys: async () => [...m.keys()], delete: async (k) => m.delete(k),
  };
  return { depo: { open: async () => c }, m };
}

test("harita deposu: yalnız OpenFreeMap yönlendirilir; görülen parça internetsiz açılır", async () => {
  assert.equal(depoIstegi("https://tile.googleapis.com/v1/x"), undefined);
  assert.equal(depoIstegi("https://tiles.openfreemap.org/p/1/14/1/1.pbf").url, KARO);
  const { depo, m } = sahteDepo();
  let ag = true;
  let istek = 0;
  const getir = async () => {
    istek++;
    if (!ag) throw new TypeError("Failed to fetch");
    return new Response("{\"a\":1}");
  };
  const s = createTileStore({ depo, getir });
  assert.equal(await s.varMi(TANIM), false);
  await s.yukle({ url: "kayitli://tiles.openfreemap.org/backup_planet", type: "json" });
  await s.yukle({ url: KARO, type: "arrayBuffer" });
  await new Promise((r) => setImmediate(r));
  assert.equal(m.size, 2);
  const n = istek;
  assert.equal((await s.yukle({ url: KARO, type: "arrayBuffer" })).data.byteLength, 7);
  assert.equal(istek, n, "görülen parça yeniden istenmez");
  ag = false;
  assert.equal(await s.varMi(TANIM), true);
  assert.deepEqual((await s.yukle({ url: "kayitli://tiles.openfreemap.org/backup_planet", type: "json" })).data, { a: 1 });
  await assert.rejects(s.yukle({ url: KARO.replace("1.pbf", "2.pbf"), type: "arrayBuffer" }), /tiles\.openfreemap\.org/);
});

test("harita deposu: sınır aşılınca en eskiler atılır; depo yoksa harita yine yüklenir", async () => {
  const { depo, m } = sahteDepo();
  const s = createTileStore({ depo, getir: async () => new Response("x"), enCok: 50 });
  for (let i = 0; i < 100; i++) await s.yukle({ url: KARO.replace("1.pbf", `${i}a.pbf`), type: "arrayBuffer" });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(m.size, 50);
  assert.ok([...m.keys()].at(-1).includes("99a"));
  const yok = createTileStore({ depo: { open: async () => { throw new Error("gizli"); } }, getir: async () => new Response("x") });
  assert.equal((await yok.yukle({ url: KARO, type: "arrayBuffer" })).data.byteLength, 1);
});

test("metro saatleri birikir, internet yokken kalanı okunur; büyük boşluk ve başka gün tipi gösterilmez", async () => {
  const m = new Map();
  const kv = { get: async (k) => m.get(k) ?? null, set: async (k, v) => void m.set(k, v) };
  const at = (s) => new Date(`2026-12-21T${s}:00+03:00`);
  const k = { istId: 5, yonId: 34 };
  await saatleriSakla({ ...k, hedef: "Kirazlı", saatler: ["08:00", "08:06", "08:12"] }, { kv, now: at("08:00") });
  // Aynı saat aralığında tarife değişti: eski 08:06 kalmaz.
  await saatleriSakla({ ...k, saatler: ["08:00", "08:07", "08:14", "08:21"] }, { kv, now: at("08:00") });
  assert.deepEqual(await kayitliSaatler(k, { kv, now: at("08:05") }), { hedef: "Kirazlı", saatler: ["08:07", "08:14", "08:21"], kayitli: true });
  assert.equal(await kayitliSaatler(k, { kv, now: at("09:00") }), null);
  assert.ok(BOSLUK_DK < 60);
  assert.equal(await kayitliSaatler(k, { kv, now: at("07:00") }), null, "bir saat boşluk: sıradaki sefer sanılmasın");
  assert.equal(await kayitliSaatler(k, { kv, now: new Date("2026-12-20T08:05:00+03:00") }), null, "pazar");
});

test("arıza bildirimi: favori otobüsler ve favori raylı istasyonların hatları izlenir", () => {
  assert.deepEqual(
    izlenecekHatlar({ favoriler: ["500t", "34"], favoriDuraklar: [{ tur: "rayli", hat: "M4" }, { tur: "otobus", hat: "14CE" }, { tur: "tram", hat: "M4" }] }),
    ["500T", "34", "M4"]
  );
  assert.deepEqual(izlenecekHatlar(), []);
});

test("çevrimdışı şeridi bağlantı gidince çıkar, gelince kalkar", () => {
  const ic = { b: {}, span: {} };
  const el = { hidden: true, querySelector: (s) => ic[s] };
  const nav = { onLine: true };
  const olay = {};
  const degisim = [];
  createOfflineStrip({ onChange: (v) => degisim.push(v), nav, doc: { querySelector: () => el }, win: { addEventListener: (k, f) => (olay[k] = f) } }).start();
  assert.equal(el.hidden, true);
  nav.onLine = false;
  olay.offline();
  assert.equal(el.hidden, false);
  assert.ok(ic.b.textContent && ic.span.textContent);
  nav.onLine = true;
  olay.online();
  assert.equal(el.hidden, true);
  assert.deepEqual(degisim, [false, true]);
});

test("vapur tarifesinde HTML kodu kalmaz", () => {
  assert.doesNotMatch(readFileSync(new URL("../../public/data/vapur.json", import.meta.url), "utf8"), /&[a-zA-Z]+;/);
});
