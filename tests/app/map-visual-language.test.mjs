// Faz 8 — harita görsel dili: tek renkli kümeler, token tabanlı mod iğneleri,
// kalabalık kuralları, seçim vurgusu ve atıf konumu.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createBasemap } from "../../src/map/basemapStyle.js";
import { createMapController } from "../../src/map/mapController.js";
import { MAP_ZOOM, fallbackTokens, toNativeZoom } from "../../src/map/mapTokens.js";
import {
  ATTRIBUTION_POSITION, STOPS_ARROW_LAYER_ID, STOPS_CLUSTER_FOCUS_LAYER_ID, STOPS_CLUSTER_LAYER_ID,
  STOPS_COUNT_LAYER_ID, STOPS_ICON_LAYER_ID, STOPS_LABEL_LAYER_ID, STOPS_LAYER_IDS, STOPS_POINT_LAYER_ID,
  STOPS_SELECTED_LAYER_ID, STOP_MODE_ICONS, TransitMap, createDirectionArrowImage, modeIconDataUrl,
} from "../../src/map/transitMap.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const APPEARANCES = [["a", "light"], ["a", "dark"], ["b", "light"], ["b", "dark"]];

function setup(t, { theme = "a", mode = "light", computed = null, images = false } = {}) {
  const makeNode = () => ({ appendChild() {}, setAttribute() {}, remove() {}, style: {} });
  const globals = {
    document: { documentElement: { dataset: {} }, getElementById: makeNode, createElement: makeNode },
    window: { addEventListener() {}, removeEventListener() {} },
    requestAnimationFrame: () => 0,
  };
  if (computed) globals.getComputedStyle = () => ({ getPropertyValue: (name) => computed[name] ?? "" });
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  const controls = [];
  const addedImages = new Map();
  class Harness {
    constructor(options) {
      this.options = options;
      this.style = options.style;
      this.events = new Map();
    }
    on(type, handler) { this.events.set(type, handler); }
    once() {}
    addControl(control, position) { controls.push({ control, position }); }
    getCanvas() { return { style: {}, addEventListener() {} }; }
    getStyle() { return this.style; }
    getSource(id) { return this.style.sources[id]; }
    addSource(id, source) { this.style.sources[id] = { ...source, setData(data) { this.data = data; } }; }
    getLayer(id) { return this.style.layers.find((layer) => layer.id === id); }
    addLayer(layer) { this.style.layers.push({ paint: {}, layout: {}, ...layer }); }
    setPaintProperty(id, key, value) { this.getLayer(id).paint[key] = value; }
    setLayoutProperty(id, key, value) { this.getLayer(id).layout[key] = value; }
    setFilter(id, filter) { this.getLayer(id).filter = filter; }
    setLayerZoomRange() {}
    remove() {}
  }
  if (images) {
    Harness.prototype.hasImage = (id) => addedImages.has(id);
    Harness.prototype.addImage = (id, image, options) => addedImages.set(id, { image, options });
  }
  const tm = new TransitMap(makeNode(), { center: [41.01, 29], zoom: 13, theme, mode, detail: "standart", MapClass: Harness, interactive: false });
  tm.native.events.get("style.load")();
  const stops = {
    type: "FeatureCollection",
    features: [
      { type: "Feature", id: 1, geometry: { type: "Point", coordinates: [29, 41] }, properties: { tur: "otobus", ad: "Çekmeköy Belediyesi", kod: "1" } },
      { type: "Feature", id: 2, geometry: { type: "Point", coordinates: [29.01, 41] }, properties: { tur: "rayli", ad: "Çekmeköy" } },
      { type: "Feature", id: 3, geometry: { type: "Point", coordinates: [29.02, 41] }, properties: { tur: "minibus", ad: "Köyiçi", stopId: "mb:3" } },
    ],
  };
  tm.setStopClusterData(stops);
  const layer = (id) => tm.native.getLayer(id);
  return { tm, layer, controls, addedImages };
}

