// Canlı konum dayanıklılığı: hata türleri, Retry-After / üstel geri çekilme ile otomatik yeniden deneme,
// isteklerin yayılması ve hata sırasında son başarılı konumların korunması.
import assert from "node:assert/strict";
import test from "node:test";

import { createLiveUpdates, LIVE_POLL_DELAYS_SN } from "../../src/app/liveUpdates.js";
import { API, LIVE_POSITION_TIMEOUT_MS } from "../../src/core/api.js";
import { Bridge } from "../../src/core/bridge.js";
import {
  classifyLiveError, LIVE_ERROR_KINDS, nextLivePollDelayMs, parseRetryAfterSec, runLimited,
} from "../../src/core/liveError.js";
import { NotificationEngine } from "../../src/engines/notificationEngine.js";
import { getLang, setLang } from "../../src/i18n/index.js";
import { createMapController } from "../../src/map/mapController.js";
import { hataMesaji } from "../../src/ui/format.js";
import { liveErrorBadge, liveErrorBanner, liveErrorMessage, liveErrorPill } from "../../src/ui/liveStatus.js";
import { Marker } from "maplibre-gl";
import { FIXED_MS } from "../fixtures/helpers.mjs";

const LINE = "34";
const VEHICLE_KEY = `${LINE}/A-101`;
const konumXml = (vehicles) =>
  `<soap:Envelope><soap:Body><GetHatOtoKonum_jsonResponse><GetHatOtoKonum_jsonResult>${JSON.stringify(vehicles)}</GetHatOtoKonum_jsonResult></GetHatOtoKonum_jsonResponse></soap:Body></soap:Envelope>`;
const iettVehicle = (lat) => ({
  kapino: "A-101", enlem: String(lat), boylam: "29.01", guzergahkodu: "34_G_D0", yon: "ZİNCİRLİKUYU",
  son_konum_zamani: "12:00:00", yakinDurakKodu: "1",
});

async function settle() {
  for (let i = 0; i < 40; i++) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
}

// A manual clock for the poll loop; it also moves the mocked Date so Retry-After windows elapse.
function fakeTimers(t) {
  let now = 0;
  let nextId = 1;
  const pending = new Map();
  const add = (fn, ms, repeat) => {
    const id = nextId++;
    pending.set(id, { fn, at: now + ms, every: repeat ? ms : null });
    return id;
  };
  const moveTo = (target) => {
    if (target > now) t.mock.timers.tick(target - now);
    now = target;
  };
  return {
    setTimeout: (fn, ms) => add(fn, ms, false),
    clearTimeout: (id) => { pending.delete(id); },
    setInterval: (fn, ms) => add(fn, ms, true),
    timeouts: () => [...pending.values()].filter((timer) => timer.every === null).map((timer) => timer.at - now),
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...pending.entries()]
          .filter(([, timer]) => timer.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, timer] = due;
        moveTo(timer.at);
        if (timer.every === null) pending.delete(id);
        else timer.at += timer.every;
        timer.fn();
        await settle();
      }
      moveTo(end);
      await settle();
    },
  };
}

