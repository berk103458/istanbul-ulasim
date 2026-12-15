// Faz 6B — Canlı Yolculuk & İniş Alarmı Paneli birim ve etkileşim testleri
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { describe } from "node:test";
import { fileURLToPath } from "node:url";

import { Bridge } from "../../src/core/bridge.js";
import { JourneyEngine } from "../../src/engines/journeyEngine.js";
import { getLang, setLang } from "../../src/i18n/index.js";
import {
  convertRouteToJourneyLegs,
  createJourneyPanel,
  createJourneyPanelModel,
  describeJourneyError,
  renderJourneyPanelHTML,
} from "../../src/ui/journeyPanel.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../..");

// ---- Minimal DOM test harness (matches tests/app/* conventions without external deps) ----

const VOID_TAGS = new Set(["input", "br", "hr", "img", "meta", "link", "source"]);

function decodeEntities(str) {
  return String(str ?? "")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function parseAttributes(raw) {
  const attrs = new Map();
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(raw))) {
    attrs.set(
      m[1].toLowerCase(),
      m[2] != null ? decodeEntities(m[2]) : m[3] != null ? decodeEntities(m[3]) : m[4] != null ? decodeEntities(m[4]) : ""
    );
  }
  return attrs;
}

function parseSelectorPart(part) {
  const tokens = { tag: null, id: null, classes: [], attrs: [] };
  let rest = part.trim();
  const tagM = /^[a-z0-9-]+/i.exec(rest);
  if (tagM) {
    tokens.tag = tagM[0].toUpperCase();
    rest = rest.slice(tagM[0].length);
  }
  rest = rest.replace(/\[([^=\]]+)(?:="([^"]*)")?\]/g, (_, name, val) => {
    tokens.attrs.push({ name: name.toLowerCase(), value: val });
    return "";
  });
  const idM = /#([a-zA-Z0-9_-]+)/.exec(rest);
  if (idM) {
    tokens.id = idM[1];
    rest = rest.replace(idM[0], "");
  }
  for (const clsM of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) tokens.classes.push(clsM[1]);
  return tokens;
}

function matchesSimple(el, part) {
  const tk = parseSelectorPart(part);
  if (tk.tag && el.tagName !== tk.tag) return false;
  if (tk.id && el.id !== tk.id) return false;
  for (const cls of tk.classes) {
    if (!el.classList.contains(cls)) return false;
  }
  for (const a of tk.attrs) {
    if (!el.hasAttribute(a.name)) return false;
    if (a.value !== undefined && el.getAttribute(a.name) !== a.value) return false;
  }
  return true;
}

function matchesSelector(el, selector) {
  for (const branch of selector.split(",").map((s) => s.trim()).filter(Boolean)) {
    const chain = branch.split(/\s+/).filter(Boolean);
    if (!chain.length) continue;
    if (!matchesSimple(el, chain[chain.length - 1])) continue;
    let cur = el.parentNode;
    let idx = chain.length - 2;
    while (idx >= 0 && cur) {
      if (matchesSimple(cur, chain[idx])) idx--;
      cur = cur.parentNode;
    }
    if (idx < 0) return true;
  }
  return false;
}

