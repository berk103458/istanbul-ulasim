import assert from "node:assert/strict";
import { test } from "node:test";
import { createAppearance } from "../../src/app/appearance.js";
import { KV } from "../../src/core/storage.js";
import { createAppStore, restorePreferences } from "../../src/state/store.js";
import { showAppearanceWelcome } from "../../src/ui/appearance.js";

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

function createWelcomeDialog() {
  const input = { value: "" };
  const form = Object.assign(new EventTarget(), { elements: { namedItem: () => input } });
  const skip = new EventTarget();
  let focused = false;
  const heading = { focus: () => { focused = true; } };
  return Object.assign(new EventTarget(), {
    dataset: {},
    open: false,
    querySelector: (selector) => ({ form, ".welcome-skip": skip, h1: heading })[selector],
    showModal() { this.open = true; },
    close() { this.open = false; },
    select(theme) {
      input.value = theme;
      const radio = Object.assign(new EventTarget(), { name: "welcome-theme", value: theme });
      const event = new Event("change");
      Object.defineProperty(event, "target", { value: radio });
      form.dispatchEvent(event);
    },
    submit: () => form.dispatchEvent(new Event("submit", { cancelable: true })),
    skip: () => skip.dispatchEvent(new Event("click")),
    headingFocused: () => focused,
  });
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
  assert.deepEqual(root.dataset, { theme: "b", colorMode: "dark" });
  assert.deepEqual(notifications.at(-1), { theme: "b", colorMode: "dark", modeChanged: false });
  assert.equal(await saved, true);
  await KV.clearCache();

  const restored = createAppStore();
  await restorePreferences(restored);
  assert.deepEqual(restored.get().appearance, { theme: "b", onboarded: true });
  assert.equal(restored.get().theme, "dark");
  assert.equal(setup(restored).appearance.needsWelcome(), false);

  await appearance.setColorMode("system");
  assert.deepEqual(root.dataset, { theme: "b", colorMode: "light" });
  systemDark.matches = true;
  systemDark.dispatchEvent(new Event("change"));
  assert.deepEqual(notifications.at(-1), { theme: "b", colorMode: "dark", modeChanged: true });
  const count = notifications.length;
  store.set({ trafik: true });
  assert.equal(notifications.length, count);
});

for (const [label, finish, expected] of [
  ["B seçimi", (dialog) => { dialog.select("b"); dialog.submit(); }, "b"],
  ["seçimsiz devam", (dialog) => dialog.submit(), "a"],
  ["B önizlemesinden sonra geç", (dialog) => { dialog.select("b"); dialog.skip(); }, "a"],
  ["Escape", (dialog) => dialog.dispatchEvent(new Event("cancel", { cancelable: true })), "a"],
  ["Android geri", (_dialog, dismiss) => dismiss(), "a"],
]) {
  test(`ilk açılış: ${label}`, async (t) => {
    useLocalStorage(t);
    const store = createAppStore();
    const { appearance } = setup(store);
    const dialog = createWelcomeDialog();
    const dismiss = showAppearanceWelcome(dialog, appearance);
    assert.equal(dialog.open, true);
    assert.equal(dialog.headingFocused(), true);
    // Faz 7: ortak düğme sınıfları, iki tema seçeneği ve ipucuna bağlı seçenek grubu.
    assert.match(dialog.innerHTML, /<h1 id="appearanceWelcomeTitle">/);
    assert.match(dialog.innerHTML, /<fieldset class="appearance-options" aria-describedby="appearanceWelcomeHint">/);
    assert.equal((dialog.innerHTML.match(/type="radio" name="welcome-theme"/g) || []).length, 2);
    assert.match(dialog.innerHTML, /<button class="btn birincil" type="submit">/);
    assert.match(dialog.innerHTML, /<button class="btn hayalet welcome-skip" type="button">/);
    finish(dialog, dismiss);
    assert.equal(dialog.open, false);

    const reopened = createAppStore();
    await restorePreferences(reopened);
    assert.deepEqual(reopened.get().appearance, { theme: expected, onboarded: true });
    const nextDialog = createWelcomeDialog();
    assert.equal(showAppearanceWelcome(nextDialog, setup(reopened).appearance), undefined);
    assert.equal(nextDialog.open, false);
  });
}
