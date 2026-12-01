import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  REVEAL_MS,
  SETTLE_MS,
  SHEET_LABEL_KEYS,
  nextDetent,
  SHEET_DETENTS,
  shouldReveal,
  SIDE_PANEL_MIN_WIDTH,
  createBottomSheet,
  detentOffset,
  isSidePanel,
  legacyName,
  normalizeDetent,
  settleDetent,
} from "../../src/app/bottomSheet.js";

// Faz 4: eski spacious.css; sıradan kurallar appearance.css'in "ferah düzen" bölümünde,
// zorlamalı olanlar layout.css'in shell katmanında.
const appearanceCss = readFileSync(new URL("../../src/styles/appearance.css", import.meta.url), "utf8");
const layoutCss = readFileSync(new URL("../../src/styles/layout.css", import.meta.url), "utf8");
const themePart = appearanceCss.slice(appearanceCss.indexOf("Uygulama kabuğu — ferah düzen"));
const shellPart = layoutCss.slice(layoutCss.indexOf("@layer shell {"), layoutCss.lastIndexOf("@layer utilities {"));
const css = themePart + "\n" + shellPart;
const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
// Faz 2: boşluk/ölçü tokenları tokens.css'te tek kaynakta.
const tokensCss = readFileSync(new URL("../../src/styles/tokens.css", import.meta.url), "utf8");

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
  const panel = { classList: { contains: () => false }, getBoundingClientRect: () => ({ top: 650 }) };
  globalThis.document = { body, querySelector: (q) => (q === "#panel" ? panel : null) };
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const reveals = [];
  const mc = { map: { revealPoint: (pt, opts) => reveals.push({ pt, opts }), setViewportPadding: () => { throw new Error("padding must not be used"); } } };
  return { classes, body, storage, reveals, mc, win: { innerHeight: 844, innerWidth: 390, addEventListener() {} } };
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
  assert.match(tokensCss, /--sheet-top:\s*10dvh/);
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
  delete globalThis.document;
});

