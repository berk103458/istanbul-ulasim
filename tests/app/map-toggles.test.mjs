import assert from "node:assert/strict";
import test from "node:test";

import { createSettings, setTogglePressed } from "../../src/app/settings.js";
import { KV } from "../../src/core/storage.js";
import { getLang, setLang } from "../../src/i18n/index.js";
import { createAppStore } from "../../src/state/store.js";

function fakeButton() {
  const classes = new Set();
  const attrs = new Map();
  const listeners = {};
  return {
    classes,
    attrs,
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => attrs.get(k) ?? null,
    addEventListener: (type, fn) => { listeners[type] = fn; },
    click: () => listeners.click(),
  };
}

function setup(t) {
  const trafik = fakeButton();
  const ispark = fakeButton();
  const elements = { "#trafikBtn": trafik, "#isparkBtn": ispark };
  const localStorage = Object.create({
    getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; },
    setItem(key, value) { this[key] = String(value); },
    removeItem(key) { delete this[key]; },
  });
  const globals = {
    indexedDB: undefined,
    localStorage,
    document: {
      documentElement: { style: {} },
      querySelector: (selector) => elements[selector] ?? null,
      querySelectorAll: () => [],
      addEventListener() {},
    },
  };
  const lang = getLang();
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  t.after(() => setLang(lang));
  const log = [];
  const layer = (name) => ({ clearLayers: () => log.push(`${name}:clear`) });
  const mc = {
    trafikYukle: () => log.push("trafik:load"),
    isparkYukle: () => log.push("ispark:load"),
    trafikBilgiYaz() {},
    isparkBilgiYaz() {},
    trafikKatmani: layer("trafik"),
    isparkKatmani: layer("ispark"),
  };
  const store = createAppStore();
  return { trafik, ispark, mc, store, log, settings: createSettings(store, mc) };
}

test("setTogglePressed keeps the aktif class and aria-pressed in step", () => {
  const button = fakeButton();
  setTogglePressed(button, true);
  assert.ok(button.classes.has("aktif"));
  assert.equal(button.attrs.get("aria-pressed"), "true");
  setTogglePressed(button, false);
  assert.ok(!button.classes.has("aktif"));
  assert.equal(button.attrs.get("aria-pressed"), "false");
  setTogglePressed(button, undefined);
  assert.equal(button.attrs.get("aria-pressed"), "false", "always an explicit true/false");
  assert.doesNotThrow(() => setTogglePressed(null, true));
});

test("traffic and İSPARK buttons announce their state on bind and on click", (t) => {
  const { trafik, ispark, settings, store, log } = setup(t);
  settings.bind();
  assert.equal(trafik.attrs.get("aria-pressed"), "false");
  assert.equal(ispark.attrs.get("aria-pressed"), "false");

  trafik.click();
  assert.equal(store.get().trafik, true);
  assert.equal(trafik.attrs.get("aria-pressed"), "true");
  assert.ok(trafik.classes.has("aktif"));
  assert.equal(ispark.attrs.get("aria-pressed"), "false", "the other toggle is untouched");

  ispark.click();
  assert.equal(ispark.attrs.get("aria-pressed"), "true");
  assert.ok(ispark.classes.has("aktif"));

  trafik.click();
  ispark.click();
  assert.equal(trafik.attrs.get("aria-pressed"), "false");
  assert.equal(ispark.attrs.get("aria-pressed"), "false");
  assert.ok(!trafik.classes.has("aktif") && !ispark.classes.has("aktif"));
  assert.deepEqual(log, ["trafik:load", "ispark:load", "trafik:clear", "ispark:clear"]);
});

test("startup restore applies the saved layer state to aria-pressed", async (t) => {
  const { trafik, ispark, settings, log } = setup(t);
  await KV.set("trafik", true);
  await KV.set("ispark", false);
  settings.bind();
  await settings.restore();
  assert.equal(trafik.attrs.get("aria-pressed"), "true");
  assert.ok(trafik.classes.has("aktif"));
  assert.equal(ispark.attrs.get("aria-pressed"), "false");
  assert.ok(!ispark.classes.has("aktif"));
  assert.deepEqual(log, ["trafik:load"]);
});
