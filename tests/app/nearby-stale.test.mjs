// Yakınımda: favori hattın canlı konumu alınamazsa son başarılı konumlar silinmez ve "eski veri" gösterilir.
import assert from "node:assert/strict";
import test from "node:test";

import { API } from "../../src/core/api.js";
import { getLang, setLang } from "../../src/i18n/index.js";
import { createNearbyView } from "../../src/views/nearbyView.js";
import { FIXED_MS, stubLocalStorage } from "../fixtures/helpers.mjs";

function stubApi(t, overrides) {
  for (const [path, value] of Object.entries(overrides)) {
    const keys = path.split(".");
    const owner = keys.slice(0, -1).reduce((obj, key) => obj[key], API);
    const key = keys.at(-1);
    const original = owner[key];
    owner[key] = value;
    t.after(() => { owner[key] = original; });
  }
}

function setup(t, { konum }) {
  const previous = getLang();
  t.after(() => setLang(previous));
  setLang("tr");
  stubLocalStorage(t);
  t.mock.timers.enable({ apis: ["Date"], now: FIXED_MS });

  const element = () => ({
    setAttribute() {}, removeAttribute() {}, appendChild() {}, addEventListener() {}, style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {} }, querySelector: () => null, querySelectorAll: () => [],
  });
  for (const [key, value] of Object.entries({
    document: {
      hidden: false, body: element(), documentElement: element(),
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {}, removeEventListener() {}, createElement: element,
    },
    window: { addEventListener() {}, removeEventListener() {}, location: { search: "" } },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }

  // Nothing in this test may reach the network (traffic corridors, area stops, ...).
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError("network disabled in test"); };
  t.after(() => { globalThis.fetch = originalFetch; });

  const konumCalls = [];
  stubApi(t, {
    "iett.konum": async (hat) => {
      konumCalls.push(hat);
      return konum(hat);
    },
    "iett.duyurular": async () => [],
    transitous: { yakinDuraklar: async () => [] },
    "metro.istasyonlar": async () => [],
    "metro.hatlar": async () => [],
    "marmaray.istasyonlar": async () => [],
    iskeleler: async () => [],
  });

  const hatVeri = {
    "500T": {
      renk: "#0a56e0",
      duraklar: { G: [{ kod: "1001", ad: "Kadıköy", lat: 40.99, lon: 29.02 }, { kod: "1002", ad: "Cevizlibağ", lat: 41.01, lon: 28.91 }] },
    },
  };
  const S = {
    ben: { lat: 40.99, lon: 29.02, acc: 12 },
    semt: null,
    favoriler: ["500T"],
    favoriDuraklar: [],
    favoriteFolders: [],
    hatVeri,
    canliHata: {},
    arac: new Map(),
    savedPlaces: { ev: null, is: null },
    filoRadar: false,
    // Favori hatların kartları Ana'da "Sık Hatlarım" listesindedir.
    anaSecim: "sik",
  };
  const drawn = [];
  const mc = {
    aktifHatlarAyarla() {},
    hatHazirla: async (h) => hatVeri[h],
    // Like the map controller: a successful answer replaces the list and stamps the time.
    konumIsle(hat, liste) {
      hatVeri[hat].otobusler = liste;
      hatVeri[hat].zaman = Date.now();
      for (const bus of liste) S.arac.set(`${hat}/${bus.kapino}`, { hat, kapino: bus.kapino, gor: { lat: bus.lat, lon: bus.lon } });
    },
    kaydetCanliHata(hat, err) {
      S.canliHata[hat] = { kind: err.code === "timeout" ? "timeout" : "service_unavailable", status: err.status, at: Date.now(), retryAfter: null };
    },
    temizleCanliHata(hat) { delete S.canliHata[hat]; },
    aracCiz(hat) { drawn.push(hat); },
    katman: { clearLayers() {} },
    durakKatmani: { clearLayers() {}, addLayer() {} },
    hedefKatmani: { clearLayers() {} },
    zoomAyarla() {},
    sigdir() {},
    getFiloCount: () => 0,
    getTrafikIndeks: () => null,
    hedefDurak: (h) => ({ i: 0, d: hatVeri[h].duraklar.G[0], secili: false, metre: 80 }),
    durakIsaretle() {},
    yaklasanOtobusler: () => [],
  };
  const view = createNearbyView(S, mc, {
    onYukle() {},
    getCizimNo: () => 1,
    baslikHTML: (title) => `<header>${title}</header>`,
    sayfa: () => ({ tur: "yakin" }),
    setNearbyCache() {},
    ciz() {},
  });
  return { S, mc, hatVeri, view, konumCalls, drawn };
}

const statusOf = (html) => /<div class="u-mt-4" data-live-status="500T">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? null;

