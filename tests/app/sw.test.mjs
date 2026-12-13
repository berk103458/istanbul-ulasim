// Service worker (public/sw.js) with the build info injected the way the Vite plugin does it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Script } from "node:vm";
import { createSwBuild, injectSwBuild } from "../../scripts/sw-build.mjs";

const SW_ORIGIN = "https://app.test";
const SW_SOURCE = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const DAY_MS = 24 * 60 * 60 * 1000;
const TILE_HOST = "https://a.basemaps.cartocdn.com";
const TILE_URL = `${TILE_HOST}/light/1/2/3.png`;
const SHELL_CACHE = "istanbul-ulasim-shell-v6";
const TILE_CACHE = "istanbul-ulasim-tiles-v2";

const absolute = (request) =>
  new URL(typeof request === "string" ? request : request.url, `${SW_ORIGIN}/sw.js`).href;

function fakeCacheStorage(fetch) {
  const stores = new Map();
  function createCache() {
    const entries = new Map();
    return {
      entries,
      async match(request) {
        return entries.get(absolute(request))?.clone();
      },
      async put(request, response) {
        // Like the Cache API, a replaced entry moves to the end.
        entries.delete(absolute(request));
        entries.set(absolute(request), response);
      },
      async delete(request) {
        return entries.delete(absolute(request));
      },
      async keys() {
        return [...entries.keys()].map((url) => ({ url }));
      },
      async addAll(requests) {
        const responses = await Promise.all(requests.map((request) => fetch(request)));
        if (responses.some((response) => !response.ok)) throw new TypeError("addAll failed");
        requests.forEach((request, index) => entries.set(absolute(request), responses[index]));
      },
    };
  }
  return {
    stores,
    async open(name) {
      if (!stores.has(name)) stores.set(name, createCache());
      return stores.get(name);
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
    async match(request) {
      for (const cache of stores.values()) {
        const hit = await cache.match(request);
        if (hit) return hit;
      }
      return undefined;
    },
  };
}

const DEFAULT_BUILD = createSwBuild({
  appVersion: "9.9.9",
  assets: ["assets/index-new.js", "assets/bootstrap-new.js", "assets/maplibre-same.js", "assets/routeView-new.js"],
  precache: ["assets/index-new.js", "assets/bootstrap-new.js", "assets/maplibre-same.js"],
});

function loadServiceWorker({ build = DEFAULT_BUILD, respond } = {}) {
  const source = build === null ? SW_SOURCE : injectSwBuild(SW_SOURCE, build);
  const handlers = new Map();
  const fetched = [];
  let online = true;
  const defaultRespond = (url) => new Response(/\/(index\.html)?$/.test(url)
    ? '<script type="module" src="./assets/index-new.js"></script>'
    : `body:${url}`);
  const fetch = async (request) => {
    const url = absolute(request);
    fetched.push(url);
    if (!online) throw new TypeError("offline");
    return (respond ?? defaultRespond)(url);
  };
  const caches = fakeCacheStorage(fetch);
  const state = { skipWaiting: 0, claimed: 0 };
  const self = {
    location: new URL(`${SW_ORIGIN}/sw.js`),
    addEventListener: (type, handler) => handlers.set(type, [...(handlers.get(type) ?? []), handler]),
    skipWaiting: () => { state.skipWaiting++; },
    clients: { claim: async () => { state.claimed++; } },
  };
  new Script(source, { filename: "sw.js" }).runInNewContext({ self, caches, fetch, Response, Headers, URL, console, setTimeout, clearTimeout });

  async function dispatch(type, init = {}) {
    const waits = [];
    let response;
    const event = {
      ...init,
      waitUntil: (promise) => { waits.push(promise); },
      respondWith: (promise) => { response = promise; },
    };
    for (const handler of handlers.get(type)) handler(event);
    const result = await response;
    await Promise.all(waits);
    return result;
  }
  const request = (url, mode) => ({ url, mode, method: "GET", headers: { get: () => null } });
  return {
    caches, fetched, state,
    setOnline(value) { online = value; },
    message: (data, port) => handlers.get("message")[0]({ data, ports: [port] }),
    install: () => dispatch("install"),
    activate: () => dispatch("activate"),
    fetch: (url, { mode = "cors" } = {}) => dispatch("fetch", { request: request(url, mode) }),
    shell: () => caches.open(SHELL_CACHE),
    tiles: () => caches.open(TILE_CACHE),
  };
}

test("sw build info: the placeholder is required and the version follows the shipped files", () => {
  assert.throws(() => injectSwBuild("const BUILD = {};", {}), /placeholder/);
  const input = { appVersion: "1.5.0", assets: ["assets/b.js", "assets/a.js"], precache: ["assets/a.js"] };
  const build = createSwBuild(input);
  assert.match(build.version, /^1\.5\.0-[0-9a-f]{8}$/);
  assert.deepEqual(build.assets, ["assets/a.js", "assets/b.js"]);
  assert.equal(createSwBuild({ ...input, assets: ["assets/a.js", "assets/b.js"] }).version, build.version,
    "an identical build keeps its version");
  assert.notEqual(createSwBuild({ ...input, assets: ["assets/a.js", "assets/c.js"] }).version, build.version);
  assert.notEqual(createSwBuild({ ...input, fingerprint: ["<html>changed</html>"] }).version, build.version);
  assert.notEqual(createSwBuild({ ...input, appVersion: "1.5.1" }).version, build.version);

  const injected = injectSwBuild(SW_SOURCE, build);
  assert.ok(injected.includes(`const BUILD = ${JSON.stringify(build)};`));
  assert.doesNotMatch(injected, /__SW_BUILD__/);
});

test("the unbuilt service worker parses but refuses to install", async () => {
  const sw = loadServiceWorker({ build: null });
  await assert.rejects(sw.install(), /build info is missing/);
  assert.equal(sw.state.skipWaiting, 0);
});

test("the worker reports its build version on request", () => {
  const sw = loadServiceWorker();
  let reply;
  sw.message({ type: "GET_VERSION" }, { postMessage: (message) => { reply = message; } });
  assert.equal(reply.version, DEFAULT_BUILD.version);
});

test("install precaches the shell and the build's precache list, reusing unchanged chunks", async () => {
  const sw = loadServiceWorker();
  const shell = await sw.shell();
  await shell.put("./assets/maplibre-same.js", new Response("already cached"));
  await sw.install();

  for (const path of ["/", "/index.html", "/manifest.webmanifest", "/assets/index-new.js", "/assets/bootstrap-new.js"]) {
    assert.ok(shell.entries.has(SW_ORIGIN + path), `${path} must be cached`);
  }
  assert.equal(sw.fetched.includes(`${SW_ORIGIN}/assets/maplibre-same.js`), false,
    "an immutable chunk that is already cached is not downloaded again");
  assert.equal(shell.entries.has(`${SW_ORIGIN}/assets/routeView-new.js`), false, "other lazy views are cached on demand");
  assert.equal(sw.fetched.some((url) => url.endsWith("asset-manifest.json")), false);
  assert.ok(sw.caches.stores.get("istanbul-ulasim-data-9.9.9").entries.has(`${SW_ORIGIN}/data/metro-ag.json`));
  assert.equal(sw.state.skipWaiting, 1);
});

test("install fails when a precache file is unavailable", async () => {
  const sw = loadServiceWorker({
    respond: (url) => new Response("", { status: url.includes("bootstrap-new") ? 404 : 200 }),
  });
  await assert.rejects(sw.install());
  assert.equal(sw.state.skipWaiting, 0);
});

test("activate removes old caches and shell entries for assets the build no longer ships", async () => {
  const sw = loadServiceWorker();
  for (const name of ["istanbul-ulasim-shell-v5.0.0-appearance", "istanbul-ulasim-data-v5.0.0", "istanbul-ulasim-tiles-v1"]) {
    await (await sw.caches.open(name)).put("./x", new Response("old"));
  }
  const shell = await sw.shell();
  for (const path of ["./index.html", "./icons/icon-192.png", "./assets/index-old.js", "./assets/bootstrap-old.js",
    "./assets/index-new.js", "./assets/maplibre-same.js", "./assets/routeView-new.js?v=1"]) {
    await shell.put(path, new Response(path));
  }
  await sw.activate();

  assert.deepEqual([...sw.caches.stores.keys()].sort(), [SHELL_CACHE, TILE_CACHE]);
  assert.deepEqual([...shell.entries.keys()].map((url) => url.slice(SW_ORIGIN.length)).sort(), [
    "/assets/index-new.js", "/assets/maplibre-same.js", "/assets/routeView-new.js?v=1", "/icons/icon-192.png", "/index.html",
  ]);
  assert.equal(sw.state.claimed, 1);
});

test("tiles are cached with a timestamp and the cache is capped at 2000 entries, oldest first", async () => {
  const sw = loadServiceWorker();
  const tiles = await sw.tiles();
  for (let i = 0; i < 2004; i++) tiles.entries.set(`${TILE_HOST}/old/${i}.png`, new Response("t"));

  const first = await sw.fetch(TILE_URL);
  assert.equal(await first.text(), `body:${TILE_URL}`);
  assert.equal(tiles.entries.size, 2000);
  assert.equal(tiles.entries.has(`${TILE_HOST}/old/4.png`), false);
  assert.equal(tiles.entries.has(`${TILE_HOST}/old/5.png`), true);
  assert.ok(Number(tiles.entries.get(TILE_URL).headers.get("x-sw-cached-at")) > 0);

  const again = await sw.fetch(TILE_URL);
  assert.equal(await again.text(), `body:${TILE_URL}`);
  assert.equal(sw.fetched.filter((url) => url === TILE_URL).length, 1, "a fresh tile is served from the cache");
});

test("tiles older than 7 days are refreshed, served stale when offline and dropped on activate", async () => {
  const sw = loadServiceWorker();
  const tiles = await sw.tiles();
  const stamped = (ageMs) => new Response("stale", { headers: { "x-sw-cached-at": String(Date.now() - ageMs) } });
  tiles.entries.set(TILE_URL, stamped(8 * DAY_MS));

  sw.setOnline(false);
  assert.equal(await (await sw.fetch(TILE_URL)).text(), "stale");
  sw.setOnline(true);
  assert.equal(await (await sw.fetch(TILE_URL)).text(), `body:${TILE_URL}`);
  assert.equal(await tiles.entries.get(TILE_URL).clone().text(), `body:${TILE_URL}`);

  const oldUrl = `${TILE_HOST}/light/9/9/9.png`;
  const recentUrl = `${TILE_HOST}/light/8/8/8.png`;
  tiles.entries.set(oldUrl, stamped(8 * DAY_MS));
  tiles.entries.set(recentUrl, stamped(6 * DAY_MS));
  await sw.activate();
  assert.equal(tiles.entries.has(oldUrl), false);
  assert.equal(tiles.entries.has(recentUrl), true);
  assert.equal(tiles.entries.has(TILE_URL), true);
});

test("navigations stay network-first and fall back to the cached shell, then to the offline page", async () => {
  const sw = loadServiceWorker();
  const online = await sw.fetch(`${SW_ORIGIN}/`, { mode: "navigate" });
  assert.match(await online.text(), /index-new\.js/);
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok((await sw.shell()).entries.has(`${SW_ORIGIN}/index.html`));

  sw.setOnline(false);
  const cached = await sw.fetch(`${SW_ORIGIN}/?tab=rota`, { mode: "navigate" });
  assert.match(await cached.text(), /index-new\.js/);

  (await sw.shell()).entries.clear();
  const fallback = await sw.fetch(`${SW_ORIGIN}/`, { mode: "navigate" });
  assert.equal(fallback.status, 503);
  assert.match(await fallback.text(), /Çevrimdışı Mod/);

  const api = await sw.fetch(`${SW_ORIGIN}/api/proxy`);
  assert.equal((await api.json()).offline, true);
});

test("slow navigation falls back to the cached shell after the timeout", async () => {
  let hang = false;
  const sw = loadServiceWorker({
    respond: (url) => (hang && !url.includes("assets") ? new Promise(() => {}) : new Response('<script type="module" src="./assets/index-new.js"></script>')),
  });
  await sw.fetch(`${SW_ORIGIN}/`, { mode: "navigate" });
  await new Promise((resolve) => setImmediate(resolve));
  hang = true;
  const started = Date.now();
  const res = await sw.fetch(`${SW_ORIGIN}/`, { mode: "navigate" });
  assert.match(await res.text(), /index-new\.js/);
  assert.ok(Date.now() - started < 6000);
});