test("clusters use ONE semantic colour; size scales with the stop count", (t) => {
  for (const [theme, mode] of APPEARANCES) {
    const { layer, tm } = setup(t, { theme, mode });
    const tokens = fallbackTokens(theme, mode);
    const paint = layer(STOPS_CLUSTER_LAYER_ID).paint;
    assert.equal(paint["circle-color"], tokens["--color-accent"], `${theme}-${mode}: a plain colour, not a step`);
    assert.equal(typeof paint["circle-color"], "string");
    const radius = paint["circle-radius"];
    assert.deepEqual(radius.slice(0, 3), ["interpolate", ["linear"], ["get", "point_count"]]);
    const sizes = radius.slice(3).filter((_, i) => i % 2 === 1);
    assert.deepEqual(sizes, [...sizes].sort((a, b) => a - b), "radius grows with count");
    assert.ok(sizes.at(-1) > sizes[0]);
    assert.equal(layer(STOPS_COUNT_LAYER_ID).paint["text-color"], tokens["--color-accent-ink"]);
    assert.equal(layer(STOPS_COUNT_LAYER_ID).layout["text-allow-overlap"], true, "a count never leaves an empty bubble");
    assert.equal(layer(STOPS_CLUSTER_LAYER_ID).minzoom, toNativeZoom(MAP_ZOOM.STOP_CLUSTER_MIN));
    assert.equal(tm.native.getSource("istanbul-stops").clusterMaxZoom, toNativeZoom(MAP_ZOOM.STOP_CLUSTER_MAX));
    tm.remove();
  }
});

test("cluster focus ring follows the hovered cluster and clears", (t) => {
  const { tm, layer } = setup(t);
  const focus = layer(STOPS_CLUSTER_FOCUS_LAYER_ID);
  assert.deepEqual(focus.filter, ["==", ["get", "cluster_id"], -1], "nothing focused initially");
  assert.equal(focus.paint["circle-opacity"], 0, "ring only");
  assert.equal(focus.paint["circle-stroke-color"], fallbackTokens()["--color-accent"]);
  tm.setFocusedCluster(42);
  assert.deepEqual(focus.filter, ["==", ["get", "cluster_id"], 42]);
  tm.setFocusedCluster(null);
  assert.deepEqual(focus.filter, ["==", ["get", "cluster_id"], -1]);
});

test("mode pins take their colours from --mod-* tokens and follow theme changes", (t) => {
  const computed = { ...fallbackTokens("a", "light"), "--mod-vapur": "#010203", "--color-accent": "#aa0000" };
  const { tm, layer } = setup(t, { computed });
  const colour = layer(STOPS_POINT_LAYER_ID).paint["circle-color"];
  assert.deepEqual(colour.slice(0, 2), ["match", ["get", "tur"]]);
  assert.equal(colour[colour.indexOf("vapur") + 1], "#010203", "read from the document, not hard-coded");
  assert.equal(colour[colour.indexOf("minibus") + 1], computed["--mod-aktarma"]);
  assert.equal(colour.at(-1), computed["--mod-otobus"]);
  assert.equal(layer(STOPS_CLUSTER_LAYER_ID).paint["circle-color"], "#aa0000");

  // Theme switch: tokens are re-read and every stop layer is repainted in place.
  computed["--mod-vapur"] = "#040506";
  computed["--color-accent"] = "#00bb00";
  computed["--color-surface"] = "#101010";
  const source = tm.native.getSource("istanbul-stops");
  tm.setAppearance("b", "dark", "standart");
  const next = layer(STOPS_POINT_LAYER_ID).paint["circle-color"];
  assert.equal(next[next.indexOf("vapur") + 1], "#040506");
  assert.equal(layer(STOPS_CLUSTER_LAYER_ID).paint["circle-color"], "#00bb00");
  assert.equal(layer(STOPS_SELECTED_LAYER_ID).paint["circle-stroke-color"], "#00bb00");
  assert.equal(layer(STOPS_LABEL_LAYER_ID).paint["text-halo-color"], "#101010");
  assert.equal(tm.native.getSource("istanbul-stops"), source, "source survives the repaint");
});

