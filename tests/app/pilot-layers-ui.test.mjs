// Faz 6C — Deniz, minibüs ve taksi dolmuş pilot harita katmanları UI ve denetleyici testleri
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { describe } from "node:test";
import { fileURLToPath } from "node:url";

import { setLang } from "../../src/i18n/index.js";
import {
  PILOT_I18N_STRINGS,
  PILOT_IBB_LICENSE_URL,
  tPilot,
} from "../../src/map/pilotLayersI18n.js";
import {
  PILOT_GEOMETRY_ONLY_CAPABILITIES,
  MAP_LEGEND_MODES,
  PILOT_LAYER_IDS,
  PILOT_LAYER_META,
  PILOT_LAYER_MIN_ZOOM,
  renderMapLegendHTML,
  clusterPilotStops,
  createPilotLayersController,
  enforceGeometryOnlyBundle,
  mapBoundsToViewBbox,
  renderPilotRoutePopupHTML,
  renderPilotSelectorHTML,
  renderPilotStatusPillHTML,
  renderPilotStopPopupHTML,
  selectVisiblePilotFeatures,
  summarizePilotLayerState,
} from "../../src/map/pilotLayersController.js";

import { MODE_TOKENS, fallbackTokens } from "../../src/map/mapTokens.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../..");

// ---------------- Lightweight DOM Harness (zero external test deps) ----------------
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

function matchesSimple(el, part) {
  let rest = part.trim();
  const attrs = [];
  const tagM = /^[a-z0-9-]+/i.exec(rest);
  let tag = null;
  if (tagM) {
    tag = tagM[0].toUpperCase();
    rest = rest.slice(tagM[0].length);
  }
  rest = rest.replace(/\[([^=\]]+)(?:="([^"]*)")?\]/g, (_, name, val) => {
    attrs.push({ name: name.toLowerCase(), value: val });
    return "";
  });
  let id = null;
  const idM = /#([a-zA-Z0-9_-]+)/.exec(rest);
  if (idM) {
    id = idM[1];
    rest = rest.replace(idM[0], "");
  }
  const classes = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((m) => m[1]);
  if (tag && el.tagName !== tag) return false;
  if (id && el.id !== id) return false;
  for (const c of classes) {
    if (!el.classList.contains(c)) return false;
  }
  for (const a of attrs) {
    if (!el.hasAttribute(a.name)) return false;
    if (a.value !== undefined && el.getAttribute(a.name) !== a.value) return false;
  }
  return true;
}

function matchesSelector(el, selector) {
  for (const branch of selector.split(",")) {
    const chain = branch.trim().split(/\s+/).filter(Boolean);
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

function createFakeDom() {
  const doc = {
    activeElement: null,
    documentElement: { lang: "tr", dataset: {} },
    querySelector: () => null,
    querySelectorAll: () => [],
  };

  class FakeElement {
    constructor(tagName) {
      this.tagName = tagName.toUpperCase();
      this.parentNode = null;
      this.children = [];
      this.attrs = new Map();
      this._text = "";
      this._listeners = new Map();
      this.classList = {
        contains: (c) => this._classes().includes(c),
      };
    }

    _classes() {
      return String(this.attrs.get("class") || "").split(/\s+/).filter(Boolean);
    }

    get id() {
      return this.attrs.get("id") || "";
    }

    getAttribute(name) {
      const k = name.toLowerCase();
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }

    hasAttribute(name) {
      return this.attrs.has(name.toLowerCase());
    }

    setAttribute(name, val) {
      this.attrs.set(name.toLowerCase(), String(val));
    }

    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    contains(node) {
      if (node === this) return true;
      for (const ch of this.children) {
        if (ch.contains(node)) return true;
      }
      return false;
    }

    focus() {
      doc.activeElement = this;
    }

    get textContent() {
      if (!this.children.length) return this._text;
      return this._text + this.children.map((c) => c.textContent).join("");
    }

    set innerHTML(html) {
      this.children = [];
      this._text = "";
      parseHtmlInto(this, String(html ?? ""));
    }

    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSelector(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }

    dispatch(type, eventInit = {}) {
      let defaultPrevented = false;
      const evt = {
        type,
        target: eventInit.target || this,
        key: eventInit.key,
        preventDefault: () => {
          defaultPrevented = true;
        },
        get defaultPrevented() {
          return defaultPrevented;
        },
      };
      let cur = this;
      while (cur) {
        const list = cur._listeners.get(type);
        if (list) {
          for (const fn of [...list]) fn(evt);
        }
        cur = cur.parentNode;
      }
      return evt;
    }

    click() {
      return this.dispatch("click", { target: this });
    }
  }

  function parseHtmlInto(root, html) {
    const stack = [root];
    const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(html))) {
      const parent = stack[stack.length - 1];
      if (m[4] != null) {
        parent._text += decodeEntities(m[4]);
        continue;
      }
      const isClose = m[1] === "/";
      const tag = m[2].toLowerCase();
      const rawAttrs = m[3] || "";
      const selfClose = /\/\s*$/.test(rawAttrs) || VOID_TAGS.has(tag);

      if (isClose) {
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i].tagName.toLowerCase() === tag) {
            stack.length = i;
            break;
          }
        }
        continue;
      }

      const el = new FakeElement(tag);
      for (const [k, v] of parseAttributes(rawAttrs.replace(/\/\s*$/, ""))) {
        el.setAttribute(k, v);
      }
      parent.appendChild(el);
      if (!selfClose) stack.push(el);
    }
  }

  return {
    document: doc,
    createElement: (tag) => new FakeElement(tag),
  };
}

// ---------------- Mock map graphics & Map Harness ----------------
function createMockBounds({ minLat, maxLat, minLon, maxLon }) {
  return {
    getSouth: () => minLat,
    getNorth: () => maxLat,
    getWest: () => minLon,
    getEast: () => maxLon,
    pad(ratio) {
      const dLat = (maxLat - minLat) * ratio;
      const dLon = (maxLon - minLon) * ratio;
      return createMockBounds({
        minLat: minLat - dLat,
        maxLat: maxLat + dLat,
        minLon: minLon - dLon,
        maxLon: maxLon + dLon,
      });
    },
  };
}

