import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

const { Bridge, hostHealth, setTrProxyBase, trProxyState } = await import("../../src/core/bridge.js");

// Sunucu sağlık durumu modül düzeyindedir: bir testin işaretlediği kapalı sunucu ötekine sızmasın.
beforeEach(() => { hostHealth(true); setTrProxyBase(""); });

const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Mobile) IstanbulUlasim/4.0 (+https://istanbululasim.org)";

function snapshotGlobals() {
  return {
    window: globalThis.window,
    document: globalThis.document,
    Blob: globalThis.Blob,
    URL: globalThis.URL,
  };
}

function restoreGlobals(snap) {
  for (const [key, value] of Object.entries(snap)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
}

function setCapacitor(platform, plugins = {}) {
  globalThis.window = {
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => platform,
      Plugins: plugins,
    },
  };
}

function makeCapacitorHttp(capture) {
  return {
    request: async (req) => {
      capture.request = req;
      return { status: 200, data: "ok" };
    },
  };
}

// ---- Bridge.http: platforma göre User-Agent ----

test("Bridge.http Android native keeps the fixed Android User-Agent", async () => {
  const snap = snapshotGlobals();
  try {
    const capture = {};
    setCapacitor("android", { CapacitorHttp: makeCapacitorHttp(capture) });
    const res = await Bridge.http({ url: "https://api.ibb.gov.tr/test", method: "GET" });
    assert.equal(res.status, 200);
    assert.equal(capture.request.headers["User-Agent"], ANDROID_UA);
  } finally {
    restoreGlobals(snap);
  }
});

test("Bridge.http iOS native does not send the Android User-Agent", async () => {
  const snap = snapshotGlobals();
  try {
    const capture = {};
    setCapacitor("ios", { CapacitorHttp: makeCapacitorHttp(capture) });
    const res = await Bridge.http({ url: "https://api.ibb.gov.tr/test", method: "GET" });
    assert.equal(res.status, 200);
    const ua = capture.request.headers["User-Agent"];
    assert.ok(typeof ua === "string" && ua.length > 0, "iOS must send a User-Agent");
    assert.ok(!ua.includes("Android"), `iOS User-Agent must not contain Android: ${ua}`);
    assert.ok(!ua.includes("Linux"), `iOS User-Agent must not contain Linux: ${ua}`);
    assert.ok(ua.includes("IstanbulUlasim/4.0 (+https://istanbululasim.org)"), `iOS User-Agent keeps app token: ${ua}`);
    assert.ok(ua.includes("iPhone") || ua.includes("iPad"), `iOS User-Agent should look like iOS: ${ua}`);
  } finally {
    restoreGlobals(snap);
  }
});

test("Bridge.http Android UA still allows explicit header override", async () => {
  const snap = snapshotGlobals();
  try {
    const capture = {};
    setCapacitor("android", { CapacitorHttp: makeCapacitorHttp(capture) });
    await Bridge.http({ url: "https://api.ibb.gov.tr/test", headers: { "User-Agent": "CustomUA" } });
    assert.equal(capture.request.headers["User-Agent"], "CustomUA");
  } finally {
    restoreGlobals(snap);
  }
});

// ---- Bridge.saveFile: Android (değişmez davranış) ----

test("Bridge.saveFile Android uses native FileExport plugin", async () => {
  const snap = snapshotGlobals();
  try {
    const calls = [];
    setCapacitor("android", {
      FileExport: {
        saveJson: async (args) => {
          calls.push(args);
          return { saved: true, bytes: 12, uri: "content://x", filename: args.filename };
        },
      },
    });
    const res = await Bridge.saveFile({ filename: "fav.json", content: "{}" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].filename, "fav.json");
    assert.equal(calls[0].content, "{}");
    assert.equal(calls[0].mimeType, "application/json");
    assert.deepEqual(res, { saved: true, cancelled: false, uri: "content://x", filename: "fav.json", bytes: 12 });
  } finally {
    restoreGlobals(snap);
  }
});

test("Bridge.saveFile Android without FileExport still throws export-unavailable", async () => {
  const snap = snapshotGlobals();
  try {
    setCapacitor("android", {});
    await assert.rejects(
      Bridge.saveFile({ filename: "fav.json", content: "{}" }),
      (err) => err.code === "export-unavailable",
    );
  } finally {
    restoreGlobals(snap);
  }
});

test("Bridge.saveFile Android native cancelled result", async () => {
  const snap = snapshotGlobals();
  try {
    setCapacitor("android", { FileExport: { saveJson: async () => ({ cancelled: true }) } });
    const res = await Bridge.saveFile({ filename: "fav.json", content: "{}" });
    assert.deepEqual(res, { saved: false, cancelled: true });
  } finally {
    restoreGlobals(snap);
  }
});

// ---- Bridge.saveFile: iOS ----

function makeDocumentSpy() {
  const spy = { clicks: [], appended: [], removed: 0 };
  const link = {
    style: {},
    set href(v) { spy.href = v; },
    get href() { return spy.href; },
    set download(v) { spy.download = v; },
    get download() { return spy.download; },
    rel: "",
    click() { spy.clicks.push({ href: spy.href, download: spy.download }); },
    remove() { spy.removed += 1; },
  };
  const documentMock = {
    createElement: (tag) => {
      assert.equal(tag, "a");
      return link;
    },
    body: { appendChild: (el) => spy.appended.push(el) },
  };
  return { spy, documentMock };
}

test("Bridge.saveFile iOS with native FileExport uses it", async () => {
  const snap = snapshotGlobals();
  try {
    const calls = [];
    setCapacitor("ios", {
      FileExport: { saveJson: async (args) => { calls.push(args); return { saved: true, bytes: 3, filename: args.filename }; } },
      Share: { share: async () => { throw new Error("share must not be used"); } },
    });
    const res = await Bridge.saveFile({ filename: "fav.json", content: "{}" });
    assert.equal(calls.length, 1);
    assert.equal(res.saved, true);
    assert.equal(res.bytes, 3);
  } finally {
    restoreGlobals(snap);
  }
});

test("Bridge.saveFile iOS without FileExport falls back to web download", async () => {
  const snap = snapshotGlobals();
  try {
    setCapacitor("ios", {});
    const { spy, documentMock } = makeDocumentSpy();
    globalThis.document = documentMock;
    const res = await Bridge.saveFile({ filename: "fav.json", content: "{}" });
    assert.deepEqual(res, { saved: true, cancelled: false, filename: "fav.json" });
    assert.equal(spy.clicks.length, 1, "web fallback must trigger an anchor download");
    assert.equal(spy.clicks[0].download, "fav.json");
    assert.equal(spy.appended.length, 1);
    assert.equal(spy.removed, 1);
  } finally {
    restoreGlobals(snap);
  }
});

test("Bridge.saveFile iOS without FileExport falls back to share when Share plugin exists", async () => {
  const snap = snapshotGlobals();
  try {
    const shared = [];
    setCapacitor("ios", { Share: { share: async (opts) => { shared.push(opts); } } });
    const { spy, documentMock } = makeDocumentSpy();
    globalThis.document = documentMock;
    const res = await Bridge.saveFile({ filename: "fav.json", content: '{"a":1}' });
    assert.equal(shared.length, 1, "iOS share fallback must call Plugins.Share.share");
    assert.equal(shared[0].title, "fav.json");
    assert.equal(shared[0].text, '{"a":1}');
    assert.deepEqual(res, { saved: true, cancelled: false, filename: "fav.json" });
    assert.equal(spy.clicks.length, 0, "web download must not run when share is used");
  } finally {
    restoreGlobals(snap);
  }
});

test("Bridge.saveFile iOS share cancellation resolves cancelled", async () => {
  const snap = snapshotGlobals();
  try {
    setCapacitor("ios", { Share: { share: async () => { throw new Error("Share canceled"); } } });
    const res = await Bridge.saveFile({ filename: "fav.json", content: "{}" });
    assert.deepEqual(res, { saved: false, cancelled: true });
  } finally {
    restoreGlobals(snap);
  }
});

test("Bridge.saveFile iOS without FileExport does not throw export-unavailable", async () => {
  const snap = snapshotGlobals();
  try {
    setCapacitor("ios", {});
    const { documentMock } = makeDocumentSpy();
    globalThis.document = documentMock;
    await assert.doesNotReject(Bridge.saveFile({ filename: "fav.json", content: "{}" }));
  } finally {
    restoreGlobals(snap);
  }
});

test("Bridge.saveFile still rejects invalid args on iOS and Android", async () => {
  const snap = snapshotGlobals();
  try {
    for (const platform of ["android", "ios"]) {
      setCapacitor(platform, {});
      await assert.rejects(
        Bridge.saveFile({ filename: "", content: "x" }),
        (err) => err.code === "invalid-args",
      );
      await assert.rejects(
        Bridge.saveFile({ filename: "x", content: null }),
        (err) => err.code === "invalid-args",
      );
    }
  } finally {
    restoreGlobals(snap);
  }
});

// ---- Bridge.http: yapılandırılmış ağ hataları, yerel proxy yedeği, proxy mandalı ----

const PAGES_PROXY = "https://istanbululasim.org/api/proxy";
const IETT_URL = "https://api.ibb.gov.tr/iett/FiloDurum/SeferGerceklesme.asmx";

function stubFetch(t, impl) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return impl(String(url), options, calls);
  };
  t.after(() => { globalThis.fetch = original; });
  return calls;
}

