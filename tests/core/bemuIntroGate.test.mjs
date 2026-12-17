import test from "node:test";
import assert from "node:assert/strict";

import { SESSION_KEY, shouldPlayIntro } from "../../src/app/bemuIntroGate.js";

function fakeWin({ native = false, href = "https://istanbululasim.org/", storage = new Map() } = {}) {
  return {
    location: { href },
    Capacitor: native ? { isNativePlatform: () => true } : undefined,
    sessionStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, v),
    },
  };
}

test("intro web sitesinde oynamaz", () => {
  assert.equal(shouldPlayIntro(fakeWin()), false);
  assert.equal(shouldPlayIntro(undefined), false);
});

test("intro yerel uygulamada soğuk açılışta bir kez oynar", () => {
  const storage = new Map();
  assert.equal(shouldPlayIntro(fakeWin({ native: true, storage })), true);
  assert.equal(storage.get(SESSION_KEY), "1");
  // Aynı oturumda WebView yeniden yüklenirse tekrar oynamaz.
  assert.equal(shouldPlayIntro(fakeWin({ native: true, storage })), false);
});

test("test bayrağı introyu web'de de açar", () => {
  assert.equal(shouldPlayIntro(fakeWin({ href: "http://127.0.0.1:4789/?bemu-intro=1" })), true);
});

test("depolama kapalıysa yine oynar", () => {
  const win = fakeWin({ native: true });
  win.sessionStorage = {
    getItem() {
      throw new Error("kapalı");
    },
  };
  assert.equal(shouldPlayIntro(win), true);
});