function createFakeEnv() {
  const docListeners = new Map();
  const winListeners = new Map();
  let activeElement = null;
  let visibilityState = "visible";

  class FakeElement {
    constructor(tagName, attrs = new Map()) {
      this.tagName = tagName.toUpperCase();
      this._attrs = new Map(attrs);
      this.children = [];
      this.parentNode = null;
      this._listeners = new Map();
      this._text = "";
      this.isConnected = true;
      this.classList = {
        contains: (c) => this.className.split(/\s+/).filter(Boolean).includes(c),
        add: (...cs) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cs) set.add(c);
          this.className = [...set].join(" ");
        },
        remove: (...cs) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cs) set.delete(c);
          this.className = [...set].join(" ");
        },
      };
    }

    get id() {
      return this._attrs.get("id") || "";
    }

    get className() {
      return this._attrs.get("class") || "";
    }

    set className(val) {
      this._attrs.set("class", String(val || ""));
    }

    get disabled() {
      return this._attrs.has("disabled");
    }

    set disabled(val) {
      if (val) this._attrs.set("disabled", "");
      else this._attrs.delete("disabled");
    }

    getAttribute(name) {
      const key = String(name).toLowerCase();
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }

    setAttribute(name, val) {
      this._attrs.set(String(name).toLowerCase(), String(val));
    }

    hasAttribute(name) {
      return this._attrs.has(String(name).toLowerCase());
    }

    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    get textContent() {
      if (!this.children.length) return this._text;
      return this.children.map((c) => c.textContent).join("");
    }

    set textContent(val) {
      this.children = [];
      this._text = String(val ?? "");
    }

    set innerHTML(html) {
      this.children = [];
      this._text = "";
      const stack = [this];
      const tokenRe = /(<\/?[a-zA-Z0-9-]+(?:\s[^<>]*)?\/?>)|([^<]+)/g;
      let m;
      while ((m = tokenRe.exec(String(html ?? "")))) {
        const current = stack[stack.length - 1];
        if (m[2] !== undefined) {
          const txt = decodeEntities(m[2]);
          if (txt) {
            const textNode = new FakeElement("#TEXT");
            textNode._text = txt;
            current.appendChild(textNode);
          }
          continue;
        }
        const tag = m[1];
        if (tag.startsWith("</")) {
          if (stack.length > 1) stack.pop();
          continue;
        }
        const openM = /^<([a-zA-Z0-9-]+)([\s\S]*?)(\/?)>$/.exec(tag);
        if (!openM) continue;
        const name = openM[1].toLowerCase();
        const attrs = parseAttributes(openM[2]);
        const selfClose = openM[3] === "/" || VOID_TAGS.has(name);
        const node = new FakeElement(name, attrs);
        current.appendChild(node);
        if (!selfClose) stack.push(node);
      }
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.tagName !== "#TEXT") {
            if (matchesSelector(child, selector)) out.push(child);
            walk(child);
          }
        }
      };
      walk(this);
      return out;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    closest(selector) {
      let cur = this;
      while (cur && cur.tagName !== "#TEXT") {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    addEventListener(type, fn) {
      const set = this._listeners.get(type) || new Set();
      set.add(fn);
      this._listeners.set(type, set);
    }

    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }

    dispatchEvent(event) {
      const ev = {
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...event,
        target: event.target || this,
      };
      let cur = this;
      while (cur) {
        const list = [...(cur._listeners.get(ev.type) || [])];
        for (const fn of list) fn(ev);
        cur = cur.parentNode;
      }
      return !ev.defaultPrevented;
    }

    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: "click", target: this });
    }

    focus() {
      activeElement = this;
    }
  }

  const fakeDocument = {
    get activeElement() {
      return activeElement;
    },
    get visibilityState() {
      return visibilityState;
    },
    setVisibility(next) {
      visibilityState = next;
      const list = [...(docListeners.get("visibilitychange") || [])];
      for (const fn of list) fn({ type: "visibilitychange" });
    },
    addEventListener(type, fn) {
      const set = docListeners.get(type) || new Set();
      set.add(fn);
      docListeners.set(type, set);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    listenerCount(type) {
      return docListeners.get(type)?.size || 0;
    },
  };

  const fakeWindow = {
    addEventListener(type, fn) {
      const set = winListeners.get(type) || new Set();
      set.add(fn);
      winListeners.set(type, set);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchFocus() {
      const list = [...(winListeners.get("focus") || [])];
      for (const fn of list) fn({ type: "focus" });
    },
    listenerCount(type) {
      return winListeners.get(type)?.size || 0;
    },
  };

  const container = new FakeElement("div", new Map([["id", "journeySlot"]]));
  return { fakeDocument, fakeWindow, container, FakeElement };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMockBridge(initialState = null) {
  let state = initialState || {
    status: "idle",
    reason: null,
    gpsStatus: null,
    gpsAgeMs: null,
    progress: null,
    alarm: null,
    lastAlarm: null,
  };
  const listeners = new Set();
  const calls = { start: [], getState: 0, cancel: 0, addListener: 0, removeListener: 0 };

  let startImpl = async ({ legs }) => {
    state = {
      journeyId: 1,
      status: "active",
      gpsStatus: "waiting",
      gpsAgeMs: null,
      progress: {
        legIndex: 0,
        legKind: legs[0].kind,
        source: "unavailable",
        confirmedStopIndex: null,
        destination: legs[0].stops[legs[0].stops.length - 1],
        nextStop: null,
        remainingStops: null,
        remainingMeters: null,
      },
      alarm: null,
      lastAlarm: null,
    };
    return state;
  };

  let getStateImpl = async () => state;
  let cancelImpl = async () => {
    state = {
      status: "cancelled",
      reason: null,
      gpsStatus: null,
      gpsAgeMs: null,
      progress: null,
      alarm: null,
      lastAlarm: null,
    };
    return state;
  };
  let onStateImpl = async (listener) => {
    listeners.add(listener);
    return {
      remove: async () => {
        calls.removeListener++;
        listeners.delete(listener);
      },
    };
  };

  return {
    calls,
    get listenerCount() {
      return listeners.size;
    },
    setState(next) {
      state = next;
    },
    setStartImpl(fn) {
      startImpl = fn;
    },
    setGetStateImpl(fn) {
      getStateImpl = fn;
    },
    setCancelImpl(fn) {
      cancelImpl = fn;
    },
    setOnStateImpl(fn) {
      onStateImpl = fn;
    },
    emit(next) {
      state = { ...next, alarm: null };
      for (const fn of [...listeners]) fn(next);
    },
    async startJourney(args) {
      calls.start.push(args);
      return startImpl(args);
    },
    async getJourneyState() {
      calls.getState++;
      return getStateImpl();
    },
    async cancelJourney() {
      calls.cancel++;
      return cancelImpl();
    },
    async onJourneyState(listener) {
      calls.addListener++;
      return onStateImpl(listener);
    },
  };
}

function createSampleRoute() {
  return {
    kalkis: 600,
    varis: 616,
    sure: 16,
    yurumeM: 220,
    aktarma: 0,
    bacaklar: [
      {
        tur: "yuru",
        m: 220,
        kalkis: 600,
        varis: 603,
        from: { ad: "Konumum", lat: 40.998, lon: 29.0 },
        to: { ad: "Durak A", lat: 41.0, lon: 29.0 },
      },
      {
        tur: "metro",
        hat: "M2",
        renk: "#16a34a",
        desen: 0,
        i: 0,
        j: 3,
        kalkis: 604,
        varis: 616,
        durakSayisi: 3,
        from: { ad: "Durak A", lat: 41.0, lon: 29.0, istId: "ST_A" },
        to: { ad: "Durak D", lat: 41.018, lon: 29.0, istId: "ST_D" },
        yol: [
          [41.0, 29.0],
          [41.006, 29.0],
          [41.012, 29.0],
          [41.018, 29.0],
        ],
        durakAdlari: ["Durak A", "Durak B", "Durak C", "Durak D"],
      },
    ],
  };
}

// ---- Tests ----

describe("convertRouteToJourneyLegs (pure converter & JourneyEngine contract)", () => {
  test("converts graph route legs cleanly and produces JourneyEngine-compatible legs", () => {
    const route = createSampleRoute();
    const graph = {
      desenler: [{ t: [0, 3, 7, 12] }],
    };
    const res = convertRouteToJourneyLegs(route, { graph, alertStops: 2 });
    assert.equal(res.ok, true);
    assert.equal(res.alertStops, 2);
    assert.equal(res.legs.length, 2);
    assert.equal(res.legs[0].kind, "walk");
    assert.equal(res.legs[1].kind, "transit");
    assert.equal(res.legs[1].stops.length, 4);
    assert.deepEqual(res.legs[1].stops.map((s) => s.name), ["Durak A", "Durak B", "Durak C", "Durak D"]);
    assert.deepEqual(res.legs[1].segmentDurationsMs, [180_000, 240_000, 300_000]);
    assert.equal(res.hasTiming, true);

    // Feed directly into JourneyEngine to guarantee strict contract compatibility
    const engine = JourneyEngine.start(res.legs, { nowMs: 1_000, alertStops: res.alertStops });
    const snap = engine.updatePosition({ lat: 40.998, lon: 29.0, timestamp: 1_000, accuracy: 8 }, 1_000);
    assert.equal(snap.status, "active");
    assert.equal(snap.progress.legKind, "walk");
  });

  test("omits degenerate zero-distance same-stop walk transfer and deduplicates identical adjacent stops", () => {
    const route = {
      bacaklar: [
        {
          tur: "otobus",
          hat: "500T",
          kalkis: 600,
          varis: 610,
          yol: [
            [41.0, 29.0],
            [41.0, 29.0],
            [41.01, 29.0],
          ],
          durakAdlari: ["Başlangıç", "Başlangıç Tekrar", "Aktarma Durağı"],
          durakKodlari: ["101", "101B", "102"],
        },
        {
          tur: "yuru",
          m: 0,
          kalkis: 610,
          varis: 610,
          from: { ad: "Aktarma Durağı", lat: 41.01, lon: 29.0 },
          to: { ad: "Aktarma Durağı", lat: 41.01, lon: 29.0 },
        },
        {
          tur: "vapur",
          hat: "Kadıköy - Karaköy",
          from: { ad: "Kadıköy", lat: 41.01, lon: 29.0 },
          to: { ad: "Karaköy", lat: 41.022, lon: 28.975 },
          durakSayisi: 1,
        },
      ],
    };

    const res = convertRouteToJourneyLegs(route);
    assert.equal(res.ok, true);
    assert.equal(res.legs.length, 2);
    assert.equal(res.legs[0].stops.length, 2);
    assert.equal(res.legs[0].segmentDurationsMs.length, 1);
    assert.equal(res.legs[1].segmentDurationsMs, undefined); // no kalkis/varis -> GPS-only leg
    assert.doesNotThrow(() => JourneyEngine.start(res.legs, { nowMs: 1_000, alertStops: 1 }));
  });

  test("rejects missing route, invalid route, missing intermediate stop coordinates, bad coords, and invalid alertStops", () => {
    assert.equal(convertRouteToJourneyLegs(null).reason, "missing-route");
    assert.equal(convertRouteToJourneyLegs({ bacaklar: [] }).reason, "missing-route");
    assert.equal(convertRouteToJourneyLegs({ gecersiz: "Sefer bitti", bacaklar: [] }).reason, "invalid-route");
    assert.equal(convertRouteToJourneyLegs(createSampleRoute(), { alertStops: 3 }).reason, "invalid-alert-stops");

    // Transitous multi-stop leg without per-stop coordinates must be rejected so alarm does not fire at boarding
    const transitousMultiStop = {
      bacaklar: [
        {
          tur: "otobus",
          hat: "15F",
          kaynak: "transitous",
          from: { ad: "A", lat: 41.0, lon: 29.0 },
          to: { ad: "D", lat: 41.03, lon: 29.0 },
          durakSayisi: 4,
          araDuraklar: ["B", "C"],
          yol: [[41.0, 29.0], [41.005, 29.0], [41.01, 29.0], [41.03, 29.0]],
        },
      ],
    };
    const multiRes = convertRouteToJourneyLegs(transitousMultiStop);
    assert.equal(multiRes.ok, false);
    assert.equal(multiRes.reason, "missing-stop-coordinates");

    // Out-of-range coordinate
    const badCoords = {
      bacaklar: [
        {
          tur: "yuru",
          from: { ad: "A", lat: 95, lon: 29.0 },
          to: { ad: "B", lat: 41.01, lon: 29.0 },
        },
      ],
    };
    assert.equal(convertRouteToJourneyLegs(badCoords).ok, false);
  });
});

describe("createJourneyPanel — visible start, permissions, non-Android & missing input", () => {
  test("never calls Bridge.startJourney automatically on mount, setRoute, refresh, or resume; requires visible user action", async () => {
    const env = createFakeEnv();
    const bridge = createMockBridge();
    const panel = createJourneyPanel({
      route: createSampleRoute(),
      bridge,
      document: env.fakeDocument,
      window: env.fakeWindow,
      lang: "tr",
    });

    await panel.mount(env.container);
    panel.setRoute(createSampleRoute());
    await panel.refresh();
    env.fakeDocument.setVisibility("visible");
    env.fakeWindow.dispatchFocus();
    assert.equal(bridge.calls.start.length, 0);

    // Hidden document blocks start even if button clicked
    env.fakeDocument.setVisibility("hidden");
    env.container.querySelector('[data-jp-action="start"]').click();
    assert.equal(bridge.calls.start.length, 0);
    assert.equal(env.container.querySelector("[data-jp-notice]")?.getAttribute("data-reason"), "foreground-required");

    // Visible user click starts journey with selected alertStops
    env.fakeDocument.setVisibility("visible");
    env.container.querySelector('[data-jp-alert-stops="2"]').click();
    env.container.querySelector('[data-jp-action="start"]').click();
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(bridge.calls.start.length, 1);
    assert.equal(bridge.calls.start[0].alertStops, 2);
    assert.equal(bridge.calls.start[0].legs.length, 2);
    assert.equal(env.container.querySelector("[data-journey-panel]")?.getAttribute("data-status"), "active");

    panel.destroy();
  });

  test("handles location and notification permission denials cleanly in TR and EN", async () => {
    const reasons = [
      "location-permission-denied",
      "precise-location-required",
      "location-disabled",
      "notification-permission-denied",
      "notifications-disabled",
      "alarm-channel-disabled",
    ];

    for (const reason of reasons) {
      const env = createFakeEnv();
      const bridge = createMockBridge();
      bridge.setStartImpl(async () => ({
        status: "failed",
        reason,
        gpsStatus: null,
        gpsAgeMs: null,
        progress: null,
        alarm: null,
        lastAlarm: null,
      }));

      const panel = createJourneyPanel({
        route: createSampleRoute(),
        bridge,
        document: env.fakeDocument,
        window: env.fakeWindow,
        lang: "tr",
      });
      await panel.mount(env.container);

      env.container.querySelector('[data-jp-action="start"]').click();
      await new Promise((r) => setTimeout(r, 0));

      const noticeTr = env.container.querySelector("[data-jp-notice]");
      assert.equal(noticeTr?.getAttribute("role"), "alert");
      assert.equal(noticeTr?.getAttribute("data-reason"), reason);
      assert.ok(noticeTr.textContent.includes(describeJourneyError(reason, "tr")));
      // Start button remains enabled to retry after granting permission
      assert.equal(env.container.querySelector('[data-jp-action="start"]').disabled, false);

      panel.setLang("en");
      const noticeEn = env.container.querySelector("[data-jp-notice]");
      assert.ok(noticeEn.textContent.includes(describeJourneyError(reason, "en")));
      assert.notEqual(describeJourneyError(reason, "tr"), describeJourneyError(reason, "en"));

      panel.destroy();
    }
  });

  test("handles missing route data by disabling start and never calling Bridge.startJourney", async () => {
    const env = createFakeEnv();
    const bridge = createMockBridge();
    const panel = createJourneyPanel({
      route: null,
      bridge,
      document: env.fakeDocument,
      window: env.fakeWindow,
      lang: "tr",
    });
    await panel.mount(env.container);

    const startBtn = env.container.querySelector('[data-jp-action="start"]');
    assert.equal(startBtn.disabled, true);
    assert.equal(env.container.querySelector("[data-jp-notice]")?.getAttribute("data-reason"), "missing-route");
    startBtn.click();
    assert.equal(bridge.calls.start.length, 0);

    panel.destroy();
  });

  test("handles non-Android environment using real Bridge fallback without calling startJourney", async () => {
    const env = createFakeEnv();
    const panel = createJourneyPanel({
      route: createSampleRoute(),
      bridge: Bridge, // real Bridge in Node returns status: "unsupported"
      document: env.fakeDocument,
      window: env.fakeWindow,
      lang: "tr",
    });
    await panel.mount(env.container);

    const root = env.container.querySelector("[data-journey-panel]");
    assert.equal(root.getAttribute("data-status"), "unsupported");
    assert.equal(env.container.querySelector('[data-jp-action="start"]'), null);
    assert.equal(env.container.querySelector('[data-jp-action="cancel"]'), null);
    assert.ok(env.container.textContent.includes("Android"));

    panel.setLang("en");
    assert.ok(env.container.textContent.includes("only available in the Android app"));

    panel.destroy();
  });
});

describe("createJourneyPanel — GPS/estimated progress, no alarm duplication, arrival & cancel", () => {
  test("renders live GPS, estimated tunnel progress, passive alarm without duplicating notifications, and arrival", async () => {
    const env = createFakeEnv();
    const bridge = createMockBridge();

    // Guard against any JS-side alarm duplication (Notification / vibrate)
    const origNotification = globalThis.Notification;
    const origNavigator = globalThis.navigator;
    let duplicatedNotifications = 0;
    let duplicatedVibrations = 0;
    globalThis.Notification = function ForbiddenNotification() {
      duplicatedNotifications++;
      throw new Error("Native alarm must not be duplicated via Web Notification API");
    };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        vibrate() {
          duplicatedVibrations++;
          throw new Error("Native alarm must not be duplicated via navigator.vibrate");
        },
      },
    });

    try {
      const panel = createJourneyPanel({
        route: createSampleRoute(),
        bridge,
        document: env.fakeDocument,
        window: env.fakeWindow,
        lang: "tr",
      });
      await panel.mount(env.container);

      env.container.querySelector('[data-jp-action="start"]').click();
      await new Promise((r) => setTimeout(r, 0));

      // 1. Fresh GPS fix on transit leg (legIndex 1)
      bridge.emit({
        journeyId: 1,
        status: "active",
        gpsStatus: "fresh",
        gpsAgeMs: 2_400,
        progress: {
          legIndex: 1,
          legKind: "transit",
          source: "gps",
          confirmedStopIndex: 1,
          destination: { id: "ST_D", name: "Durak D", lat: 41.018, lon: 29.0 },
          nextStop: { id: null, name: "Durak C", lat: 41.012, lon: 29.0 },
          remainingStops: 2,
          remainingMeters: 1340,
        },
        alarm: null,
        lastAlarm: null,
      });

      assert.equal(env.container.querySelector("[data-jp-source-badge]").textContent, "Canlı GPS");
      const legTitle = env.container.querySelector("[data-jp-leg-title]");
      // Hat rozeti başta, ardından bacak başlığı ("M2 Bacak 1/2 · Metro").
      assert.match(legTitle.textContent, /^M2 .*· Metro$/);
      assert.equal(legTitle.querySelector(".rozet")?.textContent, "M2");
      assert.equal(env.container.querySelector("[data-jp-remaining-stops]").textContent, "2 durak");
      assert.equal(env.container.querySelector("[data-jp-remaining-distance]").textContent, "1.3 km");
      assert.equal(env.container.querySelector("[data-jp-next-stop]").textContent, "Durak C");
      assert.equal(env.container.querySelector("[data-jp-destination]").textContent, "Durak D");
      assert.ok(env.container.querySelector("[data-jp-gps-age]").textContent.includes("2 sn önce"));

      // 2. Tunnel estimated progress + native alight alarm event (must NOT duplicate notification/vibrate)
      const alarmPayload = {
        type: "alight",
        legIndex: 1,
        destination: { id: "ST_D", name: "Durak D", lat: 41.018, lon: 29.0 },
        source: "estimated",
      };
      bridge.emit({
        journeyId: 1,
        status: "active",
        gpsStatus: "stale",
        gpsAgeMs: 65_000,
        progress: {
          legIndex: 1,
          legKind: "transit",
          source: "estimated",
          confirmedStopIndex: 1,
          destination: { id: "ST_D", name: "Durak D", lat: 41.018, lon: 29.0 },
          nextStop: { id: "ST_D", name: "Durak D", lat: 41.018, lon: 29.0 },
          remainingStops: 1,
          remainingMeters: 420,
        },
        alarm: alarmPayload,
        lastAlarm: alarmPayload,
      });

      assert.equal(duplicatedNotifications, 0);
      assert.equal(duplicatedVibrations, 0);
      assert.equal(env.container.querySelector("[data-jp-source-badge]").textContent, "Tahmini İlerleme");
      assert.equal(env.container.querySelector("[data-jp-progress]").getAttribute("data-source"), "estimated");
      assert.equal(env.container.querySelector("[data-jp-confirmed-stop]").textContent, "Durak B");
      assert.equal(env.container.querySelector("[data-jp-remaining-distance]").textContent, "420 m");
      const alarmEl = env.container.querySelector("[data-jp-alarm]");
      assert.ok(alarmEl);
      assert.ok(alarmEl.textContent.includes("Durak D"));
      assert.ok(alarmEl.textContent.includes("Tahmini"));

      // 3. Arrival (completed)
      bridge.emit({
        journeyId: 1,
        status: "completed",
        gpsStatus: null,
        gpsAgeMs: null,
        progress: null,
        alarm: null,
        lastAlarm: alarmPayload,
      });

      assert.equal(env.container.querySelector("[data-journey-panel]").getAttribute("data-status"), "completed");
      assert.ok(env.container.querySelector("[data-jp-notice]").textContent.includes("Hedefinize ulaştınız"));
      assert.equal(env.container.querySelector('[data-jp-action="cancel"]'), null);
      assert.equal(env.container.querySelector('[data-jp-action="start"]').disabled, false);

      panel.destroy();
    } finally {
      if (origNotification === undefined) delete globalThis.Notification;
      else globalThis.Notification = origNotification;
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: origNavigator });
    }
  });

  test("handles off-route GPS, stale GPS without timing, and hides stale previous-leg alarm after leg transition", async () => {
    const env = createFakeEnv();
    const bridge = createMockBridge();
    const panel = createJourneyPanel({
      route: createSampleRoute(),
      bridge,
      document: env.fakeDocument,
      window: env.fakeWindow,
      lang: "tr",
    });
    await panel.mount(env.container);

    // Active off-route state with previous leg's lastAlarm (legIndex 0 while currently on legIndex 1)
    bridge.emit({
      journeyId: 7,
      status: "active",
      gpsStatus: "off-route",
      gpsAgeMs: 4_000,
      progress: {
        legIndex: 1,
        legKind: "transit",
        source: "unavailable",
        confirmedStopIndex: 0,
        destination: { id: "ST_D", name: "Durak D", lat: 41.018, lon: 29.0 },
        nextStop: null,
        remainingStops: null,
        remainingMeters: null,
      },
      alarm: null,
      lastAlarm: {
        type: "alight",
        legIndex: 0,
        destination: { id: "ST_A", name: "Durak A", lat: 41.0, lon: 29.0 },
        source: "gps",
      },
    });

    assert.equal(env.container.querySelector("[data-jp-source-badge]").textContent, "Rota Dışı");
    assert.equal(env.container.querySelector("[data-jp-alarm]"), null);
    assert.equal(env.container.querySelector("[data-jp-progress-note]"), null, "açıklama notu yok");

    // Stale GPS without timing leaves progress unavailable
    bridge.emit({
      journeyId: 7,
      status: "active",
      gpsStatus: "stale",
      gpsAgeMs: 90_000,
      progress: {
        legIndex: 1,
        legKind: "transit",
        source: "unavailable",
        confirmedStopIndex: 0,
        destination: { id: "ST_D", name: "Durak D", lat: 41.018, lon: 29.0 },
        nextStop: null,
        remainingStops: null,
        remainingMeters: null,
      },
      alarm: null,
      lastAlarm: null,
    });

    assert.equal(env.container.querySelector("[data-jp-source-badge]").textContent, "GPS Sinyali Yok");
    assert.equal(env.container.querySelector("[data-jp-progress-note]"), null);

    panel.destroy();
  });
});