function useGlobals(t, capacitor) {
  const snap = snapshotGlobals();
  t.after(() => {
    restoreGlobals(snap);
    Bridge.setProxyUrl("");
  });
  Bridge.setProxyUrl("");
  if (capacitor) setCapacitor(capacitor.platform, capacitor.plugins);
  else globalThis.window = {};
}

function setOnline(t, online) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: online } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else delete globalThis.navigator;
  });
}

const okResponse = (text = "proxied") => new Response(text, { status: 200, headers: { "X-Proxy-Cache": "MISS" } });

test("Bridge.http Capacitor: CapacitorHttp hatasında özel proxy olmadan pages.dev proxy yedeğine düşer", async (t) => {
  useGlobals(t, {
    platform: "android",
    plugins: { CapacitorHttp: { request: async () => { throw new Error("Unable to resolve host"); } } },
  });
  assert.equal(Bridge.getProxyUrl(), "", "no custom proxy is configured");
  const calls = stubFetch(t, () => okResponse());

  const res = await Bridge.http({ url: IETT_URL, method: "POST", headers: { SOAPAction: "x" }, body: "<soap/>" });
  assert.equal(res.status, 200);
  assert.equal(res.text, "proxied");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, PAGES_PROXY);
  assert.equal(calls[0].options.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    url: IETT_URL, method: "POST", headers: { SOAPAction: "x" }, body: "<soap/>",
  });
});

