import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { katla, lineStationOrder, mountOfflineRailScreen, stationOptions } from "../../src/views/offlineRailScreen.js";
import { amenityChips } from "../../src/ui/railSchematic.js";

const names = ["rail-schematic", "metro-ag", "rail-exits", "istasyon-girisleri"];
const fixtures = Object.fromEntries(
  names.map((name) => [name, JSON.parse(readFileSync(new URL(`../../public/data/${name}.json`, import.meta.url), "utf8"))]),
);

class Element extends EventTarget {
  constructor(ownerDocument) {
    super();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parts = new Map();
    this.attrs = new Map();
  }

  setAttribute(name, value) {
    this.attrs.set(name, String(value));
  }

  getAttribute(name) {
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }

  removeAttribute(name) {
    this.attrs.delete(name);
  }

  set innerHTML(html) {
    this.html = html;
    this.parts.clear();
  }

  set textContent(value) {
    this.html = "";
    this.text = value;
  }

  get textContent() {
    return this.text;
  }

  querySelector(selector) {
    if (!this.parts.has(selector)) this.parts.set(selector, new Element(this.ownerDocument));
    return this.parts.get(selector);
  }

  querySelectorAll() {
    return [];
  }

  replaceChildren(...children) {
    this.children = children;
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }

  remove() {
    this.removed = true;
  }
}

function setup({ replies = {}, ...options } = {}) {
  const doc = { createElement: () => new Element(doc) };
  const host = doc.createElement();
  const requests = [];
  const screen = mountOfflineRailScreen(host, {
    ...options,
    fetchImpl: async (url, { signal }) => {
      const matched = /^\.\/data\/(.+)\.json$/.exec(url);
      assert.ok(matched, `Unexpected URL: ${url}`);
      const [, name] = matched;
      requests.push({ name, signal });
      return name in replies ? replies[name]() : Response.json(fixtures[name]);
    },
  });
  const [root] = host.children;
  return { ...screen, root, requests, part: (name) => root.querySelector(`[data-rail-${name}]`) };
}

function fakeLayer() {
  const calls = [];
  const layer = {
    calls,
    tap: null,
    show: (data) => calls.push(["show", data.nodes.length]),
    select: (selection, { fit = null } = {}) => calls.push(["select", selection.lineCode, selection.nodeId, fit]),
    clear: () => calls.push(["clear"]),
    onStationTap: (handler) => {
      layer.tap = handler;
    },
    destroy: () => calls.push(["destroy"]),
    last: () => calls.at(-1),
  };
  return layer;
}

const key = (input, name) => input.dispatchEvent(Object.assign(new Event("keydown"), { key: name }));
const activeValue = (list) => /class="rail-combo-option aktif" data-value="([^"]*)"/.exec(list.html)?.[1];

/** Kullanıcı gibi seçer: odaklan, yaz, gerekiyorsa ok tuşuyla ilerle, Enter. */
function choose(screen, name, query, value) {
  const input = screen.part(name);
  const list = screen.part(`${name}-list`);
  input.dispatchEvent(new Event("focus"));
  input.value = query;
  input.dispatchEvent(new Event("input"));
  for (let i = 0; i < 50 && activeValue(list) !== value; i++) key(input, "ArrowDown");
  assert.equal(activeValue(list), value, `${name}: ${query} → ${value}`);
  key(input, "Enter");
  input.dispatchEvent(new Event("blur"));
}

const val = (input) => input.getAttribute("data-value");