describe("createJourneyPanel — resume sync, race conditions & listener cleanup", () => {
  test("syncs updated state on app return (visibilitychange, focus, Capacitor appStateChange) and coalesces calls", async () => {
    const env = createFakeEnv();
    const bridge = createMockBridge({
      journeyId: 4,
      status: "active",
      gpsStatus: "waiting",
      gpsAgeMs: null,
      progress: {
        legIndex: 0,
        legKind: "transit",
        source: "unavailable",
        confirmedStopIndex: null,
        destination: { id: "D", name: "Yenikapı", lat: 41.0, lon: 28.95 },
        nextStop: null,
        remainingStops: null,
        remainingMeters: null,
      },
      alarm: null,
      lastAlarm: null,
    });

    let appStateCb = null;
    let appListenerRemoved = 0;
    const mockAppPlugin = {
      async addListener(event, cb) {
        assert.equal(event, "appStateChange");
        appStateCb = cb;
        return {
          remove: async () => {
            appListenerRemoved++;
            appStateCb = null;
          },
        };
      },
    };

    const panel = createJourneyPanel({
      route: createSampleRoute(),
      bridge,
      appPlugin: mockAppPlugin,
      document: env.fakeDocument,
      window: env.fakeWindow,
      lang: "tr",
    });
    await panel.mount(env.container);
    assert.equal(env.container.querySelector("[data-journey-panel]").getAttribute("data-status"), "active");
    assert.equal(bridge.calls.getState, 1);

    // Simulate user cancelling from Android notification while app was backgrounded
    const syncGate = deferred();
    bridge.setGetStateImpl(() => syncGate.promise);

    env.fakeDocument.setVisibility("visible");
    env.fakeWindow.dispatchFocus();
    appStateCb({ isActive: true });

    // All three simultaneous resume signals must coalesce into a single getJourneyState call
    assert.equal(bridge.calls.getState, 2);

    syncGate.resolve({
      journeyId: 4,
      status: "cancelled",
      gpsStatus: null,
      gpsAgeMs: null,
      progress: null,
      alarm: null,
      lastAlarm: null,
    });
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(env.container.querySelector("[data-journey-panel]").getAttribute("data-status"), "cancelled");
    assert.ok(env.container.querySelector("[data-jp-notice]").textContent.includes("iptal edildi"));

    panel.destroy();
    assert.equal(appListenerRemoved, 1);
  });

  test("prevents double-start, prevents double-cancel, and allows cancel during pending start", async () => {
    const env = createFakeEnv();
    const bridge = createMockBridge();
    const startGate = deferred();
    const cancelGate = deferred();

    bridge.setStartImpl(() => startGate.promise);
    bridge.setCancelImpl(() => cancelGate.promise);

    const panel = createJourneyPanel({
      route: createSampleRoute(),
      bridge,
      document: env.fakeDocument,
      window: env.fakeWindow,
      lang: "tr",
    });
    await panel.mount(env.container);

    // Double-click Start rapidly
    const startBtn = env.container.querySelector('[data-jp-action="start"]');
    startBtn.click();
    env.container.querySelector('[data-jp-action="start"]')?.click();
    assert.equal(bridge.calls.start.length, 1);
    assert.equal(env.container.querySelector("[data-journey-panel]").getAttribute("data-status"), "starting");

    // Resume from permission dialog while start is in flight must not clobber starting state
    env.fakeDocument.setVisibility("visible");
    assert.equal(bridge.calls.getState, 1); // initial mount sync only

    // Cancel while start is still pending (e.g. during permission prompt), clicked twice rapidly
    const cancelBtn = env.container.querySelector('[data-jp-action="cancel"]');
    assert.ok(cancelBtn);
    cancelBtn.click();
    env.container.querySelector('[data-jp-action="cancel"]')?.click();
    assert.equal(bridge.calls.cancel, 1);

    // Even if startJourney resolves late with stale "active", cancel supersedes it
    startGate.resolve({
      journeyId: 9,
      status: "active",
      gpsStatus: "waiting",
      gpsAgeMs: null,
      progress: {
        legIndex: 0,
        legKind: "walk",
        source: "unavailable",
        confirmedStopIndex: null,
        destination: { id: null, name: "Durak A", lat: 41.0, lon: 29.0 },
        nextStop: null,
        remainingStops: null,
        remainingMeters: null,
      },
      alarm: null,
      lastAlarm: null,
    });
    cancelGate.resolve({
      status: "cancelled",
      gpsStatus: null,
      gpsAgeMs: null,
      progress: null,
      alarm: null,
      lastAlarm: null,
    });
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(env.container.querySelector("[data-journey-panel]").getAttribute("data-status"), "cancelled");
    panel.destroy();
  });

  test("does not let stale getJourneyState or startJourney return overwrite newer live onJourneyState event", async () => {
    const env = createFakeEnv();
    const bridge = createMockBridge();
    const initSyncGate = deferred();
    bridge.setGetStateImpl(() => initSyncGate.promise);

    const panel = createJourneyPanel({
      route: createSampleRoute(),
      bridge,
      document: env.fakeDocument,
      window: env.fakeWindow,
      lang: "tr",
    });

    const mountPromise = panel.mount(env.container);
    await new Promise((r) => setTimeout(r, 0));

    // Live active GPS event arrives BEFORE initial getJourneyState resolves
    bridge.emit({
      journeyId: 5,
      status: "active",
      gpsStatus: "fresh",
      gpsAgeMs: 1_000,
      progress: {
        legIndex: 0,
        legKind: "transit",
        source: "gps",
        confirmedStopIndex: 0,
        destination: { id: "D", name: "Taksim", lat: 41.037, lon: 28.985 },
        nextStop: { id: "B", name: "Şişhane", lat: 41.028, lon: 28.974 },
        remainingStops: 2,
        remainingMeters: 900,
      },
      alarm: null,
      lastAlarm: null,
    });

    // Now stale initial getJourneyState resolves with "idle"
    initSyncGate.resolve({
      status: "idle",
      gpsStatus: null,
      gpsAgeMs: null,
      progress: null,
      alarm: null,
      lastAlarm: null,
    });
    await mountPromise;

    // Live active state must be preserved
    assert.equal(env.container.querySelector("[data-journey-panel]").getAttribute("data-status"), "active");
    assert.equal(env.container.querySelector("[data-jp-next-stop]").textContent, "Şişhane");
    panel.destroy();
  });

  test("cleans up all listeners on destroy, including async onJourneyState handle resolving after destroy", async () => {
    const env = createFakeEnv();
    const bridge = createMockBridge();
    const listenerGate = deferred();
    let removedLate = 0;

    bridge.setOnStateImpl(async () => {
      await listenerGate.promise;
      return {
        remove: async () => {
          removedLate++;
        },
      };
    });

    const panel = createJourneyPanel({
      route: createSampleRoute(),
      bridge,
      document: env.fakeDocument,
      window: env.fakeWindow,
      lang: "tr",
    });

    const mountPromise = panel.mount(env.container);
    // Destroy BEFORE onJourneyState promise even resolves
    panel.destroy();
    panel.destroy(); // idempotent

    assert.equal(env.fakeDocument.listenerCount("visibilitychange"), 0);
    assert.equal(env.fakeWindow.listenerCount("focus"), 0);
    assert.equal(env.container.innerHTML || env.container.textContent, "");

    listenerGate.resolve();
    await mountPromise;
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(removedLate, 1);
  });

  test("syncs active journey when startJourney returns journey-already-active and keeps mount idempotent", async () => {
    const env = createFakeEnv();
    const bridge = createMockBridge();
    bridge.setStartImpl(async () => ({
      status: "failed",
      reason: "journey-already-active",
      gpsStatus: null,
      gpsAgeMs: null,
      progress: null,
      alarm: null,
      lastAlarm: null,
    }));

    const panel = createJourneyPanel({
      route: createSampleRoute(),
      bridge,
      document: env.fakeDocument,
      window: env.fakeWindow,
      lang: "tr",
    });

    await panel.mount(env.container);
    await panel.mount(env.container); // idempotent re-mount on same container must not duplicate click listeners

    // Now native side has an active journey that our UI hasn't synced yet
    bridge.setState({
      journeyId: 12,
      status: "active",
      gpsStatus: "waiting",
      gpsAgeMs: null,
      progress: {
        legIndex: 0,
        legKind: "transit",
        source: "unavailable",
        confirmedStopIndex: null,
        destination: { id: "KDK", name: "Kadıköy", lat: 40.99, lon: 29.02 },
        nextStop: null,
        remainingStops: null,
        remainingMeters: null,
      },
      alarm: null,
      lastAlarm: null,
    });

    env.container.querySelector('[data-jp-action="start"]').click();
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(bridge.calls.start.length, 1);
    assert.equal(env.container.querySelector("[data-journey-panel]").getAttribute("data-status"), "active");
    assert.equal(env.container.querySelector("[data-jp-destination]").textContent, "Kadıköy");

    panel.destroy();
  });
});