test("clutter rules: minibus pins and labels wait for closer zoom; labels never overlap and wrap", (t) => {
  const { layer } = setup(t);
  const points = layer(STOPS_POINT_LAYER_ID);
  assert.equal(points.minzoom, toNativeZoom(MAP_ZOOM.STOP_POINT_MIN));
  assert.deepEqual(points.filter.slice(0, 2), ["step", ["zoom"]]);
  assert.match(JSON.stringify(points.filter[2]), /"!=",\["get","tur"\],"minibus"/, "minibus hidden at low zoom");
  assert.equal(points.filter[3], toNativeZoom(MAP_ZOOM.MINIBUS_STOP_MIN));
  assert.doesNotMatch(JSON.stringify(points.filter[4]), /minibus/, "minibus shown once zoomed in");

  const labels = layer(STOPS_LABEL_LAYER_ID);
  assert.equal(labels.type, "symbol");
  assert.equal(labels.minzoom, toNativeZoom(MAP_ZOOM.STOP_LABEL_MIN));
  assert.equal(labels.layout["text-allow-overlap"], false);
  assert.equal(labels.layout["text-ignore-placement"], false);
  assert.deepEqual(labels.layout["text-field"], ["get", "ad"], "full stop name, no ellipsis");
  assert.ok(labels.layout["text-max-width"] >= 8, "long names wrap onto a second line");
  assert.ok(Array.isArray(labels.layout["text-variable-anchor"]));
  const sortKey = labels.layout["symbol-sort-key"];
  assert.deepEqual(sortKey.slice(0, 2), ["match", ["get", "tur"]]);
  assert.ok(sortKey[sortKey.indexOf("rayli") + 1] < sortKey.at(-1), "rail labels win over bus labels");
  assert.ok(sortKey.at(-1) < sortKey[sortKey.indexOf("minibus") + 1], "bus labels win over minibus labels");
  assert.match(JSON.stringify(labels.filter[2]), /rayli/, "only major modes are labelled first");
  assert.equal(labels.filter[3], toNativeZoom(MAP_ZOOM.STOP_LABEL_MINOR_MIN));

  // The DOM stop label wraps instead of truncating.
  const css = readFileSync(path.join(rootDir, "src/styles/map.css"), "utf8");
  const label = css.slice(css.indexOf(".durak-etiket {"), css.indexOf("}", css.indexOf(".durak-etiket {")));
  assert.match(label, /white-space:\s*normal/);
  assert.doesNotMatch(label, /ellipsis/);
});

test("selected stop gets a highlight ring that survives a theme change and clears", (t) => {
  const { tm, layer } = setup(t);
  const selected = layer(STOPS_SELECTED_LAYER_ID);
  const order = tm.native.getStyle().layers.map((l) => l.id);
  assert.ok(order.indexOf(STOPS_SELECTED_LAYER_ID) < order.indexOf(STOPS_POINT_LAYER_ID), "ring sits under the pin");
  assert.equal(selected.paint["circle-stroke-color"], fallbackTokens()["--color-accent"]);
  assert.equal(selected.paint["circle-color"], fallbackTokens()["--color-surface"], "surface gap between pin and ring");

  tm.setSelectedStop({ kod: "1" });
  assert.deepEqual(selected.filter.at(-1), ["==", ["get", "kod"], "1"]);
  tm.setAppearance("a", "dark", "standart");
  assert.deepEqual(selected.filter.at(-1), ["==", ["get", "kod"], "1"], "selection kept across repaint");
  assert.equal(selected.paint["circle-stroke-color"], fallbackTokens("a", "dark")["--color-accent"]);

  tm.setSelectedStop({ featureId: 7 });
  assert.deepEqual(selected.filter.at(-1), ["==", ["id"], 7]);
  tm.setSelectedStop({ stopId: "mb:3" });
  assert.deepEqual(selected.filter.at(-1), ["==", ["get", "stopId"], "mb:3"]);
  tm.setSelectedStop(null);
  assert.deepEqual(selected.filter, ["==", ["get", "cluster_id"], -1]);
  assert.equal(tm.selectedStop, null);
});

test("direction arrows are kept and every stop layer hides together", (t) => {
  const { tm, layer, addedImages } = setup(t, { images: true });
  const arrows = layer(STOPS_ARROW_LAYER_ID);
  assert.equal(arrows.minzoom, toNativeZoom(MAP_ZOOM.STOP_ARROW_MIN));
  assert.deepEqual(arrows.layout["icon-rotate"], ["get", "yonAci"]);
  assert.ok(addedImages.has("stop-dir-arrow-a-light"));
  const img = createDirectionArrowImage("rgb(10, 20, 30)", "#fff", 48);
  assert.ok(img.data.some((v, i) => i % 4 === 0 && v === 10), "arrow sprite accepts rgb() token values");

  // Without an Image implementation the icon layer is simply skipped.
  assert.equal(layer(STOPS_ICON_LAYER_ID), undefined);
  for (const id of STOPS_LAYER_IDS.filter((id) => id !== STOPS_ICON_LAYER_ID)) {
    assert.equal(layer(id).layout.visibility, "visible", id);
  }
  tm.setStopClustersVisible(false);
  for (const id of STOPS_LAYER_IDS.filter((id) => id !== STOPS_ICON_LAYER_ID)) {
    assert.equal(layer(id).layout.visibility, "none", id);
  }
});

