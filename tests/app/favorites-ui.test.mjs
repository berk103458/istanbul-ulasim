// Faz 6A — Favori klasörleri ve hesapsız JSON yedekleme arayüz regresyon testleri (node:test, bağımlılıksız).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";

import { encodeFavoriteBackup, favoriteStopId } from "../../src/core/favorites.js";
import { KV } from "../../src/core/storage.js";
import { getLang, setLang, t as translate } from "../../src/i18n/index.js";
import { createAppStore, exportFavoriteBackup, restorePreferences, saveFavoriteFolders } from "../../src/state/store.js";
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

function toCamel(attr) {
  return attr.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

function parseAttributes(raw) {
  const attrs = new Map();
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(raw))) {
    attrs.set(m[1].toLowerCase(), m[2] != null ? decodeEntities(m[2]) : m[3] != null ? decodeEntities(m[3]) : m[4] != null ? decodeEntities(m[4]) : "");
  }
  return attrs;
}

function splitOutsideQuotes(str, delimiterRe) {
  const parts = [];
  let cur = "";
  let inQuote = false;
  let escaped = false;
  let bracketDepth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (escaped) {
      cur += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\" && inQuote) {
      cur += ch;
      escaped = true;
      continue;
    }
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
  const notRe = /:not\(([^)]+)\)/g;
  rest = rest.replace(notRe, (_, inner) => {
    const attrM = /^\[([^=\]]+)(?:="((?:\\.|[^"])*)")?\]$/.exec(inner.trim());
    if (attrM) tokens.notAttrs.push({ name: attrM[1].toLowerCase(), value: attrM[2]?.replace(/\\(["\\])/g, "$1") });
    return "";
  });
  const tagM = /^[a-z0-9-]+/i.exec(rest);
  if (tagM) {
    tokens.tag = tagM[0].toUpperCase();
    rest = rest.slice(tagM[0].length);
  }
  const attrRe = /\[([^=\]]+)(?:="((?:\\.|[^"])*)")?\]/g;
  rest = rest.replace(attrRe, (_, name, val) => {
    tokens.attrs.push({ name: name.toLowerCase(), value: val !== undefined ? val.replace(/\\(["\\])/g, "$1") : undefined });
    return "";
  });
  const idM = /#([a-zA-Z0-9_-]+)/.exec(rest);
  if (idM) {
    tokens.id = idM[1];
    rest = rest.replace(idM[0], "");
  }
  for (const clsM of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
    tokens.classes.push(clsM[1]);
  }
  return tokens;
}

function matchesSimple(el, part) {
  const t = parseSelectorPart(part);
  if (t.tag && el.tagName !== t.tag) return false;
  if (t.id && el.id !== t.id) return false;
  for (const cls of t.classes) {
    if (!el.classList.contains(cls)) return false;
  }
  for (const a of t.attrs) {
    if (!el.hasAttribute(a.name)) return false;
    if (a.value !== undefined && el.getAttribute(a.name) !== a.value) return false;
  }
  for (const a of t.notAttrs) {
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
      this.files = [];
      this.selected = false;
      this.scrolledIntoView = false;
      this.value = this._attrs.get("value") ?? "";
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
        has: (_, prop) => {
          const attr = "data-" + String(prop).replace(/[A-Z]/g, (ch) => "-" + ch.toLowerCase());
          return this._attrs.has(attr);
        },
        ownKeys: () => [...this._attrs.keys()].filter((k) => k.startsWith("data-")).map(toCamel),
        getOwnPropertyDescriptor: (_, prop) => {
          const attr = "data-" + String(prop).replace(/[A-Z]/g, (ch) => "-" + ch.toLowerCase());
          return this._attrs.has(attr) ? { configurable: true, enumerable: true, value: this._attrs.get(attr) } : undefined;
        },
      });
    }

    get id() { return this._attrs.get("id") || ""; }
    set id(v) { this._attrs.set("id", String(v)); }

    get className() { return this._attrs.get("class") || ""; }
    set className(v) { this._attrs.set("class", String(v)); }

    get title() { return this._attrs.get("title") || ""; }
    set title(v) { this._attrs.set("title", String(v)); }

    get tabIndex() {
      if (this._attrs.has("tabindex")) return Number(this._attrs.get("tabindex"));
      return ["BUTTON", "INPUT", "SELECT", "TEXTAREA", "A"].includes(this.tagName) ? 0 : -1;
    }

    get textContent() {
      return this._text + this.children.map((c) => c.textContent).join("");
    }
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
    setAttribute(name, val) {
      const k = name.toLowerCase();
      this._attrs.set(k, String(val ?? ""));
      if (k === "value") this.value = String(val ?? "");
    }
    removeAttribute(name) { this._attrs.delete(name.toLowerCase()); }

    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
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

    querySelectorAll(selector) {
      return this._walk().filter((el) => matchesSelector(el, selector));
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }

    async dispatchEvent(event) {
      const evt = {
        target: this,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...event,
      };
      const own = [...(this._listeners.get(evt.type) || [])];
      for (const fn of own) {
        await fn(evt);
      }
      if (!evt.propagationStopped && evt.bubbles !== false) {
        const docFns = [...(docListeners.get(evt.type) || [])];
        for (const fn of docFns) {
          await fn(evt);
        }
      }
      return !evt.defaultPrevented;
    }

    async click() {
      await this.dispatchEvent({ type: "click", target: this });
    }

    focus() {
      activeElement = this;
    }

    select() {
      this.selected = true;
    }

    scrollIntoView() {
      this.scrolledIntoView = true;
    }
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
  const panel = new FakeElement("main", new Map([["id", "panel"]]));
  const triggerBtn = new FakeElement("button", new Map([["id", "katmanBtn"], ["type", "button"]]));
  body.appendChild(panel);
  body.appendChild(triggerBtn);
  body.appendChild(modal);

  const downloads = [];
  const blobUrls = new Map();
  let urlSeq = 0;

  const doc = {
    documentElement: { style: {}, dataset: {}, lang: "tr" },
    body,
    get activeElement() { return activeElement; },
    createElement(tag) {
      const el = new FakeElement(tag);
      if (tag.toLowerCase() === "a") {
        el.click = () => {
          downloads.push({ href: el.href, download: el.download, blob: blobUrls.get(el.href) });
        };
      }
      return el;
    },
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
      for (const fn of [...(docListeners.get("keydown") || [])]) {
        await fn(evt);
      }
      return evt;
    },
  };

  const origUrlCreate = URL.createObjectURL;
  const origUrlRevoke = URL.revokeObjectURL;
  URL.createObjectURL = (blob) => {
    const id = `blob:test/${++urlSeq}`;
    blobUrls.set(id, blob);
    return id;
  };
  URL.revokeObjectURL = (url) => {
    blobUrls.delete(url);
  };
  t.after(() => {
    URL.createObjectURL = origUrlCreate;
    URL.revokeObjectURL = origUrlRevoke;
  });

  const globals = {
    indexedDB: undefined,
    HTMLElement: FakeElement,
    Element: FakeElement,
    document: doc,
    window: {
      screen: {},
      getComputedStyle: () => ({ display: "block", visibility: "visible" }),
      caches: { keys: async () => [], delete: async () => true },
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

  return { doc, modal, panel, triggerBtn, downloads, getActive: () => activeElement };
}

describe("Faz 6A — Favori klasörleri ve hesapsız JSON yedekleme arayüzü", () => {
  test("klasör oluşturma, adlandırma, silme ve hat/durak üyeliği store ile çalışır; silme favorileri korur", async (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    setLang("tr");

    stubLocalStorage(t);
    stubFetch(t, async () => Response.json({ googleMapsConfigured: false }));
    const dom = createFakeDom(t);

    const store = createAppStore();
    const placeStop = { kod: "", stopId: "", ad: "Üsküdar", lat: 41.0258, lon: 29.0152, tur: "otobus" };
    const codedStop = { kod: "1001", stopId: "", ad: "Kadıköy", lat: 40.9904, lon: 29.0235, tur: "otobus" };
    await KV.set("favoriler", ["500T", "34BZ"]);
    await KV.set("favoriDuraklar", [codedStop, placeStop]);
    await restorePreferences(store);

    let panelRenders = 0;
    const { createStopModal } = await import("../../src/views/stopModal.js");
    const stopModal = createStopModal(store.get(), {}, {
      store,
      sayfa: () => ({ tur: "yakin" }),
      ciz: () => { panelRenders++; },
      panelYenile: () => { panelRenders++; },
    });

    dom.triggerBtn.focus();
    stopModal.openFavoriteFolders();

    // Mobil klavye ve başlangıç odak kontrolü
    const createInput = dom.doc.querySelector("#klasorAdInput");
    assert.ok(createInput);
    assert.equal(createInput.getAttribute("enterkeyhint"), "done");
    assert.equal(createInput.getAttribute("autocomplete"), "off");
    assert.equal(dom.getActive(), createInput);

    // Boş klasör adı reddedilir ve veri değişmez
    createInput.value = "   ";
    await dom.doc.querySelector("#klasorOlusturForm").dispatchEvent({ type: "submit" });
    assert.match(dom.doc.querySelector("#klasorHata").textContent, /boş olamaz/);
    assert.deepEqual(store.get().favoriteFolders, []);

    // Klasör oluşturma
    dom.doc.querySelector("#klasorAdInput").value = "İşe Gidiş";
    await dom.doc.querySelector("#klasorOlusturForm").dispatchEvent({ type: "submit" });
    assert.equal(store.get().favoriteFolders.length, 1);
    const folderId = store.get().favoriteFolders[0].id;
    assert.equal(store.get().favoriteFolders[0].name, "İşe Gidiş");
    assert.ok(panelRenders >= 1);

    // Hat ve durak üyeliği (hem kodlu durak hem tırnaklı place:... kimliği)
    await dom.doc.querySelector(`[data-klasor-id="${folderId}"][data-klasor-hat="500T"]`).click();
    const placeId = favoriteStopId(placeStop);
    const codedId = favoriteStopId(codedStop);
    await dom.doc.querySelector(`[data-klasor-id="${folderId}"][data-klasor-durak="${codedId}"]`).click();
    await dom.doc.querySelector(`[data-klasor-id="${folderId}"][data-klasor-durak="${placeId.replace(/"/g, '\\"')}"]`).click();
    assert.deepEqual(store.get().favoriteFolders[0].lines, ["500T"]);
    assert.deepEqual(store.get().favoriteFolders[0].stops, [codedId, placeId]);
    assert.equal(dom.getActive().dataset.klasorDurak, placeId, "Üyelik değişiminde odak tıklanan düğmede kalmalı");

    // Yeniden adlandırma ve Escape ile satır içi iptal (modal kapanmaz!)
    await dom.doc.querySelector(`[data-klasor-adlandir="${folderId}"]`).click();
    const renameInput = dom.doc.querySelector("#klasorAdDuzenleInput");
    assert.equal(dom.getActive(), renameInput);
    assert.equal(renameInput.selected, true);
    assert.equal(renameInput.getAttribute("enterkeyhint"), "done");

    await dom.doc.dispatchKeydown("Escape");
    assert.equal(stopModal.isOpen(), true, "İlk Escape yalnızca satır içi adlandırmayı iptal etmeli");
    assert.equal(dom.doc.querySelector("#klasorAdDuzenleInput"), null);
    assert.equal(dom.getActive().dataset.klasorAdlandir, folderId);

    // Gerçek yeniden adlandırma
    await dom.doc.querySelector(`[data-klasor-adlandir="${folderId}"]`).click();
    dom.doc.querySelector("#klasorAdDuzenleInput").value = "Sabah Hattı";
    await dom.doc.querySelector(`[data-klasor-ad-form="${folderId}"]`).dispatchEvent({ type: "submit" });
    assert.equal(store.get().favoriteFolders[0].name, "Sabah Hattı");

    // Yeniden açılışta klasör ve üyelikler korunur
    const reopened = createAppStore();
    await restorePreferences(reopened);
    assert.deepEqual(reopened.get().favoriteFolders, [{
      id: folderId,
      name: "Sabah Hattı",
      lines: ["500T"],
      stops: [codedId, placeId],
    }]);

    // Klasör silme favori hat ve durakları SİLMEZ
    store.set({ favKlasor: folderId });
    await dom.doc.querySelector(`[data-klasor-sil="${folderId}"]`).click();
    assert.deepEqual(store.get().favoriteFolders, []);
    assert.equal(store.get().favKlasor, null);
    assert.deepEqual(store.get().favoriler, ["500T", "34BZ"]);
    assert.deepEqual(store.get().favoriDuraklar, [codedStop, placeStop]);
    assert.equal(dom.getActive().id, "klasorAdInput", "Son klasör silinince odak oluşturma alanına geçmeli");

    // İkinci Escape modalı kapatır ve önceki odağı geri yükler
    await dom.doc.dispatchKeydown("Escape");
    assert.equal(stopModal.isOpen(), false);
    assert.equal(dom.getActive(), dom.triggerBtn);
  });

  test("durak panosunda favori durak ekleme ve klasör üyeliği bağlanır; favoriden çıkarma üyeliği temizler", async (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    setLang("tr");

    stubLocalStorage(t);
    const dom = createFakeDom(t);
    const store = createAppStore();
    await KV.set("favoriler", ["500T"]);
    await KV.set("favoriDuraklar", []);
    await restorePreferences(store);
    await saveFavoriteFolders(store, [{ id: "ev", name: "Ev Çevresi", lines: ["500T"], stops: [] }]);

    const { createStopModal } = await import("../../src/views/stopModal.js");
    const stopModal = createStopModal(store.get(), { hatHazirla: async () => ({ duraklar: {} }) }, {
      store,
      sayfa: () => ({ tur: "yakin" }),
      panelYenile() {},
      ciz() {},
    });

    const stop = { kod: "2045", ad: "ALTUNİZADE", lat: 41.021, lon: 29.042, tur: "otobus" };
    await stopModal.openStopBoard(stop);
    assert.equal(dom.doc.querySelector("#durakKlasorBar").hasAttribute("hidden"), true);

    // Favori durak ekle -> klasör çubuğu görünür
    await dom.doc.querySelector("#favDurakBtn").click();
    assert.equal(store.get().favoriDuraklar.length, 1);
    assert.equal(dom.doc.querySelector("#durakKlasorBar").hasAttribute("hidden"), false);

    // Klasöre ekle
    await dom.doc.querySelector('[data-durak-klasor="ev"]').click();
    assert.deepEqual(store.get().favoriteFolders[0].stops, ["kod:2045"]);

    // Favoriden çıkar -> klasör üyeliği de temizlenir
    await dom.doc.querySelector("#favDurakBtn").click();
    assert.deepEqual(store.get().favoriDuraklar, []);
    assert.deepEqual(store.get().favoriteFolders[0].stops, []);
  });

  test("Ayarlar JSON indirme ve dosyadan içe aktarma: geçersiz dosyada veri korunur, geçerli içe aktarma yeniden açılışta görünür", async (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    setLang("tr");

    const ls = stubLocalStorage(t);
    stubFetch(t, async () => Response.json({ googleMapsConfigured: false }));
    const dom = createFakeDom(t);

    const store = createAppStore();
    const existingStop = { kod: "1001", ad: "Kadıköy", lat: 40.99, lon: 29.02, tur: "otobus" };
    await KV.set("favoriler", ["18K"]);
    await KV.set("favoriDuraklar", [existingStop]);
    await restorePreferences(store);
    await saveFavoriteFolders(store, [{ id: "mevcut", name: "Mevcut", lines: ["18K"], stops: ["kod:1001"] }]);

    let refreshArgs = [];
    const { createStopModal } = await import("../../src/views/stopModal.js");
    const stopModal = createStopModal(store.get(), {}, {
      store,
      sayfa: () => ({ tur: "yakin" }),
      ciz: (degisti) => refreshArgs.push(degisti),
    });

    stopModal.openSettings();

    // 1) JSON İndir
    await dom.doc.querySelector("#favYedekIndirBtn").click();
    assert.equal(dom.downloads.length, 1);
    assert.match(dom.downloads[0].download, /^istanbul-ulasim-favoriler-\d{4}-\d{2}-\d{2}\.json$/);
    const exportedText = await dom.downloads[0].blob.text();
    assert.equal(exportedText, exportFavoriteBackup(store));
    assert.match(dom.doc.querySelector("#favYedekDurum").textContent, /indirildi/i);

    // 2) Geçersiz JSON dosyaları mevcut veriyi BOZMAZ
    const snapshotBefore = exportFavoriteBackup(store);
    const storageBefore = ls.getItem("ulasim.favorites");
    const fileInput = dom.doc.querySelector("#favYedekDosyaInput");

    for (const [badContent, expectedErr] of [
      ["{bozuk-json", /Geçersiz JSON/],
      [JSON.stringify({ format: "wrong", version: 1 }), /geçerli bir favori yedeği değil/],
      [JSON.stringify({ format: "istanbul-ulasim/favorites", version: 99, favoriler: [], favoriDuraklar: [], favoriteFolders: [] }), /desteklenmiyor/],
      [JSON.stringify({ format: "istanbul-ulasim/favorites", version: 1, favoriler: ["18K"], favoriDuraklar: [], favoriteFolders: [{ id: "x", name: "X", lines: ["YOK"], stops: [] }] }), /geçerli bir favori yedeği değil/],
    ]) {
      fileInput.files = [{ text: async () => badContent }];
      await fileInput.dispatchEvent({ type: "change" });
      assert.equal(dom.doc.querySelector("#favYedekDurum").getAttribute("role"), "alert");
      assert.match(dom.doc.querySelector("#favYedekDurum").textContent, expectedErr);
      assert.match(dom.doc.querySelector("#favYedekDurum").textContent, /korundu/);
      assert.equal(exportFavoriteBackup(store), snapshotBefore);
      assert.equal(ls.getItem("ulasim.favorites"), storageBefore);
    }

    // 3) Geçerli JSON içe aktarma birleştirir ve yeniden açılışta görünür
    const incomingStop = { kod: "3002", ad: "Beşiktaş", lat: 41.042, lon: 29.006, tur: "otobus" };
    const incomingJson = encodeFavoriteBackup({
      favoriler: ["500T"],
      favoriDuraklar: [incomingStop],
      favoriteFolders: [{ id: "hafta-sonu", name: "Hafta Sonu", lines: ["500T"], stops: ["kod:3002"] }],
    });
    fileInput.files = [{ text: async () => incomingJson }];
    await fileInput.dispatchEvent({ type: "change" });

    assert.equal(dom.doc.querySelector("#favYedekDurum").getAttribute("role"), "status");
    assert.match(dom.doc.querySelector("#favYedekDurum").textContent, /içe aktarıldı/i);
    assert.deepEqual(store.get().favoriler, ["18K", "500T"]);
    assert.equal(store.get().favoriDuraklar.length, 2);
    assert.equal(store.get().favoriteFolders.length, 2);
    assert.deepEqual(refreshArgs, [true]);

    // Yeniden açılış (fresh store + restorePreferences)
    const reopened = createAppStore();
    await restorePreferences(reopened);
    assert.deepEqual(reopened.get().favoriler, ["18K", "500T"]);
    assert.deepEqual(reopened.get().favoriDuraklar, [existingStop, incomingStop]);
    assert.deepEqual(reopened.get().favoriteFolders.map((f) => f.id), ["mevcut", "hafta-sonu"]);

    // TR -> EN dil değişimi ayarlar modalında yedekleme metinlerini günceller
    await dom.doc.querySelector('#langSegment button[data-lang="en"]').click();
    assert.equal(getLang(), "en");
    assert.match(dom.modal.innerHTML, /Favorites &amp; Backup/);
    assert.match(dom.modal.innerHTML, /Download JSON/);
    assert.match(dom.modal.innerHTML, /Import from File/);
    assert.equal(dom.getActive().dataset.lang, "en");
  });

  test("Android Capacitor köprüsü gerçek yazma sonrası başarı gösterir; iptal, hata ve eksik köprü başarı gibi gösterilmez", async (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    setLang("tr");

    stubLocalStorage(t);
    stubFetch(t, async () => Response.json({ googleMapsConfigured: false }));
    const dom = createFakeDom(t);

    const store = createAppStore();
    const stop = { kod: "224672", ad: "Kadıköy Çarşı", lat: 40.9905, lon: 29.0238, tur: "otobus" };
    await KV.set("favoriler", ["34"]);
    await KV.set("favoriDuraklar", [stop]);
    await restorePreferences(store);
    await saveFavoriteFolders(store, [{ id: "qa", name: "Android QA", lines: ["34"], stops: ["kod:224672"] }]);

    const { createStopModal } = await import("../../src/views/stopModal.js");
    const stopModal = createStopModal(store.get(), {}, { store });

    // 1) Başarılı gerçek yazma (bekleyen Promise çözülmeden başarı görünmez, <a download> kullanılmaz)
    let resolveWrite;
    const calls = [];
    globalThis.window.Capacitor = {
      isNativePlatform: () => true,
      Plugins: {
        FileExport: {
          saveJson: (args) => {
            calls.push(args);
            return new Promise((resolve) => {
              resolveWrite = resolve;
            });
          },
        },
      },
    };

    stopModal.openSettings();
    const downloadBtn = dom.doc.querySelector("#favYedekIndirBtn");
    const pendingClick = downloadBtn.click();
    assert.equal(calls.length, 1);
    assert.equal(dom.downloads.length, 0, "Android Capacitor akışı WebView <a download> kullanmamalı");
    assert.equal(calls[0].mimeType, "application/json");
    assert.match(calls[0].filename, /^istanbul-ulasim-favoriler-\d{4}-\d{2}-\d{2}\.json$/);
    assert.equal(calls[0].content, exportFavoriteBackup(store));
    assert.equal(dom.doc.querySelector("#favYedekDurum").textContent.trim(), "", "Yazma tamamlanmadan başarı mesajı görünmemeli");

    resolveWrite({ saved: true, cancelled: false, uri: "content://com.android.externalstorage.documents/document/primary%3ADownload%2Fqa.json", filename: calls[0].filename, bytes: calls[0].content.length });
    await pendingClick;
    assert.equal(dom.doc.querySelector("#favYedekDurum").getAttribute("role"), "status");
    assert.match(dom.doc.querySelector("#favYedekDurum").className, /\bbilgi\b/);
    assert.match(dom.doc.querySelector("#favYedekDurum").textContent, /indirildi/i);

    // 2) Kullanıcı dosya kaydetmeyi iptal ederse başarı gibi gösterilmez
    globalThis.window.Capacitor.Plugins.FileExport.saveJson = async () => ({ saved: false, cancelled: true });
    await downloadBtn.click();
    assert.equal(dom.doc.querySelector("#favYedekDurum").getAttribute("role"), "status");
    assert.doesNotMatch(dom.doc.querySelector("#favYedekDurum").className, /\bbilgi\b/);
    assert.match(dom.doc.querySelector("#favYedekDurum").textContent, /iptal edildi/i);
    assert.doesNotMatch(dom.doc.querySelector("#favYedekDurum").textContent, /indirildi/i);

    // 3) Yazma hatası veya 0 bayt yazımı hata uyarısı olarak gösterilir
    globalThis.window.Capacitor.Plugins.FileExport.saveJson = async () => {
      throw new Error("disk full");
    };
    await downloadBtn.click();
    assert.equal(dom.doc.querySelector("#favYedekDurum").getAttribute("role"), "alert");
    assert.match(dom.doc.querySelector("#favYedekDurum").className, /\bhata\b/);
    assert.match(dom.doc.querySelector("#favYedekDurum").textContent, /oluşturulamadı/i);

    globalThis.window.Capacitor.Plugins.FileExport.saveJson = async () => ({ saved: true, cancelled: false, bytes: 0 });
    await downloadBtn.click();
    assert.equal(dom.doc.querySelector("#favYedekDurum").getAttribute("role"), "alert");
    assert.match(dom.doc.querySelector("#favYedekDurum").className, /\bhata\b/);

    // 4) Native köprü yoksa sessiz başarı yerine hata gösterilir
    globalThis.window.Capacitor = { isNativePlatform: () => true, Plugins: {} };
    await downloadBtn.click();
    assert.equal(dom.doc.querySelector("#favYedekDurum").getAttribute("role"), "alert");
    assert.match(dom.doc.querySelector("#favYedekDurum").className, /\bhata\b/);
    assert.equal(dom.downloads.length, 0);
  });

  test("mevcut favori görünümleri (nearbyView & busView) klasör filtresi ve yönetim bağlantısı sunar", async (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    setLang("tr");

    stubLocalStorage(t);
    createFakeDom(t);
    const { API } = await import("../../src/core/api.js");
    const origHatlar = API.iett.hatlar;
    const origDuyurular = API.iett.duyurular;
    API.iett.hatlar = async () => [
      { kod: "500T", ad: "TUZLA - CEVİZLİBAĞ", km: 72, dk: 120 },
      { kod: "18K", ad: "KADIKÖY - SULTANBEYLİ", km: 28, dk: 60 },
    ];
    API.iett.duyurular = async () => [];
    t.after(() => {
      API.iett.hatlar = origHatlar;
      API.iett.duyurular = origDuyurular;
    });

    const { createBusView } = await import("../../src/views/busView.js");
    const S = {
      favoriler: ["500T", "18K"],
      favoriDuraklar: [{ kod: "1001", ad: "Kadıköy", lat: 40.99, lon: 29.02 }],
      favoriteFolders: [{ id: "is", name: "İşe Gidiş", lines: ["500T"], stops: ["kod:1001"] }],
      arama: "",
      busKat: "fav",
      favKlasor: "is",
    };
    const busView = createBusView(S, { aktifHatlarAyarla() {} }, {
      onYukle() {},
      baslikHTML: (title) => `<header>${title}</header>`,
    });

    const filteredHtml = await busView.renderList({}, false);
    assert.match(filteredHtml, /data-fav-klasor="is"/);
    assert.match(filteredHtml, /data-klasor-yonet=""/);
    assert.match(filteredHtml, /data-hat="500T"/);
    assert.doesNotMatch(filteredHtml, /data-hat="18K"/);

    // Filtreyi kaldırınca iki favori hat da görünür ve 500T klasör etiketi taşır
    S.favKlasor = null;
    const allHtml = await busView.renderList({}, false);
    assert.match(allHtml, /data-hat="500T"/);
    assert.match(allHtml, /data-hat="18K"/);
    assert.match(allHtml, /klasor-etiket.*İşe Gidiş/);

    // Faz 9: satırın asıl eylemi gerçek <button>; favori yıldızı onun kardeşidir (iç içe değil).
    assert.doesNotMatch(allHtml, /role="button"|tabindex=/);
    const busRow = /<div class="kart satir tik" data-hat="500T">\s*<button type="button" class="kart-sol kart-dugme" data-kart-ac="500T">([\s\S]*?)<\/button>\s*<div class="kart-sag">\s*<button type="button" class="btn ikon fav-btn" data-fav="500T"/.exec(allHtml);
    assert.ok(busRow, "hat satırı: düğme + kardeş favori düğmesi");
    assert.doesNotMatch(busRow[1], /<(button|a|div)\b/);
    assert.match(busRow[1], /<span class="klasor-etiketler">/);

    // nearbyView: klasör filtresi favori durakları (orijinal indeksle) ve favori hatları süzer, ETA göstergelerini korur
    const origTransitous = API.transitous;
    const origMetroIst = API.metro.istasyonlar;
    const origMetroHat = API.metro.hatlar;
    const origMarmarayIst = API.marmaray.istasyonlar;
    const origIskeleler = API.iskeleler;
    API.transitous = { yakinDuraklar: async () => [] };
    API.metro.istasyonlar = async () => [];
    API.metro.hatlar = async () => [];
    API.marmaray.istasyonlar = async () => [];
    API.iskeleler = async () => [];
    t.after(() => {
      API.transitous = origTransitous;
      API.metro.istasyonlar = origMetroIst;
      API.metro.hatlar = origMetroHat;
      API.marmaray.istasyonlar = origMarmarayIst;
      API.iskeleler = origIskeleler;
    });

    const { createNearbyView } = await import("../../src/views/nearbyView.js");
    const stopA = { kod: "1001", ad: "Kadıköy", lat: 40.99, lon: 29.02 };
    const stopB = { kod: "2002", ad: "Beşiktaş", lat: 41.042, lon: 29.006 };
    const hatVeri = {
      "500T": {
        renk: "#0a56e0",
        duraklar: { G: [{ kod: "1001", ad: "Kadıköy", lat: 40.99, lon: 29.02 }, { kod: "1002", ad: "Cevizlibağ", lat: 41.01, lon: 28.91 }] },
        otobusler: [],
      },
      "18K": {
        renk: "#b45309",
        duraklar: { G: [{ kod: "3001", ad: "Sultanbeyli", lat: 40.96, lon: 29.26 }] },
        otobusler: [],
      },
    };
    const nearbyS = {
      ben: { lat: 40.99, lon: 29.02, acc: 12 },
      semt: null,
      favoriler: ["500T", "18K"],
      favoriDuraklar: [stopA, stopB],
      favoriteFolders: [
        { id: "is", name: "İşe Gidiş", lines: ["500T"], stops: ["kod:2002"] },
        { id: "bos", name: "Boş Klasör", lines: [], stops: [] },
      ],
      favKlasor: "is",
      hatVeri,
      arac: new Map(),
      savedPlaces: { ev: null, is: null },
      filoRadar: false,
    };
    const nearbyMc = {
      aktifHatlarAyarla() {},
      hatHazirla: async (h) => hatVeri[h],
      konumIsle() {},
      aracCiz() {},
      katman: { clearLayers() {} },
      durakKatmani: { clearLayers() {} },
      hedefKatmani: { clearLayers() {} },
      zoomAyarla() {},
      sigdir() {},
      getFiloCount: () => 0,
      getTrafikIndeks: () => null,
      hedefDurak: (h) => ({ i: 0, d: hatVeri[h].duraklar.G[0], secili: false, metre: 80 }),
      durakIsaretle() {},
      yaklasanOtobusler: () => [
        {
          bus: { kapino: "A-101", zaman: Date.now() - 10_000 },
          t: { dakika: 2, durakSayisi: 1, metre: 420, durumKod: "ON_TIME", guven: "high", sonGuncellemeSn: 10 },
        },
      ],
    };
    const nearbyView = createNearbyView(nearbyS, nearbyMc, {
      onYukle() {},
      getCizimNo: () => 1,
      baslikHTML: (title) => `<header>${title}</header>`,
      sayfa: () => ({ tur: "yakin" }),
      setNearbyCache() {},
      ciz() {},
    });

    // Favori duraklar Duraklar sekmesinde, favori hatlar Ana'nın "Sık Hatlarım" listesindedir.
    const favDuraklar = await nearbyView.render({ tur: "duraklar" }, false, 1);
    assert.match(favDuraklar, /data-fav-durak="1"/, "Filtrelenen 2. durak orijinal indeksini korumalı");
    assert.doesNotMatch(favDuraklar, /data-fav-durak="0"/);
    assert.match(favDuraklar, /data-fav-klasor="is"/, "klasör süzgeci");
    nearbyS.anaSecim = "sik";
    const nearbyFiltered = await nearbyView.render({}, false, 1);
    assert.match(nearbyFiltered, /data-hat="500T"/);
    assert.doesNotMatch(nearbyFiltered, /data-hat="18K"/);
    assert.match(nearbyFiltered, /class="canli">CANLI</, "Favori hat ETA güven göstergeleri korunmalı");
    // Faz 9: favori hat başlığı gerçek <button>, kancası data-hat.
    assert.doesNotMatch(nearbyFiltered, /role="button"/);
    const favHead = /<button type="button" class="u-justify-between bas tik kart-dugme" data-hat="500T">([\s\S]*?)<\/button>/.exec(nearbyFiltered);
    assert.ok(favHead, "favori hat başlığı düğme olmalı");
    assert.doesNotMatch(favHead[1], /<(button|a|div)\b/);

    // Boş klasör seçildiğinde düzenleme ve filtre temizleme eylemleri gösterilir
    nearbyS.favKlasor = "bos";
    const nearbyEmpty = await nearbyView.render({}, false, 1);
    assert.match(nearbyEmpty, /Boş Klasör klasöründe henüz hat veya durak yok/);
    assert.match(nearbyEmpty, /data-klasor-yonet="bos"/);
    assert.match(nearbyEmpty, /data-fav-klasor=""/);
  });

  test("modal Tab/Shift+Tab odak tuzağı açık klasör ve ayarlar diyaloglarında odağı içeride tutar", async (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    setLang("tr");

    stubLocalStorage(t);
    stubFetch(t, async () => Response.json({ googleMapsConfigured: false }));
    const dom = createFakeDom(t);
    const store = createAppStore();
    const { createStopModal } = await import("../../src/views/stopModal.js");
    const stopModal = createStopModal(store.get(), {}, { store });

    stopModal.openFavoriteFolders();
    const dialog = dom.modal.querySelector(".alt-modal-kutu");
    const focusables = dialog.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])');
    assert.ok(focusables.length >= 3);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    last.focus();
    const tabEvt = await dom.doc.dispatchKeydown("Tab");
    assert.equal(tabEvt.defaultPrevented, true);
    assert.equal(dom.getActive(), first);

    first.focus();
    const shiftTabEvt = await dom.doc.dispatchKeydown("Tab", { shiftKey: true });
    assert.equal(shiftTabEvt.defaultPrevented, true);
    assert.equal(dom.getActive(), last);
  });

  test("TR ve EN sözlük anahtarları birebir eşleşir ve mobil klavye/viewport CSS kuralları mevcuttur", () => {
    const i18nSrc = readFileSync(new URL("../../src/i18n/index.js", import.meta.url), "utf8");
    const enStart = i18nSrc.indexOf("  en: {");
    const enEnd = i18nSrc.indexOf("\n};", enStart);
    const trBlock = i18nSrc.slice(i18nSrc.indexOf("  tr: {"), enStart);
    const enBlock = i18nSrc.slice(enStart, enEnd);
    const extractKeys = (src) => [...src.matchAll(/"([a-zA-Z0-9._-]+)"\s*:/g)].map((m) => m[1]);
    const trKeys = extractKeys(trBlock);
    const enKeys = extractKeys(enBlock);
    assert.deepEqual(trKeys, enKeys, "TR ve EN çeviri anahtarları birebir eşit olmalı");

    const prev = getLang();
    try {
      for (const key of ["favorites.manageFolders", "settings.backupExport", "settings.backupImport", "settings.backupErrInvalidJson"]) {
        setLang("tr");
        assert.notEqual(translate(key), key);
        setLang("en");
        assert.notEqual(translate(key), key);
      }
    } finally {
      setLang(prev);
    }

    const layoutCss = readFileSync(new URL("../../src/styles/kabuk.css", import.meta.url), "utf8");
    const compCss = readFileSync(new URL("../../src/styles/components.css", import.meta.url), "utf8");
    assert.match(layoutCss, /max-height:\s*84dvh/);
    assert.match(compCss, /\.klasor-form input\.giris[\s\S]*font-size:\s*var\(--fs-input\)/);
    const tokensCss = readFileSync(new URL("../../src/styles/tokens.css", import.meta.url), "utf8");
    assert.match(tokensCss, /--fs-input:\s*16px/);
  });
});
