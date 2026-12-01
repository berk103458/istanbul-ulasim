import assert from "node:assert/strict";
import test from "node:test";
import { BASE_SOURCE, BASE_URL, createBasemap } from "../../src/map/basemapStyle.js";
import { createMapController } from "../../src/map/mapController.js";
import { collapseAttribution, mapGraphics, TransitMap } from "../../src/map/transitMap.js";

test("four appearances use distinct basemap palettes and the same OpenFreeMap source", () => {
  const appearances = [["a", "light"], ["a", "dark"], ["b", "light"], ["b", "dark"]];
  const land = new Set();
  const water = new Set();
  for (const [theme, mode] of appearances) {
    const style = createBasemap(theme, mode, "standart", true);
    assert.deepEqual(style.sources[BASE_SOURCE], { type: "vector", url: BASE_URL });
    land.add(style.layers.find(({ id }) => id === "land").paint["background-color"]);
    water.add(style.layers.find(({ id }) => id === "water").paint["fill-color"]);
  }
  assert.equal(land.size, 4);
  assert.equal(water.size, 4);
});

test("fitting one point or coincident points uses the requested zoom", () => {
  const views = [];
  const bounds = [];
  const map = {
    invalidateSize() {},
    setView(center, zoom) { views.push([center.toArray(), zoom]); },
    native: { fitBounds: (area, options) => bounds.push([area.toArray(), options]) },
  };
  const first = [41.014, 29.001];
  const second = [41.025, 29.015];
  const fit = TransitMap.prototype.fitPoints.bind(map);
  fit([], 16);
  fit([first, { lat: first[0], lon: first[1] }], 16);
  fit([first, second], 15);
  assert.deepEqual(views, [[[29.001, 41.014], 16]]);
  assert.deepEqual(bounds, [
    [[[29.001, 41.014], [29.015, 41.025]], { padding: 28, maxZoom: 14, duration: 0 }],
  ]);
});

test("onThemeChange recolors the main map and stop preview while preserving transit sources", (t) => {
  const makeNode = () => ({ appendChild() {}, setAttribute() {}, remove() {} });
  const main = makeNode();
  const maps = [];
  const frames = [];
  for (const [key, value] of Object.entries({
    document: { documentElement: { dataset: {} }, getElementById: () => main, createElement: makeNode },
    window: { addEventListener() {}, removeEventListener() {} },
    requestAnimationFrame: (callback) => frames.push(callback),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }

  class MapHarness {
    constructor({ style }) {
      this.style = style;
      this.events = new Map();
      maps.push(this);
    }
    on(type, handler) { this.events.set(type, handler); }
    getCanvas() { return { addEventListener() {} }; }
    getStyle() { return this.style; }
    getSource(id) { return this.style.sources[id]; }
    addSource(id, source) {
      this.style.sources[id] = {
        ...source,
        setData(data) { this.data = data; },
      };
    }
    getLayer(id) { return this.style.layers.find((layer) => layer.id === id); }
    addLayer(layer) { this.style.layers.push(layer); }
    setPaintProperty(id, key, value) { this.getLayer(id).paint[key] = value; }
    setLayerZoomRange() {}
  }

  const controller = createMapController({}, {}, { MapClass: MapHarness });
  controller.mountStopMap(makeNode(), { lat: 41, lon: 29 });
  mapGraphics.polyline([[41, 29], [41.01, 29.02]], { color: "#123456" }).addTo(controller.katman);
  const pilotRoot = mapGraphics.layerGroup();
  const maritime = mapGraphics.layerGroup().addTo(pilotRoot);
  pilotRoot.addTo(controller.map);
  const minibus = mapGraphics.layerGroup().addTo(pilotRoot);
  for (const pilot of [maritime, minibus]) {
    mapGraphics.circleMarker([41, 29], { color: "#123456" }).addTo(pilot);
  }
  for (const map of maps) map.events.get("style.load")();
  for (const callback of frames.splice(0)) callback();
  const sources = maps.map((map) => ({ ...map.style.sources }));

  for (const [theme, mode] of [["b", "light"], ["b", "dark"], ["a", "dark"], ["a", "light"]]) {
    controller.onThemeChange({ theme, colorMode: mode });
    const expected = createBasemap(theme, mode, "standart", true).layers;
    for (const [index, map] of maps.entries()) {
      for (const layer of expected) assert.deepEqual(map.getLayer(layer.id).paint, layer.paint);
      for (const [id, source] of Object.entries(sources[index])) assert.equal(map.getSource(id), source);
    }
  }
  assert.equal(maps[0].getSource(controller.katman.id).data.features.length, 1);
  assert.equal(maps[0].getSource(maritime.id).data.features.length, 1);
  assert.equal(maps[0].getSource(minibus.id).data.features.length, 1);
  assert.equal(Object.keys(sources[1]).length, 2);
});

test("map attribution starts collapsed to the info button", () => {
  const classes = new Set(["maplibregl-ctrl-attrib", "maplibregl-compact", "maplibregl-compact-show"]);
  const attrs = new Map([["open", ""]]);
  const attrib = {
    classList: { remove: (c) => classes.delete(c) },
    removeAttribute: (a) => attrs.delete(a),
  };
  const container = { querySelector: (sel) => (sel === ".maplibregl-ctrl-attrib.maplibregl-compact" ? attrib : null) };
  assert.equal(collapseAttribution(container), true);
  assert.equal(classes.has("maplibregl-compact-show"), false);
  assert.equal(attrs.has("open"), false);
  assert.equal(collapseAttribution({ querySelector: () => null }), false);
  assert.equal(collapseAttribution(null), false);
});
