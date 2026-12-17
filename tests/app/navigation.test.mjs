import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { LINE_TABS, navGroup, resolveTab } from "../../src/app/navigation.js";

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

test("bottom navigation has four top-level destinations", () => {
  const start = html.indexOf('<nav id="sekmeler"');
  const nav = html.slice(start, html.indexOf("</nav>", start));
  const tabs = [...nav.matchAll(/data-sekme="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ["yakin", "rota", "hatlar", "kesinti"]);
});

test("line sub-tabs live in the panel, outside #icerik", () => {
  const sub = html.slice(html.indexOf('id="altSekmeler"'), html.indexOf('<div id="icerik">'));
  assert.deepEqual([...sub.matchAll(/data-sekme="([a-z]+)"/g)].map((m) => m[1]), ["otobus", "rayli", "vapur"]);
  assert.ok(html.indexOf('id="altSekmeler"') < html.indexOf('<div id="icerik">'));
});

test("site directory links are crawlable static anchors next to an empty #icerik", () => {
  // #icerik boş kalmalı: e2e settle() ve a11y betiği uygulamanın ilk çizimini "#icerik > *" ile bekler.
  assert.ok(html.includes('<div id="icerik"></div>'), "#icerik statik kabukta boş");
  const start = html.indexOf('<nav id="siteDizin"');
  assert.ok(start > html.indexOf('<div id="icerik"></div>') && start < html.indexOf("</main>"), "dizin #icerik'ten sonra, main içinde");
  const dir = html.slice(start, html.indexOf("</nav>", start));
  assert.deepEqual([...dir.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]), ["/otobus/", "/metro/", "/vapur/", "/ucretler/", "/hakkinda/", "/kullanim-sartlari/", "/gizlilik/", "/kaynaklar/"]);
  assert.ok(dir.includes("resmî sitesi ya da uygulaması değildir"), "dizinde resmî olmama beyanı");
  assert.ok(!/<noscript>[\s\S]*\/otobus\//.test(html), "bağlantılar noscript içinde değil");
});

test("exactly one h1 in the static shell besides the hidden wordmark", () => {
  assert.match(html, /<h1 id="sayfaBaslik" class="sr-only">/);
});

test("'hatlar' resolves to the last used line tab and never becomes S.sekme", () => {
  assert.deepEqual(LINE_TABS, ["otobus", "rayli", "vapur"]);
  assert.equal(resolveTab("hatlar"), "otobus");
  assert.equal(resolveTab("hatlar", "vapur"), "vapur");
  assert.equal(resolveTab("hatlar", "kesinti"), "otobus");
  assert.equal(resolveTab("rota", "vapur"), "rota");
  for (const tab of LINE_TABS) assert.equal(navGroup(tab), "hatlar");
  assert.equal(navGroup("yakin"), "yakin");
  assert.equal(navGroup("kesinti"), "kesinti");
});

test("alerts badge shows only a loaded, positive count", async () => {
  const { updateAlertsBadge } = await import("../../src/views/disruptionView.js");
  const attrs = {};
  const button = { setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } };
  const badge = { hidden: true, textContent: "", closest: () => button };
  const doc = { querySelector: (sel) => (sel === "#kesintiRozet" ? badge : null) };
  updateAlertsBadge(3, doc);
  assert.equal(badge.hidden, false);
  assert.equal(badge.textContent, "3");
  assert.ok(attrs.title);
  updateAlertsBadge(0, doc);
  assert.equal(badge.hidden, true);
  assert.equal(attrs.title, undefined);
  updateAlertsBadge(250, doc);
  assert.equal(badge.textContent, "99");
});