describe("createJourneyPanel — TR/EN i18n, keyboard access & standalone stylesheet", () => {
  test("reads language from src/i18n/index.js and switches cleanly between TR and EN", async () => {
    const prevLang = getLang();
    try {
      setLang("tr");
      const env = createFakeEnv();
      const bridge = createMockBridge();
      const panel = createJourneyPanel({
        route: createSampleRoute(),
        bridge,
        document: env.fakeDocument,
        window: env.fakeWindow,
      });
      await panel.mount(env.container);
      assert.ok(env.container.textContent.includes("Canlı Yolculuk"));
      assert.ok(env.container.textContent.includes("Yolculuğu Başlat"));
      assert.ok(env.container.textContent.includes("1 durak önce"));

      setLang("en");
      panel.render();
      assert.ok(env.container.textContent.includes("Live Journey"));
      assert.ok(env.container.textContent.includes("Start Journey"));
      assert.ok(env.container.textContent.includes("1 stop before"));

      panel.destroy();
    } finally {
      setLang(prevLang);
    }
  });

  test("leg title renders a line badge even when the leg has no colour, and plain text without a line", () => {
    const state = (legIndex) => ({
      status: "active",
      gpsStatus: "ok",
      gpsAgeMs: 1000,
      progress: { legIndex, legKind: "transit", source: "gps", remainingStops: 1, remainingMeters: 100 },
    });
    const legMeta = [
      { kind: "transit", mode: "otobus", line: "500T", color: null, toName: "X", stopNames: [] },
      { kind: "transit", mode: "vapur", line: "Kadıköy - Karaköy", color: null, toName: "Y", stopNames: [] },
    ];
    const bus = renderJourneyPanelHTML(createJourneyPanelModel({ state: state(0), legMeta, lang: "tr" }));
    assert.match(bus, /data-jp-leg-title><span class="rozet" style="--line-color:var\(--vurgu\);--line-ink:var\(--vurgu-yazi\)">500T<\/span> Bacak 1\/2 · Otobüs<\/span>/);
    const ferry = renderJourneyPanelHTML(createJourneyPanelModel({ state: state(1), legMeta, lang: "tr" }));
    assert.match(ferry, /data-jp-leg-title>Bacak 2\/2 · Vapur<\/span>/);
  });

  test("alight alarm is one labelled segmented control built from shared components", async () => {
    const env = createFakeEnv();
    const bridge = createMockBridge();
    const panel = createJourneyPanel({
      route: createSampleRoute(),
      bridge,
      document: env.fakeDocument,
      window: env.fakeWindow,
      lang: "tr",
    });
    await panel.mount(env.container);

    const group = env.container.querySelector("[data-jp-threshold-group]");
    assert.equal(group.getAttribute("role"), "group");
    const labelId = group.getAttribute("aria-labelledby");
    assert.ok(labelId);
    const label = env.container.querySelectorAll("span").find((el) => el.id === labelId);
    assert.equal(label?.textContent, "İnmeden önce haber ver");

    const segments = group.querySelectorAll("[data-jp-alert-stops]");
    assert.deepEqual(segments.map((el) => el.tagName), ["BUTTON", "BUTTON"]);
    // Varsayılan: 2 durak önce.
    assert.deepEqual(segments.map((el) => el.getAttribute("aria-pressed")), ["false", "true"]);
    assert.ok(segments.every((el) => el.getAttribute("type") === "button" && el.classList.contains("cip")));

    segments[0].click();
    const after = env.container.querySelectorAll("[data-jp-alert-stops]");
    assert.deepEqual(after.map((el) => el.getAttribute("aria-pressed")), ["true", "false"]);
    assert.equal(panel.getState().alertStops, 1);

    // Açıklama metni yok; yalnız seçim düğmeleri.
    assert.equal(env.container.querySelector("[data-jp-alert-help]"), null);

    // Ortak bileşen sınıfları: durum rozeti ve eylem düğmeleri.
    assert.ok(env.container.querySelector("[data-jp-status-badge]").children[0].classList.contains("durum-rozet"));
    const startBtn = env.container.querySelector('[data-jp-action="start"]');
    assert.ok(startBtn.classList.contains("btn") && startBtn.classList.contains("birincil"));
    assert.equal(startBtn.getAttribute("aria-busy"), "false");

    panel.destroy();
  });

  test("supports keyboard navigation (ArrowRight/Left, Enter/Space) and preserves focus across GPS updates", async () => {
    const env = createFakeEnv();
    const bridge = createMockBridge();
    const panel = createJourneyPanel({
      route: createSampleRoute(),
      bridge,
      document: env.fakeDocument,
      window: env.fakeWindow,
      lang: "en",
    });
    await panel.mount(env.container);

    // Switch 1 -> 2 stops using ArrowRight
    const chip1 = env.container.querySelector('[data-jp-alert-stops="1"]');
    chip1.focus();
    chip1.dispatchEvent({ type: "keydown", key: "ArrowRight" });
    assert.equal(panel.getState().alertStops, 2);
    assert.equal(env.fakeDocument.activeElement?.getAttribute("data-jp-alert-stops"), "2");

    // Switch back 2 -> 1 using Home, then 1 -> 2 using End
    env.fakeDocument.activeElement.dispatchEvent({ type: "keydown", key: "Home" });
    assert.equal(panel.getState().alertStops, 1);
    env.fakeDocument.activeElement.dispatchEvent({ type: "keydown", key: "End" });
    assert.equal(panel.getState().alertStops, 2);

    // Activate Start using Enter key (repeat ignored)
    const startBtn = env.container.querySelector('[data-jp-action="start"]');
    startBtn.focus();
    startBtn.dispatchEvent({ type: "keydown", key: "Enter", repeat: true });
    assert.equal(bridge.calls.start.length, 0);

    startBtn.dispatchEvent({ type: "keydown", key: "Enter", repeat: false });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(bridge.calls.start.length, 1);
    assert.equal(bridge.calls.start[0].alertStops, 2);

    // Focus transitions to Cancel button and stays there across live GPS re-renders
    assert.equal(env.fakeDocument.activeElement?.getAttribute("data-jp-action"), "cancel");
    bridge.emit({
      journeyId: 1,
      status: "active",
      gpsStatus: "fresh",
      gpsAgeMs: 1_500,
      progress: {
        legIndex: 1,
        legKind: "transit",
        source: "gps",
        confirmedStopIndex: 0,
        destination: { id: "ST_D", name: "Durak D", lat: 41.018, lon: 29.0 },
        nextStop: { id: null, name: "Durak B", lat: 41.006, lon: 29.0 },
        remainingStops: 3,
        remainingMeters: 2000,
      },
      alarm: null,
      lastAlarm: null,
    });
    assert.equal(env.fakeDocument.activeElement?.getAttribute("data-jp-action"), "cancel");

    // Cancel via Space key
    env.fakeDocument.activeElement.dispatchEvent({ type: "keydown", key: " ", repeat: false });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(bridge.calls.cancel, 1);
    assert.equal(env.container.querySelector("[data-journey-panel]").getAttribute("data-status"), "cancelled");

    panel.destroy();
  });

  test("module-specific stylesheet defines panel classes, focus-visible outlines, and reduced motion rules", () => {
    const css = readFileSync(path.join(rootDir, "src/styles/journeyPanel.css"), "utf8");
    assert.ok(css.includes(".jp-panel"));
    assert.ok(css.includes(".jp-progress--estimated"));
    assert.ok(css.includes(".jp-notice--alarm"));
    assert.ok(css.includes(":focus-visible"));
    assert.ok(css.includes("prefers-reduced-motion"));
  });
});

