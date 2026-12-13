import assert from "node:assert/strict";
import { test } from "node:test";
import { createAppearance } from "../../src/app/appearance.js";
import { KV } from "../../src/core/storage.js";
import { createAppStore, restorePreferences } from "../../src/state/store.js";

function useLocalStorage(t) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = {
    getItem(key) { return this[key] ?? null; },
    setItem(key, value) { this[key] = value; },
    removeItem(key) { delete this[key]; },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
}

function setup(store) {
  const root = { dataset: {} };
  const systemDark = Object.assign(new EventTarget(), { matches: false });
  const notifications = [];
  const appearance = createAppearance(store, { root, systemDark, onChange: (event) => notifications.push(event) });
  return { appearance, root, systemDark, notifications };
}


test("theme switches immediately, persists across reload and cache clear, and leaves the existing color mode intact", async (t) => {
  useLocalStorage(t);
  await KV.set("theme", "dark");
  const store = createAppStore();
  const { appearance, root, systemDark, notifications } = setup(store);
  await restorePreferences(store);
  assert.deepEqual(root.dataset, { theme: "a", colorMode: "dark" });
  assert.equal(appearance.needsWelcome(), true);

  const saved = appearance.select("b");
  assert.deepEqual(root.dataset, { theme: "a", colorMode: "dark" });
  assert.equal(await saved, true);
  await KV.clearCache();

  const restored = createAppStore();
  await restorePreferences(restored);
  assert.deepEqual(restored.get().appearance, { theme: "a", onboarded: true });
  assert.equal(restored.get().theme, "dark");
  assert.equal(setup(restored).appearance.needsWelcome(), false);

  await appearance.setColorMode("system");
  assert.deepEqual(root.dataset, { theme: "a", colorMode: "light" });
  systemDark.matches = true;
  systemDark.dispatchEvent(new Event("change"));
  assert.deepEqual(notifications.at(-1), { theme: "a", colorMode: "dark", modeChanged: true });
  const count = notifications.length;
  store.set({ trafik: true });
  assert.equal(notifications.length, count);
});

test("ilk açılışta tema seçme penceresi yok; yalnız renk modu ayarlanır", async () => {
  const { readFileSync } = await import("node:fs");
  const index = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(index, /appearanceWelcome/);
  const ui = await import("../../src/ui/appearance.js");
  assert.equal("showAppearanceWelcome" in ui, false);
  assert.equal("appearanceOptions" in ui, false);
});

test("eski sürümde seçilmiş b teması yeni sabit tasarıma geçer", async (t) => {
  useLocalStorage(t);
  await KV.set("appearance", { theme: "b", onboarded: true });
  await KV.clearCache();
  const store = createAppStore();
  const { root } = setup(store);
  await restorePreferences(store);
  assert.equal(root.dataset.theme, "a");
  assert.deepEqual(store.get().appearance, { theme: "a", onboarded: true });
});