test("Bridge.http Capacitor: CapacitorHttp eklentisi yoksa göreli yol yerine pages.dev proxy kullanılır", async (t) => {
  useGlobals(t, { platform: "ios", plugins: {} });
  const calls = stubFetch(t, () => okResponse());
  const res = await Bridge.http({ url: IETT_URL });
  assert.equal(res.status, 200);
  assert.deepEqual(calls.map((call) => call.url), [PAGES_PROXY]);
});

test("Bridge.http Capacitor: özel proxy ayarlıysa yedek olarak o kullanılır", async (t) => {
  useGlobals(t, {
    platform: "android",
    plugins: { CapacitorHttp: { request: async () => { throw new Error("timeout"); } } },
  });
  Bridge.setProxyUrl("https://proxy.example.test/");
  const calls = stubFetch(t, () => okResponse());
  await Bridge.http({ url: IETT_URL });
  assert.deepEqual(calls.map((call) => call.url), ["https://proxy.example.test/api/proxy"]);
});

test("Bridge.http Capacitor: yedek proxy de düşerse yapılandırılmış ağ hatası fırlatır", async (t) => {
  useGlobals(t, {
    platform: "android",
    plugins: { CapacitorHttp: { request: async () => { throw new Error("native failure"); } } },
  });
  stubFetch(t, () => { throw new TypeError("Failed to fetch"); });
  await assert.rejects(Bridge.http({ url: IETT_URL }), (err) => {
    assert.equal(err.status, 0);
    assert.equal(err.code, "network");
    return true;
  });
});

test("Bridge.http: süre dolunca status 0 ve code \"timeout\" taşıyan hata fırlatır", async (t) => {
  useGlobals(t);
  stubFetch(t, (url, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener("abort", () => {
      reject(new DOMException("The operation was aborted.", "AbortError"));
    }, { once: true });
  }));
  await assert.rejects(Bridge.http({ url: IETT_URL, timeoutMs: 5 }), (err) => {
    assert.equal(err.status, 0);
    assert.equal(err.code, "timeout");
    assert.equal(err.retryAfter, null);
    return true;
  });
});