test("sheet moves with transform, not top/height", () => {
  // Faz 2: sıradan kurallar theme katmanında, eskiden !important olanlar shell katmanında.
  const movePanel = themePart.match(/body #panel,[\s\S]*?\{([\s\S]*?)\}/)[1];
  assert.match(movePanel, /transform:\s*translate3d\(0,\s*var\(--sheet-y\),\s*0\)/);
  const shellPanel = shellPart.match(/\n#panel \{([\s\S]*?)\}/)[1];
  assert.match(shellPanel, /transition:\s*transform/);
  assert.doesNotMatch(shellPanel, /transition:[^;]*\btop\b/);
  assert.match(shellPart, /#harita[\s\S]*?inset:\s*0;/);
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /!important/);
});

test("desktop and tablet (>= 900px) use a fixed left side panel", () => {
  assert.equal(SIDE_PANEL_MIN_WIDTH, 900);
  assert.equal(isSidePanel(1280), true);
  assert.equal(isSidePanel(899), false);
  const media = css.slice(css.indexOf("@media (min-width: 900px)"));
  assert.ok(media.length > 30, "side panel media query exists");
  assert.match(media, /#panel[\s\S]*?width:\s*var\(--side-w\)/);
  // Faz 4: panel sol gezinme menüsünün (--rail-w) yanında, harita panelin sağında.
  assert.match(media, /\n  #panel \{[^}]*left:\s*var\(--rail-w\);[^}]*transform:\s*none;/);
  assert.match(media, /#harita \{ left: calc\(var\(--rail-w\) \+ var\(--side-w\)\); \}/);
  assert.match(media, /--rail-w:\s*88px/);
  assert.match(media, /#tutamak\s*\{\s*display:\s*none/);
});

test("map controls are one group, locate is separate, pilot pill is hidden", () => {
  const group = html.slice(html.indexOf('class="harita-ust-sag"'), html.indexOf('class="harita-konum"'));
  for (const id of ["trafikBtn", "isparkBtn", "katmanBtn"]) assert.ok(group.includes(`id="${id}"`), id);
  assert.ok(!group.includes('id="konumBtn"'));
  assert.match(html, /class="harita-konum">\s*<button type="button" id="konumBtn"/);
  // Faz 2: shell katmanı views'tan (pilot stilleri) sonra gelir.
  assert.match(shellPart, /\.pilot-trigger\s*\{\s*display:\s*none/);
  assert.match(css, /\.harita-ust-sag button \+ button\s*\{\s*border-top/);
});

test("spacing scale: 20px edges, >=64px rows, >=44px targets, chips scroll in one row", () => {
  assert.match(tokensCss, /--edge:\s*var\(--sp-5\)/);
  assert.match(tokensCss, /--sp-5:\s*20px/);
  assert.match(css, /\.kart\.satir\s*\{[^}]*min-height:\s*64px/);
  assert.match(tokensCss, /--tap:\s*44px/);
  const chips = css.match(/\.places-shortcuts,\s*\.nearby-stops \.places-shortcuts\s*\{([^}]*)\}/)[1];
  assert.match(chips, /flex-wrap:\s*nowrap/);
  assert.match(chips, /overflow-x:\s*auto/);
  assert.match(css, /\.home-wordmark\s*\{\s*display:\s*none/);
});

test("map recentres only when settling on kapali/tam, once, with a short pan", async () => {
  assert.equal(shouldReveal("kapali"), true);
  assert.equal(shouldReveal("tam"), true);
  assert.equal(shouldReveal("yarim"), false);
  assert.equal(shouldReveal("kapali", true), false, "never on the desktop side panel");
  assert.ok(REVEAL_MS <= 200, "easeTo stays short");

  const dom = fakeDom();
  const focus = { lat: 41.03, lon: 29.17 };
  const sheet = createBottomSheet(dom.mc, { storage: dom.storage, win: dom.win, getFocus: () => focus });
  sheet.setDetent("yarim"); // from default yarim: no change
  sheet.setDetent("tam");
  sheet.setDetent("yarim"); // cancels the pending reveal: yarim never recentres
  await new Promise((r) => setTimeout(r, SETTLE_MS + 60));
  assert.equal(dom.reveals.length, 0);

  sheet.setDetent("kapali");
  sheet.setDetent("kapali"); // no-op, same detent
  await new Promise((r) => setTimeout(r, SETTLE_MS + 60));
  assert.equal(dom.reveals.length, 1);
  assert.equal(dom.reveals[0].pt, focus);
  assert.equal(dom.reveals[0].opts.bottom, 844 - 650, "visible band ends at the sheet top");
  assert.equal(dom.reveals[0].opts.duration, REVEAL_MS);

  const noFocus = createBottomSheet(dom.mc, { storage: dom.storage, win: dom.win, getFocus: () => null });
  noFocus.setDetent("tam");
  await new Promise((r) => setTimeout(r, SETTLE_MS + 60));
  assert.equal(dom.reveals.length, 1, "nothing to reveal without a location or selected stop");
  delete globalThis.document;
});

test("revealPoint pans only when the point is hidden", async () => {
  const { TransitMap } = await import("../../src/map/transitMap.js").catch(() => ({}));
  const proto = (TransitMap || Object.values(await import("../../src/map/transitMap.js")).find((v) => v?.prototype?.revealPoint))?.prototype;
  assert.ok(proto?.revealPoint, "TransitMap.revealPoint exists");
  const pans = [];
  const self = { native: { getContainer: () => ({ clientHeight: 844 }), project: ([lon]) => ({ x: 0, y: lon }), panBy: (d, o) => pans.push([d, o]) } };
  assert.equal(proto.revealPoint.call(self, { lat: 1, lon: 300 }, { top: 76, bottom: 186 }), false);
  assert.equal(pans.length, 0);
  assert.equal(proto.revealPoint.call(self, { lat: 1, lon: 760 }, { top: 76, bottom: 186, duration: 180 }), true);
  assert.equal(pans[0][1].duration, 180);
  assert.ok(pans[0][0][1] > 0, "pans the map up so the point rises above the sheet");
  assert.equal(proto.revealPoint.call(self, { lat: 1, lon: 80 }, { top: 76, bottom: 760 }), false, "band too small (tam) → no pan");
});

test("floating search bar keeps 20px side insets in both themes (shell layer beats the #harita :is() rule)", () => {
  const rule = css.match(/\nbody\[data-page="yakin"\] \.home-header\s*\{([^}]*)\}/)[1];
  assert.match(rule, /left:\s*calc\(var\(--edge\) \+ var\(--safe-left\)\);/);
  assert.match(rule, /right:\s*calc\(var\(--edge\) \+ var\(--safe-right\)\);/);
  assert.match(rule, /margin:\s*0;/);
  // appearance.css (theme) shell'den önce gelmeli ki id özgüllüğü kazanmasın.
  const order = readFileSync(new URL("../../src/styles/index.css", import.meta.url), "utf8").match(/@layer ([^;{]+);/)[1].split(/,\s*/);
  assert.ok(order.indexOf("theme") < order.indexOf("shell"));
});

// ---- Faz 4: tutamak erişilebilirliği ----

function handleDom({ t = (key) => `çeviri:${key}`, detent = null } = {}) {
  const dom = fakeDom();
  const attrs = new Map([["aria-label", "Panel yüksekliğini değiştir"]]);
  const handle = {
    attrs,
    getAttribute: (k) => attrs.get(k) ?? null,
    setAttribute: (k, v) => attrs.set(k, String(v)),
    closest: (q) => (q === "#tutamak" ? handle : null),
  };
  const listeners = {};
  const panel = {
    style: {},
    classList: { contains: () => false, add() {}, remove() {} },
    getBoundingClientRect: () => ({ top: 650 }),
    addEventListener: (type, fn) => { listeners[type] = fn; },
  };
  const calls = [];
  globalThis.document = {
    body: dom.body,
    querySelector: (q) => (q === "#panel" ? panel : q === "#tutamak" ? handle : null),
  };
  if (detent) dom.storage.setItem("iu.sheetDetent", detent);
  const sheet = createBottomSheet(dom.mc, {
    storage: dom.storage,
    win: dom.win,
    t: (key) => { calls.push(key); return t(key); },
  });
  const key = (name) => {
    const e = { key: name, target: handle, prevented: false, preventDefault() { this.prevented = true; } };
    listeners.keydown(e);
    return e;
  };
  const click = () => listeners.click({ target: handle });
  // Settling on "yarim" cancels the pending map-reveal timer before the fake DOM goes away.
  const done = () => {
    sheet.setDetent("yarim");
    delete globalThis.document;
  };
  return { ...dom, handle, attrs, listeners, sheet, calls, key, click, done };
}

test("handle exposes aria-expanded: false only when collapsed", () => {
  const dom = handleDom();
  dom.sheet.bind();
  assert.equal(dom.attrs.get("aria-expanded"), "true", "default yarim is expanded");
  dom.sheet.setDetent("kapali");
  assert.equal(dom.attrs.get("aria-expanded"), "false");
  dom.sheet.setDetent("tam");
  assert.equal(dom.attrs.get("aria-expanded"), "true");
  dom.sheet.panelAyarla("tam"); // legacy name for collapsed
  assert.equal(dom.attrs.get("aria-expanded"), "false");
  assert.equal(dom.attrs.has("aria-valuenow"), false, "stays a plain button");
  assert.equal(dom.attrs.has("role"), false);
  dom.done();
});

test("handle label names the detent through t() and changes with it", () => {
  const dom = handleDom();
  dom.sheet.bind();
  const labels = new Set();
  for (const d of ["kapali", "yarim", "tam"]) {
    dom.sheet.setDetent(d);
    assert.equal(dom.attrs.get("aria-label"), `çeviri:${SHEET_LABEL_KEYS[d]}`);
    labels.add(dom.attrs.get("aria-label"));
  }
  assert.equal(labels.size, 3);
  assert.deepEqual(Object.keys(SHEET_LABEL_KEYS), ["kapali", "yarim", "tam"]);
  for (const k of Object.values(SHEET_LABEL_KEYS)) {
    assert.match(k, /^panel\./);
    assert.ok(dom.calls.includes(k));
  }
  dom.done();
});

test("an untranslated label key keeps the static handle label", () => {
  const dom = handleDom({ t: (key) => key });
  dom.sheet.bind();
  dom.sheet.setDetent("kapali");
  assert.equal(dom.attrs.get("aria-label"), "Panel yüksekliğini değiştir");
  assert.equal(dom.attrs.get("aria-expanded"), "false");
  dom.done();
});

test("handle label is restored after the i18n layer rewrites it", () => {
  const observers = [];
  globalThis.MutationObserver = class {
    constructor(cb) { this.cb = cb; observers.push(this); }
    observe(target, options) { this.target = target; this.options = options; }
  };
  let dom;
  try {
    dom = handleDom();
    dom.sheet.bind();
    assert.equal(observers.length, 1);
    assert.equal(observers[0].target, dom.handle);
    assert.deepEqual(observers[0].options.attributeFilter, ["aria-label"]);
    dom.sheet.setDetent("tam");
    dom.handle.setAttribute("aria-label", "Toggle panel height"); // syncDomLang()
    observers[0].cb();
    assert.equal(dom.attrs.get("aria-label"), `çeviri:${SHEET_LABEL_KEYS.tam}`);
  } finally {
    delete globalThis.MutationObserver;
    dom?.done();
  }
});

test("handle keys: arrows step, Home opens fully, End collapses", () => {
  const dom = handleDom();
  dom.sheet.bind();
  assert.equal(dom.key("Home").prevented, true);
  assert.equal(dom.sheet.sheetDetent(), "tam");
  assert.equal(dom.key("End").prevented, true);
  assert.equal(dom.sheet.sheetDetent(), "kapali");
  assert.equal(dom.attrs.get("aria-expanded"), "false");
  assert.equal(dom.key("ArrowUp").prevented, true);
  assert.equal(dom.sheet.sheetDetent(), "yarim");
  dom.key("ArrowDown");
  assert.equal(dom.sheet.sheetDetent(), "kapali");
  const other = dom.key("a");
  assert.equal(other.prevented, false);
  assert.equal(dom.sheet.sheetDetent(), "kapali");
  // Keys outside the handle are ignored.
  const outside = { key: "Home", target: { closest: () => null }, preventDefault() { throw new Error("must not prevent"); } };
  dom.listeners.keydown(outside);
  assert.equal(dom.sheet.sheetDetent(), "kapali");
  dom.done();
});

test("handle click follows nextDetent, which the labels describe", () => {
  assert.equal(nextDetent("kapali"), "yarim");
  assert.equal(nextDetent("yarim"), "tam");
  assert.equal(nextDetent("tam"), "yarim");
  const dom = handleDom({ detent: "kapali" });
  dom.sheet.bind();
  assert.equal(dom.attrs.get("aria-expanded"), "false", "restored detent is announced at bind");
  dom.click();
  assert.equal(dom.sheet.sheetDetent(), "yarim");
  dom.click();
  assert.equal(dom.sheet.sheetDetent(), "tam");
  dom.click();
  assert.equal(dom.sheet.sheetDetent(), "yarim");
  dom.done();
});