test("Bindim: etkin yolculukta her hat için adım; binilen işaretli, sıradaki bindim düğmeli", async () => {
  const { createJourneyPanelModel, renderJourneyPanelHTML } = await import("../../src/ui/journeyPanel.js");
  const legMeta = [
    { kind: "walk", mode: "yuru", line: "", fromName: "Ev", toName: "Durak A", stopNames: ["Ev", "Durak A"] },
    { kind: "transit", mode: "otobus", line: "14ŞB", color: "#c00", fromName: "Durak A", toName: "Durak C", stopNames: ["A", "B", "C"] },
    { kind: "transit", mode: "otobus", line: "15F", color: "#00c", fromName: "Durak C", toName: "Durak D", stopNames: ["C", "D"] },
  ];
  const state = {
    status: "active",
    gpsStatus: "waiting",
    gpsAgeMs: 1000,
    progress: { legIndex: 1, legKind: "transit", source: "estimated", remainingStops: 2, remainingMeters: 1600, destination: { name: "Durak C" } },
    boardedLegs: [1],
  };
  const model = createJourneyPanelModel({ state, legMeta, lang: "tr" });
  assert.deepEqual(model.legSteps.map((s) => [s.line, s.state]), [["14ŞB", "boarded"], ["15F", "pending"]]);
  const html = renderJourneyPanelHTML(model);
  assert.match(html, /data-jp-steps/);
  assert.match(html, /Bindin/);
  assert.match(html, /data-jp-board="2"/, "ikinci otobüs için Bindim düğmesi");
  assert.doesNotMatch(html, /data-jp-board="1"/, "binilen hat için düğme yok");

  const sonra = createJourneyPanelModel({
    state: { ...state, progress: { ...state.progress, legIndex: 2 }, boardedLegs: [1, 2] },
    legMeta,
    lang: "tr",
  });
  assert.deepEqual(sonra.legSteps.map((s) => s.state), ["done", "boarded"]);
  // Etkin değilken adım listesi yok.
  assert.equal(createJourneyPanelModel({ state: { status: "idle" }, legMeta, lang: "tr" }).legSteps, null);
});

