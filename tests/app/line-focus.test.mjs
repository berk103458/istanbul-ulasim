// Hat odaklı görünüm (İş 1): otobüse basınca yalnız o hattın o yönü kalır.
// Kamera takibi (setTakipArac) ile hat odağı (enterLineFocus/exitLineFocus) ayrıdır.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { describe } from "node:test";
import { fileURLToPath } from "node:url";

import { createLineFocusUi, escapeOwnedElsewhere, lineFocusLabel, renderLineFocusStrip } from "../../src/app/lineFocus.js";
import { createNavigation } from "../../src/app/navigation.js";
import { I18N_SOURCES, getLang, setLang, t as tr } from "../../src/i18n/index.js";
import { EMPTY_TAP_EXIT_DELAY_MS, createMapController } from "../../src/map/mapController.js";
import { createPilotLayersController } from "../../src/map/pilotLayersController.js";
import { STOPS_CLUSTER_LAYER_ID } from "../../src/map/transitMap.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file) => readFileSync(path.join(rootDir, file), "utf8");

const G_STOPS = [
  { kod: "1", ad: "ZİNCİRLİKUYU", lat: 41.0, lon: 29.0 },
  { kod: "2", ad: "MECİDİYEKÖY", lat: 41.01, lon: 29.01 },
  { kod: "3", ad: "BEYLİKDÜZÜ", lat: 41.02, lon: 29.02 },
];
const D_STOPS = [
  { kod: "13", ad: "BEYLİKDÜZÜ", lat: 41.021, lon: 29.021 },
  { kod: "12", ad: "MECİDİYEKÖY", lat: 41.011, lon: 29.011 },
  { kod: "11", ad: "ZİNCİRLİKUYU", lat: 41.001, lon: 29.001 },
  { kod: "10", ad: "SÖĞÜTLÜÇEŞME", lat: 40.991, lon: 28.991 },
];

