import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createAppearance, etkinGorunum } from "../../src/app/appearance.js";
import { aktifYolculuk, aktifYolculukKaydet, aktifYolculukSil } from "../../src/core/activeJourney.js";
import { yarimPay } from "../../src/app/gorunumYerlesimi.js";
import { KV } from "../../src/core/storage.js";
import { GORUNUM_SECENEKLERI, createAppStore, eskiTemadanGorunum, restorePreferences } from "../../src/state/store.js";

function useLocalStorage(t) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = {
    getItem(key) { return this[key] ?? null; },
    setItem(key, value) { this[key] = value; },
    removeItem(key) { delete this[key]; },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
}

function setup(store, options = {}) {
  const root = { dataset: {} };
  const systemDark = Object.assign(new EventTarget(), { matches: false });
  const notifications = [];
  const appearance = createAppearance(store, { root, systemDark, onChange: (event) => notifications.push(event), ...options });
  return { appearance, root, systemDark, notifications };
}

async function acilis(kayit) {
  for (const [k, v] of Object.entries(kayit)) await KV.set(k, v);
  const store = createAppStore();
  const ctx = setup(store);
  await restorePreferences(store);
  return { store, ...ctx };
}

test("dört seçenek: Otomatik açıkta İskele, koyuda Koyu Peron çizer; diğerleri sistemden bağımsız", () => {
  assert.deepEqual([...GORUNUM_SECENEKLERI], ["otomatik", "iskele", "harita", "peron"]);
  assert.equal(etkinGorunum("otomatik", false), "iskele");
  assert.equal(etkinGorunum("otomatik", true), "peron");
  for (const koyu of [false, true]) for (const id of ["iskele", "harita", "peron"]) assert.equal(etkinGorunum(id, koyu), id);
  assert.equal(etkinGorunum("bozuk", false), "iskele");
});

test("eski renk modu kaydı yeni görünüme geçer: light → İskele, dark → Koyu Peron, system → Otomatik", async (t) => {
  useLocalStorage(t);
  assert.deepEqual(["light", "dark", "system", undefined].map(eskiTemadanGorunum), ["iskele", "peron", "otomatik", "otomatik"]);
  const light = await acilis({ theme: "light", appearance: { theme: "b", onboarded: true } });
  assert.equal(light.store.get().gorunum, "iskele");
  assert.deepEqual(light.root.dataset, { theme: "iskele", colorMode: "light" });
  const dark = await acilis({ theme: "dark" });
  assert.deepEqual(dark.root.dataset, { theme: "peron", colorMode: "dark" });
  const sistem = await acilis({ theme: "system" });
  assert.equal(sistem.store.get().gorunum, "otomatik");
  // Eski kayıt silinmez: önceki sürüme dönülürse ayar yerinde kalır.
  assert.equal(await KV.get("theme"), "system");
});

test("seçim hemen uygulanır, yeniden açılışta ve önbellek temizliğinden sonra kalır; eski kayıt onu ezmez", async (t) => {
  useLocalStorage(t);
  await KV.set("theme", "dark");
  const store = createAppStore();
  const { appearance, root, systemDark, notifications } = setup(store);
  await restorePreferences(store);
  const saved = appearance.select("harita");
  assert.deepEqual(root.dataset, { theme: "harita", colorMode: "light" });
  assert.equal(await saved, true);
  await KV.clearCache();

  const restored = createAppStore();
  const yeni = setup(restored);
  await restorePreferences(restored);
  assert.equal(restored.get().gorunum, "harita");
  assert.deepEqual(yeni.root.dataset, { theme: "harita", colorMode: "light" });

  await appearance.select("otomatik");
  assert.deepEqual(root.dataset, { theme: "iskele", colorMode: "light" });
  systemDark.matches = true;
  systemDark.dispatchEvent(new Event("change"));
  assert.deepEqual(notifications.at(-1), { theme: "peron", colorMode: "dark", modeChanged: true, themeChanged: true });
  const count = notifications.length;
  store.set({ trafik: true });
  assert.equal(notifications.length, count);
});