function createMockMapGraphics() {
  const created = { groups: [], polylines: [], markers: [] };

  const makeLayerGroup = () => {
    const group = {
      type: "layerGroup",
      layers: [],
      addedTo: null,
      addTo(target) {
        this.addedTo = target;
        target.addLayer?.(this);
        return this;
      },
      addLayer(layer) {
        this.layers.push(layer);
        return this;
      },
      clearLayers() {
        this.layers.length = 0;
        return this;
      },
      getLayers() {
        return this.layers.slice();
      },
    };
    created.groups.push(group);
    return group;
  };

  const L = {
    layerGroup: makeLayerGroup,
    divIcon: (opts) => ({ type: "divIcon", ...opts }),
    polyline(latlngs, options) {
      const poly = {
        type: "polyline",
        latlngs,
        options,
        popupFactory: null,
        bindPopup(fn) {
          this.popupFactory = fn;
          return this;
        },
        openPopupContent() {
          return typeof this.popupFactory === "function" ? this.popupFactory() : this.popupFactory;
        },
        addTo(target) {
          target.addLayer(this);
          return this;
        },
      };
      created.polylines.push(poly);
      return poly;
    },
    marker(latlng, options) {
      const handlers = new Map();
      const marker = {
        type: "marker",
        latlng,
        options,
        popupFactory: null,
        bindPopup(fn) {
          this.popupFactory = fn;
          return this;
        },
        openPopupContent() {
          return typeof this.popupFactory === "function" ? this.popupFactory() : this.popupFactory;
        },
        on(evt, fn) {
          handlers.set(evt, fn);
          return this;
        },
        fire(evt) {
          handlers.get(evt)?.();
        },
        addTo(target) {
          target.addLayer(this);
          return this;
        },
      };
      created.markers.push(marker);
      return marker;
    },
  };

  return { L, created };
}

function createMockMap({
  bounds = { minLat: 40.98, maxLat: 41.05, minLon: 28.95, maxLon: 29.06 },
  zoom = 13,
} = {}) {
  let currentBounds = bounds;
  let currentZoom = zoom;
  const listeners = new Map();
  const layers = new Set();
  const viewCalls = [];

  return {
    layers,
    viewCalls,
    getBounds: () => createMockBounds(currentBounds),
    getZoom: () => currentZoom,
    setBounds(next) {
      currentBounds = next;
    },
    setZoom(next) {
      currentZoom = next;
    },
    setView(center, z, opts) {
      viewCalls.push({ center, zoom: z, opts });
      currentZoom = z;
    },
    addLayer(layer) {
      layers.add(layer);
    },
    removeLayer(layer) {
      layers.delete(layer);
    },
    on(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, new Set());
      listeners.get(evt).add(fn);
    },
    off(evt, fn) {
      listeners.get(evt)?.delete(fn);
    },
    emit(evt) {
      for (const fn of listeners.get(evt) || []) fn();
    },
    listenerCount(evt) {
      return listeners.get(evt)?.size || 0;
    },
  };
}

// ---------------- Sample Validated Pilot Bundles (matching 35a75b3 contract) ----------------
function makeAttribution() {
  return {
    valid: true,
    provider: "İstanbul Büyükşehir Belediyesi (İBB) Açık Veri Portalı",
    licenseId: "ibb-license",
    licenseName: "İstanbul Büyükşehir Belediyesi Açık Veri Lisansı",
    licenseUrl: "https://data.ibb.gov.tr/license",
    attributionNotice: "Atıf 4.0 Uluslararası (CC BY 4.0) kapsamında lisanslanan kamu sektörü bilgilerini içerir.",
    nonEndorsement: true,
    missingFields: [],
  };
}

function makeDenizBundle(overrides = {}) {
  return {
    ok: true,
    status: "ready",
    schemaVersion: "1.0.0",
    layerId: "deniz",
    mode: "maritime",
    capabilities: { geometryOnly: true, schedules: false, realtime: false, routing: false },
    source: {
      provider: "İstanbul Büyükşehir Belediyesi (İBB) Açık Veri Portalı",
      lastModified: "2026-11-04T11:39:00.826429Z",
      license: {
        id: "ibb-license",
        name: "İstanbul Büyükşehir Belediyesi Açık Veri Lisansı",
        nameEn: "Istanbul Metropolitan Municipality Open Data License",
        url: "https://data.ibb.gov.tr/license",
        defaultAttributionTr: "Atıf 4.0 Uluslararası (CC BY 4.0) kapsamında lisanslanan kamu sektörü bilgilerini içerir.",
        defaultAttributionEn: "Contains public sector information licensed under Attribution 4.0 International (CC BY 4.0).",
      },
    },
    freshness: {
      status: "fresh",
      isFresh: true,
      isStale: false,
      isUsable: true,
      lastModified: "2026-11-04T11:39:00.826Z",
      ageDays: 23,
    },
    attribution: makeAttribution(),
    routes: [
      {
        id: "deniz-hat:1",
        mode: "maritime",
        name: "Kadıköy-Karaköy-Beşiktaş",
        serviceType: "Şehir Hatları",
        routeText: "Kadıköy-Karaköy-Beşiktaş",
        isSupplementary: false,
        segments: [[[40.99168, 29.02162], [41.0215, 28.97657], [41.03995, 29.0072]]],
        bbox: [40.99168, 28.97657, 41.03995, 29.02162],
        pointCount: 3,
      },
      {
        id: "deniz-hat:2",
        mode: "maritime",
        name: "Büyükada-Bostancı Motor",
        serviceType: "Özel Motor",
        routeText: "Büyükada-Bostancı",
        isSupplementary: true,
        segments: [[[40.874, 29.127], [40.953, 29.095]]],
        bbox: [40.874, 29.095, 40.953, 29.127],
        pointCount: 2,
      },
    ],
    stops: [
      {
        id: "deniz:1",
        mode: "maritime",
        name: "Kadıköy İDO",
        unnamed: false,
        operatorHint: "İDO",
        operatorHintSource: "name_label_heuristic",
        lat: 40.99168,
        lon: 29.02162,
      },
      {
        id: "deniz:2",
        mode: "maritime",
        name: "Büyükada İskelesi",
        unnamed: false,
        operatorHint: null,
        lat: 40.874,
        lon: 29.127,
      },
    ],
    stats: { routeCount: 2, stopCount: 2, droppedRoutes: 0, droppedStops: 0, bbox: [40.874, 28.97657, 41.03995, 29.127] },
    warnings: [],
    errors: [],
    ...overrides,
  };
}

