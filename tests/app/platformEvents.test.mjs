import assert from "node:assert/strict";
import test, { mock } from "node:test";

// @capacitor/app tamamen stub'lanır; testler App proxy'sine bağlı değildir.
const appStub = {
  addListenerCalls: [],
  exitAppCalls: 0,
  addListener(...args) {
    appStub.addListenerCalls.push(args);
    return Promise.resolve({ remove: async () => {} });
  },
  exitApp() { appStub.exitAppCalls += 1; },
  reset() { appStub.addListenerCalls = []; appStub.exitAppCalls = 0; },
};

mock.module("@capacitor/app", { namedExports: { App: appStub } });

const { bindPlatformEvents } = await import("../../src/app/platformEvents.js");

function makeWindow(platform) {
  const listeners = {};
  return {
    Capacitor: {
      getPlatform: () => platform,
      isNativePlatform: () => platform === "android" || platform === "ios",
    },
    addEventListener: (type, cb) => { listeners[type] = cb; },
    __listeners: listeners,
  };
}

function baseArgs() {
  return {
    getModalInstance: () => null,
    hasHistory: () => false,
    geri: () => {},
    panelKonum: () => "normal",
    panelAyarla: () => {},
  };
}

function withWindow(platform, fn) {
  const originalWindow = globalThis.window;
  globalThis.window = makeWindow(platform);
  appStub.reset();
  try {
    fn(globalThis.window);
  } finally {
    globalThis.window = originalWindow;
  }
}

test("iOS native: App.backButton listener is not registered", () => {
  withWindow("ios", (win) => {
    bindPlatformEvents(baseArgs());
    assert.equal(appStub.addListenerCalls.filter((a) => a[0] === "backButton").length, 0,
      "iOS must not call App.addListener('backButton', ...)");
    assert.equal(appStub.exitAppCalls, 0, "iOS must not call App.exitApp");
    assert.ok(win.__listeners.popstate, "popstate stays wired");
  });
});

test("iOS native: exitApp is never called", () => {
  withWindow("ios", (win) => {
    bindPlatformEvents(baseArgs());
    win.__listeners.popstate?.();
    assert.equal(appStub.exitAppCalls, 0);
    assert.equal(appStub.addListenerCalls.length, 0, "iOS must not call App.addListener at all");
  });
});

test("Android native: backButton listener is registered and exitApp used as before", () => {
  withWindow("android", () => {
    bindPlatformEvents(baseArgs());
    const backButton = appStub.addListenerCalls.find((a) => a[0] === "backButton");
    assert.ok(backButton, "Android must register App.backButton");
    backButton[1](); // no modal, no history, not expanded -> App.exitApp()
    assert.equal(appStub.exitAppCalls, 1, "Android keeps App.exitApp fallback");
  });
});

test("Android native: backButton closes modal / shrinks panel / navigates before exitApp", () => {
  withWindow("android", () => {
    let closed = 0;
    let panelSet = null;
    let geriCount = 0;
    let modalOpen = true;
    let panelState = "genis";
    const args = {
      getModalInstance: () => (modalOpen ? { isOpen: () => true, close: () => { closed += 1; modalOpen = false; } } : null),
      hasHistory: () => true,
      geri: () => { geriCount += 1; },
      panelKonum: () => panelState,
      panelAyarla: (v) => { panelSet = v; panelState = v; },
    };
    bindPlatformEvents(args);
    const backButton = appStub.addListenerCalls.find((a) => a[0] === "backButton")[1];

    backButton(); // modal open
    assert.equal(closed, 1);
    assert.equal(appStub.exitAppCalls, 0);

    backButton(); // panel genis
    assert.equal(panelSet, "normal");
    assert.equal(appStub.exitAppCalls, 0);

    backButton(); // hasHistory
    assert.equal(geriCount, 1);
    assert.equal(appStub.exitAppCalls, 0);
  });
});

test("Android native: with no history the back button returns to Ana first, then exits; web back is unchanged", () => {
  withWindow("android", (win) => {
    let sekme = "duraklar";
    const anayaDon = () => {
      if (sekme === "yakin") return false;
      sekme = "yakin";
      return true;
    };
    bindPlatformEvents({ ...baseArgs(), anayaDon });
    const backButton = appStub.addListenerCalls.find((a) => a[0] === "backButton")[1];
    win.__listeners.popstate();
    assert.equal(sekme, "duraklar", "browser back does not switch tabs");
    backButton();
    assert.equal(sekme, "yakin");
    assert.equal(appStub.exitAppCalls, 0);
    backButton();
    assert.equal(appStub.exitAppCalls, 1);
  });
});
