// Faz 6A — Dolum noktaları, İBB Wi-Fi harita katmanları ve doğrulanmış kapsamlı ücret arayüzü regresyon testleri
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";

import { setActiveTarife, resetActiveTarife } from "../../src/core/fareEngine.js";
import { validateDolumDataset, validateWifiDataset } from "../../src/core/openData.js";
import { KV } from "../../src/core/storage.js";
import { getLang, setLang, t as translate } from "../../src/i18n/index.js";
import { createAppStore, restorePreferences } from "../../src/state/store.js";
import { stubFetch, stubLocalStorage } from "../fixtures/helpers.mjs";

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

function splitOutsideQuotes(str, delimiterRe) {
  const parts = [];
  let cur = "";
  let inQuote = false;
  let bracketDepth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '"') {
      inQuote = !inQuote;
      cur += ch;
      continue;
    }
    if (!inQuote) {
      if (ch === "[") bracketDepth++;
      else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
      else if (bracketDepth === 0 && delimiterRe.test(ch)) {
        if (cur.trim()) parts.push(cur.trim());
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseSelectorPart(part) {
  const tokens = { tag: null, id: null, classes: [], attrs: [], notAttrs: [] };
  let rest = part.trim();
  rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => {
    const attrM = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(inner.trim());
    if (attrM) tokens.notAttrs.push({ name: attrM[1].toLowerCase(), value: attrM[2] });
    return "";
  });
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
  for (const a of tk.notAttrs) {
    if (a.value === undefined) {
      if (el.hasAttribute(a.name)) return false;
    } else if (el.getAttribute(a.name) === a.value) {
      return false;
    }
  }
  return true;
}

function matchesSelector(el, selector) {
  for (const branch of splitOutsideQuotes(selector, /^,$/)) {
    const chain = splitOutsideQuotes(branch, /^\s$/);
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

function createFakeDom(t) {
  const docListeners = new Map();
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
      this.style = {};
      this.isConnected = true;
      this.value = this._attrs.get("value") ?? "";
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
        toggle: (c, force) => {
          const on = force !== undefined ? Boolean(force) : !this.classList.contains(c);
          if (on) this.classList.add(c);
          else this.classList.remove(c);
          return on;
        },
      };
      this.dataset = new Proxy({}, {
        get: (_, prop) => {
          const attr = "data-" + String(prop).replace(/[A-Z]/g, (ch) => "-" + ch.toLowerCase());
          return this._attrs.has(attr) ? this._attrs.get(attr) : undefined;
        },
      });
    }

    get id() { return this._attrs.get("id") || ""; }
    set id(v) { this._attrs.set("id", String(v)); }
    get className() { return this._attrs.get("class") || ""; }
    set className(v) { this._attrs.set("class", String(v)); }
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
    set textContent(v) {
      this._text = String(v ?? "");
      this.children = [];
      this._html = this._text;
    }
    get innerHTML() { return this._html; }
    set innerHTML(html) {
      this._html = String(html ?? "");
      this._text = "";
      this.children = [];
      parseInto(this, this._html);
    }

    hasAttribute(name) { return this._attrs.has(name.toLowerCase()); }
    getAttribute(name) { return this._attrs.has(name.toLowerCase()) ? this._attrs.get(name.toLowerCase()) : null; }
    setAttribute(name, val) { this._attrs.set(name.toLowerCase(), String(val ?? "")); }
    removeAttribute(name) { this._attrs.delete(name.toLowerCase()); }
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    _walk(out = []) {
      for (const child of this.children) {
        out.push(child);
        child._walk(out);
      }
      return out;
    }
    querySelectorAll(selector) { return this._walk().filter((el) => matchesSelector(el, selector)); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    async dispatchEvent(event) {
      const evt = {
        target: this,
        currentTarget: this,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...event,
      };
      for (const fn of [...(this._listeners.get(evt.type) || [])]) await fn(evt);
      if (!evt.propagationStopped && evt.bubbles !== false) {
        for (const fn of [...(docListeners.get(evt.type) || [])]) await fn(evt);
      }
      return !evt.defaultPrevented;
    }
    async click() { await this.dispatchEvent({ type: "click", target: this, currentTarget: this }); }
    focus() { activeElement = this; }
  }

  function parseInto(root, html) {
    const stack = [root];
    const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(html))) {
      if (m[4] != null) {
        const txt = decodeEntities(m[4]);
        if (txt.trim()) stack[stack.length - 1]._text += txt;
        continue;
      }
      const isClose = m[1] === "/";
      const tag = m[2].toLowerCase();
      const rawAttrs = m[3] || "";
      if (isClose) {
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i].tagName === tag.toUpperCase()) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const selfClose = rawAttrs.trim().endsWith("/") || VOID_TAGS.has(tag);
      const attrs = parseAttributes(selfClose ? rawAttrs.replace(/\/\s*$/, "") : rawAttrs);
      const el = new FakeElement(tag, attrs);
      stack[stack.length - 1].appendChild(el);
      if (!selfClose) stack.push(el);
    }
  }

  const body = new FakeElement("body");
  const modal = new FakeElement("div", new Map([["id", "altModal"], ["class", "alt-modal"], ["hidden", ""]]));
  const triggerBtn = new FakeElement("button", new Map([["id", "katmanBtn"], ["type", "button"]]));
  const dolumBilgi = new FakeElement("div", new Map([["id", "dolumBilgi"]]));
  const wifiBilgi = new FakeElement("div", new Map([["id", "wifiBilgi"]]));
  body.appendChild(dolumBilgi);
  body.appendChild(wifiBilgi);
  body.appendChild(triggerBtn);
  body.appendChild(modal);

  const doc = {
    documentElement: { style: {}, dataset: {}, lang: "tr" },
    body,
    get activeElement() { return activeElement; },
    createElement: (tag) => new FakeElement(tag),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    getElementById: (id) => body.querySelector(`#${id}`),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    async dispatchKeydown(key, extra = {}) {
      const evt = {
        type: "keydown",
        key,
        target: activeElement || body,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...extra,
      };
      for (const fn of [...(docListeners.get("keydown") || [])]) await fn(evt);
      return evt;
    },
  };

  const globals = {
    indexedDB: undefined,
    HTMLElement: FakeElement,
    Element: FakeElement,
    document: doc,
    window: {
      screen: {},
      getComputedStyle: () => ({ display: "block", visibility: "visible" }),
      addEventListener() {},
      removeEventListener() {},
    },
  };
  for (const [k, v] of Object.entries(globals)) {
    const orig = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { configurable: true, value: v });
    t.after(() => {
      if (orig) Object.defineProperty(globalThis, k, orig);
      else delete globalThis[k];
    });
  }

  return { doc, modal, triggerBtn, dolumBilgi, wifiBilgi, getActive: () => activeElement };
}

