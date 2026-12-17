import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { searchAddresses, isIstanbulProvince } from "../../src/core/addressSearch.js";
import { Bridge, hostHealth } from "../../src/core/bridge.js";
import { searchAreasAndStops } from "../../src/core/stopDiscovery.js";
import { getLang, setLang, t } from "../../src/i18n/index.js";
import {
  STOPS_CLUSTER_LAYER_ID,
  STOPS_COUNT_LAYER_ID,
  STOPS_POINT_LAYER_ID,
} from "../../src/map/transitMap.js";
import { createMapController, hataMesaji } from "../../src/map/mapController.js";
import { ApiGateway } from "../../server/apiGateway.js";
import { getStaleTtlSeconds, handleProxyRequest, breakerKey } from "../../server/proxyCore.js";
import { sharedCache } from "../../server/cacheLayer.js";
import { gateway } from "../../server/apiGateway.js";
import { onRequest as streamOnRequest } from "../../functions/api/stream.js";
import { onRequest as healthOnRequest } from "../../functions/api/health.js";
import { freshImport, stubFetch } from "../fixtures/helpers.mjs";
import { IETT_LIVE_STALE_SEC } from "../../server/iettBudget.js";

describe("QA 1.4 — Adres araması (X-01, C-03, C-04, C-10)", () => {
  test("STREET ve PLACE adayları tutulur, yaklaşık işaretlenir, il dışı ve yinelenenler elenir", async () => {
    const rows = [
      {
        type: "STOP",
        name: "BAĞDAT CADDESİ 3",
        lat: 40.776,
        lon: 29.731,
        areas: [{ name: "Kocaeli", adminLevel: 4 }, { name: "Körfez", adminLevel: 6 }],
      },
      {
        type: "ADDRESS",
        name: "Bağdat Caddesi",
        lat: 40.961,
        lon: 29.075,
        areas: [{ name: "İstanbul", adminLevel: 4 }, { name: "Kadıköy", adminLevel: 6 }, { name: "Suadiye", adminLevel: 8 }],
      },
      {
        type: "ADDRESS",
        name: "Bağdat Caddesi",
        lat: 40.962,
        lon: 29.076,
        areas: [{ name: "İstanbul", adminLevel: 4 }, { name: "Kadıköy", adminLevel: 6 }, { name: "Suadiye", adminLevel: 8 }],
      },
      {
        type: "STREET",
        name: "Bağdat Caddesi",
        lat: 40.922,
        lon: 29.135,
        areas: [{ name: "İstanbul", adminLevel: 4 }, { name: "Maltepe", adminLevel: 6 }],
      },
      {
        type: "PLACE",
        name: "Acıbadem Bağdat Caddesi",
        lat: 40.965,
        lon: 29.072,
        areas: [{ name: "İstanbul", adminLevel: 4 }, { name: "Kadıköy", adminLevel: 6 }],
      },
      {
        type: "ADDRESS",
        name: "İstiklal Caddesi 10",
        lat: 41.3316,
        lon: 27.9731,
        areas: [{ name: "Tekirdağ", adminLevel: 4 }, { name: "Kapaklı", adminLevel: 6 }],
      },
    ];

    const hits = await searchAddresses("Bağdat Caddesi", async () => rows);
    assert.equal(hits.length, 3, "Tekirdağ, STOP ve yinelenen Suadiye satırı elenmeli");
    assert.equal(hits[0].title, "Bağdat Caddesi");
    assert.match(hits[0].area, /Kadıköy/);
    assert.equal(hits[0].approximate, false);
    assert.equal(hits[1].title, "Bağdat Caddesi");
    assert.match(hits[1].area, /Maltepe/);
    assert.equal(hits[1].approximate, true, "STREET yaklaşık işaretlenmeli");
    assert.equal(hits[2].title, "Acıbadem Bağdat Caddesi");
    assert.equal(hits[2].approximate, true, "PLACE yaklaşık işaretlenmeli");
  });

  test("semt sorgusunda birebir PLACE adı kısmi ADDRESS adından önde gelir (Şişli/Kadıköy)", async () => {
    const rows = [
      {
        type: "ADDRESS",
        name: "Kadıköy Caddesi",
        lat: 41.13,
        lon: 28.36,
        areas: [{ name: "İstanbul", adminLevel: 4 }, { name: "Silivri", adminLevel: 6 }],
      },
      {
        type: "PLACE",
        name: "Kadıköy",
        lat: 40.991,
        lon: 29.024,
        areas: [{ name: "İstanbul", adminLevel: 4 }, { name: "Kadıköy", adminLevel: 6 }],
      },
    ];
    const hits = await searchAddresses("Kadıköy", async () => rows);
    assert.equal(hits.length, 2);
    assert.equal(hits[0].title, "Kadıköy");
    assert.equal(hits[0].approximate, true);
  });

  test("isIstanbulProvince il dışı kayıtları reddeder", () => {
    assert.equal(isIstanbulProvince([{ name: "İstanbul", adminLevel: 4 }]), true);
    assert.equal(isIstanbulProvince([{ name: "Tekirdağ", adminLevel: 4 }]), false);
    assert.equal(isIstanbulProvince([{ name: "Kocaeli", adminLevel: 4 }]), false);
    assert.equal(isIstanbulProvince([]), true);
  });
});