test("Bindim düğmesi köprüdeki boardJourneyLeg'i çağırır ve binilen hattı işaretler", async () => {
  const env = createFakeEnv();
  const bridge = createMockBridge();
  const boardCalls = [];
  bridge.boardJourneyLeg = async (legIndex) => {
    boardCalls.push(legIndex);
    const st = await bridge.getJourneyState();
    return { ...st, status: "active", progress: { ...st.progress, legIndex, legKind: "transit" }, boardedLegs: [legIndex] };
  };
  const panel = createJourneyPanel({ route: createSampleRoute(), bridge, document: env.fakeDocument, window: env.fakeWindow, lang: "tr" });
  await panel.mount(env.container);
  await panel.refresh();
  env.fakeDocument.setVisibility("visible");
  env.container.querySelector('[data-jp-action="start"]').click();
  await new Promise((r) => setTimeout(r, 0));
  const btn = env.container.querySelector("[data-jp-board]");
  assert.ok(btn, "etkin yolculukta Bindim düğmesi var");
  const legIndex = Number(btn.getAttribute("data-jp-board"));
  btn.click();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(boardCalls, [legIndex]);
  assert.ok(env.container.querySelector(`[data-jp-step="${legIndex}"]`), "adım satırı");
  assert.equal(env.container.querySelector(`[data-jp-board="${legIndex}"]`), null, "binilen hattın düğmesi kalktı");
  panel.destroy();
});