test("local responses alone support exact line filtering, station selection and TR/EN", { timeout: 5_000 }, async () => {
  const mapLayer = fakeLayer();
  const screen = setup({ initialStation: 20, mapLayer });
  await screen.ready;
  const { part, requests } = screen;
  // Ana haritada çizim: şema yüklenince katman açılır, başlangıç istasyonuna uçulur.
  assert.deepEqual(mapLayer.calls[0], ["show", fixtures["rail-schematic"].nodes.length]);
  assert.deepEqual(mapLayer.last(), ["select", "", "node:yenikapi", "station"]);
  assert.deepEqual(requests.map(({ name }) => name).sort(), [...names].sort());
  assert.equal(part("status").textContent, "");
  assert.equal(val(part("station")), "node:yenikapi");
  assert.equal(part("station").value, "Yenikapı");
  assert.match(part("guide").html, /Resmi Aktarmalar/);
  assert.match(part("guide").html, /data-missing-guide="[^"]*exits/);

  choose(screen, "line", "m2", "M2");
  assert.equal(val(part("line")), "M2");
  assert.equal(val(part("station")), "node:yenikapi");
  assert.deepEqual(mapLayer.last(), ["select", "M2", "node:yenikapi", "station"]);
  // Hat seçiliyken odakta yalnız o hattın istasyonları, hat sırasıyla.
  part("station").dispatchEvent(new Event("focus"));
  const listed = [...part("station-list").html.matchAll(/data-value="([^"]*)"/g)].map((m) => m[1]);
  const m2 = fixtures["rail-schematic"].lines.find(({ code }) => code === "M2");
  assert.deepEqual(listed, lineStationOrder(m2));
  assert.equal(part("station").getAttribute("aria-expanded"), "true");
  key(part("station"), "Escape");
  assert.equal(part("station").getAttribute("aria-expanded"), "false");

  choose(screen, "station", "TAKSİM", "node:taksim");
  assert.match(part("guide").html, /data-station-node="node:taksim"/);
  assert.match(part("selection").textContent, /Taksim/);
  assert.deepEqual(mapLayer.last(), ["select", "M2", "node:taksim", "station"]);

  // Haritada istasyona dokunma seçim kutusunu ve rehberi günceller; kamera yerinde kalır.
  mapLayer.tap("node:m2-sishane");
  assert.equal(val(part("station")), "node:m2-sishane");
  assert.match(part("guide").html, /data-station-node="node:m2-sishane"/);
  assert.deepEqual(mapLayer.last(), ["select", "M2", "node:m2-sishane", null]);
  // Seçili hatta olmayan istasyona dokununca hat filtresi "Tüm hatlar"a döner.
  mapLayer.tap("node:kadikoy");
  assert.equal(val(part("line")), "");
  assert.equal(val(part("station")), "node:kadikoy");
  choose(screen, "station", "taksim", "node:taksim");
  choose(screen, "line", "M2", "M2");

  screen.setLanguage("en");
  assert.equal(screen.root.lang, "en");
  assert.equal(val(part("line")), "M2");
  assert.equal(val(part("station")), "node:taksim");
  assert.match(part("guide").html, /Official Transfers/);
  assert.equal(requests.length, names.length);

  choose(screen, "line", "m4", "M4");
  assert.equal(val(part("station")), "");
  assert.equal(part("guide").textContent, "Choose a station");
  assert.deepEqual(mapLayer.last(), ["select", "M4", null, "line"]);
  screen.destroy();
  assert.deepEqual(mapLayer.last(), ["destroy"]);
});

test("a 404 or unavailable network shows a retry state and can recover without remounting", { timeout: 5_000 }, async () => {
  let firstRequest = true;
  const screen = setup({
    initialStation: "node:yenikapi",
    replies: {
      "rail-schematic": () => {
        if (!firstRequest) return Response.json(fixtures["rail-schematic"]);
        firstRequest = false;
        return new Response(null, { status: 404 });
      },
      "rail-exits": () => {
        throw new TypeError("offline");
      },
    },
  });
  await screen.ready;
  const { part } = screen;
  assert.equal(part("content").hidden, true);
  assert.equal(part("retry").hidden, false);
  assert.match(part("status").textContent, /Yerel şema/);
  part("retry").focus();
  part("retry").dispatchEvent(new Event("click"));
  await new Promise(setImmediate);
  assert.equal(part("content").hidden, false);
  assert.equal(part("retry").ownerDocument.activeElement, part("retry"));
  assert.equal(val(part("station")), "node:yenikapi");
  assert.match(part("status").textContent, /Yerel aktarma/);
  assert.match(part("guide").html, /Statik envanterdir/);
  assert.doesNotMatch(part("guide").html, /rail-transfer-list/);
  screen.destroy();
});

test("a structurally invalid schematic keeps the screen in the fallback state", { timeout: 5_000 }, async () => {
  const data = structuredClone(fixtures["rail-schematic"]);
  data.nodes[0].lines = ["unknown-line"];
  const screen = setup({ replies: { "rail-schematic": () => Response.json(data) } });
  await screen.ready;
  assert.equal(screen.part("content").hidden, true);
  assert.equal(screen.part("retry").hidden, false);
  assert.match(screen.part("status").textContent, /Yerel şema/);
  screen.destroy();
});