test("Bridge.http: çevrimdışı, iptal ve genel ağ hataları ayrı kodlarla ayrışır", async (t) => {
  useGlobals(t);
  let failure = new TypeError("Failed to fetch");
  stubFetch(t, () => { throw failure; });
  const codeOf = async () => {
    try {
      await Bridge.http({ url: IETT_URL });
    } catch (err) {
      assert.equal(err.status, 0);
      return err.code;
    }
    return null;
  };

  setOnline(t, true);
  assert.equal(await codeOf(), "network");
  failure = new DOMException("The user aborted a request.", "AbortError");
  assert.equal(await codeOf(), "abort");
  failure = new TypeError("Failed to fetch");
  setOnline(t, false);
  assert.equal(await codeOf(), "offline");
});

test("Bridge.http: HTTP yanıtı status ve Retry-After değerini taşır", async (t) => {
  useGlobals(t);
  stubFetch(t, () => new Response('{"error":"circuit_open"}', { status: 503, headers: { "Retry-After": "20" } }));
  const res = await Bridge.http({ url: IETT_URL });
  assert.equal(res.status, 503);
  assert.equal(res.retryAfter, "20");
});

test("Bridge.http: proxy 404'ü kalıcı mandal değildir; birkaç istekten sonra proxy yeniden denenir", async (t) => {
  useGlobals(t);
  let status = 404;
  const calls = stubFetch(t, () => (status === 200 ? okResponse() : new Response("not found", { status })));
  const noProxy = (err) => {
    assert.equal(err.noProxy, true);
    assert.equal(err.code, "no_proxy");
    return true;
  };

  await assert.rejects(Bridge.http({ url: IETT_URL }), noProxy);
  assert.equal(calls.length, 1);

  // The next two requests are answered locally, without hitting the missing proxy again.
  await assert.rejects(Bridge.http({ url: IETT_URL }), noProxy);
  await assert.rejects(Bridge.http({ url: IETT_URL }), noProxy);
  assert.equal(calls.length, 1);

  // After that the proxy is probed again; once it answers, requests flow normally.
  status = 200;
  const res = await Bridge.http({ url: IETT_URL });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 2);
  await Bridge.http({ url: IETT_URL });
  assert.equal(calls.length, 3);
});

test("Bridge.http: proxy mandalı süre dolunca da açılır", async (t) => {
  useGlobals(t);
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const calls = stubFetch(t, () => new Response("not found", { status: 404 }));
  await assert.rejects(Bridge.http({ url: IETT_URL }));
  await assert.rejects(Bridge.http({ url: IETT_URL }));
  assert.equal(calls.length, 1);
  t.mock.timers.tick(30_000);
  await assert.rejects(Bridge.http({ url: IETT_URL }));
  assert.equal(calls.length, 2, "30 s later the proxy is asked again");
});

test("Bridge.http proxy sırası: tek sunucu yuvaların hepsini tutamaz; sırada kapanan sunucuya istek gitmez", async (t) => {
  const origWin = globalThis.window;
  globalThis.window = {};
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin; });
  const pending = [];
  const sent = [];
  globalThis.fetch = (url, opt) => {
    const target = JSON.parse(opt.body).url;
    sent.push(target);
    return new Promise((resolve) => pending.push({ target, resolve }));
  };
  const reply = (status, text) => ({ status, headers: new Headers(), text: async () => text });
  const ibb = (i) => Bridge.http({ url: `https://api.ibb.gov.tr/iett/x${i}.asmx`, method: "POST", body: `<q${i}/>` });
  const ibbCalls = [0, 1, 2, 3, 4].map(ibb).map((p) => p.catch((e) => e));
  const ferry = Bridge.http({ url: "https://sehirhatlari.istanbul/tr/seferler" });
  await new Promise((r) => setImmediate(r));
  assert.equal(sent.filter((u) => u.includes("api.ibb")).length, 3, "aynı sunucuya en çok 3 eşzamanlı istek");
  assert.ok(sent.some((u) => u.includes("sehirhatlari")), "başka sunucu sırada beklemez");

  // İlk İBB isteği 522 ile döner → sunucu kapalı; sıradaki İBB istekleri gönderilmeden düşer.
  pending.find((p) => p.target.includes("x0")).resolve(reply(522, "error code: 522"));
  pending.find((p) => p.target.includes("sehirhatlari")).resolve(reply(200, "ok"));
  assert.equal((await ferry).status, 200);
  for (const p of pending.filter((q) => q.target.includes("api.ibb") && !q.target.includes("x0"))) p.resolve(reply(522, "error code: 522"));
  const results = await Promise.all(ibbCalls);
  assert.equal(sent.filter((u) => u.includes("api.ibb")).length, 3, "kapandıktan sonra sıradakiler gönderilmedi");
  assert.ok(results.slice(3).every((r) => r?.hostDown), "sıradakiler beklemeden 'servis yanıt vermiyor' hatası aldı");
});