describe("Faz 6A — Dolum Noktaları, İBB Wi-Fi Katmanı ve Ücret Arayüzü Regresyonları", () => {
  test("gerçek açık veri dosyaları: dolum güncel, İBB Wi-Fi bayat uyarılı, mobil viewport kümeleme ve İBB atfı çalışır", async (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    createFakeDom(t);
    const {
      clusterOverlayPoints,
      renderOpenDataPopupHTML,
      summarizeOpenDataLayer,
    } = await import("../../src/map/mapController.js");
    try {
      setLang("tr");
      const rawDolum = JSON.parse(readFileSync(new URL("../../public/data/dolum-noktalari.json", import.meta.url), "utf8"));
      const rawWifi = JSON.parse(readFileSync(new URL("../../public/data/ibb-wifi.json", import.meta.url), "utf8"));

      const now = Date.parse("2026-11-27T17:00:00Z");
      const dolumChecked = validateDolumDataset(rawDolum, { now });
      const wifiChecked = validateWifiDataset(rawWifi, { now });

      const dolumSummary = summarizeOpenDataLayer("dolum", dolumChecked);
      assert.equal(dolumSummary.ok, true);
      assert.equal(dolumSummary.isStale, false);
      assert.equal(dolumSummary.isMissing, false);
      assert.ok(dolumSummary.count > 5000);
      assert.equal(dolumSummary.updatedDate, "2026-03-02");
      assert.match(dolumSummary.attribution, /İBB Açık Veri/);
      assert.match(dolumSummary.licenseName, /Açık Veri Lisansı/);

      const wifiSummary = summarizeOpenDataLayer("wifi", wifiChecked);
      assert.equal(wifiSummary.ok, true);
      assert.equal(wifiSummary.isStale, true, "2023-03-15 tarihli Wi-Fi verisi bayat olarak işaretlenmeli");
      assert.equal(wifiSummary.updatedDate, "2023-03-15");
      assert.ok(wifiSummary.mobileExcludedCount > 3000);
      assert.match(wifiSummary.attribution, /İBB Açık Veri/);

      // Popup HTML'inde İBB atfı ve bayat Wi-Fi uyarısı görünür
      const wifiPopup = renderOpenDataPopupHTML("wifi", wifiChecked.noktalar[0], wifiSummary);
      assert.match(wifiPopup, /Eski veri \(2023-03-15\)/);
      assert.match(wifiPopup, /İBB Açık Veri Lisansı/);

      const dolumPopup = renderOpenDataPopupHTML("dolum", dolumChecked.noktalar[0], dolumSummary);
      assert.match(dolumPopup, /Biletmatik|Dolum Bayisi/);
      assert.match(dolumPopup, /İBB Açık Veri Lisansı/);
      assert.doesNotMatch(dolumPopup, /Eski veri/);

      // Eksik ve kaynak hatası durumları net işaretlenir
      const missingSummary = summarizeOpenDataLayer("dolum", validateDolumDataset(null));
      assert.equal(missingSummary.isMissing, true);
      assert.equal(missingSummary.ok, false);

      const errSummary = summarizeOpenDataLayer("wifi", { ok: false, status: "source_error", noktalar: [], error: "HTTP 503" });
      assert.equal(errSummary.isSourceError, true);
      assert.equal(errSummary.isMissing, true);

      // Mobil harita viewport + düşük zoom kümeleme
      const kadikoyBounds = {
        contains: ([lat, lon]) => lat >= 40.96 && lat <= 41.03 && lon >= 28.98 && lon <= 29.08,
      };
      const clusteredLow = clusterOverlayPoints(dolumChecked.noktalar, kadikoyBounds, 11, 120);
      assert.ok(clusteredLow.length > 0 && clusteredLow.length <= 120);
      assert.ok(clusteredLow.some((item) => item.type === "cluster" && item.count > 1), "Düşük zoomda noktalar kümelenmeli");

      const detailHigh = clusterOverlayPoints(dolumChecked.noktalar, kadikoyBounds, 15, 50);
      assert.ok(detailHigh.length > 0 && detailHigh.length <= 50);
      assert.ok(detailHigh.every((item) => item.type === "point"), "Yakın zoomda bireysel pinler dönmeli");
    } finally {
      setLang(prevLang);
    }
  });

  test("Ayarlar harita katmanları: İBB atfı, bayat Wi-Fi, eksik kaynak, TR/EN geçişi, klavye odak tuzağı ve tercih kalıcılığı", async (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    setLang("tr");

    stubLocalStorage(t);
    stubFetch(t, async () => Response.json({ googleMapsConfigured: false }));
    const dom = createFakeDom(t);
    const store = createAppStore();
    const { summarizeOpenDataLayer } = await import("../../src/map/mapController.js");

    const dolumOkSummary = summarizeOpenDataLayer("dolum", {
      ok: true,
      status: "ok",
      noktalar: [{ id: "1", tip: "BILETMATIK", ilce: "KADIKOY", lat: 40.99, lon: 29.02, adet: 2 }],
      meta: {
        kaynak: "İBB Açık Veri Portalı — BELBİM A.Ş.",
        guncellemeTarihi: "2026-03-02T12:43:09",
        lisans: { ad: "İstanbul Büyükşehir Belediyesi Açık Veri Lisansı" },
      },
      freshness: { durum: "ok", bayat: false, tarih: "2026-03-02", yasGun: 270 },
    });
    const wifiStaleSummary = summarizeOpenDataLayer("wifi", {
      ok: true,
      status: "stale",
      noktalar: [{ id: "w1", ad: "Kadıköy Meydan", grup: "Meydan", lat: 40.99, lon: 29.02 }],
      meta: {
        kaynak: "İBB Açık Veri Portalı — Bilgi İşlem Daire Başkanlığı",
        guncellemeTarihi: "2023-03-15T21:11:55",
        lisans: { ad: "İstanbul Büyükşehir Belediyesi Açık Veri Lisansı" },
        kapsam: { mobilKoordinatsiz: 3623 },
      },
      freshness: { durum: "stale", bayat: true, tarih: "2023-03-15", yasGun: 1353 },
    });
    const dolumMissingSummary = summarizeOpenDataLayer("dolum", { ok: false, status: "missing", noktalar: [] });

    let dolumState = dolumOkSummary;
    let wifiState = wifiStaleSummary;
    let dolumCleared = 0;
    let wifiCleared = 0;
    let pillSyncs = 0;

    const mc = {
      dolumKatmani: { clearLayers: () => { dolumCleared++; } },
      wifiKatmani: { clearLayers: () => { wifiCleared++; } },
      getDolumDurum: () => (store.get().dolum ? dolumState : summarizeOpenDataLayer("dolum", null)),
      getWifiDurum: () => (store.get().wifi ? wifiState : summarizeOpenDataLayer("wifi", null)),
      dolumYukle: async () => dolumState,
      wifiYukle: async () => wifiState,
      dolumBilgiYaz: () => { pillSyncs++; },
      wifiBilgiYaz: () => { pillSyncs++; },
      trafikBilgiYaz: () => {},
      isparkBilgiYaz: () => {},
    };

    const { createStopModal } = await import("../../src/views/stopModal.js");
    const stopModal = createStopModal(store.get(), mc, { store });

    dom.triggerBtn.focus();
    stopModal.openSettings();

    // İBB Açık Veri atfı ayarlarda görünür
    assert.match(dom.doc.querySelector("#ibbAcikVeriAtif").textContent, /İBB Açık Veri Portalı/);
    assert.match(dom.doc.querySelector("#ibbAcikVeriAtif").textContent, /Açık Veri Lisansı/);
    // Mevcut favori/yedekleme bölümü korunur
    assert.ok(dom.doc.querySelector("#favYedekIndirBtn"));
    assert.ok(dom.doc.querySelector("#ayarKlasorYonetBtn"));

    // Dolum katmanını aç
    await dom.doc.querySelector("#katmanDolumBtn").click();
    assert.equal(store.get().dolum, true);
    assert.equal(dom.doc.querySelector("#katmanDolumBtn").getAttribute("aria-pressed"), "true");
    assert.match(dom.doc.querySelector("#dolumKatmanDurum").textContent, /2026-03-02/);

    // İBB Wi-Fi katmanını aç -> bayat veri uyarısı ve mobil kayıt notu görünür
    await dom.doc.querySelector("#katmanWifiBtn").click();
    assert.equal(store.get().wifi, true);
    assert.equal(dom.doc.querySelector("#katmanWifiBtn").getAttribute("aria-pressed"), "true");
    assert.match(dom.doc.querySelector("#wifiKatmanDurum").textContent, /Eski veri \(2023-03-15\)/);
    assert.match(dom.doc.querySelector("#wifiKatmanDurum").textContent, /3623/);

    // Yeniden açılışta dolum & wifi tercihleri restorePreferences ile korunur
    const reopened = createAppStore();
    await restorePreferences(reopened);
    assert.equal(reopened.get().dolum, true);
    assert.equal(reopened.get().wifi, true);

    // TR -> EN dil değişiminde katman etiketleri, eski Wi-Fi uyarısı ve İBB atfı İngilizce'ye döner
    await dom.doc.querySelector('#langSegment button[data-lang="en"]').click();
    assert.equal(getLang(), "en");
    assert.match(dom.modal.innerHTML, /Open Data Map Layers/);
    assert.match(dom.modal.innerHTML, /Istanbulkart Top-Up Points/);
    assert.match(dom.modal.innerHTML, /Stale data \(2023-03-15\)/);
    assert.match(dom.modal.innerHTML, /İBB Open Data License/);
    assert.ok(pillSyncs >= 2);
    assert.equal(dom.getActive().dataset.lang, "en");

    // Eksik kaynak durumu hata rozetiyle görünür
    dolumState = dolumMissingSummary;
    await dom.doc.querySelector("#katmanDolumBtn").click(); // kapat
    assert.equal(dolumCleared, 1);
    await dom.doc.querySelector("#katmanDolumBtn").click(); // tekrar aç -> eksik kaynak
    assert.match(dom.doc.querySelector("#dolumKatmanDurum").textContent, /missing|unreadable/i);
    assert.match(dom.doc.querySelector("#dolumKatmanDurum").innerHTML, /durum-rozet hata/);

    // Wi-Fi kapatma katmanı temizler
    await dom.doc.querySelector("#katmanWifiBtn").click();
    assert.equal(wifiCleared, 1);

    // Klavye odak tuzağı (Tab / Shift+Tab) ve Escape ile kapanıp önceki odağa dönüş
    const dialog = dom.modal.querySelector(".alt-modal-kutu");
    const focusables = dialog.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])');
    assert.ok(focusables.length >= 6);
    focusables[focusables.length - 1].focus();
    const tabEvt = await dom.doc.dispatchKeydown("Tab");
    assert.equal(tabEvt.defaultPrevented, true);
    assert.equal(dom.getActive(), focusables[0]);

    await dom.doc.dispatchKeydown("Escape");
    assert.equal(stopModal.isOpen(), false);
    assert.equal(dom.getActive(), dom.triggerBtn);
  });

  test("rota özeti ve ücret: doğrulanmış kapsam, tarife tarihi, Metrobüs iadesi, doğrulanmamış Marmaray iadesi ve eksik toplam", async (t) => {
    const prevLang = getLang();
    t.after(() => {
      setLang(prevLang);
      resetActiveTarife();
    });

    const tarifeJson = JSON.parse(readFileSync(new URL("../../public/data/tarife.json", import.meta.url), "utf8"));
    setActiveTarife(tarifeJson, { now: Date.parse("2026-11-27T17:00:00Z") });
    setLang("tr");
    stubLocalStorage(t);
    createFakeDom(t);
    const {
      createRouteView,
      renderFareDetailCardHTML,
      renderFareSummaryInlineHTML,
      summarizeRouteFare,
    } = await import("../../src/views/routeView.js");

    // 1) Doğrulanmış İETT + Metro aktarmalı rota
    const verifiedRoute = {
      kalkis: 600,
      varis: 642,
      sure: 42,
      aktarma: 1,
      yurumeM: 320,
      bacaklar: [
        { tur: "otobus", hat: "18K", kalkis: 600, varis: 618, durakSayisi: 6, from: { ad: "A" }, to: { ad: "B" } },
        { tur: "metro", hat: "M4", kalkis: 622, varis: 642, durakSayisi: 5, from: { ad: "B" }, to: { ad: "C" } },
      ],
    };
    const verifiedFull = summarizeRouteFare(verifiedRoute, { kartTipi: "tam" });
    assert.equal(verifiedFull.isComplete, true);
    assert.equal(verifiedFull.tariffDate, tarifeJson.meta.yururlukTarihi);
    assert.equal(verifiedFull.verifiedFullTL, 80.6); // 46.20 + 34.40 (1. aktarma)
    assert.equal(verifiedFull.transfers, 1);

    const verifiedInline = renderFareSummaryInlineHTML(verifiedFull);
    assert.match(verifiedInline, /Tam 80\.60 ₺/);
    assert.match(verifiedInline, /Öğrenci 33\.76 ₺/);
    assert.match(verifiedInline, new RegExp(`Tarife ${tarifeJson.meta.yururlukTarihi}`));
    assert.match(verifiedInline, /1 indirimli aktarma/);
    assert.doesNotMatch(verifiedInline, /Toplam eksik/);

    // Kart tipi değiştirme (Sosyal)
    const verifiedSocial = summarizeRouteFare(verifiedRoute, { kartTipi: "sosyal" });
    const socialInline = renderFareSummaryInlineHTML(verifiedSocial);
    assert.match(socialInline, /Sosyal 54\.24 ₺/);

    // 2) Doğrulanmış Metrobüs kısa mesafe (5 durak) -> kesin giriş bloke + net + iade gösterilir
    const metrobusRoute = {
      kalkis: 720,
      varis: 735,
      sure: 15,
      aktarma: 0,
      yurumeM: 120,
      bacaklar: [
        { tur: "mb", hat: "34G", kalkis: 720, varis: 735, durakSayisi: 5, from: { ad: "Söğütlüçeşme" }, to: { ad: "Altunizade" } },
      ],
    };
    const mbSummary = summarizeRouteFare(metrobusRoute, { kartTipi: "tam" });
    assert.equal(mbSummary.isComplete, true);
    const mbDetail = renderFareDetailCardHTML(mbSummary);
    assert.match(mbDetail, new RegExp(`Tarife ${tarifeJson.meta.yururlukTarihi}`));
    assert.match(mbDetail, /giriş bloke 68\.59 ₺/);
    assert.match(mbDetail, /net 52\.81 ₺/);
    assert.match(mbDetail, /çıkış iadesi 15\.78 ₺/);
    assert.match(mbDetail, /Mavi Kart: 2 geçiş/);

    // 3) Yalnız Marmaray rotası (tarife.json'da doğrulanmamış TCDD tarifesi): KESİN TL TUTARI GÖSTERİLMEZ!
    const marmarayOnlyRoute = {
      kalkis: 720,
      varis: 738,
      sure: 18,
      aktarma: 0,
      yurumeM: 200,
      bacaklar: [
        { tur: "marmaray", hat: "MR", kalkis: 720, varis: 738, durakSayisi: 5, from: { ad: "Üsküdar" }, to: { ad: "Yenikapı" } },
      ],
    };
    const mrOnlySummary = summarizeRouteFare(marmarayOnlyRoute, { kartTipi: "tam" });
    assert.equal(mrOnlySummary.isComplete, false);
    assert.equal(mrOnlySummary.hasVerifiedLegs, false);
    assert.equal(mrOnlySummary.verifiedSelectedTL, null);

    const mrOnlyInline = renderFareSummaryInlineHTML(mrOnlySummary);
    assert.match(mrOnlyInline, /Toplam eksik/);
    assert.match(mrOnlyInline, /Toplam ücret doğrulanmadı/);
    assert.match(mrOnlyInline, new RegExp(`Tarife ${tarifeJson.meta.yururlukTarihi}`));
    assert.doesNotMatch(mrOnlyInline, /\d+\.\d{2}\s*₺/, "Doğrulanmamış Marmaray rotasında kesin TL tutarı sunulmamalı");

    const mrOnlyDetail = renderFareDetailCardHTML(mrOnlySummary);
    assert.match(mrOnlyDetail, /Toplam eksik/);
    assert.match(mrOnlyDetail, /Marmaray ücreti ve çıkış iadesi tutarı doğrulanmadı/);
    assert.match(mrOnlyDetail, /Kesin iade tutarı gösterilmiyor/);
    assert.match(mrOnlyDetail, /1-7 durak/);
    assert.doesNotMatch(mrOnlyDetail, /\d+\.\d{2}\s*₺/, "Doğrulanmamış Marmaray detayında kesin iade veya bilet TL tutarı olmamalı");

    // 4) Karma rota: Metro (doğrulanmış 46.20 TL) + Marmaray (doğrulanmamış)
    const mixedRoute = {
      kalkis: 720,
      varis: 760,
      sure: 40,
      aktarma: 1,
      yurumeM: 350,
      bacaklar: [
        { tur: "metro", hat: "M4", kalkis: 720, varis: 735, durakSayisi: 4, from: { ad: "Kadıköy" }, to: { ad: "Ayrılık Çeşmesi" } },
        { tur: "marmaray", hat: "MR", kalkis: 740, varis: 760, durakSayisi: 5, from: { ad: "Ayrılık Çeşmesi" }, to: { ad: "Yenikapı" } },
      ],
    };
    const mixedSummary = summarizeRouteFare(mixedRoute, { kartTipi: "tam" });
    assert.equal(mixedSummary.isComplete, false);
    assert.equal(mixedSummary.hasVerifiedLegs, true);
    assert.equal(mixedSummary.verifiedSelectedTL, 46.2);

    const mixedInline = renderFareSummaryInlineHTML(mixedSummary);
    assert.match(mixedInline, /Doğrulanmış kısım: Tam 46\.20 ₺/);
    assert.match(mixedInline, /Toplam eksik/);
    assert.doesNotMatch(mixedInline, /92\.40/, "Sıralama tabanı olan 92.40 TL toplam olarak gösterilmemeli");

    const mixedDetail = renderFareDetailCardHTML(mixedSummary);
    assert.match(mixedDetail, /46\.20 ₺/);
    assert.match(mixedDetail, /Ücret doğrulanmadı \(TCDD tarifesi eksik\)/);
    assert.match(mixedDetail, /Mavi Kart geçiş sayısı eksik \(doğrulanmış: 1\)/);

    // EN dilinde rota özeti ve eksik toplam doğrulaması
    setLang("en");
    const enMixedInline = renderFareSummaryInlineHTML(mixedSummary);
    assert.match(enMixedInline, /Verified portion: Full 46\.20 ₺/);
    assert.match(enMixedInline, /Incomplete total/);
    assert.match(enMixedInline, new RegExp(`Tariff ${tarifeJson.meta.yururlukTarihi}`));
    const enMrDetail = renderFareDetailCardHTML(mrOnlySummary);
    assert.match(enMrDetail, /Marmaray fare and exit refund amount are unverified/);
    assert.match(enMrDetail, /Exact refund amount is not shown/);

    // 5) RouteView karşılaştırma şeridi: tüm rotalar doğrulanmamışsa sahte en düşük TL göstermez
    const S = createAppStore().get();
    S.rota.nereden = { ad: "Üsküdar", lat: 41.025, lon: 29.013 };
    S.rota.nereye = { ad: "Yenikapı", lat: 41.005, lon: 28.95 };
    S.rota.sonuclar = [
      marmarayOnlyRoute,
      { ...marmarayOnlyRoute, sure: 24, aktarma: 1 },
    ];
    const rv = createRouteView(S, { aktifHatlarAyarla() {}, getTrafikIndeks: () => null }, {
      baslikHTML: (title) => `<header>${title}</header>`,
      sayfa: () => ({ tur: "rota" }),
      ciz() {},
      panelYenile() {},
      syncNav() {},
    });
    const unverifiedListHtml = await rv.render({}, false);
    assert.match(unverifiedListHtml, /Some fares unverified/);
    assert.doesNotMatch(unverifiedListHtml, /Lowest \d+\.\d{2} ₺/);

    // Doğrulanmış rota eklendiğinde karşılaştırma şeridi yalnızca doğrulanmış rotanın tutarını gösterir
    S.rota.sonuclar = [marmarayOnlyRoute, verifiedRoute];
    const mixedListHtml = await rv.render({}, false);
    assert.match(mixedListHtml, /Lowest 80\.60 ₺/);
    assert.match(mixedListHtml, /data-kart-tipi="tam"/);
    assert.match(mixedListHtml, /data-kart-tipi="ogrenci"/);
    assert.match(mixedListHtml, /data-kart-tipi="ogrenci30"/);
    assert.match(mixedListHtml, /data-kart-tipi="sosyal"/);
  });

  test("TR ve EN anahtar eşitliği ve mobil harita/katman CSS kuralları korunur", () => {
    const i18nSrc = readFileSync(new URL("../../src/i18n/index.js", import.meta.url), "utf8");
    const enStart = i18nSrc.indexOf("  en: {");
    const enEnd = i18nSrc.indexOf("\n};", enStart);
    const trBlock = i18nSrc.slice(i18nSrc.indexOf("  tr: {"), enStart);
    const enBlock = i18nSrc.slice(enStart, enEnd);
    const extractKeys = (src) => [...src.matchAll(/"([a-zA-Z0-9._-]+)"\s*:/g)].map((m) => m[1]);
    assert.deepEqual(extractKeys(trBlock), extractKeys(enBlock), "TR ve EN anahtarları birebir eşleşmeli");

    const prev = getLang();
    try {
      for (const key of [
        "settings.mapLayers",
        "settings.layerIbbAttribution",
        "settings.layerStaleWarn",
        "settings.layerMissing",
        "route.fareIncompleteBadge",
        "route.fareMarmarayUnverified",
        "route.compareStripIncomplete",
      ]) {
        setLang("tr");
        assert.notEqual(translate(key), key);
        setLang("en");
        assert.notEqual(translate(key), key);
      }
    } finally {
      setLang(prev);
    }

    const layoutCss = readFileSync(new URL("../../src/styles/layout.css", import.meta.url), "utf8");
    const mapCss = readFileSync(new URL("../../src/styles/map.css", import.meta.url), "utf8");
    const compCss = readFileSync(new URL("../../src/styles/components.css", import.meta.url), "utf8");
    assert.match(layoutCss, /#dolumBilgi[\s\S]*#wifiBilgi/);
    assert.match(layoutCss, /#dolumBilgi\.bilgi-uyari/);
    assert.match(mapCss, /\.dolum-pin/);
    assert.match(mapCss, /\.wifi-pin\.bayat/);
    assert.match(compCss, /\.katman-satir/);
    assert.match(compCss, /\.ucret-detay-kart/);
  });
});
