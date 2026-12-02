// Faz 6C — Park Et Devam Et (Park & Ride) bağımsız pilot öneri bileşeni testleri
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";

import { PARK_RIDE_MAX_AGE_MS } from "../../src/core/parkRide.js";
import { getLang, setLang } from "../../src/i18n/index.js";
import {
  PARK_RIDE_FILTERS,
  PARK_RIDE_PILOT_META,
  PARK_RIDE_STRINGS,
  buildParkRidePanelModel,
  createParkRidePanel,
  fetchParkRidePilotFeed,
  formatOccupancyAge,
  normalizeParkDetailPayload,
  normalizeParkListPayload,
  renderParkRidePanelHTML,
  tParkRide,
} from "../../src/ui/parkRidePanel.js";

const GIYIMKENT = 3401;
const YENIMAHALLE = 3404;
const MEASURED_AT = Date.parse("2026-11-27T21:40:01Z");
const NOW_MS = Date.parse("2026-11-27T21:44:35Z");
const YENIMAHALLE_COORD = { lat: 41.0839, lon: 28.8926 };

function listRow(parkID, overrides = {}) {
  return {
    parkID,
    capacity: 100,
    emptyCapacity: 10,
    isOpen: 1,
    workHours: "24 Saat",
    ...overrides,
  };
}

function detailRow(parkID, overrides = {}) {
  return {
    parkID,
    capacity: 100,
    emptyCapacity: 10,
    workHours: "24 Saat",
    updateDate: "28.11.2026 00:40:01",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Lightweight DOM harness for interactive & keyboard testing (matches 69cb85a)
// ---------------------------------------------------------------------------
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
      m[2] != null
        ? decodeEntities(m[2])
        : m[3] != null
        ? decodeEntities(m[3])
        : m[4] != null
        ? decodeEntities(m[4])
        : ""
    );
  }
  return attrs;
}

