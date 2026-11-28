import assert from "node:assert/strict";
import { test } from "node:test";
import { createAppearance } from "../../src/app/appearance.js";
import {
  createPwaInstall,
  IOS_INSTALL_DISMISSED_KEY,
  isIosSafari,
  isStandaloneDisplay,
  requestPersistentStorage,
  syncThemeMeta,
  THEME_CHROME,
} from "../../src/app/pwa.js";
import { setLang } from "../../src/i18n/index.js";
import { createAppStore } from "../../src/state/store.js";

const IOS_SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const IOS_CHROME_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0.0.0 Mobile/15E148 Safari/604.1";
const ANDROID_CHROME_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function createFakeMeta(attrs) {
  const data = new Map(Object.entries(attrs));
  return {
    getAttribute(name) {
      return data.get(name) ?? null;
    },
    setAttribute(name, value) {
      data.set(name, String(value));
    },
  };
}

function createFakeDoc() {
  const lightThemeMeta = createFakeMeta({
    name: "theme-color",
    media: "(prefers-color-scheme: light)",
    content: "#fcfdfd",
  });
  const darkThemeMeta = createFakeMeta({
    name: "theme-color",
    media: "(prefers-color-scheme: dark)",
    content: "#111b27",
  });
  const statusBarMeta = createFakeMeta({
    name: "apple-mobile-web-app-status-bar-style",
    content: "default",
  });
  const removed = [];
  const doc = {
    documentElement: { dataset: {} },
    querySelectorAll(selector) {
      if (selector === 'meta[name="theme-color"]') return [lightThemeMeta, darkThemeMeta];
      return [];
    },
    querySelector(selector) {
      if (selector === 'meta[name="apple-mobile-web-app-status-bar-style"]') return statusBarMeta;
      if (selector.startsWith("#pwa")) {
        return { remove: () => removed.push(selector) };
      }
      return null;
    },
    lightThemeMeta,
    darkThemeMeta,
    statusBarMeta,
    removed,
  };
  return doc;
}

function createClickTarget(matchedSelector) {
  return {
    closest(selector) {
      return selector === matchedSelector ? { id: selector.slice(1) } : null;
    },
  };
}

function createWin({ standalone = false, native = false, protocol = "https:", hostname = "istanbul-ulasim.pages.dev" } = {}) {
  const target = new EventTarget();
  return Object.assign(target, {
    location: { protocol, hostname, reload() {} },
    matchMedia(query) {
      return { matches: query === "(display-mode: standalone)" ? standalone : false };
    },
    Capacitor: native ? { isNativePlatform: () => true } : undefined,
  });
}

test("isIosSafari and isStandaloneDisplay accurately identify iOS Safari non-standalone sessions", () => {
  assert.equal(isIosSafari({ userAgent: IOS_SAFARI_UA }), true);
  assert.equal(isIosSafari({ userAgent: IPAD_DESKTOP_UA, maxTouchPoints: 5 }), true);
  assert.equal(isIosSafari({ userAgent: IPAD_DESKTOP_UA, maxTouchPoints: 0 }), false);
  assert.equal(isIosSafari({ userAgent: IOS_CHROME_UA }), false);
  assert.equal(isIosSafari({ userAgent: ANDROID_CHROME_UA }), false);
  assert.equal(isIosSafari({ userAgent: "" }), false);

  assert.equal(isStandaloneDisplay(createWin({ standalone: false }), { standalone: false }), false);
  assert.equal(isStandaloneDisplay(createWin({ standalone: true }), { standalone: false }), true);
  assert.equal(isStandaloneDisplay(createWin({ standalone: false }), { standalone: true }), true);
  assert.equal(isStandaloneDisplay(createWin({ native: true }), { standalone: false }), true);
});