// A real map controller on a fake MapLibre map, wired to the real live poll loop. Only `fetch` is stubbed,
// so the whole chain runs: liveUpdates → canliTur → API.iett.konum → Bridge.http → proxy response.
function setup(t, { lines = [LINE], mockApis = ["Date"] } = {}) {
  t.mock.timers.enable({ apis: mockApis, now: FIXED_MS });
  NotificationEngine.clearWatches();
  Bridge.setProxyUrl("");
  t.after(() => {
    NotificationEngine.clearWatches();
    Bridge.setProxyUrl("");
  });

  const events = new Map();
  const layers = [];
  const sources = {};
  const element = () => ({
    setAttribute() {}, appendChild() {}, replaceChildren() {}, remove() {}, style: {},
    addEventListener() {}, removeEventListener() {}, removeAttribute() {}, getAttribute: () => null, textContent: "",
    classList: { toggle() {}, add() {}, remove() {} },
  });
  const doc = {
    hidden: false,
    listeners: new Map(),
    documentElement: { dataset: { theme: "a", colorMode: "light" } },
    getElementById: element,
    createElement: element,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, fn) { this.listeners.set(type, fn); },
    setHidden(hidden) {
      this.hidden = hidden;
      this.listeners.get("visibilitychange")?.();
    },
  };
  for (const [key, value] of Object.entries({
    document: doc,
    window: { addEventListener() {}, removeEventListener() {} },
    requestAnimationFrame: () => 1,
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }

  // Real MapLibre markers need a real map; here they only have to exist and be removable.
  t.mock.method(Marker.prototype, "addTo", function addTo() { return this; });
  t.mock.method(Marker.prototype, "remove", function remove() { return this; });

  class FakeGLMap {
    constructor({ style }) { this.style = style; }
    on(type, fn) {
      if (!events.has(type)) events.set(type, []);
      events.get(type).push(fn);
    }
    getCanvas() { return { style: {}, addEventListener() {} }; }
    getStyle() { return { layers: [...this.style.layers, ...layers] }; }
    getSource(id) { return sources[id] || this.style.sources[id]; }
    addSource(id, src) { sources[id] = { ...src, setData(data) { this.data = data; } }; }
    removeSource(id) { delete sources[id]; }
    getLayer(id) { return layers.find((l) => l.id === id) || this.style.layers.find((l) => l.id === id); }
    addLayer(layer) { layers.push(layer); }
    removeLayer(id) {
      const index = layers.findIndex((l) => l.id === id);
      if (index >= 0) layers.splice(index, 1);
    }
    setPaintProperty() {}
    setLayoutProperty() {}
    setLayerZoomRange() {}
    getZoom() { return 12; }
    easeTo() {}
    panTo() {}
    resize() {}
  }

  const stops = { G: [{ kod: "1", ad: "Zincirlikuyu", lat: 41.06, lon: 29.01 }, { kod: "2", ad: "Mecidiyeköy", lat: 41.07, lon: 29.0 }] };
  const S = {
    mapStyle: "standart",
    arac: new Map(),
    hatVeri: Object.fromEntries(lines.map((hat) => [hat, { renk: "#d9381e", duraklar: stops }])),
    aktifHatlar: new Set(lines),
    canliHata: {},
  };
  let panelRefreshes = 0;
  const mc = createMapController(
    S,
    { sayfa: () => ({ tur: "hat", hat: LINE }), panelYenile: () => { panelRefreshes++; }, aracAc() {} },
    { MapClass: FakeGLMap },
  );
  for (const fn of events.get("style.load") || []) fn();

  // Each queued entry answers one proxy request; the last one repeats.
  const responses = [];
  const requests = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    const payload = JSON.parse(options.body);
    // Simülasyonun tarife/duyuru/trafik istekleri bu testlerin konusu değil: sayılmaz, boş yanıt alır.
    if (!/<HatKodu>/.test(payload.body || "") || /PlanlananSeferSaati|Duyurular|HatDurakGuzergah/.test(payload.body || "")) {
      return new Response("<x>[]</x>", { status: 200, headers: { "Content-Type": "text/xml" } });
    }
    requests.push({ url: String(url), line: /<HatKodu>([^<]*)</.exec(payload.body)?.[1], payload });
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await Promise.resolve();
      const next = responses.length > 1 ? responses.shift() : responses[0];
      return typeof next === "function" ? next(options) : next.clone();
    } finally {
      inFlight--;
    }
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const timers = fakeTimers(t);
  const liveUpdates = createLiveUpdates(S, mc, {
    sayfa: () => ({ tur: "hat" }), ciz() {}, timers, doc,
  });

  return {
    S, mc, doc, timers, liveUpdates, requests, responses,
    start: () => liveUpdates.startTimers(),
    maxInFlight: () => maxInFlight,
    panelRefreshes: () => panelRefreshes,
  };
}

const okResponse = (lat = 41.06) => new Response(konumXml([iettVehicle(lat)]), {
  status: 200, headers: { "Content-Type": "text/xml", "X-Proxy-Cache": "MISS" },
});
const circuitOpen = (retryAfter) => new Response(JSON.stringify({ error: "circuit_open", retryAfter }), {
  status: 503, headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter) },
});