function makeMinibusStopsBundle(count = 150) {
  const stops = [];
  for (let i = 0; i < count; i++) {
    stops.push({
      id: `minibus-durak:${i + 1}`,
      mode: "minibus",
      name: i === 0 ? null : `Minibüs Durağı ${i + 1}`,
      unnamed: i === 0,
      lat: 40.99 + (i % 15) * 0.0025,
      lon: 28.97 + Math.floor(i / 15) * 0.004,
    });
  }
  return {
    ok: true,
    status: "ready",
    schemaVersion: "1.0.0",
    layerId: "minibus_duraklar",
    mode: "minibus",
    capabilities: { geometryOnly: true, schedules: false, realtime: false, routing: false },
    source: { lastModified: "2026-11-04T11:11:01.298480Z" },
    freshness: { status: "fresh", isFresh: true, isStale: false, lastModified: "2026-11-04T11:11:01.298Z", ageDays: 23 },
    attribution: makeAttribution(),
    routes: [],
    stops,
    stats: { routeCount: 0, stopCount: stops.length, droppedRoutes: 0, droppedStops: 0, bbox: [40.99, 28.97, 41.04, 29.04] },
    warnings: [],
    errors: [],
  };
}

function makeTaxiDolmusBundle() {
  return {
    ok: true,
    status: "ready",
    schemaVersion: "1.0.0",
    layerId: "taksi_dolmus",
    mode: "taxi_dolmus",
    capabilities: { geometryOnly: true, schedules: false, realtime: false, routing: false },
    source: { lastModified: "2026-11-04T13:01:00.465550Z" },
    freshness: { status: "fresh", isFresh: true, isStale: false, lastModified: "2026-11-04T13:01:00.465Z", ageDays: 23 },
    attribution: makeAttribution(),
    routes: [
      {
        id: "taksi-dolmus-hat:1",
        mode: "taxi_dolmus",
        lineCode: "D41",
        name: "CEVİZLİBAĞ-TOPKAPI-TAKSİM",
        variant: "Mevcut Güzergâh",
        segments: [[[41.01, 28.96], [41.036, 28.985]]],
        bbox: [41.01, 28.96, 41.036, 28.985],
        pointCount: 2,
      },
    ],
    stops: [
      {
        id: "taksi-dolmus:1",
        mode: "taxi_dolmus",
        name: "Eminönü (Sirkeci Üsküdar İskelesi Önü)",
        unnamed: false,
        note: "SURİÇİ GRUBU/D46 EMİNÖNÜ-TAKSİM",
        lat: 41.01746,
        lon: 28.97475,
      },
    ],
    stats: { routeCount: 1, stopCount: 1, droppedRoutes: 0, droppedStops: 0, bbox: [41.01, 28.96, 41.036, 28.985] },
    warnings: [],
    errors: [],
  };
}

function createFakePilotCore(bundles = {}) {
  const calls = { load: [], query: [], guard: [] };
  return {
    calls,
    async loadOfflinePilotLayer(layerId, opts) {
      calls.load.push({ layerId, opts });
      const handler = bundles[layerId];
      if (typeof handler === "function") return handler(opts);
      if (handler) return handler;
      return {
        ok: false,
        status: "missing",
        layerId,
        mode: null,
        capabilities: PILOT_GEOMETRY_ONLY_CAPABILITIES,
        routes: [],
        stops: [],
        stats: { routeCount: 0, stopCount: 0 },
        warnings: [],
        errors: [`Dosya bulunamadı: ${layerId}`],
      };
    },
    queryPilotFeaturesInBbox(validatedLayer, viewBbox) {
      calls.query.push({ layerId: validatedLayer.layerId, viewBbox });
      const { minLat, maxLat, minLon, maxLon } = viewBbox;
      const routes = (validatedLayer.routes || []).filter((r) => {
        const b = r.bbox;
        return b && !(b[2] < minLat || b[0] > maxLat || b[3] < minLon || b[1] > maxLon);
      });
      const stops = (validatedLayer.stops || []).filter(
        (s) => s.lat >= minLat && s.lat <= maxLat && s.lon >= minLon && s.lon <= maxLon
      );
      return { routes, stops };
    },
    guardPilotScheduleOutput(layerOrBundle, gtfsValidity = null) {
      calls.guard.push({ layerOrBundle, gtfsValidity });
      return {
        allowed: false,
        departures: [],
        routes: [],
        capabilities: PILOT_GEOMETRY_ONLY_CAPABILITIES,
        reason: gtfsValidity?.expired ? "gtfs_calendar_expired" : "geojson_geometry_only",
        notice: "Yalnızca geometri.",
      };
    },
  };
}

// =========================================================================
// Test Suites
// =========================================================================

