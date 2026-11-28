import assert from "node:assert/strict";
import test, { describe } from "node:test";
import { API } from "../../src/core/api.js";
import { KV } from "../../src/core/storage.js";
import { resetIettStopCatalogCache } from "../../src/core/stopDiscovery.js";
import { getLang, setLang } from "../../src/i18n/index.js";
import { createAppStore } from "../../src/state/store.js";
import { renderHomeHeader } from "../../src/ui/appearance.js";
import { stubLocalStorage } from "../fixtures/helpers.mjs";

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
  make("h1", "homePlace");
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

describe("Faz 10 — Arayüz entegrasyonu (bulunduğum durak, bölge arama, harita alanı ve durak seçimi)", () => {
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

    const plotted = [];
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
      kesifDuraklariCiz(list) {
        plotted.push(list.length);
      },
    };
    const nearbyView = createNearbyView(S, mc, {
      onYukle() {},
      getCizimNo: () => 1,
      baslikHTML: (title) => `<header>${title}</header>`,
      sayfa: () => ({ tur: "yakin" }),
      setNearbyCache() {},
      ciz() {},
    });

    // 1) Konum izni yok (S.ben === null): mevcut davranış, 'Yakınımda' başlığı, current-stop yok
    S.ben = null;
    const noLocHtml = await nearbyView.render({}, false, 1);
    assert.match(noLocHtml, /<h2>Yakınımda<\/h2>/);
    assert.doesNotMatch(noLocHtml, /data-bulundugum-durak/);
    assert.doesNotMatch(noLocHtml, /data-en-yakin-durak/);
    assert.equal(S.bulundugumDurak, null);
    assert.equal(byId.get("homePlace").textContent, "Kadıköy");

    // 2) Kullanıcı Köy İçi durağına 30 m mesafede -> 'Şu an Köy İçi durağındasın' başlığı + #homePlace
    S.ben = { lat: 41.03407 + 30 / 111320, lon: 29.17485, acc: 10 };
    const atStopHtml = await nearbyView.render({}, false, 1);
    assert.match(atStopHtml, /data-bulundugum-durak/);
    assert.match(atStopHtml, /Şu an Köy İçi durağındasın/);
    assert.equal(S.bulundugumDurak?.kod, "214431");
    assert.equal(byId.get("homePlace").textContent, "Şu an Köy İçi durağındasın");
    assert.equal(byId.get("homePlace").getAttribute("data-bulundugum-durak"), "");

    // 3) GPS sapması 78 m (60-95 m histerezis bandı) -> başlık korunur
    S.ben = { lat: 41.03407 + 78 / 111320, lon: 29.17485, acc: 12 };
    const driftHtml = await nearbyView.render({}, false, 1);
    assert.match(driftHtml, /Şu an Köy İçi durağındasın/);

    // 4) EN dilinde başlık
    setLang("en");
    const enAtStopHtml = await nearbyView.render({}, false, 1);
    assert.match(enAtStopHtml, /You&#39;re at Köy İçi stop|You're at Köy İçi stop/);
    setLang("tr");

    // 5) Kullanıcı 180 m uzaklaşınca -> 'Yakınımda' başlığı + en yakın durak ve mesafesi
    S.ben = { lat: 41.03407 + 180 / 111320, lon: 29.17485, acc: 10 };
    const farHtml = await nearbyView.render({}, false, 1);
    assert.match(farHtml, /<h2>Yakınımda<\/h2>/);
    assert.doesNotMatch(farHtml, /data-bulundugum-durak/);
    assert.match(farHtml, /data-en-yakin-durak/);
    assert.match(farHtml, /En yakın durak: Köy İçi · 180 m/);
    assert.equal(S.bulundugumDurak, null);
    assert.ok(plotted.length > 0);
  });

  test("homeSearch: Çekmeköy'deyken Kadıköy araması ve haritada kaydırıp 'Bu alanda ara' çalışır", async (t) => {
    const prevLang = getLang();
    t.after(() => {
      setLang(prevLang);
      resetIettStopCatalogCache();
    });
    setLang("tr");
    stubLocalStorage(t);
    const { byId } = createMinimalDom(t);

    const origMetroIst = API.metro.istasyonlar;
    const origMetroHat = API.metro.hatlar;
    const origMrIst = API.marmaray.istasyonlar;
    const origIskeleler = API.iskeleler;
    const origTransitous = API.transitous;
    API.metro.istasyonlar = async () => [{ id: 104, ad: "Kadıköy", hatId: 4, hat: "M4", lat: 40.9906, lon: 29.0229 }];
    API.metro.hatlar = async () => [{ id: 4, ad: "M4", renk: "#e11d48" }];
    API.marmaray.istasyonlar = async () => [];
    API.iskeleler = async () => [{ ad: "Kadıköy", lat: 40.9922, lon: 29.0222, op: "Şehir Hatları" }];
    API.transitous = { yakinDuraklar: async () => [], yerAra: async () => [] };
    t.after(() => {
      API.metro.istasyonlar = origMetroIst;
      API.metro.hatlar = origMetroHat;
      API.marmaray.istasyonlar = origMrIst;
      API.iskeleler = origIskeleler;
      API.transitous = origTransitous;
    });

    const { createHomeSearch } = await import("../../src/app/homeSearch.js");
    const store = createAppStore();
    const S = store.get();
    // User physically in Çekmeköy
    S.ben = { lat: 41.03407, lon: 29.17485, acc: 10 };

    let mapCenter = { lat: 41.03407, lon: 29.17485 };
    let mapZoom = 15;
    let cizCount = 0;
    const openedStops = [];
    const plottedStops = [];

    const mc = {
      map: {
        on() {},
        getCenter: () => mapCenter,
        getZoom: () => mapZoom,
        getBounds: () => ({
          contains: ([lat, lon]) =>
            Math.abs(lat - mapCenter.lat) < 0.015 && Math.abs(lon - mapCenter.lon) < 0.015,
        }),
        setView([lat, lon], z) {
          mapCenter = { lat, lon };
          mapZoom = z;
        },
      },
      kesifKatmani: { clearLayers() {} },
      kesifDuraklariCiz(list) {
        plottedStops.push(list);
      },
    };

    const homeSearch = createHomeSearch(store, mc, {
      ciz: async () => {
        cizCount++;
      },
      openStopBoard: async (st) => {
        openedStops.push(st);
      },
      sayfa: () => ({ tur: "yakin" }),
    });
    homeSearch.bind();

    // 1) Search "Kadıköy" -> selects area, moves map to Kadıköy, sets S.kesifBolge
    const results = await homeSearch.runSearch("Kadıköy");
    assert.equal(results[0]?.kind, "area");
    assert.equal(results[0]?.ad, "Kadıköy");
    await homeSearch.selectResult(results[0]);
    assert.equal(S.kesifBolge?.ad, "Kadıköy");
    assert.ok(Math.abs(mapCenter.lat - 40.9904) < 0.002);
    assert.equal(cizCount, 1);

    // 2) Pan map away to Üsküdar -> 'Bu alanda ara' button becomes visible
    mapCenter = { lat: 41.0258, lon: 29.0152 };
    homeSearch.handleMapMove({ userInitiated: true });
    assert.equal(S.haritaAlanDegisti, true);
    assert.equal(byId.get("haritaAlanAraBtn").hidden, false);

    // 3) Click 'Bu alanda ara' -> locks Üsküdar area, hides button, refreshes panel & viewport markers
    await homeSearch.searchMapArea();
    assert.equal(S.kesifBolge?.ad, "Üsküdar");
    assert.equal(S.haritaAlanDegisti, false);
    assert.equal(byId.get("haritaAlanAraBtn").hidden, true);
    assert.equal(cizCount, 2);

    // 4) Select a stop directly from search -> centers map & opens stop board
    const stopHits = await homeSearch.runSearch("Kadıköy");
    const metroResult = stopHits.find((r) => r.kind === "stop" && r.tur === "rayli");
    assert.ok(metroResult);
    await homeSearch.selectResult(metroResult);
    assert.equal(openedStops.length, 1);
    assert.equal(openedStops[0].tur, "rayli");

    // 5) Header updates for remote area
    renderHomeHeader(S, "yakin", { ad: "Kadıköy" });
    assert.equal(byId.get("homePlace").textContent, "Kadıköy");
  });

  test("stopModal: uzak otobüs durağı canlı ETA, geçen hatlar, duyurular ve favori ekleme; Marmaray/Vapur seferleri", async (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    setLang("tr");
    stubLocalStorage(t);
    await KV.set("favoriDuraklar", []);

    // Use a lightweight DOM that supports querySelector on modal innerHTML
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
      { hatKod: "19F", mesaj: "Kadıköy Çarşı yönünde kısa süreli yoğunluk.", saat: "12:05" },
    ];
    API.iett.konum = async () => [{ kapino: "M2201", lat: 40.99, lon: 29.02, yon: "G", zaman: Date.now() - 15_000 }];
    API.vapur.hatlar = async () => [
      { ad: "Kadıköy - Beşiktaş", url: "https://sehirhatlari.istanbul/tr/seferler/ic-hatlar/istanbul-ici-hatlar/kadikoy-besiktas", grup: "İstanbul İçi" },
    ];
    API.vapur.tarife = async () => [
      {
        baslik: "Kadıköy - Beşiktaş",
        not: "Hafta içi ve hafta sonu her gün",
        basliklar: [["Kadıköy", "Beşiktaş"]],
        satirlar: [["23:55", "00:15"]],
      },
    ];
    API.metro.hatlar = async () => [{ id: 4, ad: "M4", renk: "#e11d48", ilk: "06:00", son: "00:00" }];
    API.metro.istasyonlar = async () => [{ id: 104, ad: "Kadıköy", hatId: 4, hat: "M4", lat: 40.9906, lon: 29.0229 }];
    API.metro.yonler = async () => [{ id: 1, ad: "Kadıköy->Sabiha Gökçen" }];
    API.metro.saatler = async () => ({ hedef: "Sabiha Gökçen Havalimanı", saatler: ["21:05", "21:12"] });
    API.metro.durum = async () => [{ hatId: 4, hat: "M4", metin: "Normal sefer aralığında çalışmaktadır." }];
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

    const { byId } = createMinimalDom(t);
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
    S.stopLinesIndex = new Map([["224671", ["14R", "19F"]]]);

    const { createStopModal } = await import("../../src/views/stopModal.js");
    const mc = {
      hatHazirla: async (hat) => ({
        renk: "#0a56e0",
        duraklar: { G: [{ kod: "224671", ad: "KADIKÖY ÇARŞI", lat: 40.99101, lon: 29.02563 }, { kod: "224691", ad: "ALTIYOL", lat: 40.98996, lon: 29.02984 }] },
        otobusler: [],
      }),
      konumIsle() {},
      yaklasanOtobusler: (hat) =>
        hat === "19F"
          ? [
              {
                bus: { kapino: "M2201", zaman: Date.now() - 12_000 },
                t: { dakika: 3, durakSayisi: 1, metre: 380, durumKod: "ON_TIME", guven: "high", sonGuncellemeSn: 12 },
              },
            ]
          : [],
    };
    const stopModal = createStopModal(S, mc, { store, sayfa: () => ({ tur: "yakin" }) });

    // 1) Bus stop in Kadıköy -> live ETA + passing lines + announcement + add remote stop to favorites
    await stopModal.openStopBoard({ kod: "224671", ad: "Kadıköy Çarşı", lat: 40.99101, lon: 29.02563, tur: "otobus" });
    assert.match(govde.innerHTML, /19F/);
    assert.match(govde.innerHTML, /data-modal-hat-chip="14R"/);
    assert.match(govde.innerHTML, /data-modal-hat-chip="19F"/);
    assert.match(govde.innerHTML, /Bu duraktan geçen hatlar/);
    assert.match(govde.innerHTML, /Kadıköy Çarşı yönünde kısa süreli yoğunluk/);
    await favBtn.click();
    assert.equal(S.favoriDuraklar.length, 1);
    assert.equal(S.favoriDuraklar[0].kod, "224671");

    // 2) Metro station -> schedule & announcements
    favListeners.length = 0;
    await stopModal.openStopBoard({ id: 104, stopId: "metro:104", hatId: 4, hat: "M4", ad: "Kadıköy", lat: 40.9906, lon: 29.0229, tur: "rayli" });
    assert.match(govde.innerHTML, /M4/);
    assert.match(govde.innerHTML, /Sabiha Gökçen Havalimanı/);
    assert.match(govde.innerHTML, /21:05/);

    // 3) Marmaray stop -> upcoming Gebze & Halkalı departures
    favListeners.length = 0;
    await stopModal.openStopBoard({ id: "mr:Söğütlüçeşme", stopId: "mr:Söğütlüçeşme", idx: 26, ad: "Söğütlüçeşme", lat: 40.9909, lon: 29.0376, tur: "marmaray" });
    assert.match(govde.innerHTML, /Marmaray|MR/);
    assert.match(govde.innerHTML, /Halkalı|Gebze/);

    // 4) Vapur pier -> matching ferry lines from pier
    favListeners.length = 0;
    await stopModal.openStopBoard({ ad: "Kadıköy", lat: 40.9922, lon: 29.0222, tur: "vapur" });
    assert.match(govde.innerHTML, /Kadıköy - Beşiktaş/);
    assert.match(govde.innerHTML, /Bu iskeleden kalkan hatlar/);
    assert.ok(byId.get("altModal"));
  });
});