test("broken JSON and invalid nested data degrade independently in English", { timeout: 5_000 }, async () => {
  const screen = setup({
    lang: "en",
    initialStation: "station-does-not-exist",
    replies: {
      "metro-ag": () => new Response("{"),
      "rail-exits": () => Response.json({ ...fixtures["rail-exits"], hubs: [null] }),
    },
  });
  await screen.ready;
  const { part } = screen;
  assert.match(part("status").textContent, /transfer and exit guide/);
  assert.match(part("status").textContent, /metro inventory/);
  assert.equal(part("content").hidden, false);
  assert.match(part("guide").textContent, /station was not found/);
  choose(screen, "station", "yenikapi", "node:yenikapi");
  assert.match(part("guide").html, /data-missing-guide="[^"]*wagons/);
  assert.match(part("guide").html, /inventory is not available/);
  screen.destroy();
});

test("the screen suppresses unverified exits and wagon advice from otherwise valid data", { timeout: 5_000 }, async () => {
  const data = structuredClone(fixtures["rail-exits"]);
  const hub = data.hubs.find(({ hubId }) => hubId === "yenikapi");
  hub.exitGuideStatus = "verified";
  hub.wagonGuideStatus = "unverified";
  hub.exits = [{ label: "Unverified street", confidence: "unverified" }];
  hub.boardingGuides = [{ fromLine: "M2", toLine: "MR", recommendedCar: "rear", confidence: "verified" }];
  const screen = setup({ initialStation: "yenikapi", replies: { "rail-exits": () => Response.json(data) } });
  await screen.ready;
  const { html } = screen.part("guide");
  assert.equal(screen.part("status").textContent, "");
  assert.doesNotMatch(html, /Unverified street|Arka vagon/);
  assert.match(html, /data-missing-guide="[^"]*exits/);
  assert.match(html, /data-missing-guide="[^"]*wagons/);
  screen.destroy();
});

test("destroy aborts pending local reads and prevents a late render", { timeout: 5_000 }, async () => {
  let finish;
  const screen = setup({
    replies: {
      "rail-schematic": () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    },
  });
  screen.destroy();
  assert.ok(screen.requests.every(({ signal }) => signal.aborted));
  finish(Response.json(fixtures["rail-schematic"]));
  await screen.ready;
  assert.equal(screen.root.removed, true);
  assert.equal(screen.part("content").hidden, true);
});

test("Türkçe harf duyarsız arama ve hat sırası", () => {
  assert.equal(katla("İSTANBUL Işık Şişli"), "istanbul isik sisli");
  const schematic = fixtures["rail-schematic"];
  const m5 = stationOptions(schematic, { lineCode: "M5" }).map(({ name }) => name);
  assert.equal(m5[0], "Üsküdar");
  assert.equal(m5.at(-1), "Sultanbeyli");
  assert.ok(m5.indexOf("Altunizade") < m5.indexOf("Çekmeköy"));
  assert.deepEqual(
    stationOptions(schematic, { lineCode: "M5", query: "CEKMEKOY" }).map(({ id }) => id),
    ["node:m5-cekmekoy"],
  );
  const all = stationOptions(schematic, { query: "levent" }).map(({ name }) => name);
  assert.ok(all.length >= 2 && all.every((name) => katla(name).includes("levent")));
});

test("0 asansör + 0 yürüyen merdiven sayı olarak yazılmaz; Sultanbeyli kartı OSM/eksik durumunu dürüst gösterir", async () => {
  assert.deepEqual(
    amenityChips({ lifts: 0, escalators: 0, wc: true, babyRoom: true }, "tr").map((c) => c.text),
    ["Asansör ve yürüyen merdiven sayısı bilinmiyor", "WC", "Bebek bakım"],
  );
  assert.deepEqual(
    amenityChips({ lifts: 3, escalators: 0 }, "en").map((c) => c.text),
    ["3 lifts", "0 escalators"],
  );

  const screen = setup({ initialStation: "node:m5-sultanbeyli" });
  await screen.ready;
  const { html } = screen.part("guide");
  assert.doesNotMatch(html, /0 asansör/);
  assert.match(html, /bilinmiyor/);
  // Çıkış + vagon rehberi yok: tek satır, iki ayrı "henüz eklenmedi" bölümü değil.
  assert.equal((html.match(/henüz eklenmedi/g) || []).length, 1);
  screen.destroy();

  const alt = setup({ initialStation: "node:altunizade" });
  await alt.ready;
  const card = alt.part("guide").html;
  assert.match(card, /data-osm-entrances="\d+"/);
  assert.match(card, /Giriş 1/);
  assert.match(card, /OpenStreetMap/);
  assert.doesNotMatch(card, /Rehber Henüz Eklenmedi/);
  alt.destroy();
});