test("mode icon sprites load asynchronously and then add the icon layer", (t) => {
  const pending = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, "Image");
  Object.defineProperty(globalThis, "Image", {
    configurable: true, writable: true,
    value: class { set src(value) { this.url = value; pending.push(this); } },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "Image", original);
    else delete globalThis.Image;
  });
  const { layer, addedImages } = setup(t, { images: true });
  assert.equal(layer(STOPS_ICON_LAYER_ID), undefined, "not added before the sprites exist");
  assert.equal(pending.length, Object.keys(STOP_MODE_ICONS).length);
  assert.ok(pending.every((image) => image.url.startsWith("data:image/svg+xml")));
  for (const image of pending) image.onload();
  for (const tur of Object.keys(STOP_MODE_ICONS)) assert.ok(addedImages.has(`stop-mode-${tur}`), tur);
  const icons = layer(STOPS_ICON_LAYER_ID);
  assert.ok(icons, "icon layer appears once all sprites are ready");
  assert.equal(icons.minzoom, toNativeZoom(MAP_ZOOM.STOP_ICON_MIN));
  assert.deepEqual(icons.layout["symbol-sort-key"].slice(0, 2), ["match", ["get", "tur"]]);
  assert.match(decodeURIComponent(modeIconDataUrl("vapur")), /^data:image\/svg\+xml;charset=utf-8,<svg xmlns=/);
});

test("basemap water follows --map-water in all four theme × mode combinations", (t) => {
  for (const [theme, mode] of APPEARANCES) {
    const water = createBasemap(theme, mode, "standart", true).layers.find(({ id }) => id === "water").paint["fill-color"];
    assert.equal(water, fallbackTokens(theme, mode)["--map-water"], `${theme}-${mode}`);
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, "getComputedStyle");
  const documentOriginal = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: { documentElement: {} } });
  Object.defineProperty(globalThis, "getComputedStyle", {
    configurable: true, writable: true,
    value: () => ({ getPropertyValue: (name) => (name === "--map-water" ? "#abcdef" : "") }),
  });
  t.after(() => {
    for (const [key, desc] of [["getComputedStyle", original], ["document", documentOriginal]]) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  });
  const style = createBasemap("a", "dark", "standart", true);
  assert.equal(style.layers.find(({ id }) => id === "water").paint["fill-color"], "#abcdef", "token wins when present");
  assert.equal(style.layers.find(({ id }) => id === "streams").paint["line-color"], "#abcdef");
});