test("iOS Safari install hint banner renders in TR/EN, hides in standalone/non-iOS, and persists dismissal", (t) => {
  t.after(() => setLang("tr"));
  const storage = createMemoryStorage();
  const doc = createFakeDoc();
  const state = { sekme: "yakin", yigin: [] };

  const pwa = createPwaInstall(state, {
    sayfa: () => ({ tur: state.sekme }),
    panelYenile: () => {},
    win: createWin({ standalone: false }),
    nav: { userAgent: IOS_SAFARI_UA, standalone: false },
    doc,
    storage,
  });

  setLang("tr");
  const trHtml = pwa.renderBanner();
  assert.ok(trHtml.includes('id="pwaIosBanner"'), "should render iOS banner on iOS Safari");
  assert.ok(trHtml.includes("Paylaş → Ana Ekrana Ekle"), "TR banner must explain Share -> Add to Home Screen");

  setLang("en");
  const enHtml = pwa.renderBanner();
  assert.ok(enHtml.includes("Share → Add to Home Screen"), "EN banner must explain Share -> Add to Home Screen");

  // Only shows on home tab without stack depth
  state.sekme = "rota";
  assert.equal(pwa.renderBanner(), "");
  state.sekme = "yakin";
  state.yigin = [{ tur: "hat" }];
  assert.equal(pwa.renderBanner(), "");
  state.yigin = [];

  // Dismissing persists to storage and hides across new instances
  assert.equal(pwa.handleClick(createClickTarget("#pwaIosKapatBtn")), true);
  assert.equal(storage.getItem(IOS_INSTALL_DISMISSED_KEY), "1");
  assert.deepEqual(doc.removed, ["#pwaIosBanner"]);
  assert.equal(pwa.renderBanner(), "");

  const reloadedPwa = createPwaInstall(state, {
    sayfa: () => ({ tur: "yakin" }),
    panelYenile: () => {},
    win: createWin({ standalone: false }),
    nav: { userAgent: IOS_SAFARI_UA, standalone: false },
    doc,
    storage,
  });
  assert.equal(reloadedPwa.renderBanner(), "", "dismissed preference must persist across reload");

  // Standalone iOS Safari and Android Chrome never show the iOS hint banner
  const standalonePwa = createPwaInstall(state, {
    sayfa: () => ({ tur: "yakin" }),
    panelYenile: () => {},
    win: createWin({ standalone: true }),
    nav: { userAgent: IOS_SAFARI_UA, standalone: true },
    doc,
    storage: createMemoryStorage(),
  });
  assert.equal(standalonePwa.renderBanner(), "");

  const androidPwa = createPwaInstall(state, {
    sayfa: () => ({ tur: "yakin" }),
    panelYenile: () => {},
    win: createWin({ standalone: false }),
    nav: { userAgent: ANDROID_CHROME_UA, standalone: false },
    doc,
    storage: createMemoryStorage(),
  });
  assert.equal(androidPwa.renderBanner(), "");
});

test("syncThemeMeta keeps theme-color media tags and iOS status bar style synced for themes A/B and light/dark", () => {
  const doc = createFakeDoc();

  // System mode with Theme A light: each media tag holds Theme A's corresponding color
  const aLight = syncThemeMeta({ theme: "a", colorMode: "light", modePreference: "system", doc, getComputedStyleFn: null });
  assert.deepEqual(aLight, THEME_CHROME.a.light);
  assert.equal(doc.lightThemeMeta.getAttribute("content"), "#fcfdfd");
  assert.equal(doc.darkThemeMeta.getAttribute("content"), "#111b27");
  assert.equal(doc.statusBarMeta.getAttribute("content"), "default");

  // System mode with Theme B light: dark pier masthead uses black-translucent status bar and B colors
  const bLight = syncThemeMeta({ theme: "b", colorMode: "light", modePreference: "system", doc, getComputedStyleFn: null });
  assert.deepEqual(bLight, THEME_CHROME.b.light);
  assert.equal(doc.lightThemeMeta.getAttribute("content"), "#123a47");
  assert.equal(doc.darkThemeMeta.getAttribute("content"), "#0d2028");
  assert.equal(doc.statusBarMeta.getAttribute("content"), "black-translucent");

  // Explicit dark override sets both media tags to the active dark color
  const aDark = syncThemeMeta({ theme: "a", colorMode: "dark", modePreference: "dark", doc, getComputedStyleFn: null });
  assert.deepEqual(aDark, THEME_CHROME.a.dark);
  assert.equal(doc.lightThemeMeta.getAttribute("content"), "#111b27");
  assert.equal(doc.darkThemeMeta.getAttribute("content"), "#111b27");
  assert.equal(doc.statusBarMeta.getAttribute("content"), "black-translucent");

  // Explicit Theme B dark
  const bDark = syncThemeMeta({ theme: "b", colorMode: "dark", modePreference: "dark", doc, getComputedStyleFn: null });
  assert.deepEqual(bDark, THEME_CHROME.b.dark);
  assert.equal(doc.lightThemeMeta.getAttribute("content"), "#0d2028");
  assert.equal(doc.darkThemeMeta.getAttribute("content"), "#0d2028");
  assert.equal(doc.statusBarMeta.getAttribute("content"), "black-translucent");

  // Integration with createAppearance store changes
  const store = createAppStore();
  const systemDark = Object.assign(new EventTarget(), { matches: false });
  const appearance = createAppearance(store, {
    root: doc.documentElement,
    systemDark,
    onChange(change) {
      syncThemeMeta({
        theme: change.theme,
        colorMode: change.colorMode,
        modePreference: store.get().theme,
        doc,
        getComputedStyleFn: null,
      });
    },
  });

  appearance.select("b");
  assert.equal(doc.lightThemeMeta.getAttribute("content"), "#123a47");
  assert.equal(doc.statusBarMeta.getAttribute("content"), "black-translucent");

  appearance.select("a");
  assert.equal(doc.lightThemeMeta.getAttribute("content"), "#fcfdfd");
  assert.equal(doc.statusBarMeta.getAttribute("content"), "default");

  systemDark.matches = true;
  systemDark.dispatchEvent(new Event("change"));
  assert.equal(doc.darkThemeMeta.getAttribute("content"), "#111b27");
  assert.equal(doc.statusBarMeta.getAttribute("content"), "black-translucent");
});