function matchesSimple(el, part) {
  let rest = part.trim();
  const tagM = /^[a-z0-9-]+/i.exec(rest);
  if (tagM) {
    if (el.tagName !== tagM[0].toUpperCase()) return false;
    rest = rest.slice(tagM[0].length);
  }
  const attrMatches = [...rest.matchAll(/\[([^=\]]+)(?:="([^"]*)")?\]/g)];
  rest = rest.replace(/\[([^=\]]+)(?:="([^"]*)")?\]/g, "");
  for (const [, name, val] of attrMatches) {
    if (!el.hasAttribute(name.toLowerCase())) return false;
    if (val !== undefined && el.getAttribute(name.toLowerCase()) !== val) return false;
  }
  const idM = /#([a-zA-Z0-9_-]+)/.exec(rest);
  if (idM) {
    if (el.getAttribute("id") !== idM[1]) return false;
    rest = rest.replace(idM[0], "");
  }
  for (const clsM of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
    const classes = (el.getAttribute("class") || "").split(/\s+/).filter(Boolean);
    if (!classes.includes(clsM[1])) return false;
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

function createFakeContainer() {
  let activeElement = null;

  class FakeElement {
    constructor(tagName, attrs = new Map()) {
      this.tagName = tagName.toUpperCase();
      this._attrs = new Map(attrs);
      this.children = [];
      this.parentNode = null;
      this._listeners = new Map();
      this._text = "";
      this._html = "";
    }
    getAttribute(name) {
      const k = name.toLowerCase();
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    hasAttribute(name) {
      return this._attrs.has(name.toLowerCase());
    }
    setAttribute(name, val) {
      this._attrs.set(name.toLowerCase(), String(val));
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
    set textContent(v) {
      this.children = [];
      this._text = String(v ?? "");
    }
    set innerHTML(html) {
      this._html = String(html ?? "");
      this.children = [];
      this._text = "";
      const stack = [this];
      const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^>"'=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)/g;
      let m;
      while ((m = tokenRe.exec(this._html))) {
        const top = stack[stack.length - 1];
        if (m[1]) {
          const closing = m[1].toUpperCase();
          for (let i = stack.length - 1; i > 0; i--) {
            if (stack[i].tagName === closing) {
              stack.length = i;
              break;
            }
          }
        } else if (m[2]) {
          const tag = m[2].toLowerCase();
          const el = new FakeElement(tag, parseAttributes(m[3] || ""));
          top.appendChild(el);
          if (!m[4] && !VOID_TAGS.has(tag)) stack.push(el);
        } else if (m[5]) {
          const txt = decodeEntities(m[5]);
          if (top.children.length === 0) top._text += txt;
          else {
            const span = new FakeElement("#text");
            span._text = txt;
            top.appendChild(span);
          }
        }
      }
    }
    get innerHTML() {
      return this._html;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(event) {
      const evt = {
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...event,
        target: event.target || this,
      };
      let cur = this;
      while (cur) {
        const set = cur._listeners.get(evt.type);
        if (set) {
          for (const fn of [...set]) fn(evt);
        }
        cur = evt.bubbles === false ? null : cur.parentNode;
      }
      return evt;
    }
    click() {
      return this.dispatchEvent({ type: "click", bubbles: true, target: this });
    }
    focus() {
      activeElement = this;
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.tagName && cur.tagName !== "#TEXT" && matchesSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.tagName !== "#TEXT" && matchesSelector(child, selector)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const root = new FakeElement("div");
  return {
    root,
    getActiveElement: () => activeElement,
  };
}

// ---------------------------------------------------------------------------
// 1. Two verified M7 pilot pairings & strict honesty guards
// ---------------------------------------------------------------------------
describe("Park & Ride Pilot — iki doğrulanmış M7 eşleşmesi ve dürüstlük sınırları", () => {
  test("yalnızca 2 doğrulanmış M7 eşleşmesini (3401, 3404) sunar ve yasaklı iddialar üretmez", (t) => {
    const prev = getLang();
    t.after(() => setLang(prev));
    setLang("tr");

    assert.deepEqual(PARK_RIDE_PILOT_META.parkIds, [GIYIMKENT, YENIMAHALLE]);
    assert.deepEqual(PARK_RIDE_FILTERS, ["all", "available"]);

    const model = buildParkRidePanelModel({
      parkRows: [
        listRow(GIYIMKENT, { emptyCapacity: 12 }),
        listRow(YENIMAHALLE, { emptyCapacity: 8 }),
        listRow(3261, { parkName: "Doğrulanmamış Otopark", emptyCapacity: 50 }),
      ],
      detailRows: [
        detailRow(GIYIMKENT, { emptyCapacity: 12 }),
        detailRow(YENIMAHALLE, { emptyCapacity: 8 }),
        detailRow(3261, { emptyCapacity: 50 }),
      ],
      listFetchedAtMs: NOW_MS,
      origin: YENIMAHALLE_COORD,
      nowMs: NOW_MS,
    });

    assert.equal(model.totalCount, 2);
    assert.equal(model.availableCount, 2);
    assert.deepEqual(
      model.visibleItems.map((i) => i.parkId),
      [YENIMAHALLE, GIYIMKENT],
      "Origin Yenimahalle iken kuş uçuşu yakınlık sırası Yenimahalle -> Giyimkent olmalı"
    );

    for (const item of model.visibleItems) {
      assert.equal(item.station.lineCode, "M7");
      assert.equal(item.walk.durationSeconds, null);
      assert.equal(item.walk.stepFree, null);
      assert.equal(item.raw.totalDurationSeconds, undefined);
      assert.equal(item.facilityStatus, "open");
      assert.equal(item.occupancyStatus, "fresh");
    }

    const html = renderParkRidePanelHTML(model);
    assert.match(html, /Giyimkent Tekstilkent Metro Zemin Altı PD Otoparkı/);
    assert.match(html, /Yenimahalle Metro Zemin Altı PD Otoparkı/);
    assert.match(html, /M7 Giyimkent-Tekstilkent aktarması/);
    assert.match(html, /M7 Yenimahalle aktarması/);
    assert.match(html, /Kuş uçuşu 0 m/);
    assert.match(html, /data-pr-walk-time="unverified"[\s\S]*Teyit edilmedi/);
    assert.match(html, /data-pr-step-free="unverified"[\s\S]*Teyit edilmedi/);
    assert.doesNotMatch(html, /Doğrulanmamış Otopark/);
    assert.doesNotMatch(html, /uçtan uca\s+\d+|toplam süre|dk yürüyüş/i);
    assert.doesNotMatch(html, /Basamaksız erişim:\s*<strong>\s*Doğrulandı/);
  });
});

// ---------------------------------------------------------------------------
// 2. Facility open/closed/unknown strictly separated from occupancy freshness
// ---------------------------------------------------------------------------
describe("Doluluk ölçüm tazeliği ile tesis açık/kapalı ayrımı", () => {
  test("kapalı tesis + taze ölçüm birbirinden ayrı gösterilir", (t) => {
    const prev = getLang();
    t.after(() => setLang(prev));
    setLang("tr");

    const model = buildParkRidePanelModel({
      parkRows: [listRow(GIYIMKENT, { isOpen: 0 })],
      detailRows: [detailRow(GIYIMKENT)],
      listFetchedAtMs: NOW_MS,
      nowMs: NOW_MS,
    });

    const g = model.items.find((i) => i.parkId === GIYIMKENT);
    assert.equal(g.availability, "closed");
    assert.equal(g.facilityStatus, "closed");
    assert.equal(g.occupancyStatus, "fresh");

    const html = renderParkRidePanelHTML(model);
    assert.match(html, /data-pr-park-id="3401"[\s\S]*data-pr-facility="closed"[\s\S]*data-pr-occupancy="fresh"/);
    assert.match(html, /data-pr-facility-badge="closed">Kapalı</);
    assert.match(html, /data-pr-occupancy-badge="fresh">Taze ölçüm</);
    assert.match(html, /Son ölçüm: 10 \/ 100 boş/);
  });

  test("açık tesis + eski ölçüm (>15 dk) birbirinden ayrı gösterilir", (t) => {
    const prev = getLang();
    t.after(() => setLang(prev));
    setLang("tr");

    const staleNow = MEASURED_AT + PARK_RIDE_MAX_AGE_MS + 10 * 60_000; // 25 dk sonra
    const model = buildParkRidePanelModel({
      parkRows: [listRow(GIYIMKENT, { isOpen: 1 })],
      detailRows: [detailRow(GIYIMKENT)],
      listFetchedAtMs: staleNow - 60_000,
      nowMs: staleNow,
    });

    const g = model.items.find((i) => i.parkId === GIYIMKENT);
    assert.equal(g.availability, "stale");
    assert.equal(g.facilityStatus, "open");
    assert.equal(g.occupancyStatus, "stale");
    assert.match(g.measuredAtText, /25 dk önce/);

    const html = renderParkRidePanelHTML(model);
    assert.match(html, /data-pr-facility-badge="open">Açık</);
    assert.match(html, /data-pr-occupancy-badge="stale">Eski ölçüm</);
    assert.match(html, /Son ölçüm eski: 10 \/ 100 boş \(güncel olmayabilir\)/);
  });

  test("açık tesis + bilinmeyen/eksik ölçüm birbirinden ayrı gösterilir", (t) => {
    const prev = getLang();
    t.after(() => setLang(prev));
    setLang("tr");

    const model = buildParkRidePanelModel({
      parkRows: [listRow(GIYIMKENT, { isOpen: 1 })],
      detailRows: [detailRow(GIYIMKENT, { updateDate: null, emptyCapacity: "" })],
      listFetchedAtMs: NOW_MS,
      nowMs: NOW_MS,
    });

    const g = model.items.find((i) => i.parkId === GIYIMKENT);
    assert.equal(g.availability, "unknown");
    assert.equal(g.facilityStatus, "open");
    assert.equal(g.occupancyStatus, "unknown");

    const html = renderParkRidePanelHTML(model);
    assert.match(html, /data-pr-facility-badge="open">Açık</);
    assert.match(html, /data-pr-occupancy-badge="unknown">Ölçüm bilinmiyor</);
    assert.match(html, /Geçerli doluluk ölçümü yok/);
  });

  test("tesis durumu bilinmiyor (Park listesi eksik/eski) + taze ParkDetay ölçümü ayrı gösterilir", (t) => {
    const prev = getLang();
    t.after(() => setLang(prev));
    setLang("tr");

    const model = buildParkRidePanelModel({
      parkRows: [],
      detailRows: [detailRow(GIYIMKENT)],
      listFetchedAtMs: undefined,
      nowMs: NOW_MS,
    });

    const g = model.items.find((i) => i.parkId === GIYIMKENT);
    assert.equal(g.availability, "unknown");
    assert.equal(g.facilityStatus, "unknown");
    assert.equal(g.occupancyStatus, "fresh");

    const html = renderParkRidePanelHTML(model);
    assert.match(html, /data-pr-facility-badge="unknown">Açık\/kapalı bilinmiyor</);
    assert.match(html, /data-pr-occupancy-badge="fresh">Taze ölçüm</);
    assert.match(html, /liste ile teyit edilmedi/);
  });

  test("dolu tesis, çalışma saati çakışması ve Park/ParkDetay sayı uyuşmazlığı dürüstçe işlenir", (t) => {
    const prev = getLang();
    t.after(() => setLang(prev));
    setLang("tr");

    // 1) Dolu tesis
    const fullModel = buildParkRidePanelModel({
      parkRows: [listRow(GIYIMKENT, { emptyCapacity: 0 })],
      detailRows: [detailRow(GIYIMKENT, { emptyCapacity: 0 })],
      listFetchedAtMs: NOW_MS,
      nowMs: NOW_MS,
    });
    const fullItem = fullModel.items.find((i) => i.parkId === GIYIMKENT);
    assert.equal(fullItem.availability, "full");
    assert.equal(fullItem.facilityStatus, "open");
    assert.equal(fullItem.occupancyStatus, "fresh");
    assert.match(fullItem.occupancyDetailText, /0 \/ 100 boş yer · Dolu/);

    // 2) Park ve ParkDetay sayıları uyuşmuyor
    const mismatchModel = buildParkRidePanelModel({
      parkRows: [listRow(GIYIMKENT, { emptyCapacity: 0 })],
      detailRows: [detailRow(GIYIMKENT, { emptyCapacity: 10 })],
      listFetchedAtMs: NOW_MS,
      nowMs: NOW_MS,
    });
    const mm = mismatchModel.items.find((i) => i.parkId === GIYIMKENT);
    assert.equal(mm.availability, "unknown");
    assert.equal(mm.facilityStatus, "open");
    assert.equal(mm.occupancyStatus, "fresh");
    assert.equal(mm.mismatch, true);
    assert.match(mm.occupancyDetailText, /uyuşmuyor/);

    // 3) Çalışma saatleri dışındayken isOpen:1 olsa bile tesis açık iddia edilmez
    const hoursModel = buildParkRidePanelModel({
      parkRows: [listRow(GIYIMKENT, { isOpen: 1, workHours: "08:00-20:00" })],
      detailRows: [detailRow(GIYIMKENT, { workHours: "08:00-20:00" })],
      listFetchedAtMs: NOW_MS,
      nowMs: NOW_MS,
    });
    const hr = hoursModel.items.find((i) => i.parkId === GIYIMKENT);
    assert.equal(hr.availability, "unknown");
    assert.equal(hr.facilityStatus, "unknown");
    assert.equal(hr.occupancyStatus, "fresh");

    // 4) 15 dk + 1 ms sınırında formatOccupancyAge belirsiz "15 dk" yazmaz
    assert.equal(formatOccupancyAge(PARK_RIDE_MAX_AGE_MS + 1, "tr"), ">15 dk önce");
    assert.equal(formatOccupancyAge(PARK_RIDE_MAX_AGE_MS + 1, "en"), ">15m ago");
  });
});

// ---------------------------------------------------------------------------
// 3. İSPARK Park & ParkDetay adapter
// ---------------------------------------------------------------------------
describe("İSPARK Park & ParkDetay veri adaptörü", () => {
  test("normalizeParkListPayload ve normalizeParkDetailPayload ham alanları bozmadan normalize eder", () => {
    assert.deepEqual(normalizeParkListPayload(JSON.stringify([listRow(GIYIMKENT)])), [listRow(GIYIMKENT)]);
    assert.deepEqual(normalizeParkListPayload("bozuk-json"), []);
    assert.deepEqual(normalizeParkListPayload({}), []);

    const singleDetail = detailRow(GIYIMKENT, { emptyCapacity: "", updateDate: null });
    assert.deepEqual(normalizeParkDetailPayload(singleDetail), [singleDetail]);
    assert.deepEqual(normalizeParkDetailPayload(JSON.stringify([singleDetail])), [singleDetail]);
    assert.deepEqual(normalizeParkDetailPayload(null), []);
  });

  test("fetchParkRidePilotFeed Park listesi + ParkDetay çağrılarını ve kısmi hataları doğru yönetir", async () => {
    const requested = [];
    const feed = await fetchParkRidePilotFeed({
      fetchText: async (url) => {
        requested.push(url);
        if (url.endsWith("/Park")) return JSON.stringify([listRow(GIYIMKENT), listRow(YENIMAHALLE)]);
        if (url.endsWith("id=3401")) return JSON.stringify([detailRow(GIYIMKENT)]);
        throw new Error("timeout");
      },
      now: () => NOW_MS,
    });

    assert.equal(requested.length, 3);
    assert.equal(feed.listFetchedAtMs, NOW_MS);
    assert.equal(feed.parkRows.length, 2);
    assert.equal(feed.detailRows.length, 1);
    assert.equal(feed.errors.length, 1);
    assert.equal(feed.errors[0].source, "parkDetail:3404");

    const panel = createParkRidePanel({ initialState: { nowMs: NOW_MS, lang: "tr" } });
    const { html, model } = await panel.loadFromFeed({
      fetchText: async (url) => {
        if (url.endsWith("/Park")) throw new Error("503");
        if (url.endsWith("id=3401")) return JSON.stringify([detailRow(GIYIMKENT)]);
        return JSON.stringify([detailRow(YENIMAHALLE)]);
      },
      now: () => NOW_MS,
    });

    assert.equal(model.feedErrors.length, 1);
    assert.equal(model.feedErrors[0].source, "parkList");
    assert.equal(model.items[0].facilityStatus, "unknown");
    assert.equal(model.items[0].occupancyStatus, "fresh");
    assert.match(html, /Bazı İSPARK kaynaklarına erişilemedi \(parkList\)/);
  });

  test("Park listesinin edinim zamanı doğrulanamasa da ölçümün kendi zamanı korunur", async () => {
    const panel = createParkRidePanel({ initialState: { nowMs: NOW_MS } });
    const { model } = await panel.loadFromFeed({
      fetchList: async () => ({ payload: [listRow(GIYIMKENT), listRow(YENIMAHALLE, { isOpen: 0 })] }),
      fetchText: async (url) => detailRow(url.endsWith("3401") ? GIYIMKENT : YENIMAHALLE),
    });

    assert.equal(model.availableCount, 0);
    assert.ok(model.items.every((item) => item.facilityStatus === "unknown"));
    assert.ok(model.items.every((item) => item.occupancyStatus === "fresh"));
  });
});

// ---------------------------------------------------------------------------
// 4. Empty results (filtered empty & no candidates) + loading/error states
// ---------------------------------------------------------------------------
describe("Boş sonuç, yükleme ve hata durumları", () => {
  test("uygun yer filtresi boş döndüğünde dürüst boş durum ve sıfırlama aksiyonu gösterir", () => {
    const { root } = createFakeContainer();
    const staleNow = MEASURED_AT + PARK_RIDE_MAX_AGE_MS + 10 * 60_000;
    const panel = createParkRidePanel({
      container: root,
      initialState: {
        parkRows: [listRow(GIYIMKENT, { isOpen: 0 }), listRow(YENIMAHALLE, { isOpen: 1 })],
        detailRows: [detailRow(GIYIMKENT), detailRow(YENIMAHALLE)],
        listFetchedAtMs: staleNow,
        nowMs: staleNow,
        filter: "available",
        lang: "tr",
      },
    });

    const { model } = panel.render();
    assert.equal(model.availableCount, 0);
    assert.equal(model.isFilteredEmpty, true);
    assert.equal(root.querySelectorAll("[data-pr-park-id]").length, 0);
    const emptyBox = root.querySelector('[data-pr-empty="filtered"]');
    assert.ok(emptyBox);
    assert.match(emptyBox.textContent, /doğrulanmış boş yeri olan pilot otopark yok/);

    const resetBtn = root.querySelector("[data-pr-reset-filter]");
    assert.ok(resetBtn);
    resetBtn.click();
    assert.equal(panel.getState().filter, "all");
    assert.equal(root.querySelectorAll("[data-pr-park-id]").length, 2);
  });

  test("boş aday listesi (candidates: []) ve yükleme/hata durumları temiz render edilir", () => {
    const emptyHtml = renderParkRidePanelHTML({ candidates: [], nowMs: NOW_MS, lang: "tr" });
    assert.match(emptyHtml, /data-pr-empty="none"/);
    assert.match(emptyHtml, /doğrulanmış Park Et Devam Et önerisi bulunamadı/);
    assert.match(emptyHtml, /3401[\s\S]*3404/);

    const loadingHtml = renderParkRidePanelHTML({ loading: true, nowMs: NOW_MS, lang: "tr" });
    assert.match(loadingHtml, /pr-loading/);
    assert.match(loadingHtml, /yükleniyor/);

    const errHtml = renderParkRidePanelHTML({ error: "Ağ zaman aşımı", candidates: [], nowMs: NOW_MS, lang: "tr" });
    assert.match(errHtml, /role="alert"/);
    assert.match(errHtml, /Ağ zaman aşımı/);
  });

  test("durumlar ve eylemler ortak bileşenlerle üretilir, kancalar korunur", () => {
    // Boş durum: ortak .bos kutusu, role="status" ve data-pr-empty sarmalayıcıda.
    const emptyHtml = renderParkRidePanelHTML({ candidates: [], nowMs: NOW_MS, lang: "tr" });
    assert.match(emptyHtml, /role="status" data-pr-empty="none"><div class="bos">/);

    // Yükleniyor: metin + ortak iskelet.
    const loadingHtml = renderParkRidePanelHTML({ loading: true, nowMs: NOW_MS, lang: "tr" });
    assert.match(loadingHtml, /class="pr-loading" role="status">[\s\S]*class="skeleton skeleton-kart"/);

    // Akış hatası "veri yok"tan ayrı: errorState (role=alert) + yeniden dene; boş durum gösterilmez.
    const errHtml = renderParkRidePanelHTML(
      { error: "Ağ zaman aşımı", candidates: [], nowMs: NOW_MS, lang: "tr" },
      { showRefresh: true }
    );
    assert.match(errHtml, /class="bos bos-hata" role="alert"/);
    assert.match(errHtml, /class="bos-eylemler"><button type="button" class="btn kucuk" data-pr-refresh/);
    assert.doesNotMatch(errHtml, /data-pr-empty/);

    // Kartlar: lineBadge, button ve chip çıktıları.
    const html = renderParkRidePanelHTML({
      parkRows: [listRow(GIYIMKENT), listRow(YENIMAHALLE)],
      detailRows: [detailRow(GIYIMKENT), detailRow(YENIMAHALLE)],
      listFetchedAtMs: NOW_MS,
      nowMs: NOW_MS,
      lang: "tr",
    });
    assert.match(html, /class="rozet pr-line-badge" style="--line-color:[^"]+;--line-ink:[^"]+">/);
    assert.match(html, /<button type="button" class="cip aktif" aria-pressed="true" data-pr-filter="all">/);
    assert.match(html, /<button type="button" class="btn kucuk hayalet pr-detail-toggle" data-pr-toggle-details="3401" aria-expanded="false" aria-controls="pr-details-3401">/);
    assert.match(html, /class="btn kucuk( birincil)?" data-pr-select-station="3401" aria-pressed="false"/);
    assert.match(html, /class="durum-rozet bilgi">M7 Pilot/);
  });
});

// ---------------------------------------------------------------------------
// 5. TR / EN bilingual parity & runtime switching
// ---------------------------------------------------------------------------
describe("TR / EN dil desteği ve anahtar eşitliği", () => {
  test("PARK_RIDE_STRINGS TR ve EN anahtarları birebir eşleşir", () => {
    const trKeys = Object.keys(PARK_RIDE_STRINGS.tr).sort();
    const enKeys = Object.keys(PARK_RIDE_STRINGS.en).sort();
    assert.deepEqual(trKeys, enKeys);
    for (const key of trKeys) {
      assert.ok(PARK_RIDE_STRINGS.tr[key].trim().length > 0, `TR empty for ${key}`);
      assert.ok(PARK_RIDE_STRINGS.en[key].trim().length > 0, `EN empty for ${key}`);
      assert.notEqual(tParkRide(key, null, "tr"), key);
      assert.notEqual(tParkRide(key, null, "en"), key);
    }
  });

  test("setLang('tr') / setLang('en') ile panel metinleri eksiksiz değişir", (t) => {
    const prev = getLang();
    t.after(() => setLang(prev));

    const input = {
      parkRows: [listRow(GIYIMKENT, { isOpen: 0 }), listRow(YENIMAHALLE, { isOpen: 1 })],
      detailRows: [detailRow(GIYIMKENT), detailRow(YENIMAHALLE, { updateDate: "28.11.2026 00:00:00" })],
      listFetchedAtMs: NOW_MS,
      nowMs: NOW_MS,
      expandedParkIds: [GIYIMKENT, YENIMAHALLE],
    };

    setLang("tr");
    const trHtml = renderParkRidePanelHTML(input);
    assert.match(trHtml, /Park Et Devam Et/);
    assert.match(trHtml, /Tesis durumu/);
    assert.match(trHtml, /Doluluk ölçümü/);
    assert.match(trHtml, /Kapalı/);
    assert.match(trHtml, /Açık/);
    assert.match(trHtml, /Taze ölçüm/);
    assert.match(trHtml, /Eski ölçüm/);
    assert.match(trHtml, /Yürüyüş süresi:.*Teyit edilmedi/);
    assert.match(trHtml, /Basamaksız erişim:.*Teyit edilmedi/);

    setLang("en");
    const enHtml = renderParkRidePanelHTML(input);
    assert.match(enHtml, /Park &amp; Ride/);
    assert.match(enHtml, /Facility status/);
    assert.match(enHtml, /Occupancy measurement/);
    assert.match(enHtml, /Closed/);
    assert.match(enHtml, /Open/);
    assert.match(enHtml, /Fresh measurement/);
    assert.match(enHtml, /Stale measurement/);
    assert.match(enHtml, /Walking time:.*Unverified/);
    assert.match(enHtml, /Step-free access:.*Unverified/);
    assert.match(enHtml, /Metro İstanbul documents an escalator/);
    assert.match(enHtml, /Galeri Caddesi entrance as Entrance 3/);

    const enEmpty = renderParkRidePanelHTML({ candidates: [], nowMs: NOW_MS });
    assert.match(enEmpty, /No verified Park &amp; Ride suggestion found/);
  });
});

// ---------------------------------------------------------------------------
// 6. Keyboard navigation, ARIA attributes & standalone CSS check
// ---------------------------------------------------------------------------
describe("Klavye erişilebilirliği, etkileşim ve modül CSS sözleşmesi", () => {
  test("klavye ile filtre gezinme (Arrow/Home/End/Enter/Space), detay açma/Esc ve seçim çalışır", () => {
    const { root, getActiveElement } = createFakeContainer();
    const stationEvents = [];
    const parkEvents = [];

    const panel = createParkRidePanel({
      container: root,
      initialState: {
        parkRows: [listRow(GIYIMKENT), listRow(YENIMAHALLE, { isOpen: 0 })],
        detailRows: [detailRow(GIYIMKENT), detailRow(YENIMAHALLE)],
        listFetchedAtMs: NOW_MS,
        nowMs: NOW_MS,
        lang: "tr",
      },
      onSelectStation: (place, item) => stationEvents.push({ place, item }),
      onSelectPark: (place, item) => parkEvents.push({ place, item }),
    });

    panel.render();

    // 1) ArrowRight / ArrowLeft / Home / End focus movement between filter chips
    const allChip = root.querySelector('[data-pr-filter="all"]');
    const availChip = root.querySelector('[data-pr-filter="available"]');
    assert.equal(allChip.getAttribute("aria-pressed"), "true");
    assert.equal(availChip.getAttribute("aria-pressed"), "false");

    allChip.focus();
    const arrowEvt = allChip.dispatchEvent({ type: "keydown", key: "ArrowRight", bubbles: true });
    assert.equal(arrowEvt.defaultPrevented, true);
    assert.equal(getActiveElement(), availChip);

    // 2) Space activates the focused filter chip
    const spaceEvt = availChip.dispatchEvent({ type: "keydown", key: " ", bubbles: true });
    assert.equal(spaceEvt.defaultPrevented, true);
    assert.equal(panel.getState().filter, "available");
    assert.equal(root.querySelectorAll("[data-pr-park-id]").length, 1);
    assert.equal(root.querySelector("[data-pr-park-id]").getAttribute("data-pr-park-id"), String(GIYIMKENT));
    assert.equal(getActiveElement()?.getAttribute("data-pr-filter"), "available");

    // Home moves back to first chip, Enter switches back to "all"
    const activeAvailChip = root.querySelector('[data-pr-filter="available"]');
    activeAvailChip.dispatchEvent({ type: "keydown", key: "Home", bubbles: true });
    assert.equal(getActiveElement()?.getAttribute("data-pr-filter"), "all");
    getActiveElement().dispatchEvent({ type: "keydown", key: "Enter", bubbles: true });
    assert.equal(panel.getState().filter, "all");
    assert.equal(root.querySelectorAll("[data-pr-park-id]").length, 2);

    // 3) Details toggle via Enter + collapse via Escape restoring focus
    const toggleBtn = root.querySelector(`[data-pr-toggle-details="${GIYIMKENT}"]`);
    assert.equal(toggleBtn.getAttribute("aria-expanded"), "false");
    const controlsId = toggleBtn.getAttribute("aria-controls");
    assert.ok(controlsId);
    assert.equal(root.querySelector(`#${controlsId}`).hasAttribute("hidden"), true);

    toggleBtn.dispatchEvent({ type: "keydown", key: "Enter", bubbles: true });
    const expandedBtn = root.querySelector(`[data-pr-toggle-details="${GIYIMKENT}"]`);
    assert.equal(expandedBtn.getAttribute("aria-expanded"), "true");
    const detailsBox = root.querySelector(`#${controlsId}`);
    assert.equal(detailsBox.hasAttribute("hidden"), false);
    assert.match(detailsBox.textContent, /yürüyen merdiven/);

    const escEvt = detailsBox.dispatchEvent({ type: "keydown", key: "Escape", bubbles: true });
    assert.equal(escEvt.defaultPrevented, true);
    assert.equal(root.querySelector(`[data-pr-toggle-details="${GIYIMKENT}"]`).getAttribute("aria-expanded"), "false");
    assert.equal(getActiveElement()?.getAttribute("data-pr-toggle-details"), String(GIYIMKENT));

    // 4) Station selection via Enter + Park focus via Space
    const selectStationBtn = root.querySelector(`[data-pr-select-station="${GIYIMKENT}"]`);
    selectStationBtn.dispatchEvent({ type: "keydown", key: "Enter", bubbles: true });
    assert.equal(stationEvents.length, 1);
    assert.equal(stationEvents[0].place.ad, "Giyimkent-Tekstilkent");
    assert.equal(stationEvents[0].place.lineCode, "M7");
    assert.equal(stationEvents[0].place.stationId, 157);
    assert.equal(root.querySelector(`[data-pr-select-station="${GIYIMKENT}"]`).getAttribute("aria-pressed"), "true");
    assert.match(root.querySelector("[data-pr-live-region]").textContent, /Giyimkent-Tekstilkent/);

    const focusParkBtn = root.querySelector(`[data-pr-focus-park="${YENIMAHALLE}"]`);
    focusParkBtn.dispatchEvent({ type: "keydown", key: " ", bubbles: true });
    assert.equal(parkEvents.length, 1);
    assert.equal(parkEvents[0].place.parkId, YENIMAHALLE);
    assert.equal(parkEvents[0].place.lat, 41.0839);

    panel.destroy();
  });

  test("modüle özel CSS tasarım belirteçlerini, odak halkasını ve gizli detay kuralını içerir", () => {
    const css = readFileSync(new URL("../../src/ui/parkRidePanel.css", import.meta.url), "utf8");
    assert.match(css, /\.pr-panel/);
    assert.match(css, /\.pr-status-grid/);
    assert.match(css, /:focus-visible[\s\S]*var\(--odak\)/);
    assert.match(css, /\.pr-details\[hidden\]/);
    assert.match(css, /@media \(max-width: 480px\)/);
  });
});