test("Canlı bilgi: durakta iri durak adı, sıradaki durak, iniş/varış, araç ve aktarma gösterilir", async () => {
  const { buildLiveView } = await import("../../src/ui/journeyPanel.js");
  const lv = buildLiveView({
    burada: { tip: "at", stop: "Kadıköy", next: "Söğütlüçeşme" },
    inis: { dk: 12, saat: new Date(2026, 0, 1, 14, 32).getTime() },
    varis: { dk: 30, saat: new Date(2026, 0, 1, 14, 50).getTime() },
    arac: { kapino: "A-101", plaka: "34 AB 123", hiz: 24 },
    aktarma: { line: "500T", stop: "Zincirlikuyu", yurumeDk: 3, otobusDk: 18, durum: "yetisir", mode: "otobus" },
    yaklasiyor: 2,
  }, "tr");
  assert.equal(lv.now.title, "Kadıköy");
  assert.equal(lv.now.sub, "Sıradaki durak: Söğütlüçeşme");
  assert.deepEqual(lv.metrics.map((x) => x.value), ["~12 dk · 14:32", "~30 dk · 14:50"]);
  assert.equal(lv.vehicle.value, "A-101 · 34 AB 123 · 24 km/sa");
  assert.equal(lv.transfer.detail, "3 dk yürüyüş · araç ~18 dk sonra");
  assert.equal(lv.transfer.verdict, "Yetişirsin");
  assert.equal(lv.soon, "2 durak sonra ineceksin");

  const off = buildLiveView({ burada: { tip: "next", stop: "X" }, disarida: { hedef: "Zincirlikuyu", aktarma: true, metre: 450, dk: 6 } }, "tr");
  assert.match(off.off.text, /Zincirlikuyu: 450 m · ~6 dk yürüyüş/);
});

test("Rotadan çıkınca yalnız yürüme kartı ve varış kalır", async () => {
  const { buildLiveView } = await import("../../src/ui/journeyPanel.js");
  const lv = buildLiveView({
    burada: { tip: "next", stop: "X" },
    inis: { dk: 7, saat: 0 },
    varis: { dk: 21, saat: 0 },
    disarida: { hedef: "Zincirlikuyu", aktarma: false, metre: 300, dk: 4 },
  }, "tr");
  assert.equal(lv.now, null);
  assert.equal(lv.metrics.length, 1);
  assert.equal(lv.metrics[0].key, "Varış");
  assert.match(lv.off.text, /^Varış Zincirlikuyu: 300 m/);
});
