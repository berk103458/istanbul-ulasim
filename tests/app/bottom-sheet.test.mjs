import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SHEET_DETENTS,
  SIDE_PANEL_MIN_WIDTH,
  createBottomSheet,
  detentOffset,
  isSidePanel,
  legacyName,
  normalizeDetent,
  settleDetent,
} from "../../src/app/bottomSheet.js";

const css = readFileSync(new URL("../../src/styles/spacious.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

function fakeDom() {
  const classes = new Set();
  const body = {
    dataset: {},
    classList: {
      contains: (c) => classes.has(c),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      add: (c) => classes.add(c),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
    },
  };
  globalThis.document = { body, querySelector: () => null };
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const padding = [];
  const mc = { map: { setViewportPadding: (p) => padding.push(p) } };
  return { classes, body, storage, padding, mc, win: { innerHeight: 844, innerWidth: 390, addEventListener() {} } };
}

test("sheet has three detents at ~22%, ~50% and ~90%", () => {
  assert.deepEqual(Object.keys(SHEET_DETENTS), ["kapali", "yarim", "tam"]);
  assert.equal(SHEET_DETENTS.kapali, 0.22);
  assert.equal(SHEET_DETENTS.yarim, 0.5);
  assert.equal(SHEET_DETENTS.tam, 0.9);
  assert.equal(detentOffset("tam", 1000), 0);
  assert.equal(detentOffset("yarim", 1000), 400);
  assert.equal(detentOffset("kapali", 1000), 680);
});

test("CSS detent offsets match the JS detents", () => {
  assert.match(css, /--sheet-top:\s*10dvh/);
  assert.match(css, /body\s*\{\s*--sheet-y:\s*40dvh/);
  assert.match(css, /body\.genis\s*\{\s*--sheet-y:\s*0px/);
  assert.match(css, /body\.tam,[\s\S]*?--sheet-y:\s*68dvh/);
});

test("legacy names map onto detents and back", () => {
  assert.equal(normalizeDetent("normal"), "yarim");
  assert.equal(normalizeDetent("genis"), "tam");
  assert.equal(normalizeDetent("tam"), "kapali");
  assert.equal(normalizeDetent("tam", false), "tam");
  assert.equal(normalizeDetent("bogus", false), "yarim");
  assert.equal(legacyName("kapali"), "tam");
  assert.equal(legacyName("yarim"), "normal");
  assert.equal(legacyName("tam"), "genis");
});

test("drag settles on the nearest detent, flicks step one detent", () => {
  const H = 844;
  assert.equal(settleDetent("yarim", -20, H), "yarim");
  assert.equal(settleDetent("yarim", -300, H), "tam");
  assert.equal(settleDetent("yarim", 200, H), "kapali");
  assert.equal(settleDetent("tam", 700, H), "kapali");
  assert.equal(settleDetent("kapali", -40, H, -1.2), "yarim");
  assert.equal(settleDetent("tam", 40, H, 1.2), "yarim");
  assert.equal(settleDetent("kapali", 40, H, 1.2), "kapali");
});

test("sheet state drives legacy body classes and persists", async () => {
  const dom = fakeDom();
  const sheet = createBottomSheet(dom.mc, { storage: dom.storage, win: dom.win });
  sheet.setDetent("kapali");
  assert.ok(dom.classes.has("tam"));
  assert.equal(dom.body.dataset.sheet, "kapali");
  assert.equal(sheet.panelKonum(), "tam");
  sheet.setDetent("tam");
  assert.ok(dom.classes.has("genis") && !dom.classes.has("tam"));
  sheet.panelAyarla("normal");
  assert.equal(sheet.sheetDetent(), "yarim");
  assert.equal(dom.classes.size, 0);
  sheet.setDetent("tam");
  assert.equal(dom.storage.getItem("iu.sheetDetent"), "tam");
  const restored = createBottomSheet(dom.mc, { storage: dom.storage, win: dom.win });
  assert.equal(restored.sheetDetent(), "tam");
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(dom.padding.length >= 1, "map padding is updated (debounced) instead of resizing");
  assert.ok(dom.padding.length <= 2, "padding updates are debounced");
  delete globalThis.document;
});

test("sheet moves with transform, not top/height", () => {
  const panel = css.match(/body #panel,[\s\S]*?\{([\s\S]*?)\}/)[1];
  assert.match(panel, /transform:\s*translate3d\(0,\s*var\(--sheet-y\),\s*0\)/);
  assert.match(panel, /transition:\s*transform/);
  assert.doesNotMatch(panel, /transition:[^;]*\btop\b/);
  assert.match(css, /#harita[\s\S]*?inset:\s*0 !important/);
});

test("desktop and tablet (>= 900px) use a fixed left side panel", () => {
  assert.equal(SIDE_PANEL_MIN_WIDTH, 900);
  assert.equal(isSidePanel(1280), true);
  assert.equal(isSidePanel(899), false);
  const media = css.slice(css.indexOf("@media (min-width: 900px)"));
  assert.ok(media.length > 30, "side panel media query exists");
  assert.match(media, /#panel[\s\S]*?left:\s*0 !important[\s\S]*?width:\s*var\(--side-w\)[\s\S]*?transform:\s*none !important/);
  assert.match(media, /#harita[\s\S]*?left:\s*var\(--side-w\) !important/);
  assert.match(media, /#tutamak\s*\{\s*display:\s*none/);
});

test("map controls are one group, locate is separate, pilot pill is hidden", () => {
  const group = html.slice(html.indexOf('class="harita-ust-sag"'), html.indexOf('class="harita-konum"'));
  for (const id of ["trafikBtn", "isparkBtn", "katmanBtn"]) assert.ok(group.includes(`id="${id}"`), id);
  assert.ok(!group.includes('id="konumBtn"'));
  assert.match(html, /class="harita-konum">\s*<button type="button" id="konumBtn"/);
  assert.match(css, /\.pilot-trigger\s*\{\s*display:\s*none/);
  assert.match(css, /\.harita-ust-sag button \+ button\s*\{\s*border-top/);
});

test("spacing scale: 20px edges, >=64px rows, >=44px targets, chips scroll in one row", () => {
  assert.match(css, /--edge:\s*20px/);
  assert.match(css, /\.kart\.satir\s*\{[^}]*min-height:\s*64px/);
  assert.match(css, /--tap:\s*44px/);
  const chips = css.match(/\.places-shortcuts,\s*\.nearby-stops \.places-shortcuts\s*\{([^}]*)\}/)[1];
  assert.match(chips, /flex-wrap:\s*nowrap/);
  assert.match(chips, /overflow-x:\s*auto/);
  assert.match(css, /body \.home-wordmark\s*\{\s*display:\s*none/);
});