describe("Faz 6C Pilot UI — TR/EN i18n parity & bilingual rendering", () => {
  test("TR and EN dictionaries have identical keys and placeholder tokens", () => {
    const trKeys = Object.keys(PILOT_I18N_STRINGS.tr).sort();
    const enKeys = Object.keys(PILOT_I18N_STRINGS.en).sort();
    assert.deepEqual(trKeys, enKeys, "TR and EN keys must match 1:1");

    for (const key of trKeys) {
      const trVal = PILOT_I18N_STRINGS.tr[key];
      const enVal = PILOT_I18N_STRINGS.en[key];
      assert.ok(trVal.trim().length > 0, `Empty TR string for ${key}`);
      assert.ok(enVal.trim().length > 0, `Empty EN string for ${key}`);
      const trVars = [...trVal.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
      const enVars = [...enVal.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
      assert.deepEqual(trVars, enVars, `Placeholder mismatch for ${key}`);
    }
  });

  test("Controller switches live between TR and EN including panel, pill, and popups", async () => {
    const dom = createFakeDom();
    const prevDoc = globalThis.document;
    globalThis.document = dom.document;
    try {
      setLang("tr");
      const host = dom.createElement("div");
      const statusHost = dom.createElement("div");
      const map = createMockMap();
      const { L, created } = createMockMapGraphics();
      const core = createFakePilotCore({ deniz: makeDenizBundle() });

      const ctrl = createPilotLayersController({
        map,
        graphics: L,
        container: host,
        statusContainer: statusHost,
        pilotCore: core,
        initialOpen: true,
      });

      await ctrl.toggleLayer("deniz", true);
      assert.match(host.textContent, /Pilot Harita Katmanları/);
      assert.match(host.textContent, /Deniz Hatları ve İskeleleri/);
      assert.match(host.textContent, /sefer saati, canlı araç konumu ve rota üretimi kapalıdır/i);
      assert.match(statusHost.textContent, /Sadece geometri · İBB Açık Veri/);
      assert.match(created.polylines[0].openPopupContent(), /Deniz · Pilot Geometri/);

      // Switch via controller.setLang("en")
      ctrl.setLang("en");
      assert.match(host.textContent, /Pilot Map Layers/);
      assert.match(host.textContent, /Maritime Routes & Piers/);
      assert.match(host.textContent, /departure schedules, live vehicle tracking, and route planning are disabled/i);
      assert.match(statusHost.textContent, /Geometry only · İBB Open Data/);
      assert.match(created.polylines.at(-1).openPopupContent(), /Maritime · Pilot Geometry/);
      assert.match(created.markers.at(-1).openPopupContent(), /Name hint \(not official timetable\): İDO/);

      // Reset to shared i18n language ("tr")
      ctrl.setLang(null);
      setLang("tr");
      ctrl.refreshLanguage();
      assert.match(host.textContent, /Pilot Harita Katmanları/);

      ctrl.destroy();
    } finally {
      setLang("tr");
      globalThis.document = prevDoc;
    }
  });
});

describe("Faz 6C Pilot UI — Toggling, lazy loading & viewport bbox filtering", () => {
  test("Toggles layers on/off, deduplicates concurrent loads, and cancels stale in-flight draws", async () => {
    const dom = createFakeDom();
    const host = dom.createElement("div");
    const statusHost = dom.createElement("div");
    const map = createMockMap();
    const { L } = createMockMapGraphics();

    let resolveLoad;
    const core = createFakePilotCore({
      deniz: () =>
        new Promise((resolve) => {
          resolveLoad = () => resolve(makeDenizBundle());
        }),
    });

    const ctrl = createPilotLayersController({
      map,
      graphics: L,
      container: host,
      statusContainer: statusHost,
      pilotCore: core,
      initialOpen: true,
      lang: "tr",
    });

    // Two concurrent enables should issue only 1 loadOfflinePilotLayer call
    const p1 = ctrl.toggleLayer("deniz", true);
    const p2 = ctrl.toggleLayer("deniz", true);
    assert.equal(core.calls.load.length, 1);
    assert.equal(ctrl.getState().layers.deniz.loading, true);
    assert.match(statusHost.textContent, /Pilot katman yükleniyor/);

    // Disable BEFORE load finishes -> stale result must NOT render on map
    await ctrl.toggleLayer("deniz", false);
    resolveLoad();
    await Promise.all([p1, p2]);

    assert.equal(ctrl.getState().activeIds.length, 0);
    assert.equal(statusHost.textContent.trim(), "");

    // Re-enabling uses cached valid bundle without a second fetch
    await ctrl.toggleLayer("deniz", true);
    assert.equal(core.calls.load.length, 1);
    assert.equal(ctrl.getState().layers.deniz.visibleRoutes, 1);
    assert.equal(ctrl.getState().layers.deniz.visibleStops, 1);

    ctrl.destroy();
  });

  test("Filters routes and stops by visible map viewport via queryPilotFeaturesInBbox and re-filters on moveend", async () => {
    const map = createMockMap({
      bounds: { minLat: 40.98, maxLat: 41.05, minLon: 28.95, maxLon: 29.05 },
      zoom: 13,
    });
    const { L } = createMockMapGraphics();
    const core = createFakePilotCore({
      deniz: makeDenizBundle(),
      taksi_dolmus: makeTaxiDolmusBundle(),
    });

    const ctrl = createPilotLayersController({
      map,
      graphics: L,
      pilotCore: core,
      lang: "tr",
    });

    await ctrl.toggleLayer("deniz", true);
    // Kadikoy-Karakoy-Besiktas & Kadikoy IDO are inside bbox; Buyukada (40.874, 29.127) is outside
    assert.equal(core.calls.query.length, 1);
    assert.equal(ctrl.getState().layers.deniz.visibleRoutes, 1);
    assert.equal(ctrl.getState().layers.deniz.visibleStops, 1);
    assert.equal(ctrl.getState().layers.deniz.totalRoutes, 2);

    // Pan south to Buyukada -> visible features change without re-fetching
    map.setBounds({ minLat: 40.85, maxLat: 40.96, minLon: 29.08, maxLon: 29.15 });
    map.emit("moveend");
    assert.equal(core.calls.load.length, 1, "Viewport pan must not re-fetch offline JSON");
    assert.equal(ctrl.getState().layers.deniz.visibleRoutes, 1);
    assert.equal(ctrl.getState().layers.deniz.visibleStops, 1);

    // Pan far outside Istanbul -> honest empty viewport notice
    map.setBounds({ minLat: 39.0, maxLat: 39.2, minLon: 27.0, maxLon: 27.2 });
    map.emit("moveend");
    const emptyState = ctrl.getState();
    assert.equal(emptyState.layers.deniz.visibleRoutes, 0);
    assert.equal(emptyState.layers.deniz.visibleStops, 0);
    assert.equal(emptyState.layers.deniz.isEmptyViewport, true);
    assert.match(renderPilotSelectorHTML(emptyState, { mode: "inline" }), /Bu harita alanında kayıt yok/);
    assert.match(renderPilotStatusPillHTML(emptyState), /Görünür alanda kayıt yok/);

    ctrl.destroy();
    assert.equal(map.listenerCount("moveend"), 0, "destroy() must unbind moveend");
    assert.equal(map.listenerCount("zoomend"), 0, "destroy() must unbind zoomend");
  });

  test("Clusters dense minibus stops at low zoom and zooms in when a cluster is activated", async () => {
    const map = createMockMap({
      bounds: { minLat: 40.98, maxLat: 41.06, minLon: 28.95, maxLon: 29.06 },
      zoom: 11,
    });
    const { L, created } = createMockMapGraphics();
    const core = createFakePilotCore({ minibus_duraklar: makeMinibusStopsBundle(150) });

    const ctrl = createPilotLayersController({
      map,
      graphics: L,
      pilotCore: core,
      lang: "tr",
    });

    await ctrl.toggleLayer("minibus_duraklar", true);
    // Faz 8: below PILOT_LAYER_MIN_ZOOM the layer is not drawn at all (no clutter)
    // and the UI asks the user to zoom in instead of claiming the area is empty.
    assert.ok(11 < PILOT_LAYER_MIN_ZOOM.minibus_duraklar);
    const gated = ctrl.getState();
    assert.equal(created.markers.length, 0, "no minibus pins below the zoom threshold");
    assert.equal(gated.layers.minibus_duraklar.isZoomGated, true);
    assert.equal(gated.layers.minibus_duraklar.isEmptyViewport, false);
    assert.equal(gated.layers.minibus_duraklar.ok, true);
    assert.match(renderPilotStatusPillHTML(gated), /Görmek için yakınlaştırın/);
    assert.doesNotMatch(renderPilotStatusPillHTML(gated), /kayıt yok/);
    assert.match(renderPilotSelectorHTML(gated, { mode: "inline" }), /Bu katman yakınlaştırınca görünür/);
    assert.match(renderPilotStatusPillHTML(gated, "en"), /Zoom in to see/);

    map.setZoom(PILOT_LAYER_MIN_ZOOM.minibus_duraklar);
    map.emit("zoomend");
    const snapLow = ctrl.getState();
    assert.equal(snapLow.layers.minibus_duraklar.isZoomGated, false);
    assert.equal(snapLow.layers.minibus_duraklar.visibleStops, 150);
    assert.ok(created.markers.length < 150, `Expected clustered markers (<150), got ${created.markers.length}`);

    const clusterMarker = created.markers.find((m) => m.options.icon?.html?.includes("pilot-cluster-pin"));
    assert.ok(clusterMarker, "Expected at least one cluster pin marker");
    assert.equal(clusterMarker.options.keyboard, true, "Cluster marker must be keyboard-accessible");

    // Clicking cluster zooms in
    clusterMarker.fire("click");
    assert.equal(map.viewCalls.length, 1);
    assert.equal(map.viewCalls[0].zoom, PILOT_LAYER_MIN_ZOOM.minibus_duraklar + 2);

    // At zoom 15, stops uncluster into individual stop pins (capped safely)
    const beforeCount = created.markers.length;
    map.setZoom(15);
    map.emit("zoomend");
    const newMarkers = created.markers.slice(beforeCount);
    assert.equal(newMarkers.length, 150);
    assert.ok(newMarkers.every((m) => m.options.icon?.html?.includes("pilot-stop-pin")));
    // Unnamed stop gets honest fallback label
    const unnamedPopup = newMarkers[0].openPopupContent();
    assert.match(unnamedPopup, /İsimsiz Durak/);

    ctrl.destroy();
  });

  test("Each pilot layer has a zoom threshold; route lines are hidden below it and use mode tokens above it", async () => {
    assert.deepEqual(Object.keys(PILOT_LAYER_MIN_ZOOM).sort(), [...PILOT_LAYER_IDS].sort());
    for (const id of PILOT_LAYER_IDS) {
      assert.match(PILOT_LAYER_META[id].colorToken, /^--mod-/);
      assert.equal("color" in PILOT_LAYER_META[id], false, "no hard-coded hex in layer meta");
    }
    const map = createMockMap({
      bounds: { minLat: 40.98, maxLat: 41.05, minLon: 28.95, maxLon: 29.05 },
      zoom: PILOT_LAYER_MIN_ZOOM.taksi_dolmus - 1,
    });
    const { L, created } = createMockMapGraphics();
    const core = createFakePilotCore({ taksi_dolmus: makeTaxiDolmusBundle(), deniz: makeDenizBundle() });
    const ctrl = createPilotLayersController({ map, graphics: L, pilotCore: core, lang: "tr" });

    await ctrl.toggleLayer("taksi_dolmus", true);
    assert.equal(created.polylines.length, 0);
    assert.equal(ctrl.getState().layers.taksi_dolmus.isZoomGated, true);
    assert.equal(core.calls.query.length, 0, "gated layers skip the viewport query");

    // Ferries stay visible at the same zoom: the thresholds are per layer.
    await ctrl.toggleLayer("deniz", true);
    assert.equal(ctrl.getState().layers.deniz.isZoomGated, false);
    const denizLines = created.polylines.length;
    assert.ok(denizLines > 0);
    assert.equal(created.polylines[0].options.color, fallbackTokens()["--mod-vapur"]);
    assert.match(renderPilotStatusPillHTML(ctrl.getState()), /hat/);

    map.setZoom(PILOT_LAYER_MIN_ZOOM.taksi_dolmus);
    map.emit("zoomend");
    assert.equal(ctrl.getState().layers.taksi_dolmus.isZoomGated, false);
    const taxi = created.polylines.slice(denizLines).filter((p) => p.options.color === fallbackTokens()["--mod-tram"]);
    assert.ok(taxi.length > 0, "taxi dolmuş lines use the --mod-tram token colour");
    ctrl.destroy();
  });

  test("Map legend explains cluster colour, mode pin colours, route line and selection ring in TR and EN", () => {
    const tr = renderMapLegendHTML("tr");
    const en = renderMapLegendHTML("en");
    assert.match(tr, /Harita Göstergeleri/);
    assert.match(tr, /Durak kümesi/);
    assert.match(tr, /Güzergâh çizgisi/);
    assert.match(tr, /seçili durak veya takip edilen araç/);
    assert.match(en, /Map Legend/);
    assert.match(en, /Stop cluster/);
    assert.match(en, /Route line/);
    assert.match(en, /selected stop or followed vehicle/);
    for (const html of [tr, en]) {
      for (const mode of MAP_LEGEND_MODES) {
        assert.ok(html.includes(`--bg:var(${MODE_TOKENS[mode]})`), `${mode} swatch uses its mode token`);
      }
      assert.doesNotMatch(html, /#[0-9a-f]{3,8}\b/i, "legend colours come from tokens, not hex");
      assert.doesNotMatch(html, /style="(?!--)/, "templates only set CSS custom properties");
      assert.doesNotMatch(html, /undefined|pilot\.legend\./, "every legend string is translated");
    }
    for (const mode of MAP_LEGEND_MODES) {
      assert.ok(PILOT_I18N_STRINGS.tr[`pilot.legend.mode.${mode}`]);
      assert.ok(PILOT_I18N_STRINGS.en[`pilot.legend.mode.${mode}`]);
    }
    // The legend lives inside the layers menu in both presentation modes.
    const snapshot = { activeIds: [], layers: {}, open: true, lang: "tr" };
    assert.match(renderPilotSelectorHTML(snapshot, { mode: "floating" }), /data-map-legend="true"/);
    assert.match(renderPilotSelectorHTML(snapshot, { mode: "inline" }), /data-map-legend="true"/);
    const css = readFileSync(path.join(rootDir, "src/map/pilotLayersStyles.css"), "utf8");
    assert.match(css, /\.pilot-legend-swatch--cluster\s*\{[^}]*var\(--vurgu\)/);
    assert.match(css, /\.pilot-legend-pin\s*\{[^}]*var\(--bg\)/);
    assert.doesNotMatch(css.slice(css.indexOf(".pilot-legend")), /!important/);
  });

  test("Caps dense route rendering at low zoom and prioritizes routes nearest viewport center", () => {
    const routes = [];
    for (let i = 0; i < 120; i++) {
      const lat = 40.95 + i * 0.001;
      routes.push({
        id: `minibus-hat:${i}`,
        mode: "minibus",
        name: `Hat ${i}`,
        segments: [[[lat, 28.98], [lat + 0.001, 28.99]]],
        bbox: [lat, 28.98, lat + 0.001, 28.99],
      });
    }
    const bundle = enforceGeometryOnlyBundle({ ok: true, status: "ready", layerId: "minibus_hatlar", mode: "minibus", routes, stops: [] });
    const viewBbox = mapBoundsToViewBbox({ minLat: 40.94, maxLat: 41.1, minLon: 28.95, maxLon: 29.05 }, 0);
    const res = selectVisiblePilotFeatures(bundle, viewBbox, 11);

    assert.equal(res.visibleRouteCount, 120);
    assert.equal(res.renderedRouteCount, 90);
    assert.equal(res.routesTruncated, true);
    // Center lat is 41.02 (index ~70) -> first rendered route should be near index 70, not index 0
    assert.ok(res.routes[0].bbox[0] > 41.0 && res.routes[0].bbox[0] < 41.04);
  });
});

describe("Faz 6C Pilot UI — Missing, corrupt, stale data & İBB attribution", () => {
  test("Missing and unavailable data render clear error feedback and support Retry recovery", async () => {
    const dom = createFakeDom();
    const host = dom.createElement("div");
    const statusHost = dom.createElement("div");
    const map = createMockMap();
    const { L } = createMockMapGraphics();

    let attempt = 0;
    const core = createFakePilotCore({
      taksi_dolmus: () => {
        attempt++;
        if (attempt === 1) {
          return {
            ok: false,
            status: "missing",
            layerId: "taksi_dolmus",
            mode: "taxi_dolmus",
            routes: [],
            stops: [],
            errors: ["HTTP 404"],
          };
        }
        return makeTaxiDolmusBundle();
      },
      minibus_hatlar: () => {
        throw new Error("network down");
      },
    });

    const ctrl = createPilotLayersController({
      map,
      graphics: L,
      container: host,
      statusContainer: statusHost,
      pilotCore: core,
      initialOpen: true,
      lang: "tr",
    });

    // 1. Missing layer shows clear Turkish error + Retry button + İBB attribution in status pill
    await ctrl.toggleLayer("taksi_dolmus", true);
    assert.equal(ctrl.getState().layers.taksi_dolmus.isError, true);
    assert.match(host.textContent, /Pilot veri dosyası eksik veya bulunamadı/);
    assert.match(statusHost.textContent, /Pilot verisi eksik.*İBB Açık Veri/);
    const retryBtn = host.querySelector('[data-pilot-retry="taksi_dolmus"]');
    assert.ok(retryBtn, "Retry button must be rendered on missing data");

    // 2. Clicking Retry loads recovered bundle
    await ctrl.retryLayer("taksi_dolmus");
    assert.equal(ctrl.getState().layers.taksi_dolmus.ok, true);
    assert.equal(ctrl.getState().layers.taksi_dolmus.visibleRoutes, 1);
    assert.equal(host.querySelector('[data-pilot-retry="taksi_dolmus"]'), null);

    // 3. Throwing loader degrades gracefully without crashing
    await ctrl.toggleLayer("minibus_hatlar", true);
    assert.equal(ctrl.getState().layers.minibus_hatlar.status, "unavailable");
    assert.match(host.textContent, /Pilot verisine şu an erişilemiyor/);

    ctrl.destroy();
  });

  test("Stale and corrupt bundles display honest warnings and İBB license attribution everywhere", async () => {
    const staleBundle = makeDenizBundle({
      status: "stale",
      freshness: {
        status: "stale",
        isFresh: false,
        isStale: true,
        isUsable: true,
        lastModified: "2025-01-15T10:00:00Z",
        ageDays: 400,
      },
      attribution: {
        ...makeAttribution(),
        // Unsafe URL should be sanitized back to official İBB license URL
        licenseUrl: "javascript:alert(1)",
      },
    });
    const map = createMockMap();
    const { L, created } = createMockMapGraphics();
    const core = createFakePilotCore({
      deniz: staleBundle,
      minibus_hatlar: { ok: false, status: "corrupt", layerId: "minibus_hatlar", routes: [], stops: [] },
    });

    const ctrl = createPilotLayersController({
      map,
      graphics: L,
      pilotCore: core,
      initialOpen: true,
      lang: "tr",
    });

    await ctrl.toggleLayer("deniz", true);
    await ctrl.toggleLayer("minibus_hatlar", true);
    const snap = ctrl.getState();

    assert.equal(snap.layers.deniz.isStale, true);
    assert.equal(snap.layers.deniz.attribution.licenseUrl, PILOT_IBB_LICENSE_URL);
    assert.equal(snap.layers.minibus_hatlar.status, "corrupt");

    const selectorHtml = renderPilotSelectorHTML(snap, { mode: "floating" });
    assert.match(selectorHtml, /Katalog verisi eski \(2025-01-15\)/);
    assert.match(selectorHtml, /Pilot verisi bozuk veya doğrulanamadı/);
    assert.match(selectorHtml, /İstanbul Büyükşehir Belediyesi \(İBB\) Açık Veri Portalı/);
    assert.match(selectorHtml, /İstanbul Büyükşehir Belediyesi Açık Veri Lisansı/);
    assert.match(selectorHtml, /CC BY 4\.0/);
    assert.match(selectorHtml, /https:\/\/data\.ibb\.gov\.tr\/license/);
    assert.doesNotMatch(selectorHtml, /javascript:/i);

    const pillHtml = renderPilotStatusPillHTML(snap);
    assert.match(pillHtml, /Eski veri \(2025-01-15\)/);
    assert.match(pillHtml, /İBB Açık Veri/);

    const routePopup = created.polylines[0].openPopupContent();
    assert.match(routePopup, /Eski katalog verisi \(2025-01-15\)/);
    assert.match(routePopup, /İstanbul Büyükşehir Belediyesi Açık Veri Lisansı/);
    assert.match(routePopup, /https:\/\/data\.ibb\.gov\.tr\/license/);

    ctrl.destroy();
  });
});

describe("Faz 6C Pilot UI — Keyboard accessibility & ARIA semantics", () => {
  test("Supports Escape to close & restore focus, arrow-key navigation, aria-pressed/aria-expanded, and persistence safety", async () => {
    const dom = createFakeDom();
    const prevDoc = globalThis.document;
    globalThis.document = dom.document;
    try {
      const host = dom.createElement("div");
      const map = createMockMap();
      const { L } = createMockMapGraphics();
      const core = createFakePilotCore({ deniz: makeDenizBundle(), taksi_dolmus: makeTaxiDolmusBundle() });

      const persisted = new Map();
      const storage = {
        get: async (k, def) => (persisted.has(k) ? persisted.get(k) : def),
        set: (k, v) => persisted.set(k, v),
      };

      const ctrl = createPilotLayersController({
        map,
        graphics: L,
        container: host,
        pilotCore: core,
        storage,
        lang: "tr",
      });

      // Initially closed in floating mode
      const trigger = host.querySelector('[data-pilot-open-toggle="true"]');
      assert.ok(trigger);
      assert.equal(trigger.getAttribute("aria-expanded"), "false");
      assert.equal(trigger.getAttribute("aria-controls"), "pilotLayersPanel");
      assert.equal(host.querySelector("#pilotLayersPanel").hasAttribute("hidden"), true);

      // Click trigger -> opens panel
      trigger.click();
      assert.equal(host.querySelector('[data-pilot-open-toggle="true"]').getAttribute("aria-expanded"), "true");
      assert.equal(host.querySelector("#pilotLayersPanel").hasAttribute("hidden"), false);

      // Focus toggle button and press ArrowDown -> moves focus to next focusable item
      const denizBtn = host.querySelector('[data-pilot-toggle="deniz"]');
      assert.equal(denizBtn.getAttribute("aria-pressed"), "false");
      assert.equal(denizBtn.getAttribute("aria-describedby"), "pilot-desc-deniz");
      denizBtn.focus();

      const downEvt = denizBtn.dispatch("keydown", { key: "ArrowDown", target: denizBtn });
      assert.equal(downEvt.defaultPrevented, true);
      assert.equal(dom.document.activeElement.getAttribute("data-pilot-toggle"), "minibus_hatlar");

      // Home / End keys
      const endEvt = dom.document.activeElement.dispatch("keydown", { key: "End", target: dom.document.activeElement });
      assert.equal(endEvt.defaultPrevented, true);
      assert.equal(dom.document.activeElement.classList.contains("pilot-link"), true);

      const homeEvt = dom.document.activeElement.dispatch("keydown", { key: "Home", target: dom.document.activeElement });
      assert.equal(homeEvt.defaultPrevented, true);
      assert.equal(dom.document.activeElement.getAttribute("data-pilot-action-key"), "close");

      // Click deniz toggle via DOM delegation and verify focus preservation + aria-pressed
      const denizBtn2 = host.querySelector('[data-pilot-toggle="deniz"]');
      denizBtn2.focus();
      denizBtn2.click();
      await new Promise((r) => setTimeout(r, 0));

      const denizBtnAfter = host.querySelector('[data-pilot-toggle="deniz"]');
      assert.equal(denizBtnAfter.getAttribute("aria-pressed"), "true");
      assert.equal(dom.document.activeElement, denizBtnAfter, "Focus must be preserved on toggled button across re-render");
      assert.deepEqual(persisted.get("pilotLayers"), ["deniz"]);

      // Escape closes floating panel and restores focus to trigger
      const escEvt = denizBtnAfter.dispatch("keydown", { key: "Escape", target: denizBtnAfter });
      assert.equal(escEvt.defaultPrevented, true);
      assert.equal(ctrl.getState().open, false);
      assert.equal(dom.document.activeElement.getAttribute("data-pilot-action-key"), "trigger");

      // destroy() must NOT wipe persisted user selection
      ctrl.destroy();
      assert.deepEqual(persisted.get("pilotLayers"), ["deniz"]);

      // New controller restores persisted active layers
      const ctrl2 = createPilotLayersController({
        map,
        graphics: L,
        pilotCore: core,
        storage,
        mode: "inline",
        lang: "tr",
      });
      await ctrl2.restore();
      assert.deepEqual(ctrl2.getState().activeIds, ["deniz"]);
      assert.equal(ctrl2.getState().open, true, "Inline mode is always expanded");
      ctrl2.destroy();
    } finally {
      globalThis.document = prevDoc;
    }
  });
});

describe("Faz 6C Pilot UI — Strict geometry-only guard & standalone assets", () => {
  test("Forces geometry-only capabilities even on tampered bundles and never emits schedules, live tracking, or routing UI", () => {
    const tampered = enforceGeometryOnlyBundle(
      {
        ...makeDenizBundle(),
        capabilities: { geometryOnly: false, schedules: true, realtime: true, routing: true },
        routes: [
          {
            ...makeDenizBundle().routes[0],
            departures: ["08:00", "08:30"],
            etaMin: 5,
            liveVehicles: [{ lat: 41.0, lon: 29.0 }],
          },
        ],
      },
      "deniz"
    );

    assert.deepEqual(tampered.capabilities, PILOT_GEOMETRY_ONLY_CAPABILITIES);
    assert.equal(tampered.capabilities.geometryOnly, true);
    assert.equal(tampered.capabilities.schedules, false);
    assert.equal(tampered.capabilities.realtime, false);
    assert.equal(tampered.capabilities.routing, false);
    assert.equal("departures" in tampered.routes[0], false);
    assert.equal("etaMin" in tampered.routes[0], false);
    assert.equal("liveVehicles" in tampered.routes[0], false);

    const summary = summarizePilotLayerState("deniz", { enabled: true, bundle: tampered }, "tr");
    const routeHtml = renderPilotRoutePopupHTML(tampered.routes[0], summary, "tr");
    const stopHtml = renderPilotStopPopupHTML(tampered.stops[0], summary, "tr");

    for (const html of [routeHtml, stopHtml]) {
      assert.match(html, /data-pilot-geometry-only="true"/);
      assert.match(html, /Sefer saati, canlı konum ve rota kapalıdır/);
      assert.doesNotMatch(html, /Buraya rota|Route Here|setRoutePlace|<button/i);
      assert.doesNotMatch(html, /\bCANLI\b|\bLIVE\b|08:00|08:30/);
    }

    const core = createFakePilotCore();
    const ctrl = createPilotLayersController({ pilotCore: core, lang: "tr" });
    const guard = ctrl.assertGeometryOnly("deniz", { expired: true, valid: false });
    assert.equal(guard.allowed, false);
    assert.deepEqual(guard.departures, []);
    assert.deepEqual(guard.routes, []);
    assert.deepEqual(guard.capabilities, PILOT_GEOMETRY_ONLY_CAPABILITIES);
    assert.equal(guard.reason, "gtfs_calendar_expired");
    ctrl.destroy();
  });

  test("Standalone CSS uses shared tokens, focus-visible, reduced-motion, and scoped .pilot-* selectors", () => {
    const css = readFileSync(path.join(rootDir, "src/map/pilotLayersStyles.css"), "utf8");
    assert.match(css, /var\(--cam-bg/);
    assert.match(css, /var\(--vurgu/);
    assert.match(css, /var\(--odak/);
    assert.match(css, /:focus-visible/);
    assert.match(css, /prefers-reduced-motion:\s*reduce/);
    assert.match(css, /\.pilot-control/);
    assert.match(css, /\.pilot-popup/);
    assert.deepEqual(PILOT_LAYER_IDS, ["deniz", "minibus_hatlar", "minibus_duraklar", "taksi_dolmus"]);
  });

  test("clusterPilotStops handles empty, low-count, and invalid coordinates safely", () => {
    assert.deepEqual(clusterPilotStops([], 12), { items: [], clustered: false, truncated: false });
    const small = clusterPilotStops(
      [
        { id: "1", lat: 41.0, lon: 29.0, name: "A" },
        { id: "bad", lat: NaN, lon: 29.0, name: "Bad" },
      ],
      11
    );
    assert.equal(small.items.length, 1);
    assert.equal(small.clustered, false);
  });
});