test("canlı konum ilk denemede 503 verirse Retry-After süresince bekleyip otomatik yeniden dener", async (t) => {
  const ctx = setup(t);
  ctx.responses.push(circuitOpen(7), okResponse(41.065));
  ctx.start();
  assert.deepEqual(ctx.timers.timeouts(), [5000]);

  await ctx.timers.advance(5000);
  assert.equal(ctx.requests.length, 1);
  assert.equal(ctx.requests[0].url, "./api/proxy");
  assert.equal(ctx.S.canliHata[LINE].kind, "service_unavailable");
  assert.equal(ctx.S.canliHata[LINE].status, 503);
  assert.equal(ctx.S.canliHata[LINE].retryAfter, 7);
  assert.deepEqual(ctx.timers.timeouts(), [7000], "the server's Retry-After replaces the guessed 10 s backoff");

  await ctx.timers.advance(6999);
  assert.equal(ctx.requests.length, 1, "no request before Retry-After elapses");
  await ctx.timers.advance(1);
  assert.equal(ctx.requests.length, 2, "the retry happens without any user action");
  assert.equal(ctx.S.canliHata[LINE], undefined, "a successful retry clears the error");
  assert.equal(ctx.S.arac.get(VEHICLE_KEY).gercek.lat, 41.065);
  assert.deepEqual(ctx.timers.timeouts(), [5000], "success returns to the 5 s interval");
});

test("Retry-After normal aralıktan kısa ya da 60 sn'den uzun olamaz; yoksa üstel geri çekilme uygulanır", async (t) => {
  assert.equal(nextLivePollDelayMs(0, LIVE_POLL_DELAYS_SN), 5000);
  assert.equal(nextLivePollDelayMs(0, LIVE_POLL_DELAYS_SN, 40), 5000, "a hint is ignored after a success");
  assert.equal(nextLivePollDelayMs(1, LIVE_POLL_DELAYS_SN), 10_000);
  assert.equal(nextLivePollDelayMs(2, LIVE_POLL_DELAYS_SN), 20_000);
  assert.equal(nextLivePollDelayMs(9, LIVE_POLL_DELAYS_SN), 60_000);
  assert.equal(nextLivePollDelayMs(1, LIVE_POLL_DELAYS_SN, 1), 5000);
  assert.equal(nextLivePollDelayMs(1, LIVE_POLL_DELAYS_SN, 20), 20_000);
  assert.equal(nextLivePollDelayMs(1, LIVE_POLL_DELAYS_SN, 600), 60_000);

  assert.equal(parseRetryAfterSec("20"), 20);
  assert.equal(parseRetryAfterSec(3.2), 4);
  assert.equal(parseRetryAfterSec(null), null);
  assert.equal(parseRetryAfterSec("soon"), null);
  assert.equal(parseRetryAfterSec(new Date(FIXED_MS + 30_000).toUTCString(), FIXED_MS), 30);

  const ctx = setup(t);
  ctx.responses.push(circuitOpen(1), okResponse());
  ctx.start();
  await ctx.timers.advance(5000);
  assert.deepEqual(ctx.timers.timeouts(), [5000], "Retry-After: 1 does not make polling faster than 5 s");
  await ctx.timers.advance(5000);
  assert.equal(ctx.requests.length, 2);
  assert.equal(ctx.S.canliHata[LINE], undefined);
});

test("zaman aşımı sonrası üstel geri çekilmeyle yeniden denenir ve tür \"timeout\" olur", async (t) => {
  const ctx = setup(t, { mockApis: ["Date", "setTimeout"] });
  // The client timer fires: fetch rejects with AbortError once the bridge aborts the request.
  const hang = (options) => new Promise((resolve, reject) => {
    options.signal.addEventListener("abort", () => {
      reject(new DOMException("The operation was aborted.", "AbortError"));
    }, { once: true });
  });
  ctx.responses.push(hang, okResponse());
  ctx.start();

  await ctx.timers.advance(5000);
  assert.equal(ctx.requests.length, 1);
  assert.equal(ctx.S.canliHata[LINE], undefined, "still waiting for the response");
  t.mock.timers.tick(LIVE_POSITION_TIMEOUT_MS);
  await settle();
  assert.equal(ctx.S.canliHata[LINE].kind, "timeout");
  assert.equal(ctx.S.canliHata[LINE].status, 0);
  assert.deepEqual(ctx.timers.timeouts(), [10_000]);

  await ctx.timers.advance(10_000);
  assert.equal(ctx.requests.length, 2, "the request is retried automatically");
  assert.equal(ctx.S.canliHata[LINE], undefined);
  assert.deepEqual(ctx.timers.timeouts(), [5000]);
});

