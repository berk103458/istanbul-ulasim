import assert from "node:assert/strict";
import test from "node:test";
import { createBasemap } from "../../src/map/basemapStyle.js";
import {
  GOOGLE_SOURCE, googleCopyright, googleSession, googleSource, googleStyles, googleTilesConfigured,
} from "../../src/map/googleTiles.js";

const memoryStorage = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
};

test("without a key the Google basemap is not configured and no request is made", async () => {
  assert.equal(googleTilesConfigured(""), false);
  let called = false;
  const session = await googleSession({ key: "", fetchImpl: async () => { called = true; } });
  assert.equal(session, null);
  assert.equal(called, false);
});

test("createSession asks for a Turkish 2x roadmap and the session is cached per mode", async () => {
  const calls = [];
  const storage = memoryStorage();
  const now = Date.UTC(2026, 11, 13);
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, json: async () => ({ session: `s${calls.length}`, expiry: String(now / 1000 + 14 * 86400) }) };
  };
  const first = await googleSession({ key: "k", mode: "light", fetchImpl, storage, now });
  const again = await googleSession({ key: "k", mode: "light", fetchImpl, storage, now });
  const dark = await googleSession({ key: "k", mode: "dark", fetchImpl, storage, now });
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /^https:\/\/tile\.googleapis\.com\/v1\/createSession\?key=k$/);
  assert.deepEqual(
    { mapType: calls[0].body.mapType, language: calls[0].body.language, region: calls[0].body.region, scale: calls[0].body.scale },
    { mapType: "roadmap", language: "tr-TR", region: "TR", scale: "scaleFactor2x" },
  );
  assert.equal(first.session, "s1");
  assert.equal(again.session, "s1");
  assert.equal(dark.session, "s2");
  assert.ok(calls[1].body.styles.length > calls[0].body.styles.length, "dark mode adds dark styling");
});

test("an expiring cached session is renewed and failures fall back to null", async () => {
  const storage = memoryStorage();
  const now = Date.UTC(2026, 11, 13);
  storage.setItem("ulasim.googleTiles", JSON.stringify({ "light-tr-TR": { session: "old", expiry: String(now / 1000 + 60) } }));
  const renewed = await googleSession({
    key: "k", storage, now,
    fetchImpl: async () => ({ ok: true, json: async () => ({ session: "new", expiry: String(now / 1000 + 86400) }) }),
  });
  assert.equal(renewed.session, "new");
  assert.equal(await googleSession({ key: "k", mode: "dark", storage: memoryStorage(), fetchImpl: async () => ({ ok: false }) }), null);
  assert.equal(await googleSession({ key: "k", mode: "dark", storage: memoryStorage(), fetchImpl: async () => { throw new Error("offline"); } }), null);
});

test("Google styles hide POIs and transit so our own lines stay readable", () => {
  for (const mode of ["light", "dark"]) {
    const styles = googleStyles(mode);
    assert.ok(styles.some((s) => s.featureType === "poi" && s.stylers[0].visibility === "off"));
    assert.ok(styles.some((s) => s.featureType === "transit" && s.stylers[0].visibility === "off"));
  }
});

test("basemap uses a single Google raster layer when a session exists, OpenFreeMap otherwise", () => {
  const google = { session: "abc", key: "k" };
  const style = createBasemap("a", "light", "standart", true, google);
  assert.deepEqual(Object.keys(style.sources), [GOOGLE_SOURCE]);
  assert.deepEqual(style.sources[GOOGLE_SOURCE], googleSource(google));
  assert.match(style.sources[GOOGLE_SOURCE].tiles[0], /^https:\/\/tile\.googleapis\.com\/v1\/2dtiles\/\{z\}\/\{x\}\/\{y\}\?session=abc&key=k$/);
  assert.deepEqual(style.layers.map(({ id }) => id), ["land", "google-base"]);
  assert.ok(style.glyphs, "glyphs stay available for our label layers");
  assert.equal(Object.keys(createBasemap("a", "light", "standart", true, null).sources)[0], "openfreemap");
  assert.deepEqual(createBasemap("a", "light", "standart", false, google).sources, {});
});

test("viewport copyright is read from the viewport endpoint", async () => {
  let requested = "";
  const text = await googleCopyright(
    { session: "s", key: "k" },
    { north: 41.1, south: 40.9, east: 29.1, west: 28.9, zoom: 13.4 },
    async (url) => { requested = url; return { ok: true, json: async () => ({ copyright: "Map data ©2026 Google" }) }; },
  );
  assert.equal(text, "Map data ©2026 Google");
  assert.match(requested, /^https:\/\/tile\.googleapis\.com\/tile\/v1\/viewport\?/);
  assert.match(requested, /zoom=13/);
  assert.equal(await googleCopyright({ session: "s", key: "k" }, { north: 1, south: 0, east: 1, west: 0, zoom: 1 }, async () => ({ ok: false })), "");
});

test("TransitMap swaps OpenFreeMap and Google basemaps without touching transit layers", async () => {
  const { TransitMap } = await import("../../src/map/transitMap.js");
  const sources = new Map();
  const layers = [];
  const native = {
    getSource: (id) => sources.get(id),
    addSource: (id, src) => sources.set(id, src),
    removeSource: (id) => sources.delete(id),
    getStyle: () => ({ layers: [...layers] }),
    getLayer: (id) => layers.find((l) => l.id === id),
    addLayer: (layer, before) => {
      const at = before ? layers.findIndex((l) => l.id === before) : -1;
      if (at >= 0) layers.splice(at, 0, layer); else layers.push(layer);
    },
    removeLayer: (id) => layers.splice(layers.findIndex((l) => l.id === id), 1),
    setPaintProperty() {},
    setLayerZoomRange() {},
  };
  layers.push({ id: "transit-line", source: "transit-lines" });
  const map = Object.create(TransitMap.prototype);
  Object.assign(map, {
    ready: true, native, online: true, google: null,
    appearance: { theme: "a", mode: "light", detail: "standart" },
    syncStopClusterLayer() {},
  });
  map.syncBasemap();
  assert.ok(sources.has("openfreemap"));
  assert.ok(layers.some((l) => l.id === "water"));
  map.google = { session: "s", key: "k" };
  map.syncBasemap();
  assert.ok(!sources.has("openfreemap") && sources.has(GOOGLE_SOURCE));
  assert.ok(!layers.some((l) => l.source === "openfreemap"));
  assert.deepEqual(layers.map((l) => l.id), ["land", "google-base", "transit-line"]);
  map.google = null;
  map.syncBasemap();
  assert.ok(sources.has("openfreemap") && !sources.has(GOOGLE_SOURCE));
  assert.equal(layers.at(-1).id, "transit-line");
});
