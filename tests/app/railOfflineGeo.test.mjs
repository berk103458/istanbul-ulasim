// Çevrimdışı raylı sistem: şemadan ana harita GeoJSON'u ve katman tanımları (node:test).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildRailGeoJSON, RAIL_GEO_LIMITS, RAIL_STATION_RANK } from "../../src/map/railOfflineGeo.js";
import {
  railLayerSpecs,
  railViewportInsets,
  createRailOfflineLayer,
  RAIL_LAYER_IDS,
  RAIL_LINES_SOURCE_ID,
  RAIL_STATIONS_SOURCE_ID,
} from "../../src/map/railOfflineLayer.js";

const schematic = JSON.parse(readFileSync(new URL("../../public/data/rail-schematic.json", import.meta.url), "utf8"));
const inIstanbul = ([lon, lat]) =>
  lat >= RAIL_GEO_LIMITS.minLat && lat <= RAIL_GEO_LIMITS.maxLat && lon >= RAIL_GEO_LIMITS.minLon && lon <= RAIL_GEO_LIMITS.maxLon;

test("şemadaki her düğüm İstanbul sınırlarında bir istasyon noktası olur", () => {
  const geo = buildRailGeoJSON(schematic);
  const withCoords = schematic.nodes.filter((n) => Number.isFinite(n.lat) && Number.isFinite(n.lon));
  assert.equal(geo.stations.features.length, withCoords.length);
  assert.ok(geo.stations.features.length > 100);
  for (const f of geo.stations.features) {
    assert.equal(f.geometry.type, "Point");
    assert.ok(inIstanbul(f.geometry.coordinates), f.properties.id);
    assert.equal(f.properties.active, true);
  }
  assert.equal(geo.points.length, geo.stations.features.length);
  assert.equal(geo.selected, null);
});