test("requestPersistentStorage calls navigator.storage.persist() and handles already-persisted or missing API", async () => {
  let persistCalls = 0;
  const granted = await requestPersistentStorage({
    storage: {
      persisted: async () => false,
      persist: async () => {
        persistCalls += 1;
        return true;
      },
    },
  });
  assert.equal(granted, true);
  assert.equal(persistCalls, 1);

  let skippedCalls = 0;
  const already = await requestPersistentStorage({
    storage: {
      persisted: async () => true,
      persist: async () => {
        skippedCalls += 1;
        return true;
      },
    },
  });
  assert.equal(already, true);
  assert.equal(skippedCalls, 0);

  assert.equal(await requestPersistentStorage({}), false);
  assert.equal(
    await requestPersistentStorage({
      storage: {
        persist: async () => {
          throw new Error("denied");
        },
      },
    }),
    false
  );
});

test("service worker waiting and updatefound flow shows 'Yeni sürüm hazır — Yenile' and reloads on activation", async (t) => {
  t.after(() => setLang("tr"));
  const doc = createFakeDoc();
  const state = { sekme: "rota", yigin: [] };
  let refreshCount = 0;
  let reloadCount = 0;
  let persistCalls = 0;

  const postedMessages = [];
  const waitingWorker = {
    state: "installed",
    postMessage(msg) {
      postedMessages.push(msg);
    },
  };
  const swContainer = Object.assign(new EventTarget(), {
    controller: { state: "activated" },
    register: async () =>
      Object.assign(new EventTarget(), {
        waiting: waitingWorker,
        installing: null,
      }),
  });

  const pwa = createPwaInstall(state, {
    sayfa: () => ({ tur: state.sekme }),
    panelYenile: () => {
      refreshCount += 1;
    },
    win: createWin({ standalone: true }),
    nav: {
      userAgent: IOS_SAFARI_UA,
      standalone: true,
      serviceWorker: swContainer,
      storage: {
        persisted: async () => false,
        persist: async () => {
          persistCalls += 1;
          return true;
        },
      },
    },
    doc,
    storage: createMemoryStorage(),
    reload: () => {
      reloadCount += 1;
    },
  });

  pwa.bind();
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(persistCalls, 1, "bind() must request persistent storage");
  assert.equal(refreshCount, 1, "waiting SW must trigger panel refresh");

  setLang("tr");
  const trUpdateHtml = pwa.renderBanner();
  assert.ok(trUpdateHtml.includes('id="pwaUpdateBanner"'), "update banner must render even on non-home tabs");
  assert.ok(trUpdateHtml.includes("Yeni sürüm hazır"), "TR update banner must show ready message");
  assert.ok(trUpdateHtml.includes("Yenile"), "TR update banner must show reload button");

  setLang("en");
  const enUpdateHtml = pwa.renderBanner();
  assert.ok(enUpdateHtml.includes("New version ready"));
  assert.ok(enUpdateHtml.includes("Reload"));

  // Clicking Yenile posts SKIP_WAITING and waits for controllerchange to reload once
  assert.equal(pwa.handleClick(createClickTarget("#pwaYenileBtn")), true);
  assert.deepEqual(postedMessages, [{ type: "SKIP_WAITING" }]);
  assert.equal(reloadCount, 0);

  swContainer.dispatchEvent(new Event("controllerchange"));
  swContainer.dispatchEvent(new Event("controllerchange"));
  assert.equal(reloadCount, 1, "controllerchange must trigger reload exactly once");
});