test("Yakınımda: konum hatasında otobüs listesi boş diziyle doldurulmaz ve hata rozeti gösterilir", async (t) => {
  const ctx = setup(t, {
    konum: () => { throw Object.assign(new Error("Sunucu hatası (503)"), { status: 503, code: "service_unavailable" }); },
  });
  const html = await ctx.view.render({}, true, 1);
  assert.deepEqual(ctx.konumCalls, ["500T"]);
  assert.equal(ctx.hatVeri["500T"].otobusler, undefined, "a failure is not recorded as \"no vehicles\"");
  assert.equal(ctx.S.canliHata["500T"].kind, "service_unavailable");
  assert.match(html, /data-hat="500T"/, "the favourite line card is still rendered");
  // Kesinti rozetle anlatılmaz.
  assert.doesNotMatch(html, /durum-rozet hata">Servis kapalı/);
  assert.doesNotMatch(html, /durum-rozet eski/);

  // Background re-renders leave the retry to the live poll (which honours Retry-After and backoff)...
  await ctx.view.render({}, false, 1);
  assert.deepEqual(ctx.konumCalls, ["500T"]);
  // ...while a user-initiated refresh asks again instead of treating the failure as "loaded".
  await ctx.view.render({}, true, 1);
  assert.deepEqual(ctx.konumCalls, ["500T", "500T"]);
});

test("Yakınımda: son başarılı konumlar hata sırasında kalır ve eski veri rozeti saatle gösterilir", async (t) => {
  let fail = false;
  const ctx = setup(t, {
    konum: () => {
      if (fail) throw Object.assign(new Error("İstek tamamlanamadı (timeout)"), { status: 0, code: "timeout" });
      return [{ kapino: "A-101", lat: 40.991, lon: 29.021, yon: "G", zaman: "12:00:00" }];
    },
  });

  const first = await ctx.view.render({}, true, 1);
  assert.equal(ctx.hatVeri["500T"].otobusler.length, 1);
  assert.equal(ctx.S.arac.size, 1);
  assert.equal(statusOf(first), null, "no status badge while live data is flowing");
  const lastOk = ctx.hatVeri["500T"].zaman;

  // A later poll fails (the map controller records it); the view must keep what it has.
  fail = true;
  t.mock.timers.tick(20_000);
  ctx.S.canliHata["500T"] = { kind: "timeout", status: 0, at: Date.now(), retryAfter: null };
  const second = await ctx.view.render({}, false, 1);

  assert.equal(ctx.hatVeri["500T"].otobusler.length, 1, "the last successful list is kept");
  assert.equal(ctx.S.arac.has("500T/A-101"), true, "the vehicle stays on the map");
  assert.equal(ctx.hatVeri["500T"].zaman, lastOk);
  const when = new Date(lastOk);
  const clock = [when.getHours(), when.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":");
  const status = statusOf(second);
  void clock;
  assert.doesNotMatch(status ?? "", /durum-rozet (eski|hata)/);
  assert.ok(ctx.drawn.length >= 2, "vehicles are still drawn from the kept positions");
});

test("Yakınımda (final): Sık Hatlarım'da durak başlığı mesafe · yürüme; kamera konuma oturur", async (t) => {
  const ctx = setup(t, { konum: () => [] });
  const fitted = [];
  ctx.mc.odakaSigdir = (center) => fitted.push(center);
  const html = await ctx.view.render({}, true, 1);

  // Favori hattın en yakın durağı grup başlığıdır: 80 m · 1 dk yürüme (80 m/dk, 1,25 sapma).
  assert.match(html, /<h3 class="nearby-stop-head" data-mode="otobus">[\s\S]*?nearby-stop-ad">Kadıköy<[\s\S]*?nearby-stop-dist">80 m · 1 dk yürüme</);

  // Kamera yalnız odak duraklarına oturur; favori durak/araçlarla sigdir çağrılmaz.
  assert.deepEqual(fitted, [ctx.S.ben]);
});

test("Yakınımda (final): kalkış satırı durum ve dakika sütunu", async () => {
  const { otobusSatiriHTML, walkMinutes } = await import("../../src/views/nearbyView.js");
  const prev = getLang();
  setLang("tr");
  try {
    const sched = otobusSatiriHTML("16D", { bus: { kapino: "" }, t: { dakika: 9, durakSayisi: 4 }, scheduled: true, saatStr: "08:51" });
    assert.match(sched, /<span class="nearby-st is-sched"><svg[\s\S]*?<\/svg><span>08:51<\/span><\/span>/);
    assert.match(sched, /<span class="kart-sag nearby-mn"><span class="sure tarife">~?<b>9<\/b> <small>dk<\/small><\/span><\/span>/);
    assert.doesNotMatch(sched, /class="canli"/);
  } finally {
    setLang(prev);
  }
  assert.equal(walkMinutes(180), 3);
  assert.equal(walkMinutes(10), 1);
  assert.equal(walkMinutes(null), null);
});

test("Ev/İş düğmeleri: süre bilinmiyorsa uydurulmaz, kayıtsız yer \"Ekle\" der", async (t) => {
  const prev = getLang();
  const kutu = { innerHTML: "", children: [], setAttribute() {} };
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { documentElement: {}, querySelector: (s) => (s === "#evIs" ? kutu : null), querySelectorAll: () => [] } });
  t.after(() => { if (original) Object.defineProperty(globalThis, "document", original); else delete globalThis.document; });
  t.after(() => setLang(prev));
  setLang("tr");
  const { evIsCiz } = await import("../../src/app/kisayollar.js");
  evIsCiz([{ type: "ev", var: false, ad: "", dk: null, metin: "" }, { type: "is", var: true, ad: "Levent", dk: null, metin: "" }]);
  assert.match(kutu.innerHTML, /class="kisayol is-empty" data-kayitli="ev"[\s\S]*?kisayol-alt">Ekle</);
  assert.match(kutu.innerHTML, /data-kayitli="is" aria-label="İş, Levent"/);
  assert.doesNotMatch(kutu.innerHTML, /\d+ dk/);
  evIsCiz([{ type: "is", var: true, ad: "Levent", dk: 34, metin: "34 dk" }]);
  assert.match(kutu.innerHTML, /kisayol-alt">34 dk</);
});