describe("QA 1.4 — Devre kesici, Proxy 503 Retry-After ve Stale-TTL (C-01, X-07)", () => {
  test("ApiGateway yarı açıkta tek deneme izni verir ve başarısız denemede kademeli backoff uygular", (t) => {
    let now = 1_000_000;
    t.mock.method(Date, "now", () => now);
    const gw = new ApiGateway();

    for (let i = 0; i < 4; i++) gw.recordFailure("iett", 10);
    assert.equal(gw.isCircuitOpen("iett"), true);
    assert.equal(gw.getRetryAfterSec("iett"), 20);

    // 20 sn geçince HALF_OPEN
    now += 20_001;
    assert.equal(gw.isCircuitOpen("iett"), false);
    assert.equal(gw.markProbeStart("iett"), true);
    // Probe sürerken ikinci eşzamanlı istek engellenir
    assert.equal(gw.isCircuitOpen("iett"), true);

    // Probe başarısız olursa backoff 40 sn'ye çıkar
    gw.recordFailure("iett", 15);
    assert.equal(gw.isCircuitOpen("iett"), true);
    assert.equal(gw.getRetryAfterSec("iett"), 40);

    // 40 sn sonra tekrar HALF_OPEN ve başarıyla CLOSED
    now += 40_001;
    assert.equal(gw.isCircuitOpen("iett"), false);
    gw.recordSuccess("iett", 12);
    assert.equal(gw.isCircuitOpen("iett"), false);
  });

  test("proxyCore circuit open 503 yanıtına Retry-After başlığı ekler ve konum stale-TTL İETT bütçesine göre", async () => {
    // İETT canlı konum servisi saatte 100 istek sınırlı: eski kopya bütçe dolana kadar daha uzun tutulur.
    assert.equal(getStaleTtlSeconds("https://api.ibb.gov.tr/iett/FiloDurum/SeferGerceklesme.asmx", "GetHatOtoKonum_json"), IETT_LIVE_STALE_SEC);
    gateway.breakers.clear();
    sharedCache.mem.clear();
    // Devre kesici uç nokta başınadır (sağlayıcı + yol).
    const key = breakerKey("iett", "https://api.ibb.gov.tr/iett/FiloDurum/SeferGerceklesme.asmx");
    for (let i = 0; i < 4; i++) gateway.recordFailure(key, 10);

    const res = await handleProxyRequest({
      url: "https://api.ibb.gov.tr/iett/FiloDurum/SeferGerceklesme.asmx",
      method: "POST",
      body: "<GetHatOtoKonum_json/>",
    });
    assert.equal(res.status, 503);
    assert.ok(Number(res.headers["Retry-After"]) >= 1, "Retry-After header set");
    gateway.breakers.clear();
  });

  test("hataMesaji 503 servis kesintisini ağ hatasından ayırır", () => {
    const prev = getLang();
    try {
      setLang("tr");
      const err503 = Object.assign(new Error("Sunucu hatası (503)"), { status: 503 });
      assert.match(hataMesaji(err503), /yanıt vermiyor/i);
      const errNet = new Error("Failed to fetch");
      assert.match(hataMesaji(errNet), /Bağlantı/i);
    } finally {
      setLang(prev);
    }
  });
});