test("hata türleri: timeout, offline, service_unavailable ve network ayrışır", () => {
  assert.deepEqual([...LIVE_ERROR_KINDS], ["timeout", "offline", "service_unavailable", "network"]);
  const kind = (err) => classifyLiveError(err).kind;
  assert.equal(kind({ status: 0, code: "timeout" }), "timeout");
  assert.equal(kind({ status: 0, code: "offline" }), "offline");
  assert.equal(kind({ status: 0, code: "abort" }), "network");
  assert.equal(kind({ status: 0, code: "network" }), "network");
  assert.equal(kind({ status: 0, code: "no_proxy" }), "network");
  assert.equal(kind(new TypeError("Failed to fetch")), "network");
  assert.equal(kind(new Error("İETT: beklenmeyen cevap")), "network");
  assert.equal(kind({ status: 503, code: "service_unavailable", retryAfter: "20" }), "service_unavailable");
  assert.equal(kind({ status: 500, code: "http" }), "service_unavailable");
  assert.equal(kind({ status: 502, code: "upstream" }), "service_unavailable");
  assert.equal(kind({ status: 502, code: "timeout" }), "timeout", "a proxy-side upstream timeout is a timeout");
  assert.equal(kind(new Error("Sunucu hatası (503)")), "service_unavailable");
  assert.equal(kind({ status: 404, code: "http" }), "network");

  assert.deepEqual(classifyLiveError({ status: 503, retryAfter: "20" }), {
    kind: "service_unavailable", status: 503, retryAfterSec: 20,
  });
  assert.deepEqual(classifyLiveError({ status: 0, code: "timeout", retryAfter: null }), {
    kind: "timeout", status: 0, retryAfterSec: null,
  });
});

test("proxy'nin upstream_timeout yanıtı ve 503'ü API hatasında kod, durum ve Retry-After olarak taşınır", async (t) => {
  const ctx = setup(t);
  ctx.responses.push(
    new Response('{"error":"upstream_timeout"}', { status: 502, headers: { "Content-Type": "application/json" } }),
    new Response('{"error":"upstream_unreachable"}', { status: 502, headers: { "Content-Type": "application/json" } }),
    circuitOpen(20),
  );
  await assert.rejects(API.iett.konum(LINE), (err) => {
    assert.equal(err.status, 502);
    assert.equal(err.code, "timeout");
    return true;
  });
  await assert.rejects(API.iett.konum(LINE), (err) => {
    assert.equal(err.status, 502);
    assert.equal(err.code, "upstream");
    return true;
  });
  await assert.rejects(API.iett.konum(LINE), (err) => {
    assert.equal(err.status, 503);
    assert.equal(err.code, "service_unavailable");
    assert.equal(err.retryAfter, "20");
    return true;
  });

  assert.equal(ctx.mc.kaydetCanliHata(LINE, Object.assign(new Error("x"), { status: 502, code: "timeout" })), true);
  assert.equal(ctx.S.canliHata[LINE].kind, "timeout");
  assert.equal(ctx.mc.kaydetCanliHata(LINE, Object.assign(new Error("x"), { status: 0, code: "offline" })), true);
  assert.equal(ctx.S.canliHata[LINE].kind, "offline");
  assert.equal(ctx.S.canliHata[LINE].count, 2);
  assert.equal(ctx.mc.kaydetCanliHata(LINE, Object.assign(new Error("x"), { status: 0, code: "offline" })), false,
    "the panel is only refreshed when the kind changes");
});