test("hava teması koyu isteyince yalnız renk modu değişir, seçilen yerleşim kalır", async () => {
  const store = createAppStore();
  store.set({ gorunum: "harita" });
  let koyu = false;
  const { appearance, root } = setup(store, { forceDark: () => koyu });
  appearance.refresh();
  assert.deepEqual(root.dataset, { theme: "harita", colorMode: "light" });
  koyu = true;
  appearance.refresh();
  assert.deepEqual(root.dataset, { theme: "harita", colorMode: "dark" });
});

test("kullanıcı verisi görünüm geçişinde ve değişiminde aynen kalır", async (t) => {
  useLocalStorage(t);
  const veri = {
    favoriler: ["500T", "34BZ"],
    favoriDuraklar: [{ kod: "1001", ad: "Kadıköy", lat: 40.99, lon: 29.02 }],
    favoriteFolders: [{ id: "is", name: "İşe Gidiş", lines: ["500T"], stops: ["kod:1001"] }],
    savedPlaces: { ev: { ad: "Örnek Mah.", lat: 41, lon: 29 }, is: { ad: "Levent", lat: 41.08, lon: 29.01 } },
    sonYerler: [{ ad: "Üsküdar", lat: 41.025, lon: 29.013 }],
    sonHatlar: ["14ES"],
    durak: { "500T": "1001" },
    kartTipi: "ogrenci",
    mapStyle: "sade",
    trafik: true,
    theme: "dark",
  };
  const yolculuk = { route: { bacaklar: [{ tur: "metro", hat: "M4" }] }, legMeta: [], legs: [{ id: 1 }] };
  aktifYolculukKaydet(yolculuk);
  t.after(aktifYolculukSil);
  const kayit = localStorage.getItem("ulasim.aktifYolculuk.v1");
  const { store, appearance } = await acilis(veri);
  for (const id of GORUNUM_SECENEKLERI) await appearance.select(id);
  assert.ok(kayit);
  assert.equal(localStorage.getItem("ulasim.aktifYolculuk.v1"), kayit, "süren yolculuk kaydı değişmedi");
  assert.deepEqual(aktifYolculuk().route.bacaklar, yolculuk.route.bacaklar);
  for (const [k, v] of Object.entries(veri)) assert.deepEqual(await KV.get(k), v, `${k} kaydı değişmedi`);
  const s = store.get();
  assert.deepEqual(s.favoriler, veri.favoriler);
  assert.deepEqual(s.favoriDuraklar, veri.favoriDuraklar);
  assert.deepEqual(s.savedPlaces, veri.savedPlaces);
  assert.deepEqual(s.favoriteFolders.map((f) => [f.name, f.lines, f.stops]), [["İşe Gidiş", ["500T"], ["kod:1001"]]]);
  assert.deepEqual(s.rota.son, veri.sonYerler);
  assert.equal(s.kartTipi, "ogrenci");
  assert.equal(s.mapStyle, "sade");
});

test("yarım açık panelde harita her görünümde ve ekranda en az %35 görünür", () => {
  for (const gorunum of ["iskele", "harita", "peron"]) {
    for (const H of [568, 640, 667, 740, 844, 932]) assert.ok(yarimPay(gorunum, H) <= 0.65, `${gorunum} ${H}`);
  }
  assert.ok(yarimPay("harita", 844) < yarimPay("iskele", 844), "Harita Öncelikli'de harita daha büyük");
});

test("ilk açılışta tema seçme penceresi yok", async () => {
  const index = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(index, /appearanceWelcome/);
  const ui = await import("../../src/ui/appearance.js");
  assert.equal("showAppearanceWelcome" in ui, false);
  assert.equal("appearanceOptions" in ui, false);
});