function stubGlobals(t, values) {
  for (const [key, value] of Object.entries(values)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
}

function fakeElement() {
  const classes = new Set();
  const listeners = new Map();
  return {
    innerHTML: "",
    attrs: new Map(),
    listeners,
    classList: {
      toggle(name, force) { if (force) classes.add(name); else classes.delete(name); },
      contains: (name) => classes.has(name),
    },
    setAttribute(k, v) { this.attrs.set(k, v); },
    replaceChildren() { this.innerHTML = ""; },
    contains: () => false,
    querySelector: () => null,
    addEventListener(type, fn) { listeners.set(type, fn); },
    appendChild() {},
    remove() {},
    style: {},
  };
}

/**
 * WebGL'siz harita: grafik modeli (katmanlar, işaretler) gerçek, DOM işaretleri atlanır.
 * Gezinme gerçek createNavigation'dır; ciz, panelView.ciz(true)'nun odak sözleşmesini uygular.
 */
function setup(t, { favoriler = ["34", "500T"] } = {}) {
  const strip = fakeElement();
  const heading = { focused: false, focus() { this.focused = true; } };
  const docListeners = new Map();
  const open = { selector: null };
  stubGlobals(t, {
    document: {
      hidden: false,
      activeElement: null,
      documentElement: { dataset: { theme: "a", colorMode: "light" } },
      getElementById: fakeElement,
      createElement: fakeElement,
      querySelector: (sel) => (sel === "#hatOdakSerit" ? strip : sel === "#sayfaBaslik" ? heading
        : open.selector && sel.includes(open.selector) ? {} : null),
      querySelectorAll: () => [],
      addEventListener(type, fn) { docListeners.set(type, fn); },
    },
    window: { addEventListener() {}, removeEventListener() {} },
    requestAnimationFrame: () => 0,
  });
  t.mock.method(console, "warn", () => {});

  const S = {
    mapStyle: "standart",
    sekme: "yakin",
    yigin: [],
    favoriler,
    arac: new Map(),
    durak: {},
    hatVeri: {
      "34": { renk: "#d9381e", duraklar: { G: G_STOPS, D: D_STOPS }, otobusler: [] },
      "500T": { renk: "#123456", duraklar: { G: G_STOPS.slice(0, 2) }, otobusler: [] },
    },
    aktifHatlar: new Set(),
    canliHata: {},
  };
  const store = { get: () => S, set: (patch) => Object.assign(S, patch) };
  const counters = { panelYenile: 0, ciz: 0 };
  let navigation;
  const mc = createMapController(
    S,
    {
      sayfa: () => navigation.sayfa(),
      panelYenile: () => { counters.panelYenile++; },
      aracAc: (hat, kapino) => navigation.aracAc(hat, kapino),
      odakKapat: () => navigation.odakKapat(),
    },
    { MapClass: class { constructor() { throw new Error("no webgl"); } } }
  );
  // panelView.ciz(true) ile aynı sıra: odak değişmezi → haritaTemizle → sayfanın çizimi.
  const ciz = (degisti) => {
    counters.ciz++;
    const p = navigation.sayfa();
    if (degisti) {
      if (p.tur === "arac") mc.enterLineFocus({ hat: p.hat, kapino: p.kapino }, { takip: false });
      else mc.exitLineFocus();
      mc.setLineView(p.tur === "hat" || p.tur === "rdetay");
      mc.haritaTemizle();
    }
    if (p.tur === "yakin") {
      mc.aktifHatlarAyarla(S.favoriler);
      for (const h of S.favoriler) mc.aracCiz(h);
    } else if (p.tur === "hat") {
      // busView.renderLine ile aynı: yalnız bu hat etkin, güzergâh ve durakları çizilir.
      mc.aktifHatlarAyarla([p.hat]);
      mc.guzergahCiz(p.hat, p.yon);
      mc.aracCiz(p.hat);
    } else if (p.tur === "arac") {
      mc.enterLineFocus({ hat: p.hat, kapino: p.kapino, yon: S.arac.get(p.hat + "/" + p.kapino)?.yon }, { takip: false });
    }
  };
  navigation = createNavigation(store, mc, { panelKonum: () => "normal", panelAyarla() {} }, ciz);

  // Yakınımda: favori hatların her iki yöndeki araçları haritada.
  mc.konumIsle("34", [
    { kapino: "A-1", lat: 41.005, lon: 29.005, yon: "G", zaman: "" },
    { kapino: "A-2", lat: 41.015, lon: 29.015, yon: "G", zaman: "" },
    { kapino: "A-9", lat: 41.012, lon: 29.012, yon: "D", zaman: "" },
  ]);
  mc.konumIsle("500T", [{ kapino: "T-1", lat: 41.003, lon: 29.003, yon: "G", zaman: "" }]);
  ciz(true);

  const drawn = () => [...S.arac.values()].filter((a) => a.isaret).map((a) => a.hat + "/" + a.kapino).sort();
  const routeLines = () => [...mc.katman.items].filter((item) => item.kind === "line");
  const stopDots = () => [...mc.durakKatmani.items].filter((item) => item.kind === "point");
  const hiddenLayers = () => [mc.kesifKatmani, mc.filoKatmani, mc.isparkKatmani, mc.dolumKatmani, mc.wifiKatmani];
  const fireKey = (key, extra = {}) => {
    const event = { key, defaultPrevented: false, target: null, preventDefault() { this.defaultPrevented = true; }, ...extra };
    docListeners.get("keydown")?.(event);
    return event;
  };
  return { S, mc, navigation, counters, strip, heading, open, drawn, routeLines, stopDots, hiddenLayers, fireKey };
}

describe("Hat odağı — giriş", () => {
  test("otobüse basınca yalnız o hattın o yönü kalır: katmanlar gizli, aktifHatlar tek hat, yön filtresi", (t) => {
    const { S, mc, navigation, drawn, routeLines, stopDots, hiddenLayers } = setup(t);
    assert.deepEqual(drawn(), ["34/A-1", "34/A-2", "34/A-9", "500T/T-1"], "Yakınımda'da favorilerin tüm araçları görünür");
    assert.equal(mc.map.stopClustersVisible, true);
    const events = [];
    mc.map.on("linefocuschange", (e) => events.push(e.active));

    // Araç işaretinin tıklaması callbacks.aracAc → navigation.aracAc yolunu kullanır.
    S.arac.get("34/A-1").isaret.handlers.click();

    assert.deepEqual(navigation.sayfa(), { tur: "arac", hat: "34", kapino: "A-1" });
    assert.deepEqual(mc.getLineFocus(), { hat: "34", kapino: "A-1", yon: "G" });
    assert.equal(mc.getTakipArac(), "34/A-1", "giriş kamera takibini de başlatır");
    assert.equal(events[0], true);

    assert.equal(mc.map.stopClustersVisible, false, "şehir durak kümeleri gizli");
    for (const layer of hiddenLayers()) assert.equal(mc.map.hasLayer(layer), false, "keşif/filo/İSPARK/dolum/Wi-Fi gizli");
    assert.equal(mc.map.hasLayer(mc.durakKatmani), true, "hattın durakları her zoom'da görünür");

    assert.deepEqual([...S.aktifHatlar], ["34"]);
    assert.deepEqual(drawn(), ["34/A-1", "34/A-2"], "karşı yön (A-9) ve diğer hat (T-1) çizilmez");
    assert.equal(routeLines().length, 2, "tek yön: bir kılıf + bir çizgi");
    assert.equal(stopDots().length, G_STOPS.length, "yalnız gidiş durakları");
  });

  test("pilot katmanlar (minibüs, taksi…) odakta gizlenir, çıkışta geri gelir", (t) => {
    const { mc, navigation } = setup(t);
    const pilot = createPilotLayersController({ map: mc.map });
    // bootstrap.js'teki bağ:
    pilot.setSuppressed(Boolean(mc.getLineFocus()));
    mc.map.on("linefocuschange", ({ active }) => pilot.setSuppressed(active));
    const group = pilot.layerGroup;
    assert.equal(mc.map.hasLayer(group), true);

    navigation.aracAc("34", "A-1");
    assert.equal(pilot.isSuppressed(), true);
    assert.equal(mc.map.hasLayer(group), false, "pilot kök grubu haritadan ayrılır");

    navigation.geri();
    assert.equal(pilot.isSuppressed(), false);
    assert.equal(mc.map.hasLayer(group), true);
    assert.match(read("src/app/bootstrap.js"), /linefocuschange[\s\S]{0,80}pilotLayers\.setSuppressed/);
  });

  test("odak açıkken oluşturulan pilot grup haritaya eklenmez", (t) => {
    const { mc, navigation } = setup(t);
    navigation.aracAc("34", "A-1");
    const pilot = createPilotLayersController({ map: mc.map });
    pilot.setSuppressed(true);
    assert.equal(mc.map.hasLayer(pilot.layerGroup), false);
    pilot.setSuppressed(false);
    assert.equal(mc.map.hasLayer(pilot.layerGroup), true);
  });

  test("yön sonradan gelirse güzergâh bir kez çizilir; iki yön asla birlikte çizilmez", (t) => {
    const { mc, navigation, drawn, routeLines, stopDots } = setup(t);
    // Durak panosundan aracOdakla: araç henüz konum listesinde yok → yön bilinmiyor.
    mc.aracOdakla("34", "B-7");
    assert.deepEqual(navigation.sayfa(), { tur: "arac", hat: "34", kapino: "B-7" }, "aracOdakla aynı odak yolunu kullanır");
    assert.deepEqual(mc.getLineFocus(), { hat: "34", kapino: "B-7", yon: null });
    assert.equal(routeLines().length, 0, "yön yokken güzergâh çizilmez (iki yön birden değil)");
    assert.deepEqual(drawn(), [], "yön bilinmezken başka araç çizilmez");

    mc.konumIsle("34", [
      { kapino: "B-7", lat: 41.0105, lon: 29.0105, yon: "D", zaman: "" },
      { kapino: "A-1", lat: 41.005, lon: 29.005, yon: "G", zaman: "" },
      { kapino: "A-9", lat: 41.012, lon: 29.012, yon: "D", zaman: "" },
    ]);
    mc.aracCiz("34");
    assert.equal(mc.getLineFocus().yon, "D");
    assert.equal(routeLines().length, 2, "yalnız dönüş yönü");
    assert.equal(stopDots().length, D_STOPS.length);
    assert.deepEqual(drawn(), ["34/A-9", "34/B-7"]);

    const first = routeLines()[1];
    mc.aracCiz("34");
    mc.refreshLineFocus();
    assert.equal(routeLines()[1], first, "aynı yön için güzergâh yeniden çizilmez");

    mc.haritaTemizle();
    assert.equal(routeLines().length, 0);
    mc.refreshLineFocus();
    assert.equal(routeLines().length, 2, "harita temizlenince güzergâh bir kez yeniden çizilir");
  });

  test("odaktaki araç yön değiştirince eski yönün çizgisi ve durakları kalkar", (t) => {
    const { mc, navigation, drawn, routeLines, stopDots } = setup(t);
    navigation.aracAc("34", "A-1");
    assert.equal(stopDots().length, G_STOPS.length);

    mc.konumIsle("34", [
      { kapino: "A-1", lat: 41.02, lon: 29.02, yon: "D", zaman: "" },
      { kapino: "A-2", lat: 41.015, lon: 29.015, yon: "G", zaman: "" },
      { kapino: "A-9", lat: 41.012, lon: 29.012, yon: "D", zaman: "" },
    ]);
    mc.aracCiz("34");
    assert.equal(mc.getLineFocus().yon, "D");
    assert.equal(routeLines().length, 2);
    assert.equal(stopDots().length, D_STOPS.length, "gidiş durakları kalmaz");
    assert.deepEqual(drawn(), ["34/A-1", "34/A-9"]);
  });

  test("tek yönlü hatta yön verisi boş olsa da o yön çizilir", (t) => {
    const { mc, navigation, routeLines } = setup(t);
    mc.konumIsle("500T", [{ kapino: "T-1", lat: 41.003, lon: 29.003, yon: "", zaman: "" }]);
    navigation.aracAc("500T", "T-1");
    assert.equal(mc.getLineFocus().yon, "G");
    assert.equal(routeLines().length, 2);
  });
});

describe("Hat odağı — çıkış", () => {
  function assertRestored({ S, mc, navigation, drawn, routeLines, hiddenLayers }) {
    assert.equal(mc.getLineFocus(), null);
    assert.equal(mc.getTakipArac(), null, "kamera takibi de kapanır");
    assert.deepEqual(navigation.sayfa(), { tur: "yakin" }, "önceki panel (Yakınımda)");
    assert.equal(mc.map.stopClustersVisible, true);
    for (const layer of hiddenLayers()) assert.equal(mc.map.hasLayer(layer), true);
    assert.deepEqual([...S.aktifHatlar].sort(), ["34", "500T"], "önceki etkin hat kümesi (favoriler)");
    assert.deepEqual(drawn(), ["34/A-1", "34/A-2", "34/A-9", "500T/T-1"]);
    assert.equal(routeLines().length, 0, "odak güzergâhı kalmaz");
  }

  test("paneldeki geri odağı kapatır ve önceki katmanları/hatları geri yükler", (t) => {
    const h = setup(t);
    h.navigation.aracAc("34", "A-1");
    h.navigation.geri();
    assertRestored(h);
  });

  test("exitLineFocus tek başına da önceki etkin hatları, araçları ve katmanları geri yükler", (t) => {
    const { S, mc, drawn, routeLines, hiddenLayers } = setup(t);
    mc.enterLineFocus({ hat: "34", kapino: "A-1", yon: "G" });
    assert.deepEqual([...S.aktifHatlar], ["34"]);
    // Araç değiştirme (aynı odak içinde) önceki kümeyi ezmez.
    mc.enterLineFocus({ hat: "500T", kapino: "T-1", yon: "G" });
    assert.deepEqual([...S.aktifHatlar], ["500T"]);
    assert.deepEqual(drawn(), ["500T/T-1"]);

    assert.equal(mc.exitLineFocus(), true);
    assert.deepEqual([...S.aktifHatlar].sort(), ["34", "500T"]);
    assert.deepEqual(drawn(), ["34/A-1", "34/A-2", "34/A-9", "500T/T-1"]);
    assert.equal(routeLines().length, 0);
    for (const layer of hiddenLayers()) assert.equal(mc.map.hasLayer(layer), true);
    assert.equal(mc.exitLineFocus(), false, "ikinci çağrı zararsız");
  });

  test("haritada boş yere dokunma odaktan çıkarır; araç/durak isabeti ya da balon kapatma çıkarmaz", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const h = setup(t);
    h.navigation.aracAc("34", "A-1");
    const settle = () => t.mock.timers.tick(EMPTY_TAP_EXIT_DELAY_MS + 1);

    h.mc.map.fire("click", { latlng: { lat: 41, lng: 29 } });
    settle();
    assert.ok(h.mc.getLineFocus(), "isabetli tıklama (empty yok) odağı kapatmaz");
    h.mc.map.fire("click", { latlng: { lat: 41, lng: 29 }, empty: false });
    settle();
    assert.ok(h.mc.getLineFocus(), "balon kapatan tıklama odağı kapatmaz");

    // Çift dokunuş (yakınlaştırma) çıkış değildir.
    h.mc.map.fire("click", { latlng: { lat: 41, lng: 29 }, empty: true });
    h.mc.map.fire("click", { latlng: { lat: 41, lng: 29 }, empty: true });
    settle();
    assert.ok(h.mc.getLineFocus(), "çift dokunuş odağı kapatmaz");

    h.mc.map.fire("click", { latlng: { lat: 41, lng: 29 }, empty: true });
    assert.ok(h.mc.getLineFocus(), "tek dokunuş kısa bekleme sonunda çıkarır");
    settle();
    assertRestored(h);

    h.mc.map.fire("click", { latlng: { lat: 41, lng: 29 }, empty: true });
    settle();
    assert.deepEqual(h.navigation.sayfa(), { tur: "yakin" }, "odak yokken boş tıklama gezinmeyi etkilemez");
  });

  test("bekleyen boş dokunuş, odak başka yoldan kapanınca yeni odağı kapatmaz", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const h = setup(t);
    h.navigation.aracAc("34", "A-1");
    h.mc.map.fire("click", { latlng: { lat: 41, lng: 29 }, empty: true });
    h.navigation.geri();
    h.navigation.aracAc("34", "A-2");
    t.mock.timers.tick(EMPTY_TAP_EXIT_DELAY_MS + 1);
    assert.deepEqual(h.mc.getLineFocus(), { hat: "34", kapino: "A-2", yon: "G" });
  });

  test("Escape odaktan çıkarır; başka diyalog/sayfa/metin alanı açıkken çıkarmaz", (t) => {
    const h = setup(t);
    createLineFocusUi(h.S, h.mc, { odakKapat: h.navigation.odakKapat }).bind();
    h.navigation.aracAc("34", "A-1");
    assert.equal(h.strip.classList.contains("acik"), true, "şerit odakta görünür");

    for (const selector of ["#altModal:not([hidden])", "dialog[open]", "#secimBandi.acik"]) {
      h.open.selector = selector;
      assert.equal(h.fireKey("Escape").defaultPrevented, false);
      assert.ok(h.mc.getLineFocus(), `${selector} açıkken Escape onundur`);
    }
    h.open.selector = null;

    h.fireKey("Escape", { defaultPrevented: true });
    assert.ok(h.mc.getLineFocus(), "başka bir işleyicinin tükettiği Escape odağı kapatmaz");
    h.fireKey("Escape", { target: { closest: (sel) => (sel.includes("input") ? {} : null) } });
    assert.ok(h.mc.getLineFocus(), "metin alanındaki Escape odağı kapatmaz");
    h.fireKey("Enter");
    assert.ok(h.mc.getLineFocus());

    const event = h.fireKey("Escape", { target: { closest: () => null } });
    assert.equal(event.defaultPrevented, true);
    assertRestored(h);
    assert.equal(h.strip.classList.contains("acik"), false, "şerit kapanır");

    assert.equal(h.fireKey("Escape").defaultPrevented, false, "odak yokken Escape'e dokunulmaz");
    assert.equal(escapeOwnedElsewhere({ defaultPrevented: false, target: null }, { querySelector: () => null }), false);
  });

  test("şeritteki kapat düğmesi odaktan çıkarır", (t) => {
    const h = setup(t);
    createLineFocusUi(h.S, h.mc, { odakKapat: h.navigation.odakKapat }).bind();
    h.navigation.aracAc("34", "A-1");
    h.strip.listeners.get("click")({ target: { closest: (sel) => (sel === "[data-odak-kapat]" ? {} : null) } });
    assertRestored(h);
    assert.equal(h.heading.focused, true, "klavye odağı sayfa başlığına geçer");
    assert.equal(h.heading.tabIndex, -1);
  });

  test("başka sayfaya geçiş (ör. hat sayfası) odağı kapatır; araç sayfasına dönünce yeniden açılır", (t) => {
    const { mc, navigation } = setup(t);
    navigation.aracAc("34", "A-1");
    navigation.git({ tur: "hat", hat: "34" });
    assert.equal(mc.getLineFocus(), null);
    // Hat sayfası kendi görünümüdür: araç odağı kapanır ama şehir durakları gizli kalır.
    assert.equal(mc.isLineView(), true);
    assert.equal(mc.map.stopClustersVisible, false);
    navigation.geri();
    assert.deepEqual(mc.getLineFocus(), { hat: "34", kapino: "A-1", yon: "G" });
    assert.equal(mc.getTakipArac(), null, "geri dönüş kamerayı kendiliğinden kilitlemez");
    assert.match(read("src/app/panelView.js"), /p\.tur === "arac"\) mc\.enterLineFocus\([^)]*\{ takip: false \}\);\s*else mc\.exitLineFocus\(\);[\s\S]{0,240}mc\.haritaTemizle\(\);/);
  });
});

