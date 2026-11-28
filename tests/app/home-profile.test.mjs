import assert from "node:assert/strict";
import { test } from "node:test";
import { bindHomeProfile } from "../../src/app/viewEvents.js";
import { createSavedPlaces } from "../../src/core/savedPlaces.js";
import { createAppStore } from "../../src/state/store.js";

function profileHarness() {
  const store = createAppStore();
  const avatar = {};
  const button = Object.assign(new EventTarget(), {
    dataset: {},
    querySelector: () => avatar,
    setAttribute(name, value) { this[name] = value; },
  });
  const user = { email: "beril@example.test" };
  const saved = createSavedPlaces(store, {
    storage: { get: () => null, set: () => true },
    request: async (path) => {
      if (path === "/auth/login") return { token: "test-token", user };
      if (path === "/places") return { version: 0, places: [] };
      assert.equal(path, "/auth/logout");
    },
  });
  const opened = [];
  bindHomeProfile(button, store, () => opened.push(saved.user));
  return { avatar, button, opened, saved, user };
}

test("the guest profile has a sign-in label and opens the shared account entry", async () => {
  const { avatar, button, opened, saved } = profileHarness();
  await saved.restore();
  assert.equal(button.dataset.account, "false");
  assert.equal(button["aria-label"], "Giriş / Kayıt");
  assert.equal(avatar.textContent, "");
  button.dispatchEvent(new Event("click"));
  assert.deepEqual(opened, [undefined]);
});

test("the signed-in profile shows the account initial until sign-out", async () => {
  const { avatar, button, opened, saved, user } = profileHarness();
  await saved.login({});
  assert.equal(button.dataset.account, "true");
  assert.equal(button["aria-label"], "Hesap");
  assert.equal(avatar.textContent, "B");
  button.dispatchEvent(new Event("click"));
  assert.deepEqual(opened, [user]);
  await saved.logout();
  assert.equal(button.dataset.account, "false");
  assert.equal(avatar.textContent, "");
});