test("service worker updatefound transition and dismiss button behave cleanly", async () => {
  const doc = createFakeDoc();
  const state = { sekme: "yakin", yigin: [] };
  let refreshCount = 0;
  let reloadCount = 0;

  const installingWorker = Object.assign(new EventTarget(), {
    state: "installing",
    postMessage() {},
  });
  const registration = Object.assign(new EventTarget(), {
    waiting: null,
    installing: null,
  });
  const swContainer = Object.assign(new EventTarget(), {
    controller: { state: "activated" },
    register: async () => registration,
  });

  const pwa = createPwaInstall(state, {
    sayfa: () => ({ tur: state.sekme }),
    panelYenile: () => {
      refreshCount += 1;
    },
    win: createWin({ standalone: true }),
    nav: {
      userAgent: ANDROID_CHROME_UA,
      serviceWorker: swContainer,
    },
    doc,
    storage: createMemoryStorage(),
    reload: () => {
      reloadCount += 1;
    },
  });

  pwa.bind();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(pwa.renderBanner(), "");

  registration.installing = installingWorker;
  registration.dispatchEvent(new Event("updatefound"));
  installingWorker.state = "installed";
  installingWorker.dispatchEvent(new Event("statechange"));

  assert.equal(refreshCount, 1);
  assert.ok(pwa.renderBanner().includes('id="pwaUpdateBanner"'));

  // Dismiss hides the update banner
  assert.equal(pwa.handleClick(createClickTarget("#pwaUpdateKapatBtn")), true);
  assert.equal(pwa.renderBanner(), "");
  assert.ok(doc.removed.includes("#pwaUpdateBanner"));

  // Unexpected controllerchange (e.g. auto-skipWaiting SW) re-surfaces the banner and clears stale waitingWorker so click reloads immediately
  swContainer.dispatchEvent(new Event("controllerchange"));
  assert.ok(pwa.renderBanner().includes('id="pwaUpdateBanner"'));
  assert.equal(pwa.handleClick(createClickTarget("#pwaYenileBtn")), true);
  assert.equal(reloadCount, 1, "click after auto controllerchange must reload directly instead of waiting on SKIP_WAITING");

  // Clear waitingWorker scenario via fresh instance receiving controllerchange directly
  let directReloads = 0;
  const sw2 = Object.assign(new EventTarget(), {
    controller: { state: "activated" },
    register: async () => Object.assign(new EventTarget(), { waiting: null, installing: null }),
  });
  const pwa2 = createPwaInstall(state, {
    sayfa: () => ({ tur: "yakin" }),
    panelYenile: () => {},
    win: createWin({ standalone: true }),
    nav: { userAgent: ANDROID_CHROME_UA, serviceWorker: sw2 },
    doc,
    storage: createMemoryStorage(),
    reload: () => {
      directReloads += 1;
    },
  });
  pwa2.bind();
  await new Promise((resolve) => setTimeout(resolve, 10));
  sw2.dispatchEvent(new Event("controllerchange"));
  assert.ok(pwa2.renderBanner().includes('id="pwaUpdateBanner"'));
  pwa2.handleClick(createClickTarget("#pwaYenileBtn"));
  assert.equal(directReloads, 1);
});

test("initial service worker install with skipWaiting/clients.claim does not falsely trigger update banner", async () => {
  const doc = createFakeDoc();
  const state = { sekme: "yakin", yigin: [] };
  const installingWorker = Object.assign(new EventTarget(), { state: "installing" });
  const registration = Object.assign(new EventTarget(), { waiting: null, installing: installingWorker });
  const swContainer = Object.assign(new EventTarget(), {
    controller: null,
    register: async () => registration,
  });

  const pwa = createPwaInstall(state, {
    sayfa: () => ({ tur: "yakin" }),
    panelYenile: () => {},
    win: createWin({ standalone: true }),
    nav: { userAgent: IOS_SAFARI_UA, standalone: true, serviceWorker: swContainer },
    doc,
    storage: createMemoryStorage(),
  });

  pwa.bind();
  await new Promise((resolve) => setTimeout(resolve, 10));

  // Simulate clients.claim() populating controller before statechange fires on first-ever visit
  swContainer.controller = { state: "activated" };
  swContainer.dispatchEvent(new Event("controllerchange"));
  installingWorker.state = "installed";
  installingWorker.dispatchEvent(new Event("statechange"));

  assert.equal(pwa.renderBanner(), "", "first-ever SW install must not show update banner");
});