describe("Hat odağı — sürükleme ve kamera takibi", () => {
  test("sürükleme kamera takibini bırakır ama odağı kapatmaz; diğer durak ve hatlar geri gelmez", (t) => {
    const { S, mc, navigation, counters, drawn, routeLines, hiddenLayers } = setup(t);
    navigation.aracAc("34", "A-1");
    const before = counters.panelYenile;

    mc.map.fire("dragstart", { userInitiated: true });

    assert.equal(mc.getTakipArac(), null, "kamera takibi durur");
    assert.equal(counters.panelYenile, before + 1, "takip düğmesi için panel yenilenir");
    assert.deepEqual(mc.getLineFocus(), { hat: "34", kapino: "A-1", yon: "G" }, "odak açık kalır");
    assert.deepEqual(navigation.sayfa(), { tur: "arac", hat: "34", kapino: "A-1" });
    assert.equal(mc.map.stopClustersVisible, false);
    for (const layer of hiddenLayers()) assert.equal(mc.map.hasLayer(layer), false);
    assert.deepEqual([...S.aktifHatlar], ["34"]);
    assert.deepEqual(drawn(), ["34/A-1", "34/A-2"]);
    assert.equal(routeLines().length, 2);
  });

  test("takip düğmesi yalnız kamerayı açıp kapatır; katman görünürlüğüne dokunmaz", (t) => {
    const { mc, navigation } = setup(t);
    mc.setTakipArac("34/A-1");
    assert.equal(mc.getLineFocus(), null, "setTakipArac odak açmaz");
    assert.equal(mc.map.stopClustersVisible, true);
    assert.equal(mc.map.hasLayer(mc.kesifKatmani), true);
    mc.setTakipArac(null);

    navigation.aracAc("34", "A-1");
    mc.setTakipArac(null);
    assert.ok(mc.getLineFocus());
    assert.equal(mc.map.stopClustersVisible, false);
    mc.setTakipArac("34/A-1");
    assert.equal(mc.getTakipArac(), "34/A-1");
    assert.ok(mc.getLineFocus());
  });

  test("odaktaki araç kamera takibi bırakılsa da eksik konum turlarında silinmez", (t) => {
    const { S, mc, navigation } = setup(t);
    navigation.aracAc("34", "A-1");
    mc.setTakipArac(null);
    for (let i = 0; i < 4; i++) mc.konumIsle("34", []);
    assert.equal(S.arac.has("34/A-1"), true);
    assert.equal(S.arac.get("34/A-1").sonGorulme, true);
    assert.equal(S.arac.has("34/A-2"), false, "diğer araçlar olağan kuralla düşer");
  });
});