describe("QA 1.4 — Canlı takip, katman gizleme, sürükleme ve düşme toleransı (X-02, X-04, X-05, X-08, C-02, C-07)", () => {
  function setupMapHarness(t) {
    const layoutProps = new Map();
    const layers = [];
    const sources = {};
    const events = new Map();
    let zoom = 11; // < 13 so zoomAyarla hides durakKatmani when not tracking

    const btnAttrs = new Map([["aria-pressed", "true"]]);
    const followBtn = {
      textContent: "✓ Takip ediliyor",
      setAttribute(k, v) { btnAttrs.set(k, v); },
      getAttribute(k) { return btnAttrs.get(k); },
    };
    const container = {
      classList: {
        classes: new Set(),
        toggle(c, force) {
          if (force) this.classes.add(c);
          else this.classes.delete(c);
        },
      },
      appendChild() {},
      replaceChildren() {},
    };

    for (const [key, value] of Object.entries({
      document: {
        hidden: false,
        documentElement: { dataset: { theme: "a", colorMode: "light" } },
        getElementById: () => container,
        createElement: () => ({ setAttribute() {}, appendChild() {}, replaceChildren() {}, style: {}, remove() {} }),
        querySelector: (sel) => (sel === '[data-ak="takip"]' ? followBtn : null),
      },
      window: { addEventListener() {}, removeEventListener() {} },
      requestAnimationFrame: () => 1,
    })) {
      const orig = Object.getOwnPropertyDescriptor(globalThis, key);
      Object.defineProperty(globalThis, key, { configurable: true, value });
      t.after(() => {
        if (orig) Object.defineProperty(globalThis, key, orig);
        else delete globalThis[key];
      });
    }

    class FakeGLMap {
      constructor({ style }) {
        this.style = style;
      }
      on(type, fn) {
        if (!events.has(type)) events.set(type, []);
        events.get(type).push(fn);
      }
      getCanvas() { return { style: {}, addEventListener() {} }; }
      getStyle() { return { layers: [...this.style.layers, ...layers] }; }
      getSource(id) { return sources[id] || this.style.sources[id]; }
      addSource(id, src) { sources[id] = { ...src, setData(d) { this.data = d; } }; }
      removeSource(id) { delete sources[id]; }
      getLayer(id) { return layers.find((l) => l.id === id) || this.style.layers.find((l) => l.id === id); }
      addLayer(layer) {
        layers.push(layer);
        if (layer.layout?.visibility) layoutProps.set(layer.id, layer.layout.visibility);
      }
      removeLayer(id) {
        const idx = layers.findIndex((l) => l.id === id);
        if (idx >= 0) layers.splice(idx, 1);
      }
      setPaintProperty() {}
      setLayoutProperty(id, key, val) {
        if (key === "visibility") layoutProps.set(id, val);
      }
      setLayerZoomRange() {}
      getZoom() { return zoom - 1; }
      easeTo() {}
      resize() {}
    }

    let panelRefreshes = 0;
    const S = {
      mapStyle: "standart",
      arac: new Map(),
      hatVeri: { "34": { renk: "#d9381e", duraklar: { G: [{ kod: "1", ad: "Zincirlikuyu", lat: 41.06, lon: 29.01 }] }, otobusler: [] } },
      aktifHatlar: new Set(["34"]),
      canliHata: {},
    };
    const mc = createMapController(
      S,
      { sayfa: () => ({ tur: "arac", hat: "34", kapino: "A-101" }), panelYenile: () => { panelRefreshes++; } },
      { MapClass: FakeGLMap }
    );
    // Trigger style.load & seed stop cluster layer
    for (const fn of events.get("style.load") || []) fn();
    mc.setIstanbulStops([{ tur: "otobus", ad: "Test", kod: "10", lat: 41.01, lon: 29.0 }]);

    return {
      mc,
      S,
      layoutProps,
      followBtn,
      events,
      getPanelRefreshes: () => panelRefreshes,
      setZoom: (z) => { zoom = z; },
    };
  }

  test("hat odağında durak kümeleri ve diğer katmanlar gizlenir; çıkışta geri gelir ve zoom 13 kuralı hemen çalışır", (t) => {
    const { mc, layoutProps } = setupMapHarness(t);
    assert.equal(layoutProps.get(STOPS_CLUSTER_LAYER_ID), "visible");
    assert.equal(mc.map.hasLayer(mc.kesifKatmani), true);
    assert.equal(mc.map.hasLayer(mc.durakKatmani), false, "zoom 11'de durakKatmani gizli");

    // Yeni sözleşme: katman izolasyonu kamera takibine değil hat odağına bağlıdır.
    mc.setTakipArac("34/A-101");
    assert.equal(layoutProps.get(STOPS_CLUSTER_LAYER_ID), "visible", "setTakipArac tek başına katman gizlemez");
    mc.enterLineFocus({ hat: "34", kapino: "A-101", yon: "G" });
    assert.equal(mc.getTakipArac(), "34/A-101");
    assert.equal(layoutProps.get(STOPS_CLUSTER_LAYER_ID), "none");
    assert.equal(layoutProps.get(STOPS_COUNT_LAYER_ID), "none");
    assert.equal(layoutProps.get(STOPS_POINT_LAYER_ID), "none");
    assert.equal(mc.map.hasLayer(mc.kesifKatmani), false);
    assert.equal(mc.map.hasLayer(mc.filoKatmani), false);
    assert.equal(mc.map.hasLayer(mc.isparkKatmani), false);
    assert.equal(mc.map.hasLayer(mc.durakKatmani), true, "izlemede hattın durakları görünür");

    mc.exitLineFocus();
    assert.equal(mc.getTakipArac(), null);
    assert.equal(layoutProps.get(STOPS_CLUSTER_LAYER_ID), "visible");
    assert.equal(layoutProps.get(STOPS_COUNT_LAYER_ID), "visible");
    assert.equal(layoutProps.get(STOPS_POINT_LAYER_ID), "visible");
    assert.equal(mc.map.hasLayer(mc.kesifKatmani), true);
    assert.equal(mc.map.hasLayer(mc.durakKatmani), false, "X-08: zoom 11'de çıkışta zoomAyarla hemen çalışır");
  });

  test("dragstart kamera takibini kapatır, düğme ve panel senkron güncellenir; hat odağı açık kalır (X-04, C-07)", (t) => {
    const { mc, layoutProps, followBtn, events, getPanelRefreshes } = setupMapHarness(t);
    let eventCount = 0;
    mc.map.on("trackingchange", () => { eventCount++; });

    mc.enterLineFocus({ hat: "34", kapino: "A-101", yon: "G" });
    assert.equal(mc.getTakipArac(), "34/A-101");
    assert.equal(followBtn.getAttribute("aria-pressed"), "true");

    for (const fn of events.get("dragstart") || []) fn({});
    assert.equal(mc.getTakipArac(), null);
    assert.equal(followBtn.getAttribute("aria-pressed"), "false");
    assert.equal(getPanelRefreshes(), 1);
    assert.equal(eventCount, 2);

    // Yeni sözleşme: sürükleme yalnız kamerayı bırakır; hat izolasyonu bozulmaz.
    assert.deepEqual(mc.getLineFocus(), { hat: "34", kapino: "A-101", yon: "G" });
    assert.equal(layoutProps.get(STOPS_CLUSTER_LAYER_ID), "none");
    assert.equal(layoutProps.get(STOPS_POINT_LAYER_ID), "none");
    assert.equal(mc.map.hasLayer(mc.kesifKatmani), false);
    assert.equal(mc.map.hasLayer(mc.filoKatmani), false);
    assert.equal(mc.map.hasLayer(mc.durakKatmani), true);
  });

  test("tek eksik konum turunda araç ve izleme düşmez, son görülme durumunda korunur (X-05)", (t) => {
    const { mc, S } = setupMapHarness(t);
    mc.konumIsle("34", [{ kapino: "A-101", lat: 41.06, lon: 29.01, yon: "G", zaman: "12:00:00" }]);
    mc.setTakipArac("34/A-101");

    // 1. boş tur → araç ve takip korunur
    mc.konumIsle("34", []);
    assert.equal(mc.getTakipArac(), "34/A-101");
    assert.equal(S.arac.has("34/A-101"), true);
    assert.equal(S.arac.get("34/A-101").sonGorulme, true);

    // oluHesap da takibi düşürmez
    mc.oluHesap();
    assert.equal(mc.getTakipArac(), "34/A-101");
  });
});