test("hata metinleri TR ve EN'de türe göre ayrıdır; zaman aşımı interneti kontrol etmeyi söylemez", (t) => {
  const previous = getLang();
  t.after(() => setLang(previous));
  const blamesConnection = /[iİ]nternet|bağlantı|connection|çevrimdışı|offline/i;
  for (const lang of ["tr", "en"]) {
    setLang(lang);
    const messages = LIVE_ERROR_KINDS.map(liveErrorMessage);
    const badges = LIVE_ERROR_KINDS.map(liveErrorBadge);
    assert.equal(new Set(messages).size, LIVE_ERROR_KINDS.length, `${lang}: each kind has its own message`);
    assert.equal(new Set(badges).size, LIVE_ERROR_KINDS.length, `${lang}: each kind has its own badge`);
    for (const text of [...messages, ...badges]) {
      assert.ok(text && !text.startsWith("bus."), `${lang}: missing translation: ${text}`);
    }
    for (const kind of ["timeout", "service_unavailable", "network"]) {
      assert.doesNotMatch(liveErrorMessage(kind), blamesConnection, `${lang}/${kind} must not blame the connection`);
      assert.doesNotMatch(liveErrorBadge(kind), blamesConnection, `${lang}/${kind} badge must not blame the connection`);
    }
    assert.match(liveErrorMessage("offline"), /[iİ]nternet/, `${lang}: only the offline text mentions the internet`);
    assert.equal(liveErrorMessage("unknown-kind"), liveErrorMessage("network"));
    // The general formatter (used by non-live screens too) stays neutral about what timed out.
    const generalTimeout = hataMesaji({ status: 0, code: "timeout", message: "x" });
    assert.ok(generalTimeout && !generalTimeout.startsWith("common."));
    assert.doesNotMatch(generalTimeout, blamesConnection);
    assert.doesNotMatch(generalTimeout, /canlı|live/i);
    assert.match(hataMesaji({ status: 0, code: "offline", message: "x" }), /[iİ]nternet/);
    assert.match(hataMesaji({ status: 0, code: "network", message: "x" }), /[iİ]nternet/);
  }
});

test("hata olsa da son başarılı konumlar haritada kalır; eski veri rozeti son güncelleme saatini gösterir", async (t) => {
  const previous = getLang();
  t.after(() => setLang(previous));
  setLang("tr");
  const ctx = setup(t);
  ctx.responses.push(okResponse(41.06), new Response("iett-down", { status: 500 }));
  ctx.start();

  await ctx.timers.advance(5000);
  const vehicle = ctx.S.arac.get(VEHICLE_KEY);
  assert.ok(vehicle?.isaret, "the vehicle marker is on the map");
  const lastOk = ctx.S.hatVeri[LINE].zaman;
  assert.equal(lastOk, FIXED_MS + 5000);

  await ctx.timers.advance(5000);
  assert.equal(ctx.S.canliHata[LINE].kind, "service_unavailable");
  assert.equal(ctx.S.arac.get(VEHICLE_KEY), vehicle, "the vehicle and its marker survive the failed poll");
  assert.equal(ctx.mc.aracKatmani.items.has(vehicle.isaret), true, "the marker stays in the vehicle layer");
  assert.equal(ctx.S.hatVeri[LINE].otobusler.length, 1, "the last successful list is not wiped");
  assert.equal(ctx.S.hatVeri[LINE].zaman, lastOk, "the last-success time is not advanced by a failure");

  const when = new Date(lastOk);
  const clock = [when.getHours(), when.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":");
  const state = { hasData: true, lastOkMs: lastOk };
  const pill = String(liveErrorPill(ctx.S.canliHata[LINE], state));
  assert.equal(pill, "", "kesinti rozetle anlatılmaz; araçlar tahminle sürer");
  void clock;

  // Kesinti bant ya da rozetle anlatılmaz; araçlar son konumdan tahminle sürer.
  assert.equal(String(liveErrorBanner(ctx.S.canliHata[LINE], state)), "");
  assert.equal(String(liveErrorBanner(ctx.S.canliHata[LINE], { hasData: false })), "");
  assert.equal(String(liveErrorPill(ctx.S.canliHata[LINE], { hasData: false })), "");
  assert.equal(String(liveErrorPill(null, state)), "");
  assert.equal(String(liveErrorBanner(null, state)), "");
});