describe("Hat odağı — Yakınımda yarışı", () => {
  test("odak açıkken geç kalan konum cevabı / aracCiz başka hat aracı eklemez", (t) => {
    const { S, mc, navigation, drawn } = setup(t);
    navigation.aracAc("34", "A-1");

    // Yakınımda'nın yarıda kalan favori hat isteği şimdi dönüyor:
    mc.konumIsle("500T", [
      { kapino: "T-1", lat: 41.003, lon: 29.003, yon: "G", zaman: "" },
      { kapino: "T-2", lat: 41.004, lon: 29.004, yon: "G", zaman: "" },
    ]);
    mc.aracCiz("500T");
    assert.deepEqual(drawn(), ["34/A-1", "34/A-2"]);
    assert.equal(S.arac.get("500T/T-2").isaret ?? null, null);

    // Aynı hattın karşı yönü de eklenmez.
    mc.konumIsle("34", [
      { kapino: "A-1", lat: 41.005, lon: 29.005, yon: "G", zaman: "" },
      { kapino: "A-2", lat: 41.015, lon: 29.015, yon: "G", zaman: "" },
      { kapino: "A-8", lat: 41.013, lon: 29.013, yon: "D", zaman: "" },
    ]);
    mc.aracCiz("34");
    assert.deepEqual(drawn(), ["34/A-1", "34/A-2"]);
  });

  test("aracCiz odak dışında da yalnız etkin hatları çizer", (t) => {
    const { mc, drawn } = setup(t, { favoriler: ["34"] });
    assert.deepEqual(drawn(), ["34/A-1", "34/A-2", "34/A-9"]);
    mc.aracCiz("500T");
    assert.deepEqual(drawn(), ["34/A-1", "34/A-2", "34/A-9"], "etkin olmayan hat çizilmez");
  });

  test("nearbyView favori araçlarını yalnız güncel çizimde çizer", () => {
    assert.match(read("src/views/nearbyView.js"), /if \(no === callbacks\.getCizimNo\(\)\) mc\.aracCiz\(h\);/);
  });
});

