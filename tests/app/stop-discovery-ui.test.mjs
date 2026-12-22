import assert from "node:assert/strict";
import test, { describe } from "node:test";
import { API } from "../../src/core/api.js";
import { KV } from "../../src/core/storage.js";
import { buildStopsGeoJson, resetIettStopCatalogCache } from "../../src/core/stopDiscovery.js";
import { getLang, setLang } from "../../src/i18n/index.js";
import {
  createDirectionArrowImage,
  STOPS_ARROW_LAYER_ID,
  STOPS_CLUSTER_LAYER_ID,
  STOPS_COUNT_LAYER_ID,
  STOPS_POINT_LAYER_ID,
  STOPS_SOURCE_ID,
  TransitMap,
} from "../../src/map/transitMap.js";
import { fallbackTokens } from "../../src/map/mapTokens.js";
import { createAppStore } from "../../src/state/store.js";
import { renderHomeHeader } from "../../src/ui/appearance.js";
import { freezeTime, stubLocalStorage } from "../fixtures/helpers.mjs";

function createMinimalDom(t) {
  const listeners = new Map();
  class Node {
    constructor(tag, id = "") {
      this.tagName = tag.toUpperCase();
      this.id = id;
      this.value = "";
      this.hidden = false;
      this.textContent = "";
      this.innerHTML = "";
      this.dataset = {};
      this._attrs = new Map();
      this._classes = new Set();
      this._listeners = new Map();
      this.children = [];
      this.style = {};
      this.classList = {
        add: (...cs) => cs.forEach((c) => this._classes.add(c)),
        remove: (...cs) => cs.forEach((c) => this._classes.delete(c)),
        toggle: (c, force) => {
          const on = force !== undefined ? Boolean(force) : !this._classes.has(c);
          if (on) this._classes.add(c);
          else this._classes.delete(c);
          return on;
        },
        contains: (c) => this._classes.has(c),
      };
    }
    setAttribute(k, v) {
      this._attrs.set(k, String(v));
      if (k === "hidden") this.hidden = true;
    }
    getAttribute(k) {
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    hasAttribute(k) {
      return this._attrs.has(k);
    }
    removeAttribute(k) {
      this._attrs.delete(k);
      if (k === "hidden") this.hidden = false;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    async click() {
      for (const fn of this._listeners.get("click") || []) await fn({ target: this, preventDefault() {}, stopPropagation() {} });
    }
    appendChild() {}
    remove() {}
    querySelectorAll() {
      return [];
    }
    querySelector() {
      return null;
    }
    closest() {
      return null;
    }
    focus() {}
    blur() {}
  }

  const byId = new Map();
  const make = (tag, id) => {
    const n = new Node(tag, id);
    byId.set(id, n);
    return n;
  };
  const body = new Node("body");
  make("p", "homePlace");
  make("span", "homeBrand");
  make("input", "homeSearchInput");
  make("button", "homeSearchClear");
  make("div", "homeSearchResults");
  make("button", "haritaAlanAraBtn");
  const modal = make("div", "altModal");
  modal.setAttribute("hidden", "");

  const doc = {
    documentElement: { dataset: { theme: "a", colorMode: "light" }, lang: "tr", style: {} },
    body,
    querySelector: (sel) => {
      if (sel.startsWith("#")) return byId.get(sel.slice(1)) || null;
      return null;
    },
    querySelectorAll: () => [],
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new Node(tag),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
  };

  for (const [k, v] of Object.entries({
    document: doc,
    window: { addEventListener() {}, removeEventListener() {}, getComputedStyle: () => ({ display: "block", visibility: "visible" }) },
    HTMLElement: Node,
    requestAnimationFrame: (fn) => { fn(); return 1; },
    cancelAnimationFrame: () => {},
  })) {
    const orig = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { configurable: true, value: v });
    t.after(() => {
      if (orig) Object.defineProperty(globalThis, k, orig);
      else delete globalThis[k];
    });
  }
  return { doc, byId };
}

describe("Faz 10 — Arayüz, tek kümelendirilmiş GeoJSON katmanı, debounce, flyTo ve canlı ETA kısıtı", () => {
  test("TransitMap tek GeoJSON kaynağı (cluster:true, minzoom) kurar ve tema değişiminde korur", (t) => {
    createMinimalDom(t);
    const addedSources = new Map();
    const addedLayers = new Map();

    class FakeGLMap {
      constructor({ style }) {
        this.style = style;
        this.events = new Map();
        this.flyCalls = [];
      }
      on(type, fn) {
        this.events.set(type, fn);
      }
      getCanvas() {
        return { style: {}, addEventListener() {} };
      }
      getStyle() {
        return this.style;
      }
      getSource(id) {
        return addedSources.get(id) || this.style.sources[id];
      }
      addSource(id, src) {
        const stored = { ...src, setData(d) { this.data = d; } };
        addedSources.set(id, stored);
        this.style.sources[id] = stored;
      }
      getLayer(id) {
        return addedLayers.get(id) || this.style.layers.find((l) => l.id === id);
      }
      addLayer(layer) {
        addedLayers.set(layer.id, layer);
        this.style.layers.push(layer);
      }
      setPaintProperty(id, k, v) {
        const l = this.getLayer(id);
        if (l) l.paint[k] = v;
      }
      setLayerZoomRange() {}
      flyTo(opts) {
        this.flyCalls.push(opts);
      }
      remove() {}
    }

    const container = document.createElement("div");
    const tm = new TransitMap(container, {
      center: [41.01, 29.0],
      zoom: 12,
      theme: "a",
      mode: "light",
      detail: "standart",
      MapClass: FakeGLMap,
    });
    tm.native.events.get("style.load")();

    const fc = buildStopsGeoJson([
      { tur: "otobus", kod: "126141", ad: "Beykent Metrobüs", lat: 41.01869, lon: 28.63206 },
      { tur: "otobus", kod: "207722", ad: "Tuzla Belediyesi", lat: 40.84428, lon: 29.29937 },
      { tur: "vapur", ad: "Büyükada ŞH.", lat: 40.8744, lon: 29.1286 },
      { tur: "minibus", stopId: "mb:0", ad: "Sarıyer Çayırbaşı", lat: 41.167, lon: 29.055 },
    ]);
    tm.setStopClusterData(fc, { minzoom: 9, stopMinzoom: 12, clusterMaxZoom: 13, clusterRadius: 48 });

    const src = addedSources.get(STOPS_SOURCE_ID);
    assert.ok(src, "tek istanbul-stops GeoJSON kaynağı eklenmeli");
    assert.equal(src.type, "geojson");
    assert.equal(src.cluster, true);
    assert.equal(src.clusterMaxZoom, 13);
    assert.equal(src.data.features.length, 4);

    assert.equal(addedLayers.get(STOPS_CLUSTER_LAYER_ID)?.minzoom, 9);
    assert.equal(addedLayers.get(STOPS_COUNT_LAYER_ID)?.minzoom, 9);
    assert.equal(addedLayers.get(STOPS_POINT_LAYER_ID)?.minzoom, 12);

    // Theme B dark switch preserves source and updates cluster text color
    tm.setAppearance("b", "dark", "standart");
    assert.equal(tm.native.getSource(STOPS_SOURCE_ID), src);
    assert.equal(addedLayers.get(STOPS_COUNT_LAYER_ID).paint["text-color"], fallbackTokens("b", "dark")["--color-accent-ink"]);

    // flyTo forwards to MapLibre native flyTo with zoom - 1
    tm.flyTo([41.0038, 28.6373], 15);
    assert.equal(tm.native.flyCalls.length, 1);
    assert.deepEqual(tm.native.flyCalls[0].center, [28.6373, 41.0038]);
    assert.equal(tm.native.flyCalls[0].zoom, 14);
    tm.remove();
  });

  test("nearbyView: 60 m içinde 'Şu an Köy İçi durağındasın', histerezis, 180 m en yakın durak ve konum izni yok", async (t) => {
    const prevLang = getLang();
    t.after(() => {
      setLang(prevLang);
      resetIettStopCatalogCache();
    });
    setLang("tr");
    stubLocalStorage(t);
    const { byId } = createMinimalDom(t);

    const koyIciStop = { stopId: "tr:koyici", kod: "214431", ad: "Köy İçi", lat: 41.03407, lon: 29.17485, modlar: ["BUS"] };

    const origTransitous = API.transitous;
    const origMetroIst = API.metro.istasyonlar;
    const origMetroHat = API.metro.hatlar;
    const origMrIst = API.marmaray.istasyonlar;
    const origIskeleler = API.iskeleler;
    const origDuyurular = API.iett.duyurular;
    API.transitous = { yakinDuraklar: async () => [koyIciStop] };
    API.metro.istasyonlar = async () => [];
    API.metro.hatlar = async () => [];
    API.marmaray.istasyonlar = async () => [];
    API.iskeleler = async () => [];
    API.iett.duyurular = async () => [];
    t.after(() => {
      API.transitous = origTransitous;
      API.metro.istasyonlar = origMetroIst;
      API.metro.hatlar = origMetroHat;
      API.marmaray.istasyonlar = origMrIst;
      API.iskeleler = origIskeleler;
      API.iett.duyurular = origDuyurular;
    });

    const { createNearbyView } = await import("../../src/views/nearbyView.js");
    const store = createAppStore();
    const S = store.get();
    S.favoriler = [];

    const mc = {
      aktifHatlarAyarla() {},
      katman: { clearLayers() {} },
      durakKatmani: { clearLayers() {} },
      hedefKatmani: { clearLayers() {} },
      zoomAyarla() {},
      sigdir() {},
      benimKonum: async () => null,
      getFiloCount: () => 0,
      getTrafikIndeks: () => null,
      kesifDuraklariCiz() {},
    };
    const nearbyView = createNearbyView(S, mc, {
      onYukle() {},
      getCizimNo: () => 1,
      baslikHTML: (title) => `<header>${title}</header>`,
      sayfa: () => ({ tur: "yakin" }),
      setNearbyCache() {},
      ciz() {},
    });

    // 1) Konum izni yok
    S.ben = null;
    const noLocHtml = await nearbyView.render({ tur: "duraklar" }, false, 1);
    assert.match(noLocHtml, /<h2>Yakındaki duraklar<\/h2>/);
    assert.doesNotMatch(noLocHtml, /data-bulundugum-durak/);
    assert.doesNotMatch(noLocHtml, /data-en-yakin-durak/);
    assert.equal(S.bulundugumDurak, null);

    // 2) 30 m -> 'Şu an Köy İçi durağındasın'
    S.ben = { lat: 41.03407 + 30 / 111320, lon: 29.17485, acc: 10 };
    const atStopHtml = await nearbyView.render({ tur: "duraklar" }, false, 1);
    assert.match(atStopHtml, /data-bulundugum-durak/);
    assert.match(atStopHtml, /Şu an Köy İçi durağındasın/);
    assert.equal(S.bulundugumDurak?.kod, "214431");
    assert.equal(byId.get("homePlace").textContent, "Şu an Köy İçi durağındasın");

    // 3) 78 m histerezis -> başlık korunur
    S.ben = { lat: 41.03407 + 78 / 111320, lon: 29.17485, acc: 12 };
    const driftHtml = await nearbyView.render({ tur: "duraklar" }, false, 1);
    assert.match(driftHtml, /Şu an Köy İçi durağındasın/);

    // 4) EN dilinde başlık
    setLang("en");
    const enAtStopHtml = await nearbyView.render({ tur: "duraklar" }, false, 1);
    assert.match(enAtStopHtml, /You&#39;re at Köy İçi stop|You're at Köy İçi stop/);
    setLang("tr");

    // 5) 180 m -> başlık + en yakın durak ve mesafesi
    S.ben = { lat: 41.03407 + 180 / 111320, lon: 29.17485, acc: 10 };
    const farHtml = await nearbyView.render({ tur: "duraklar" }, false, 1);
    assert.match(farHtml, /<h2>Yakındaki duraklar<\/h2>/);
    assert.doesNotMatch(farHtml, /data-bulundugum-durak/);
    // En yakın durak listenin ilk satırıdır; üstte ayrıca tekrarlanmaz.
    assert.doesNotMatch(farHtml, /data-en-yakin-durak/);
    assert.match(farHtml, /nearby-stop-ad">Köy İçi<[\s\S]{0,120}180 m/);
    assert.equal(S.bulundugumDurak, null);
  });

  test("homeSearch: Beylikdüzü/Tuzla araması flyTo çağırır, moveend/zoomend debounce çalışır, canlı ETA çekilmez", async (t) => {
    const prevLang = getLang();
    t.after(() => {
      setLang(prevLang);
      resetIettStopCatalogCache();
    });
    setLang("tr");
    stubLocalStorage(t);
    const { byId } = createMinimalDom(t);

    let liveKonumCalls = 0;
    const origKonum = API.iett.konum;
    const origMetroIst = API.metro.istasyonlar;
    const origMetroHat = API.metro.hatlar;
    const origMrIst = API.marmaray.istasyonlar;
    const origIskeleler = API.iskeleler;
    const origTransitous = API.transitous;
    API.iett.konum = async () => {
      liveKonumCalls++;
      return [];
    };
    API.metro.istasyonlar = async () => [];
    API.metro.hatlar = async () => [];
    API.marmaray.istasyonlar = async () => [{ id: "mr:5", idx: 5, ad: "Tuzla", lat: 40.82995, lon: 29.32236 }];
    API.iskeleler = async () => [{ ad: "Büyükada", lat: 40.8744, lon: 29.1286, op: "Şehir Hatları" }];
    API.transitous = {
      yakinDuraklar: async () => [],
      yerAra: async (q) =>
        /beylik/i.test(q)
          ? [{ ad: "Beylikdüzü", alt: "Yer", lat: 41.0038, lon: 28.6373, tur: "yer" }]
          : /tuzla/i.test(q)
          ? [{ ad: "Tuzla", alt: "Yer", lat: 40.8162, lon: 29.3034, tur: "yer" }]
          : [],
    };
    t.after(() => {
      API.iett.konum = origKonum;
      API.metro.istasyonlar = origMetroIst;
      API.metro.hatlar = origMetroHat;
      API.marmaray.istasyonlar = origMrIst;
      API.iskeleler = origIskeleler;
      API.transitous = origTransitous;
    });

    const { createHomeSearch } = await import("../../src/app/homeSearch.js");
    const store = createAppStore();
    const S = store.get();
    S.ben = { lat: 41.03407, lon: 29.17485, acc: 10 };

    let mapCenter = { lat: 41.03407, lon: 29.17485 };
    let mapZoom = 15;
    let cizCount = 0;
    const flyCalls = [];
    const clusterLoads = [];

    const mc = {
      map: {
        on() {},
        getCenter: () => mapCenter,
        getZoom: () => mapZoom,
        getBounds: () => ({
          getSouth: () => mapCenter.lat - 0.015,
          getNorth: () => mapCenter.lat + 0.015,
          getWest: () => mapCenter.lon - 0.015,
          getEast: () => mapCenter.lon + 0.015,
          contains: ([lat, lon]) =>
            Math.abs(lat - mapCenter.lat) < 0.015 && Math.abs(lon - mapCenter.lon) < 0.015,
        }),
        flyTo([lat, lon], z) {
          flyCalls.push({ lat, lon, z });
          mapCenter = { lat, lon };
          mapZoom = z;
        },
        setView([lat, lon], z) {
          mapCenter = { lat, lon };
          mapZoom = z;
        },
      },
      setIstanbulStops(stops) {
        clusterLoads.push(stops.length);
      },
    };

    const homeSearch = createHomeSearch(store, mc, {
      ciz: async () => {
        cizCount++;
      },
      openStopBoard: async () => {},
      sayfa: () => ({ tur: "yakin" }),
      moveDebounceMs: 35,
    });
    homeSearch.bind();

    // 1) Avrupa yakası: Beylikdüzü araması -> flyTo + S.kesifBolge, sıfır canlı ETA
    const beyResults = await homeSearch.runSearch("Beylikdüzü", { waitGeocode: true });
    assert.equal(beyResults[0]?.ad, "Beylikdüzü");
    await homeSearch.selectResult(beyResults[0]);
    assert.equal(S.kesifBolge?.ad, "Beylikdüzü");
    assert.equal(flyCalls.length, 1);
    assert.ok(Math.abs(flyCalls[0].lat - 41.0038) < 0.002);
    assert.equal(liveKonumCalls, 0, "bölge araması canlı İETT ETA çekmemeli");

    // 2) Debounce: art arda moveend/zoomend olayları hemen tetiklemez, tek seferde değerlendirilir
    mapCenter = { lat: 40.82995, lon: 29.32236 }; // Anadolu: Tuzla'ya kaydır
    homeSearch.handleMapMove({ userInitiated: true });
    homeSearch.handleMapMove({ userInitiated: true });
    homeSearch.handleMapMove({ userInitiated: true });
    assert.equal(S.haritaAlanDegisti, false, "debounce süresi dolmadan hemen tetiklenmemeli");
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(S.haritaAlanDegisti, true);
    assert.equal(byId.get("haritaAlanAraBtn").hidden, false);

    // 3) 'Bu alanda ara' -> Tuzla bölgesini açar, canlı ETA çekmez
    await homeSearch.searchMapArea();
    assert.equal(S.haritaAlanDegisti, false);
    assert.equal(S.kesifBolge?.kaynak, "harita");
    assert.equal(cizCount, 2);
    assert.equal(liveKonumCalls, 0, "haritada kaydırıp alan aramak canlı ETA çekmemeli");

    // Header güncellemesi
    renderHomeHeader(S, "yakin", { ad: "Kadıköy" });
    assert.ok(byId.get("homePlace").textContent.length > 0);
    assert.ok(clusterLoads.length >= 1);
  });

  test("stopModal: canlı ETA yalnızca açılan uzak Tuzla durağı için çekilir; favori, metro, Marmaray, vapur ve minibüs çalışır", async (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    setLang("tr");
    stubLocalStorage(t);
    await KV.set("favoriDuraklar", []);

    const requestedLines = [];
    const origDuyurular = API.iett.duyurular;
    const origKonum = API.iett.konum;
    const origVapurHatlar = API.vapur.hatlar;
    const origVapurTarife = API.vapur.tarife;
    const origMetroHat = API.metro.hatlar;
    const origMetroIst = API.metro.istasyonlar;
    const origMetroYon = API.metro.yonler;
    const origMetroSaat = API.metro.saatler;
    const origMetroDurum = API.metro.durum;
    API.iett.duyurular = async () => [
      { hatKod: "130E", mesaj: "Tuzla Belediyesi yönünde geçici güzergah.", saat: "12:05" },
    ];
    API.iett.konum = async (hat) => {
      requestedLines.push(hat);
      return [{ kapino: "C-1301", lat: 40.844, lon: 29.299, yon: "G", zaman: Date.now() - 15_000 }];
    };
    API.vapur.hatlar = async () => [
      { ad: "Büyükada - Kabataş", url: "https://sehirhatlari.istanbul/tr/seferler/ic-hatlar/adalar-hatlari/buyukada-kabatas", grup: "Adalar" },
    ];
    API.vapur.tarife = async () => [
      {
        baslik: "Büyükada - Kabataş",
        not: "Hafta içi ve hafta sonu her gün",
        basliklar: [["Büyükada", "Kabataş"]],
        satirlar: [["23:55", "00:45"]],
      },
    ];
    API.metro.hatlar = async () => [{ id: 2, ad: "M2", renk: "#00994c", ilk: "06:00", son: "00:00" }];
    API.metro.istasyonlar = async () => [{ id: 201, ad: "Hacıosman", hatId: 2, hat: "M2", lat: 41.1404, lon: 29.0422 }];
    API.metro.yonler = async () => [{ id: 1, ad: "Hacıosman->Yenikapı" }];
    API.metro.saatler = async () => ({ hedef: "Yenikapı", saatler: ["21:05", "21:12"] });
    API.metro.durum = async () => [];
    t.after(() => {
      API.iett.duyurular = origDuyurular;
      API.iett.konum = origKonum;
      API.vapur.hatlar = origVapurHatlar;
      API.vapur.tarife = origVapurTarife;
      API.metro.hatlar = origMetroHat;
      API.metro.istasyonlar = origMetroIst;
      API.metro.yonler = origMetroYon;
      API.metro.saatler = origMetroSaat;
      API.metro.durum = origMetroDurum;
    });

    createMinimalDom(t);
    const govde = {
      innerHTML: "",
      querySelectorAll: () => [],
      querySelector: () => null,
    };
    const favListeners = [];
    const favBtn = {
      title: "",
      innerHTML: "",
      classList: { toggle() {} },
      setAttribute() {},
      addEventListener(type, fn) {
        if (type === "click") favListeners.push(fn);
      },
      async click() {
        for (const fn of [...favListeners]) await fn();
      },
    };
    const origQs = globalThis.document.querySelector;
    globalThis.document.querySelector = (sel) => {
      if (sel === "#modalGovde") return govde;
      if (sel === "#favDurakBtn") return favBtn;
      if (sel === "#durakKlasorBar") return null;
      return origQs(sel);
    };

    const store = createAppStore();
    const S = store.get();
    S.stopLinesIndex = new Map([["207722", ["130E", "KM12"]]]);

    const { createStopModal } = await import("../../src/views/stopModal.js");
    const mc = {
      hatHazirla: async () => ({
        renk: "#0a56e0",
        duraklar: { G: [{ kod: "207722", ad: "TUZLA BELEDİYESİ", lat: 40.84428, lon: 29.29937 }, { kod: "207723", ad: "TUZLA SAHİL", lat: 40.84, lon: 29.305 }] },
        otobusler: [],
      }),
      konumIsle() {},
      yaklasanOtobusler: (hat) =>
        hat === "130E"
          ? [
              {
                bus: { kapino: "C-1301", zaman: Date.now() - 12_000 },
                t: { dakika: 4, durakSayisi: 1, metre: 420, durumKod: "ON_TIME", guven: "high", sonGuncellemeSn: 12 },
              },
            ]
          : [],
    };
    const stopModal = createStopModal(S, mc, { store, sayfa: () => ({ tur: "yakin" }) });

    // 1) Uzak Tuzla otobüs durağı -> canlı ETA yalnızca bu duraktaki hatlar için çekilir + duyuru + favori ekleme
    await stopModal.openStopBoard({ kod: "207722", ad: "Tuzla Belediyesi", lat: 40.84428, lon: 29.29937, tur: "otobus" });
    assert.deepEqual(requestedLines.sort(), ["130E", "KM12"]);
    assert.match(govde.innerHTML, /130E/);
    assert.match(govde.innerHTML, /data-modal-hat-chip="KM12"/);
    assert.match(govde.innerHTML, /Tuzla Belediyesi yönünde geçici güzergah/);
    await favBtn.click();
    assert.equal(S.favoriDuraklar.length, 1);
    assert.equal(S.favoriDuraklar[0].kod, "207722");

    // 2) Avrupa Sarıyer/Hacıosman metro -> sefer saatleri
    favListeners.length = 0;
    await stopModal.openStopBoard({ id: 201, stopId: "metro:201", hatId: 2, hat: "M2", ad: "Hacıosman", lat: 41.1404, lon: 29.0422, tur: "rayli" });
    assert.match(govde.innerHTML, /M2/);
    assert.match(govde.innerHTML, /Yenikapı/);

    // 3) Anadolu Tuzla Marmaray -> sefer saatleri
    const marmarayStop = { id: "mr:Tuzla", stopId: "mr:Tuzla", idx: 5, ad: "Tuzla", lat: 40.82995, lon: 29.32236, tur: "marmaray" };
    freezeTime(t, Date.parse("2026-11-26T02:15:00+03:00"));
    favListeners.length = 0;
    await stopModal.openStopBoard(marmarayStop);
    assert.match(govde.innerHTML, /06:00 – 00:00/);
    assert.doesNotMatch(govde.innerHTML, /Halkalı yönü|Gebze yönü/i);

    t.mock.timers.setTime(Date.parse("2026-11-26T12:00:00+03:00"));
    favListeners.length = 0;
    await stopModal.openStopBoard(marmarayStop);
    // Kaynak "Halkalı Yönü" verir; şablon "{hedef} yönü" eki çiftlemez ("Halkalı Yönü yönü" değil).
    assert.match(govde.innerHTML, /Halkalı yönü/);
    assert.match(govde.innerHTML, /Gebze yönü/);
    assert.doesNotMatch(govde.innerHTML, /yönü yönü/i);

    // 4) Adalar Büyükada vapur iskelesi -> sefer hatları
    favListeners.length = 0;
    await stopModal.openStopBoard({ ad: "Büyükada", lat: 40.8744, lon: 29.1286, tur: "vapur" });
    assert.match(govde.innerHTML, /Büyükada - Kabataş/);

    // 5) Minibüs durağı -> minibüs bilgi kartı
    favListeners.length = 0;
    await stopModal.openStopBoard({ stopId: "mb:0", ad: "Beylikdüzü Migros", lat: 41.016, lon: 28.638, tur: "minibus" });
    assert.match(govde.innerHTML, /Minibüs/);
  });

  test("Faz 13 — durak listesi, Şu an X durağındasın, durak detayı, arama ve harita ok katmanı yönü TR/EN gösterir", async (t) => {
    const prevLang = getLang();
    t.after(() => {
      setLang(prevLang);
      resetIettStopCatalogCache();
    });
    setLang("tr");
    stubLocalStorage(t);
    const { byId } = createMinimalDom(t);

    // 1) MapLibre symbol arrow layer + sprite generation + theme/dark recoloring
    const arrowImg = createDirectionArrowImage("#0f62fe", "#ffffff", 48);
    assert.equal(arrowImg.width, 48);
    assert.equal(arrowImg.height, 48);
    assert.equal(arrowImg.data.length, 48 * 48 * 4);
    assert.ok(arrowImg.data.some((v) => v > 0), "ok görseli boş olmamalı");

    const addedLayers = new Map();
    const addedImages = new Map();
    const layoutUpdates = [];
    class ArrowFakeMap {
      constructor({ style }) {
        this.style = style;
        this.events = new Map();
      }
      on(type, fn) { this.events.set(type, fn); }
      getCanvas() { return { style: {}, addEventListener() {} }; }
      getStyle() { return this.style; }
      getSource(id) { return this.style.sources[id]; }
      addSource(id, src) { this.style.sources[id] = { ...src, setData(d) { this.data = d; } }; }
      getLayer(id) { return addedLayers.get(id) || this.style.layers.find((l) => l.id === id); }
      addLayer(layer) { addedLayers.set(layer.id, layer); this.style.layers.push(layer); }
      setPaintProperty(id, k, v) { const l = this.getLayer(id); if (l) l.paint[k] = v; }
      setLayoutProperty(id, k, v) {
        layoutUpdates.push([id, k, v]);
        const l = this.getLayer(id);
        if (l) l.layout[k] = v;
      }
      hasImage(id) { return addedImages.has(id); }
      addImage(id, img, opts) { addedImages.set(id, { img, opts }); }
      setLayerZoomRange() {}
      remove() {}
    }

    const tm = new TransitMap(document.createElement("div"), {
      center: [41.0342, 29.1749],
      zoom: 16,
      theme: "a",
      mode: "light",
      detail: "standart",
      MapClass: ArrowFakeMap,
    });
    tm.native.events.get("style.load")();
    tm.setStopClusterData(
      buildStopsGeoJson([
        { tur: "otobus", kod: "214431", ad: "Köyiçi", lat: 41.03407, lon: 29.17485, yonHedef: "Siteler", yonTip: "target", yonAci: 186 },
        { tur: "otobus", kod: "214432", ad: "Köyiçi", lat: 41.03446, lon: 29.17493, yonHedef: "Yeşiltepe", yonTip: "target", yonAci: 348 },
        { tur: "minibus", stopId: "mb:0", ad: "Köyiçi Minibüs", lat: 41.0342, lon: 29.1748, yonHedef: "", yonTip: "", yonAci: null },
      ])
    );

    const arrowLayer = addedLayers.get(STOPS_ARROW_LAYER_ID);
    assert.ok(arrowLayer, "yakın yakınlaştırmada yön oku symbol katmanı eklenmeli");
    assert.equal(arrowLayer.type, "symbol");
    assert.equal(arrowLayer.minzoom, 14);
    assert.deepEqual(arrowLayer.layout["icon-rotate"], ["get", "yonAci"]);
    assert.equal(arrowLayer.layout["icon-image"], "stop-dir-arrow-a-light");
    assert.ok(addedImages.has("stop-dir-arrow-a-light"));

    tm.setStopClustersVisible(false);
    assert.equal(arrowLayer.layout.visibility, "none");
    tm.setAppearance("b", "dark", "standart");
    assert.ok(addedImages.has("stop-dir-arrow-b-dark"));
    assert.ok(layoutUpdates.some(([id, k, v]) => id === STOPS_ARROW_LAYER_ID && k === "icon-image" && v === "stop-dir-arrow-b-dark"));
    assert.equal(arrowLayer.layout.visibility, "none");
    tm.setStopClustersVisible(true);
    assert.equal(arrowLayer.layout.visibility, "visible");
    tm.remove();

    // 2) nearbyView: two Köyiçi stops + current stop heading with direction (TR & EN) + minibus without direction
    resetIettStopCatalogCache();
    globalThis.localStorage.setItem(
      "ulasim.iett.ag.v2",
      JSON.stringify({
        t: Date.now(),
        d: {
          duraklar: {
            "214431": [41.03407, 29.17485, "KÖYİÇİ"],
            "214432": [41.03446, 29.17493, "KÖYİÇİ"],
          },
          hatlar: [{ kod: "122Y", mb: false, yon: { G: ["214431"], D: ["214432"] } }],
          yonler: {
            "214431": ["Siteler", 186, "m"],
            "214432": ["Yeşiltepe", 348, "t"],
          },
        },
      })
    );
    t.after(() => {
      globalThis.localStorage?.removeItem?.("ulasim.iett.ag.v2");
      resetIettStopCatalogCache();
    });

    const origTransitous = API.transitous;
    const origMetroIst = API.metro.istasyonlar;
    const origMetroHat = API.metro.hatlar;
    const origMrIst = API.marmaray.istasyonlar;
    const origIskeleler = API.iskeleler;
    const origDuyurular = API.iett.duyurular;
    API.transitous = { yakinDuraklar: async () => [] };
    API.metro.istasyonlar = async () => [];
    API.metro.hatlar = async () => [];
    API.marmaray.istasyonlar = async () => [];
    API.iskeleler = async () => [];
    API.iett.duyurular = async () => [];
    t.after(() => {
      API.transitous = origTransitous;
      API.metro.istasyonlar = origMetroIst;
      API.metro.hatlar = origMetroHat;
      API.marmaray.istasyonlar = origMrIst;
      API.iskeleler = origIskeleler;
      API.iett.duyurular = origDuyurular;
    });

    const { createNearbyView } = await import("../../src/views/nearbyView.js");
    const store = createAppStore();
    const S = store.get();
    S.favoriler = [];
    S.ben = { lat: 41.03407 + 15 / 111320, lon: 29.17485, acc: 8 };

    const nearbyView = createNearbyView(S, {
      aktifHatlarAyarla() {},
      katman: { clearLayers() {} },
      durakKatmani: { clearLayers() {} },
      hedefKatmani: { clearLayers() {} },
      zoomAyarla() {},
      sigdir() {},
      benimKonum: async () => null,
      getFiloCount: () => 0,
      getTrafikIndeks: () => null,
      kesifDuraklariCiz() {},
    }, {
      onYukle() {},
      getCizimNo: () => 1,
      baslikHTML: (title) => `<header>${title}</header>`,
      sayfa: () => ({ tur: "yakin" }),
      setNearbyCache() {},
      ciz() {},
    });

    const trHtml = await nearbyView.render({ tur: "duraklar" }, false, 1);
    assert.match(trHtml, /Şu an Köyiçi durağındasın · Siteler yönü/);
    assert.equal(byId.get("homePlace").textContent, "Şu an Köyiçi durağındasın · Siteler yönü");
    assert.match(trHtml, /class="stop-dir".*Siteler yönü/);
    assert.match(trHtml, /class="stop-dir".*Yeşiltepe yönü/);

    setLang("en");
    const enHtml = await nearbyView.render({ tur: "duraklar" }, false, 1);
    assert.match(enHtml, /You(?:&#39;|')re at Köyiçi stop · Toward Siteler/);
    assert.match(enHtml, /Toward Siteler/);
    assert.match(enHtml, /Toward Yeşiltepe/);
    setLang("tr");

    // 3) stopModal header shows direction for Köyiçi and hides it for minibus
    const { createStopModal } = await import("../../src/views/stopModal.js");
    const stopModal = createStopModal(S, { hatHazirla: async () => ({ duraklar: {}, otobusler: [] }), konumIsle() {}, yaklasanOtobusler: () => [] }, {
      store,
      sayfa: () => ({ tur: "yakin" }),
    });
    const modalEl = byId.get("altModal");
    await stopModal.openStopBoard({
      tur: "otobus",
      kod: "214431",
      ad: "Köyiçi",
      lat: 41.03407,
      lon: 29.17485,
      yonHedef: "Siteler",
      yonTip: "target",
      yonAci: 186,
    });
    assert.match(modalEl.innerHTML, /id="modalDurakYon"[^>]*>[^<]*<span[^>]*>→<\/span><span>Siteler yönü<\/span>/);

    await stopModal.openStopBoard({
      tur: "minibus",
      stopId: "mb:0",
      ad: "Köyiçi Minibüs",
      lat: 41.0342,
      lon: 29.1748,
    });
    assert.match(modalEl.innerHTML, /id="modalDurakYon" class="stop-detail-dir" hidden>/);
  });
});