describe("QA 1.4 — SSE Pages fallback, Metro proxy, Discovery dedup & i18n (C-06, C-08, C-11, C-14, C-16)", () => {
  test("C-06: functions/api/stream.js 404 JSON döner ve DataProvider text/html health yanıtında SSE açmaz", async (t) => {
    const res = await streamOnRequest();
    assert.equal(res.status, 404);
    assert.match(res.headers.get("content-type"), /application\/json/);

    const mod = await freshImport("../../src/engines/dataProvider.js");
    stubFetch(t, async () => ({
      status: 200,
      ok: true,
      headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
      async text() { return "<!doctype html>"; },
    }));
    let created = 0;
    class FakeES { constructor() { created++; } addEventListener() {} close() {} }
    const origES = globalThis.EventSource;
    globalThis.EventSource = FakeES;
    t.after(() => { if (origES === undefined) delete globalThis.EventSource; else globalThis.EventSource = origES; });

    mod.DataProvider.connectStream(["34"], false, () => {});
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    assert.equal(created, 0, "text/html SPA fallback'te EventSource açılmamalı");
  });

  test("functions/api/health.js 200 JSON { backend: false } döner; DataProvider SSE açmaz", async (t) => {
    const res = healthOnRequest({ request: new Request("https://istanbululasim.org/api/health") });
    assert.equal(res.status, 200);
    const body = await res.clone().json();
    assert.equal(body.backend, false);
    assert.equal(body.googleMapsConfigured, false);
    assert.equal(healthOnRequest({ request: new Request("https://istanbululasim.org/api/health", { method: "POST" }) }).status, 405);

    const mod = await freshImport("../../src/engines/dataProvider.js");
    stubFetch(t, async () => res.clone());
    let created = 0;
    class FakeES { constructor() { created++; } addEventListener() {} close() {} }
    const origES = globalThis.EventSource;
    globalThis.EventSource = FakeES;
    t.after(() => { if (origES === undefined) delete globalThis.EventSource; else globalThis.EventSource = origES; });

    mod.DataProvider.connectStream(["34"], false, () => {});
    for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
    assert.equal(created, 0, "Pages'te EventSource açılmamalı");
  });

  test("C-08: Metro Istanbul API web ortamında doğrudan CORS yerine ./api/proxy üzerinden gider", async (t) => {
    const origWin = globalThis.window;
    globalThis.window = {};
    t.after(() => { if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin; hostHealth(true); });
    hostHealth(true);

    const seen = [];
    stubFetch(t, async (url, opt) => {
      seen.push({ url: String(url), method: opt?.method });
      return { status: 200, headers: new Headers(), async text() { return '{"Success":true,"Data":[]}'; } };
    });

    await Bridge.http({ url: "https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetLines" });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, "./api/proxy");
    assert.equal(seen[0].method, "POST");
  });

  test("sunucu sağlığı: proxy 522 bildirince sonraki istekler beklemeden hata verir, arka plan yoklaması toparlar", async (t) => {
    const origWin = globalThis.window;
    globalThis.window = {};
    t.after(() => { if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin; hostHealth(true); t.mock.timers.reset(); });
    hostHealth(true);
    t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
    let reply = { status: 522, text: "error code: 522" };
    const seen = [];
    stubFetch(t, async (url, opt) => {
      seen.push(JSON.parse(opt.body).url);
      return { status: reply.status, headers: new Headers(), async text() { return reply.text; } };
    });
    const metro = "https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetLines";
    const durak = "https://api.ibb.gov.tr/iett/ibb/ibb.asmx";

    assert.equal((await Bridge.http({ url: durak, method: "POST", body: "<DurakDetay_GYY/>" })).status, 522);
    assert.ok(hostHealth()["api.ibb.gov.tr/iett"], "servis (İETT) kapalı işaretlenir");
    await assert.rejects(Bridge.http({ url: "https://api.ibb.gov.tr/iett/UlasimAnaVeri/HatDurakGuzergah.asmx", method: "POST", body: "<GetHat_json/>" }),
      (e) => e.hostDown && e.status === 503 && e.code === "service_unavailable");
    assert.equal(seen.length, 1, "kapalıyken aynı servise istek gönderilmez");

    // Aynı alan adındaki başka servis (Metro) etkilenmez.
    reply = { status: 200, text: "{}" };
    assert.equal((await Bridge.http({ url: metro })).status, 200);
    assert.equal(seen.length, 2);
    reply = { status: 522, text: "error code: 522" };

    // Canlı konum kapıya takılmaz.
    await Bridge.http({ url: "https://api.ibb.gov.tr/iett/FiloDurum/SeferGerceklesme.asmx", method: "POST", body: "<GetHatOtoKonum_json/>" });
    assert.equal(seen.length, 3);

    // 30 sn sonra kullanıcı isteği yine beklemeden hata verir; arka planda hafif bir yoklama gider.
    t.mock.timers.tick(30_000);
    reply = { status: 200, text: "<ok/>" };
    await assert.rejects(Bridge.http({ url: durak, method: "POST", body: "<x/>" }), (e) => e.hostDown);
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    assert.equal(seen.at(-1), durak, "yoklama, kapıda bekletilen son isteğin arka planda tekrarıdır");
    assert.deepEqual(hostHealth(), {}, "yoklama başarılı: sunucu yeniden açık");
    assert.equal((await Bridge.http({ url: durak, method: "POST", body: "<x/>" })).status, 200);
  });

  test("sunucu sağlığı: Cloudflare bot koruması (403 Just a moment) uzun süre kapalı sayılır; diğer sunucular etkilenmez", async (t) => {
    const origWin = globalThis.window;
    globalThis.window = {};
    t.after(() => { if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin; hostHealth(true); });
    hostHealth(true);
    stubFetch(t, async (url, opt) => {
      const target = JSON.parse(opt.body).url;
      if (target.includes("sehirhatlari")) return { status: 403, headers: new Headers(), async text() { return "<title>Just a moment...</title>"; } };
      return { status: 200, headers: new Headers(), async text() { return "ok"; } };
    });
    await Bridge.http({ url: "https://sehirhatlari.istanbul/tr/seferler" });
    const st = hostHealth()["sehirhatlari.istanbul/tr"];
    assert.ok(st && st.probeEvery >= 20 * 60_000, "bot korumalı sunucu seyrek yoklanır");
    await assert.rejects(Bridge.http({ url: "https://sehirhatlari.istanbul/tr/seferler/x" }), (e) => e.hostDown);
    assert.equal((await Bridge.http({ url: "https://api.ibb.gov.tr/ispark/Park" })).status, 200);
  });

  test("C-11 & C-14: harita aramasında yinelenen bölge satırları birleşir ve EN'de yer türü çevrilir", () => {
    const prev = getLang();
    try {
      setLang("en");
      const { areas } = searchAreasAndStops("Üsküdar", {
        geocoderPlaces: [
          { ad: "Üsküdar", alt: "Yer", placeType: "PLACE", lat: 41.0265, lon: 29.0151, tur: "yer", areas: [{ name: "Üsküdar", adminLevel: 6 }] },
          { ad: "Üsküdar", alt: "Yer", placeType: "PLACE", lat: 41.0258, lon: 29.0148, tur: "yer", areas: [{ name: "Üsküdar", adminLevel: 6 }] },
          { ad: "Üsküdar", alt: "Yer", placeType: "PLACE", lat: 41.0270, lon: 29.0160, tur: "yer", areas: [{ name: "Üsküdar", adminLevel: 6 }] },
        ],
      });
      assert.equal(areas.length, 1, "yakın yinelenen Üsküdar satırları tekilleşmeli");
      assert.equal(areas[0].alt, "Place", "EN'de 'Yer' yerine 'Place' gösterilmeli");
    } finally {
      setLang(prev);
    }
  });

  test("C-16: İngilizce tekil/çoğul aktarma metni", () => {
    const prev = getLang();
    try {
      setLang("en");
      assert.equal(t("route.transferOne", { n: 1 }), "1 transfer");
      assert.equal(t("route.transfers", { n: 2 }), "2 transfers");
    } finally {
      setLang(prev);
    }
  });
});

test("sunucu sağlığı: süre geçse de yoklama başarılı olana kadar kapalı kalır (istek dalgası 20 sn beklemez)", async (t) => {
  const origWin = globalThis.window;
  globalThis.window = {};
  t.after(() => { if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin; hostHealth(true); t.mock.timers.reset(); });
  hostHealth(true);
  t.mock.timers.enable({ apis: ["Date"], now: 5_000_000 });
  let sent = 0;
  stubFetch(t, async () => {
    sent++;
    return { status: 522, headers: new Headers(), async text() { return "error code: 522"; } };
  });
  const url = "https://api.ibb.gov.tr/iett/UlasimAnaVeri/PlanlananSeferSaati.asmx";
  await Bridge.http({ url, method: "POST", body: "<a/>" });
  t.mock.timers.tick(5 * 60_000);
  const before = sent;
  const results = await Promise.allSettled([1, 2, 3].map(() => Bridge.http({ url, method: "POST", body: "<b/>" })));
  assert.ok(results.every((r) => r.status === "rejected" && r.reason.hostDown), "hepsi beklemeden hata");
  await new Promise((r) => setImmediate(r));
  assert.equal(sent - before, 1, "yalnız tek arka plan yoklaması gider");
});