test("her hat, segment düğümlerinin koordinatlarından çizgi olur ve rengini taşır", () => {
  const geo = buildRailGeoJSON(schematic);
  const ids = new Set(schematic.nodes.map((n) => n.id));
  for (const line of schematic.lines) {
    for (const seg of line.segments) for (const id of seg) assert.ok(ids.has(id), `${line.code}: ${id}`);
  }
  const codes = geo.lines.features.map((f) => f.properties.code);
  assert.ok(codes.includes("M2") && codes.includes("MR"));
  for (const f of geo.lines.features) {
    assert.equal(f.geometry.type, "MultiLineString");
    assert.match(String(f.properties.color), /^#[0-9a-f]{6}$/i);
    for (const part of f.geometry.coordinates) {
      assert.ok(part.length >= 2);
      for (const c of part) assert.ok(inIstanbul(c));
    }
  }
});

test("hat seçimi diğer hatları söndürür; istasyon seçimi işaretlenir", () => {
  const geo = buildRailGeoJSON(schematic, { lineCode: "M2", nodeId: "node:taksim" });
  for (const f of geo.lines.features) assert.equal(f.properties.active, f.properties.code === "M2");
  const m2 = schematic.nodes.filter((n) => n.lines.includes("M2"));
  assert.equal(geo.points.length, m2.length);
  assert.equal(geo.selected?.id, "node:taksim");
  const taksim = geo.stations.features.find((f) => f.properties.id === "node:taksim");
  assert.equal(taksim.properties.selected, true);
  assert.equal(taksim.properties.rank, RAIL_STATION_RANK.selected);
  const off = geo.stations.features.find((f) => !f.properties.lines.includes("M2"));
  assert.equal(off.properties.active, false);
});

test("bozuk veya koordinatsız veride çökmez; bilinmeyen hat filtrelemez", () => {
  assert.deepEqual(buildRailGeoJSON(null).stations.features, []);
  const geo = buildRailGeoJSON({
    lines: [{ code: "X", color: "#123456", segments: [["a", "b", "c"]] }],
    nodes: [
      { id: "a", name: "A", lat: 41, lon: 29, lines: ["X"] },
      { id: "b", name: "B", lat: 0, lon: 0, lines: ["X"] },
      { id: "c", name: "C", lat: 41.01, lon: 29.01, lines: ["X"] },
    ],
  }, { lineCode: "YOK" });
  assert.equal(geo.stations.features.length, 2);
  assert.deepEqual(geo.lines.features[0].geometry.coordinates, [[[29, 41], [29.01, 41.01]]]);
  assert.equal(geo.lines.features[0].properties.active, true);
});

test("katman renkleri hat verisinden ve tasarım tokenlarından gelir (sabit beyaz yok)", () => {
  const tokens = { surface: "#101820", text: "#f0f0f0", highlight: "#3399ff" };
  const specs = railLayerSpecs(tokens);
  assert.deepEqual(specs.map((l) => l.id), [...RAIL_LAYER_IDS]);
  const json = JSON.stringify(specs);
  assert.doesNotMatch(json, /#fff\b|#ffffff|#f8fafc/i);
  assert.ok(json.includes(tokens.surface) && json.includes(tokens.highlight));
});

test("görünür bant: telefonda alt panel, masaüstünde sol panel hesaba katılır", () => {
  const map = { top: 0, left: 0, right: 390, bottom: 844, width: 390, height: 844 };
  const phone = railViewportInsets(map, { top: 422, left: 0, right: 390, width: 390 });
  assert.ok(phone.bottom > 400 && phone.left === 36);
  const desk = railViewportInsets({ ...map, right: 1280, width: 1280 }, { top: 0, left: 0, right: 488, width: 400 });
  assert.equal(desk.left, 488 + 36);
});

function fakeMc() {
  const events = new Map();
  const layers = new Map();
  const sources = new Map();
  const state = { railMode: false, focusPoint: null, lineFocus: null, views: [] };
  const native = {
    getLayer: (id) => layers.get(id),
    removeLayer: (id) => layers.delete(id),
    getSource: (id) => sources.get(id),
    addSource: (id, spec) => sources.set(id, { data: spec.data, setData(d) { this.data = d; } }),
    removeSource: (id) => sources.delete(id),
    on() {}, off() {},
  };
  const map = {
    ready: true, native, layers, sources,
    upsertLayer: (layer) => layers.set(layer.id, layer),
    on: (n, f) => events.set(n, [...(events.get(n) || []), f]),
    off: (n, f) => events.set(n, (events.get(n) || []).filter((x) => x !== f)),
    fire: (n, e) => (events.get(n) || []).forEach((f) => f(e)),
    onLayerTap: () => () => {},
    getCenter: () => ({ lat: 41, lon: 29 }),
    getZoom: () => 12,
    setView: (c, z) => state.views.push(["setView", c, z]),
    flyTo: (c, z) => state.views.push(["flyTo", c, z]),
    getContainer: () => ({ dataset: {}, getBoundingClientRect: () => null }),
  };
  const mc = {
    map, state,
    getLineFocus: () => state.lineFocus,
    setRailMode: (v) => { state.railMode = v; },
    setRailFocusPoint: (p) => { state.focusPoint = p; },
    getMapTokens: () => ({ surface: "#101820", text: "#eee", highlight: "#39f" }),
    sigdir: (pts) => state.views.push(["sigdir", pts.length]),
  };
  return mc;
}

test("katman yaşam döngüsü: göster, seç, hat odağında gizle, kapatınca temizle", () => {
  const mc = fakeMc();
  const layer = createRailOfflineLayer(mc, { doc: null });
  layer.show(schematic);
  assert.equal(mc.state.railMode, true);
  assert.equal(mc.map.layers.size, RAIL_LAYER_IDS.length);
  assert.ok(mc.map.sources.has(RAIL_LINES_SOURCE_ID) && mc.map.sources.has(RAIL_STATIONS_SOURCE_ID));

  layer.select({ lineCode: "M2", nodeId: "node:taksim" }, { fit: "station" });
  assert.equal(mc.state.views.at(-1)[0], "flyTo");
  assert.ok(mc.state.focusPoint && Number.isFinite(mc.state.focusPoint.lat));
  layer.select({ lineCode: "M2", nodeId: null }, { fit: "line" });
  assert.equal(mc.state.views.at(-1)[0], "sigdir");

  // Hat odağı sözleşmesi: odakta raylı katman gizlenir, çıkışta geri gelir.
  mc.map.fire("linefocuschange", { active: true });
  assert.equal(mc.map.layers.size, 0);
  mc.map.fire("linefocuschange", { active: false });
  assert.equal(mc.map.layers.size, RAIL_LAYER_IDS.length);

  layer.destroy();
  assert.equal(mc.map.layers.size, 0);
  assert.equal(mc.map.sources.size, 0);
  assert.equal(mc.state.railMode, false);
  assert.deepEqual(mc.state.views.at(-1), ["setView", [41, 29], 12]);
});