test("attribution is a compact control in the bottom-left corner, positioned above the sheet by CSS", (t) => {
  const { tm, controls } = setup(t);
  assert.equal(ATTRIBUTION_POSITION, "bottom-left");
  assert.equal(tm.native.options.attributionControl, false, "the default bottom-right control is replaced");
  assert.equal(controls.length, 1);
  assert.equal(controls[0].position, "bottom-left");
  assert.equal(controls[0].control.options.compact, true);

  const css = readFileSync(path.join(rootDir, "src/styles/map.css"), "utf8");
  const phone = css.slice(css.indexOf("#harita .maplibregl-ctrl-bottom-left {"));
  const rule = phone.slice(0, phone.indexOf("}"));
  assert.match(rule, /top:\s*var\(--sheet-top\)/, "anchored to the bottom sheet's resting top");
  assert.match(rule, /translate3d\(0,\s*calc\(var\(--sheet-y\) - 100%\)/, "follows the sheet detent, sits above it");
  assert.match(rule, /left:\s*var\(--safe-left\)/, "safe-area inset on the left");
  const desktop = css.slice(css.indexOf("@media (min-width: 900px)"));
  assert.match(desktop.slice(0, desktop.indexOf("}")), /bottom:\s*var\(--safe-bottom\)/, "safe-area inset at the bottom on desktop");
  assert.doesNotMatch(css, /\.maplibregl-map \.maplibregl-ctrl-bottom-left\s*\{/, "placement is scoped to the main map, not stop previews");
  assert.match(css, /@media \(min-width: 900px\)\s*\{\s*#harita \.maplibregl-ctrl-bottom-left/, "desktop keeps the map corner");
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b(?![^{]*\{)/i, "no hex colours in map.css");
});

test("selected stop, followed vehicle and route line share one highlight language", (t) => {
  const makeNode = () => ({ appendChild() {}, setAttribute() {}, remove() {}, replaceChildren() {}, style: {}, classList: { toggle() {} } });
  for (const [key, value] of Object.entries({
    document: { hidden: false, documentElement: { dataset: { theme: "b", colorMode: "dark" } }, getElementById: makeNode, createElement: makeNode },
    window: { addEventListener() {}, removeEventListener() {} },
    requestAnimationFrame: () => 0,
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  t.mock.method(console, "warn", () => {});
  const tokens = fallbackTokens("b", "dark");
  const stops = [
    { kod: "1", ad: "A", lat: 41, lon: 29 },
    { kod: "2", ad: "B", lat: 41.01, lon: 29.01 },
    { kod: "3", ad: "C", lat: 41.02, lon: 29.02 },
  ];
  const S = {
    mapStyle: "standart",
    arac: new Map(),
    durak: { 34: "2" },
    hatVeri: { 34: { renk: "#123456", duraklar: { G: stops, D: [...stops].reverse() }, otobusler: [] } },
    aktifHatlar: new Set(["34"]),
    canliHata: {},
  };
  // A map without WebGL keeps the graphics model but skips DOM markers.
  const mc = createMapController(S, { aracAc() {}, panelYenile() {} }, { MapClass: class { constructor() { throw new Error("no webgl"); } } });

  mc.guzergahCiz("34");
  const drawn = [...mc.katman.items];
  const lines = drawn.filter((item) => item.kind === "line");
  assert.equal(lines.length, 4, "a casing and a line per direction");
  assert.deepEqual(lines.map((l) => l.options.color), [tokens["--color-surface"], tokens["--color-surface"], "#123456", "#123456"],
    "all casings are drawn before the route lines");
  assert.ok(lines[0].options.weight > lines[2].options.weight, "casing is wider than the line");
  assert.ok(lines[2].options.opacity >= 0.9);
  const rings = drawn.filter((item) => item.kind === "point" && item.options.color === tokens["--color-accent"]);
  assert.equal(rings.length, 2, "the selected stop gets a ring in each direction");
  assert.equal(rings[0].options.fillColor, tokens["--color-surface"]);
  assert.equal(rings[0].options.interactive, false);
  const selectedPin = drawn[drawn.indexOf(rings[0]) + 1];
  assert.equal(selectedPin.options.fillColor, "#123456", "ring is drawn right under the selected stop pin");

  // Followed vehicle: the marker icon gains the .takip ring class and loses it again.
  mc.konumIsle("34", [{ kapino: "A-1", lat: 41.005, lon: 29.005, yon: "G", zaman: "" }, { kapino: "A-2", lat: 41.015, lon: 29.015, yon: "G", zaman: "" }]);
  mc.aracCiz("34");
  const icon = (kapino) => S.arac.get(`34/${kapino}`).isaret.options.icon.className;
  assert.equal(icon("A-1"), "arac");
  mc.setTakipArac("34/A-1");
  assert.equal(icon("A-1"), "arac takip");
  assert.equal(icon("A-2"), "arac");
  mc.setTakipArac("34/A-2");
  assert.equal(icon("A-1"), "arac");
  assert.equal(icon("A-2"), "arac takip");
  mc.setTakipArac(null);
  assert.equal(icon("A-2"), "arac");
  assert.match(S.arac.get("34/A-1").isaret.options.icon.html, new RegExp(`stroke="${tokens["--simge-beyaz"]}"`));
});

test("followed vehicle ring and route casing are styled from tokens", () => {
  const css = readFileSync(path.join(rootDir, "src/styles/map.css"), "utf8");
  assert.match(css, /\.arac\.takip \.govde\s*\{[^}]*var\(--kart\)[^}]*var\(--vurgu\)/s);
  const controller = readFileSync(path.join(rootDir, "src/map/mapController.js"), "utf8");
  assert.match(controller, /\(takip \? " takip" : ""\)/);
  assert.match(controller, /ROUTE_LINE_WEIGHT \+ ROUTE_CASING_EXTRA/, "route line gets a surface-coloured casing");
});
