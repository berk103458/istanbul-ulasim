import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mountOfflineRailScreen } from "../../src/views/offlineRailScreen.js";

const names = ["rail-schematic", "metro-ag", "rail-exits"];
const fixtures = Object.fromEntries(names.map((name) => [
  name,
  JSON.parse(readFileSync(new URL(`../../public/data/${name}.json`, import.meta.url), "utf8")),
]));

class Element extends EventTarget {
  constructor(ownerDocument) {
    super();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parts = new Map();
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

function change(select, value) {
  select.value = value;
  select.dispatchEvent(new Event("change"));
}

test("local responses alone support exact line filtering, station selection and TR/EN", { timeout: 5_000 }, async () => {
  const screen = setup({ initialStation: 20 });
  await screen.ready;
  const { part, requests } = screen;
  assert.deepEqual(requests.map(({ name }) => name).sort(), [...names].sort());
  assert.equal(part("status").textContent, "");
  assert.equal(part("station").value, "node:yenikapi");
  assert.match(part("guide").html, /Resmi Aktarmalar/);
  assert.match(part("guide").html, /data-missing-guide="exits"/);

  change(part("line"), "M2");
  assert.equal(part("station").value, "node:yenikapi");
  assert.deepEqual(new Set([...part("map").html.matchAll(/data-line="([^"]+)"/g)].map(([, code]) => code)), new Set(["M2"]));
  assert.ok(part("station").children.slice(1).every(({ value }) =>
    fixtures["rail-schematic"].nodes.find(({ id }) => id === value).lines.includes("M2")));

  change(part("station"), "node:taksim");
  assert.match(part("guide").html, /data-station-node="node:taksim"/);
  assert.match(part("selection").textContent, /Taksim/);

  screen.setLanguage("en");
  assert.equal(screen.root.lang, "en");
  assert.equal(part("line").value, "M2");
  assert.equal(part("station").value, "node:taksim");
  assert.match(part("guide").html, /Official Transfers/);
  assert.match(part("map").html, /Zoom in schematic/);
  assert.equal(requests.length, 3);

  change(part("line"), "M4");
  assert.equal(part("station").value, "");
  assert.equal(part("guide").textContent, "Choose a station");
  screen.destroy();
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
      "rail-exits": () => { throw new TypeError("offline"); },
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
  assert.equal(part("station").value, "node:yenikapi");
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
  change(part("station"), "node:yenikapi");
  assert.match(part("guide").html, /data-missing-guide="wagons"/);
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
  assert.match(html, /data-missing-guide="exits"/);
  assert.match(html, /data-missing-guide="wagons"/);
  screen.destroy();
});

test("destroy aborts pending local reads and prevents a late render", { timeout: 5_000 }, async () => {
  let finish;
  const screen = setup({
    replies: { "rail-schematic": () => new Promise((resolve) => { finish = resolve; }) },
  });
  screen.destroy();
  assert.ok(screen.requests.every(({ signal }) => signal.aborted));
  finish(Response.json(fixtures["rail-schematic"]));
  await screen.ready;
  assert.equal(screen.root.removed, true);
  assert.equal(screen.part("content").hidden, true);
});
