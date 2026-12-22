import assert from "node:assert/strict";
import test from "node:test";

import { NotificationEngine } from "../../src/engines/notificationEngine.js";
import { getLang, setLang } from "../../src/i18n/index.js";
import { createSettingsPanel } from "../../src/views/settingsPanel.js";

// Sağlayıcı sağlığı modal açıldıktan sonra eşzamansız dolar; globaller geri yüklenmeden bitmesini bekle.
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const saved = new WeakMap();

/** Bir testte aynı global birden çok kez değişse de yalnız ilk (gerçek) değer geri yüklenir. */
function setGlobal(t, key, value) {
  if (!saved.has(t)) saved.set(t, new Set());
  if (!saved.get(t).has(key)) {
    saved.get(t).add(key);
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

function render(t, { permission, places = true, card = null } = {}) {
  setGlobal(t, "document", { documentElement: {}, querySelector: (selector) => (selector === "#bildirimKart" ? card : null), querySelectorAll: () => [] });
  setGlobal(t, "fetch", async () => Response.json({}));
  if (permission) setGlobal(t, "Notification", { permission });
  else if ("Notification" in globalThis) setGlobal(t, "Notification", undefined);
  let html = "";
  const panel = createSettingsPanel({
    S: { gorunum: "peron", mapStyle: "sade", proxyUrl: 'https://proxy.example.test/"><script>', favoriler: [], favoriDuraklar: [], favoriteFolders: [] },
    mc: {},
    callbacks: { savedPlaces: { hasSession: false } },
    resolvedStore: { set() {}, get: () => ({}) },
    renderBox: (markup) => { html = markup; },
    close() {},
    places: places ? { list() {} } : null,
    openAccount() {},
    openFavoriteFolders() {},
  });
  panel.openSettings();
  return html;
}

test("ayarlar bölümlere ayrılır ve mevcut kancalar korunur", async (t) => {
  const lang = getLang();
  t.after(() => setLang(lang));
  setLang("tr");
  const html = render(t, { permission: "default" });
  assert.match(html, /id="ayarBeyan">BeMu İstanbul Ulaşım bağımsız bir projedir; İBB, İETT, Metro İstanbul, Şehir Hatları, İSPARK, BELBİM, Marmaray\/TCDD/, "Ayarlar'da resmî olmama beyanı");
  assert.ok(html.includes('href="./kaynaklar/lisans-metinleri/"'), "Ayarlar'da lisans metinleri bağlantısı");

  const groups = [...html.matchAll(/<section class="ayar-grup" data-ayar-grup="(\w+)" aria-label="([^"]+)"><div class="baslik-satir"><h3>([^<]+)<\/h3>/g)]
    .map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(groups.map(([id]) => id), ["yerler", "gorunum", "harita", "bildirim", "yedek", "depolama", "gelismis"]);
  for (const [, label, heading] of groups) assert.equal(label, heading);
  assert.deepEqual(groups.map(([, , heading]) => heading),
    ["Kayıtlı yerler", "Görünüm", "Harita", "Bildirimler", "Favoriler &amp; Yedekleme", "Depolama", "Gelişmiş"]);

  for (const id of ["settingsPlaces", "gorunumSecenekler", "langSegment", "haritaStilSegment", "katmanDolumBtn",
    "katmanWifiBtn", "katmanPilotBtn", "providerHealthBox", "proxyInput", "proxyKaydetBtn", "ayarKlasorYonetBtn",
    "favYedekIndirBtn", "favYedekIceAktarBtn", "favYedekDosyaInput", "favYedekDurum", "cacheTemizleBtn", "bildirimKart"]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.doesNotMatch(html, /name="settings-theme"|appearance-options/);
  assert.deepEqual([...html.matchAll(/data-gorunum="(\w+)" aria-pressed="(\w+)"/g)].map((m) => [m[1], m[2]]),
    [["otomatik", "false"], ["iskele", "false"], ["harita", "false"], ["peron", "true"]]);
  assert.match(html, /<b>Koyu Peron<\/b>/);
  assert.match(html, /data-stil="sade" class="aktif" aria-pressed="true"/);
  // Segmentler görünür etiketleriyle adlandırılır.
  for (const [segment, label] of [["langSegment", "ayarDil"], ["haritaStilSegment", "ayarHaritaStil"]]) {
    assert.match(html, new RegExp(`<p class="ayar-etiket" id="${label}">`));
    assert.match(html, new RegExp(`id="${segment}" role="group" aria-labelledby="${label}"`));
  }
  assert.match(html, /id="proxyInput" type="url"[^>]*value="https:\/\/proxy\.example\.test\/&quot;&gt;&lt;script&gt;"/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /<button type="button" class="ayar-satir tik" id="cacheTemizleBtn">/);

  const without = render(t, { permission: "default", places: false });
  assert.doesNotMatch(without, /data-ayar-grup="yerler"|id="settingsPlaces"/);
  assert.doesNotMatch(html, /settingsAccount|Giriş|Kayıt ol/);
  await settle();
});

test("bildirim bölümü izin durumunu ve aktif alarmları gösterir", async (t) => {
  const lang = getLang();
  t.after(() => { setLang(lang); NotificationEngine.clearWatches(); });
  setLang("tr");
  NotificationEngine.clearWatches();

  const ask = render(t, { permission: "default" });
  assert.match(ask, /durum-rozet uyari">İzin istenmedi</);
  assert.match(ask, /id="bildirimIzinBtn">İzin ver</);
  assert.match(ask, /Aktif durak alarmı: 0/);
  assert.doesNotMatch(ask, /id="bildirimTemizleBtn"/);

  const granted = render(t, { permission: "granted" });
  assert.match(granted, /durum-rozet iyi">İzin verildi</);
  assert.doesNotMatch(granted, /id="bildirimIzinBtn"/);

  const denied = render(t, { permission: "denied" });
  assert.match(denied, /durum-rozet hata">Engellendi</);
  assert.match(denied, /Bildirimler engellenmiş/);
  assert.doesNotMatch(denied, /id="bildirimIzinBtn"/);

  const unsupported = render(t, {});
  assert.match(unsupported, /durum-rozet bilgi">Desteklenmiyor</);
  assert.doesNotMatch(unsupported, /id="bildirimIzinBtn"/);
  await settle();
});

test("Android'de izin verilmişken açılışta gerçek durum okunur, izin penceresi açılmaz", async (t) => {
  const lang = getLang();
  t.after(() => setLang(lang));
  setLang("tr");
  const calls = [];
  const Alerts = {
    check: async () => { calls.push("check"); return { display: "granted" }; },
    request: async () => { calls.push("request"); return { display: "granted" }; },
  };
  setGlobal(t, "window", { Capacitor: { getPlatform: () => "android", Plugins: { Alerts } } });
  const card = { innerHTML: "", querySelector: () => null };
  render(t, { card });
  await settle();
  assert.match(card.innerHTML, /durum-rozet iyi">İzin verildi</);
  assert.doesNotMatch(card.innerHTML, /id="bildirimIzinBtn"/);
  assert.ok(calls.length && calls.every((c) => c === "check"), calls.join());
});