describe("Hat odağı — şerit, klavye ve i18n", () => {
  test("şerit hat + yönü gösterir; kapat düğmesi TR ve EN erişilebilir adla gelir", (t) => {
    const { S } = setup(t);
    const prev = getLang();
    t.after(() => setLang(prev));
    const focus = { hat: "34", kapino: "A-1", yon: "G" };

    setLang("tr");
    assert.equal(lineFocusLabel(S, focus), "34 · Gidiş → Beylikdüzü");
    const trHtml = String(renderLineFocusStrip(S, focus));
    assert.match(trHtml, /<button type="button" class="btn kucuk hat-odak-kapat" data-odak-kapat aria-label="34 hat odağını kapat"/);
    assert.match(trHtml, /<span>Kapat<\/span>/);

    setLang("en");
    assert.equal(lineFocusLabel(S, { ...focus, yon: "D" }), "34 · Return → Söğütlüçeşme");
    assert.match(String(renderLineFocusStrip(S, focus)), /aria-label="Close line 34 focus"[\s\S]*<span>Close<\/span>/);
    assert.equal(lineFocusLabel(S, { hat: "34", kapino: "B-7", yon: null }), "34", "yön bilinmiyorken yalnız hat");
    assert.equal(lineFocusLabel(S, null), "");
  });

  test("şablon kaçışlıdır ve satır içi stil kullanmaz", (t) => {
    const { S } = setup(t);
    const out = String(renderLineFocusStrip(S, { hat: '<img src=x onerror="1">', kapino: "A", yon: null }));
    assert.doesNotMatch(out, /<img/);
    assert.doesNotMatch(out, /style=/);
  });

  test("odak anahtarları TR ve EN sözlüklerinde vardır", () => {
    for (const key of ["bus.focusRegion", "bus.focusOutbound", "bus.focusReturn", "bus.focusClose"]) {
      assert.ok(I18N_SOURCES.base.tr[key], `TR ${key}`);
      assert.ok(I18N_SOURCES.base.en[key], `EN ${key}`);
      assert.notEqual(tr(key, { hat: "34" }, "tr"), tr(key, { hat: "34" }, "en"));
    }
  });

  test("şerit sayfada klavyeyle erişilebilir bir grup olarak durur; takip düğmesi ayrı kalır", () => {
    const index = read("index.html");
    assert.match(index, /<div id="hatOdakSerit" role="group" aria-label="[^"]+"><\/div>/);
    assert.match(read("src/views/busView.js"), /data-ak="takip"/, "kamera takibi düğmesi ayrı bir kontrol");
    const layout = read("src/styles/layout.css");
    assert.match(layout, /#hatOdakSerit\.acik\s*\{\s*display: inline-flex;/);
    assert.match(read("src/styles/appearance.css"), /\.btn\.hat-odak-kapat \{[^}]*min-height: var\(--tap\)/, "dokunma hedefi ≥ 44 px");
  });
});

describe("Hat odağı — TransitMap boş tıklama işareti", () => {
  function nativeHarness(t) {
    const events = new Map();
    const layers = [];
    const sources = {};
    const hits = { list: [] };
    const container = fakeElement();
    stubGlobals(t, {
      document: {
        hidden: false,
        documentElement: { dataset: { theme: "a", colorMode: "light" } },
        getElementById: () => container,
        createElement: fakeElement,
        querySelector: () => null,
      },
      window: { addEventListener() {}, removeEventListener() {} },
      requestAnimationFrame: () => 1,
    });
    class FakeGLMap {
      constructor({ style }) { this.style = style; }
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
      addLayer(layer) { layers.push(layer); }
      removeLayer(id) {
        const idx = layers.findIndex((l) => l.id === id);
        if (idx >= 0) layers.splice(idx, 1);
      }
      setPaintProperty() {}
      setLayoutProperty() {}
      setFilter() {}
      setFeatureState() {}
      removeFeatureState() {}
      setLayerZoomRange() {}
      queryRenderedFeatures() { return hits.list; }
      getZoom() { return 12; }
      easeTo() {}
      flyTo() {}
      resize() {}
    }
    const S = { mapStyle: "standart", arac: new Map(), hatVeri: {}, aktifHatlar: new Set(), canliHata: {} };
    const mc = createMapController(S, { sayfa: () => ({ tur: "yakin" }), panelYenile() {} }, { MapClass: FakeGLMap });
    for (const fn of events.get("style.load") || []) fn();
    mc.setIstanbulStops([{ tur: "otobus", ad: "Test", kod: "10", lat: 41.01, lon: 29.0 }]);
    const click = () => {
      for (const fn of events.get("click") || []) fn({ point: { x: 10, y: 10 }, lngLat: { lat: 41, lng: 29, toArray: () => [29, 41] } });
    };
    return { mc, hits, click };
  }

  test("isabetsiz tıklama empty: true ile, durak kümesi isabeti empty olmadan yayılır", (t) => {
    const { mc, hits, click } = nativeHarness(t);
    const seen = [];
    mc.map.on("click", (e) => seen.push(e.empty));

    click();
    assert.deepEqual(seen, [true]);

    hits.list = [{ layer: { id: STOPS_CLUSTER_LAYER_ID }, properties: { cluster_id: 7 }, geometry: { coordinates: [29, 41] } }];
    click();
    assert.equal(seen.length, 2);
    assert.notEqual(seen[1], true, "durak isabeti boş tıklama değildir");
  });
});

describe("Hat sayfası — yalnız o hattın güzergâhı ve durakları", () => {
  test("hat sayfasında diğer duraklar ve katmanlar gizlenir; ana ekrana dönünce hepsi geri gelir", (t) => {
    const { S, mc, navigation, drawn, stopDots, hiddenLayers } = setup(t);
    assert.equal(mc.map.stopClustersVisible, true, "ana ekranda tüm duraklar görünür");
    const events = [];
    mc.map.on("lineviewchange", (e) => events.push(e.active));

    navigation.git({ tur: "hat", hat: "500T" });
    assert.equal(mc.isLineView(), true);
    assert.deepEqual(events, [true]);
    assert.equal(mc.map.stopClustersVisible, false, "şehir durak kümeleri gizli");
    for (const layer of hiddenLayers()) assert.equal(mc.map.hasLayer(layer), false, "keşif/filo/İSPARK/dolum/Wi-Fi gizli");
    assert.equal(mc.map.hasLayer(mc.durakKatmani), true, "hattın durakları her zoom'da görünür");
    assert.equal(stopDots().length, 2, "yalnız 500T'nin durakları");
    assert.deepEqual([...S.aktifHatlar], ["500T"]);
    assert.deepEqual(drawn(), ["500T/T-1"], "başka hattın araçları çizilmez");

    navigation.geri();
    assert.equal(mc.isLineView(), false);
    assert.deepEqual(events, [true, false]);
    assert.equal(mc.map.stopClustersVisible, true, "ana ekranda tüm duraklar geri gelir");
    for (const layer of hiddenLayers()) assert.equal(mc.map.hasLayer(layer), true);
  });

  test("hat sayfasından araca geçip geri dönünce hat görünümü sürer", (t) => {
    const { mc, navigation } = setup(t);
    navigation.git({ tur: "hat", hat: "34" });
    navigation.aracAc("34", "A-1");
    assert.equal(mc.map.stopClustersVisible, false);
    navigation.geri();
    assert.equal(mc.isLineView(), true);
    assert.equal(mc.map.stopClustersVisible, false, "hat sayfasına dönülünce kümeler hâlâ gizli");
  });

  test("pilot katmanlar hat sayfasında da gizlenir (bootstrap bağı)", () => {
    assert.match(read("src/app/bootstrap.js"), /lineviewchange[\s\S]{0,80}pilotLayers\.setSuppressed/);
    assert.match(read("src/app/panelView.js"), /setLineView\?\.\(p\.tur === "hat" \|\| p\.tur === "rdetay"\)/);
  });

  test("rota detayında şehir durak kümeleri gizlenir, çıkınca geri gelir", (t) => {
    const { mc, navigation } = setup(t);
    navigation.git({ tur: "rdetay", i: 0 });
    assert.equal(mc.isLineView(), true);
    assert.equal(mc.map.stopClustersVisible, false);
    navigation.git({ tur: "yakin" });
    assert.equal(mc.isLineView(), false);
    assert.equal(mc.map.stopClustersVisible, true);
  });
});
