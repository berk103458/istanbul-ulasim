import assert from "node:assert/strict";
import test from "node:test";

const { Bridge } = await import("../../src/core/bridge.js");

const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Mobile) IstanbulUlasim/4.0";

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
    assert.ok(ua.includes("IstanbulUlasim/4.0"), `iOS User-Agent keeps app token: ${ua}`);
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