test("Bridge.http web: canlı veri önce Türkiye proxy'sinden istenir; o yanıt verirse Cloudflare'e gidilmez", async (t) => {
  const origWin = globalThis.window;
  globalThis.window = {};
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; setTrProxyBase(""); if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin; });
  setTrProxyBase("https://tr.example/");
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    return { status: 200, headers: new Headers(), text: async () => "<ok/>" };
  };
  const res = await Bridge.http({ url: "https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetLines" });
  assert.equal(res.status, 200);
  assert.deepEqual(seen, ["https://tr.example/api/proxy"]);
});

test("Bridge.http web: Türkiye proxy'sine ulaşılamazsa Cloudflare proxy'sine düşer ve bir süre onu kullanır", async (t) => {
  const origWin = globalThis.window;
  globalThis.window = {};
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; setTrProxyBase(""); if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin; });
  setTrProxyBase("https://tr.example");
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    if (String(url).startsWith("https://tr.example")) throw new TypeError("Failed to fetch");
    return { status: 200, headers: new Headers(), text: async () => "<ok/>" };
  };
  const url = "https://api.ibb.gov.tr/ispark/Park";
  assert.equal((await Bridge.http({ url })).status, 200);
  assert.deepEqual(seen, ["https://tr.example/api/proxy", "./api/proxy"]);
  assert.equal(trProxyState().down, true);
  await Bridge.http({ url });
  assert.deepEqual(seen.slice(2), ["./api/proxy"], "kapalı Türkiye proxy'si bir süre denenmez");
});

test("Bridge.http web: Türkiye proxy'sinin ön sunucu hatası (Bad Gateway) yedeğe düşürür; hedef servisin hatası düşürmez", async (t) => {
  const origWin = globalThis.window;
  globalThis.window = {};
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; setTrProxyBase(""); if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin; });
  setTrProxyBase("https://tr.example");
  let trReply = { status: 502, text: '{"error":"upstream_timeout"}' };
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    const r = String(url).startsWith("https://tr.example") ? trReply : { status: 200, text: "<ok/>" };
    return { status: r.status, headers: new Headers(), text: async () => r.text };
  };
  const konum = { url: "https://api.ibb.gov.tr/iett/FiloDurum/SeferGerceklesme.asmx", method: "POST", body: "<GetHatOtoKonum_json/>" };
  // Hedef servisin zaman aşımı (proxy çalışıyor): yanıt olduğu gibi döner, yedeğe geçilmez.
  assert.equal((await Bridge.http(konum)).status, 502);
  assert.deepEqual(seen, ["https://tr.example/api/proxy"]);
  assert.equal(trProxyState().down, false);
  // Ön sunucu hatası (proxy kapalı): yedeğe düşülür.
  trReply = { status: 502, text: "<html>Bad Gateway</html>" };
  assert.equal((await Bridge.http(konum)).status, 200);
  assert.deepEqual(seen.slice(1), ["https://tr.example/api/proxy", "./api/proxy"]);
  assert.equal(trProxyState().down, true);
});

test("Bridge.http Capacitor: doğrudan istek düşerse önce Türkiye proxy'si, o da düşerse pages.dev", async (t) => {
  const origWin = globalThis.window;
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; setTrProxyBase(""); if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin; });
  globalThis.window = {
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: { CapacitorHttp: { request: async () => { throw new Error("native down"); } } },
    },
  };
  setTrProxyBase("https://tr.example");
  const seen = [];
  let trUp = true;
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    if (String(url).startsWith("https://tr.example") && !trUp) throw new TypeError("Failed to fetch");
    return { status: 200, headers: new Headers(), text: async () => "<ok/>" };
  };
  await Bridge.http({ url: "https://api.ibb.gov.tr/ispark/Park" });
  assert.deepEqual(seen, ["https://tr.example/api/proxy"]);
  trUp = false;
  await Bridge.http({ url: "https://api.ibb.gov.tr/ispark/Park" });
  assert.deepEqual(seen.slice(1), ["https://tr.example/api/proxy", "https://istanbululasim.org/api/proxy"]);
});