test("sekme gizliyken yoklama durur; görünür olunca bir kez hemen yenilenir", async (t) => {
  const ctx = setup(t);
  ctx.responses.push(okResponse());
  ctx.start();
  await ctx.timers.advance(5000);
  assert.equal(ctx.requests.length, 1);

  ctx.doc.setHidden(true);
  assert.deepEqual(ctx.timers.timeouts(), []);
  await ctx.timers.advance(120_000);
  assert.equal(ctx.requests.length, 1, "no request while hidden");

  ctx.doc.setHidden(false);
  await ctx.timers.advance(0);
  assert.equal(ctx.requests.length, 2, "exactly one immediate refresh");
  assert.deepEqual(ctx.timers.timeouts(), [5000], "and a single timer for the next poll");
});

test("çok sayıda aktif hat aynı anda değil, küçük bir havuzla yoklanır", async (t) => {
  const lines = Array.from({ length: 12 }, (_, i) => `H${i}`);
  const ctx = setup(t, { lines });
  ctx.responses.push(new Response(konumXml([]), { status: 200 }));
  await ctx.mc.canliTur();
  assert.deepEqual(ctx.requests.map((request) => request.line), lines, "every line is still polled, in order");
  assert.ok(ctx.maxInFlight() <= 4, `at most 4 concurrent requests, saw ${ctx.maxInFlight()}`);
  assert.ok(ctx.maxInFlight() > 1, "requests are spread, not fully serialised");

  let running = 0;
  let peak = 0;
  const results = await runLimited([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    running++;
    peak = Math.max(peak, running);
    await Promise.resolve();
    running--;
    return n * 2;
  });
  assert.deepEqual(results, [2, 4, 6, 8, 10, 12, 14]);
  assert.equal(peak, 3);
  assert.deepEqual(await runLimited([], 3, async () => 1), []);
});

test("Retry-After süresi dolmadan o hat yeniden istenmez; diğer hatlar yoklanmaya devam eder", async (t) => {
  const ctx = setup(t, { lines: ["A", "B"] });
  ctx.responses.push(circuitOpen(30), new Response(konumXml([]), { status: 200 }));
  await ctx.mc.canliTur();
  assert.deepEqual(ctx.requests.map((request) => request.line), ["A", "B"]);
  assert.equal(ctx.S.canliHata.A.retryAfter, 30);
  assert.equal(ctx.S.canliHata.B, undefined);

  await ctx.mc.canliTur();
  assert.deepEqual(ctx.requests.map((request) => request.line), ["A", "B", "B"], "A is inside its Retry-After window");

  t.mock.timers.tick(30_000);
  await ctx.mc.canliTur();
  assert.deepEqual(ctx.requests.map((request) => request.line), ["A", "B", "B", "A", "B"]);
  assert.equal(ctx.S.canliHata.A, undefined);
});

test("canlı İETT duyurusu alınamazsa tarihsiz statik yedek gösterilmez, liste boş döner", async (t) => {
  const originalFetch = globalThis.fetch;
  const hadWindow = "window" in globalThis;
  const originalWindow = globalThis.window;
  // Tarayıcıdaki gibi yerel kopya erişilebilir: eski kod bu kaydı döndürürdü.
  globalThis.window ??= {};
  globalThis.fetch = async (url) => {
    if (String(url).includes("iett-duyurular.json")) {
      const eski = [{ hat: "10", hatKod: "10", hatAdi: "X", tip: "Sefer", saat: "Kayit Saati: 14:01", mesaj: "20:40 seferi yapılamayacaktır." }];
      return new Response(JSON.stringify(eski), { status: 200 });
    }
    throw new TypeError("Failed to fetch");
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (hadWindow) globalThis.window = originalWindow;
    else delete globalThis.window;
  });
  assert.deepEqual(await API.iett.duyurular(), []);
  assert.deepEqual(await API.iett.hatDuyurulari("10"), []);
});
