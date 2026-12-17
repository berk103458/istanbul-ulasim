import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { MAX_REPORTS, errorPayload, installErrorReporting, scrub } from "../../src/core/errorReport.js";
import { MAX_COUNT, MAX_DAILY_ROWS, handleErrorReport } from "../../server/errorReport.js";
import worker from "../../worker.js";
import cleanup from "../../cron/hataTemizlik.js";

function errorEvent(win, error, extra = {}) {
  const ev = new Event("error");
  Object.assign(ev, { error, message: error?.message, filename: "https://istanbululasim.org/assets/app.js?v=3", lineno: 12, colno: 4, ...extra });
  return ev;
}

test("scrub: origin, sorgu dizesi ve koordinata benzeyen sayılar gönderilmez", () => {
  const out = scrub("at f (https://istanbululasim.org/assets/a.js?lat=41.0082&lon=28.9784:10:5) 41.008237 29.0211", 500);
  assert.equal(out, "at f (/assets/a.js:10:5) # #");
  assert.equal(scrub("x".repeat(50), 10).length, 10);
});

test("errorPayload: hata ve reddedilmiş söz; tarayıcı gürültüsü atlanır", () => {
  const p = errorPayload({ type: "error", error: new TypeError("a is undefined"), filename: "https://istanbululasim.org/x.js", lineno: 3, colno: 9 }, { version: "2.0.0", runtime: "web" });
  assert.equal(p.kind, "error");
  assert.equal(p.name, "TypeError");
  assert.equal(p.source, "/x.js");
  assert.deepEqual([p.line, p.col, p.version], [3, 9, "2.0.0"]);
  assert.equal(errorPayload({ type: "unhandledrejection", reason: "metin" }).message, "metin");
  assert.equal(errorPayload({ type: "error", message: "ResizeObserver loop completed with undelivered notifications." }), null);
  assert.equal(errorPayload({ type: "error", message: "Script error." }), null);
});

test("installErrorReporting: tekrarları ayıklar, oturum sınırına uyar, kaynak hatalarını atlar", () => {
  const win = new EventTarget();
  const sent = [];
  const errors = installErrorReporting({ win, url: "/api/err", send: (url, p) => sent.push([url, p]) });

  win.dispatchEvent(errorEvent(win, new Error("bir")));
  win.dispatchEvent(errorEvent(win, new Error("bir")));
  assert.equal(sent.length, 1, "aynı hata bir kez");
  assert.equal(sent[0][0], "/api/err");

  // <img> 404'ü yakalama aşamasında pencereye "error" olarak ulaşır; hedefi pencere değildir.
  const handlers = {};
  const stub = { addEventListener: (type, fn) => (handlers[type] = fn), removeEventListener() {} };
  installErrorReporting({ win: stub, send: () => assert.fail("kaynak hatası gönderilmemeli") });
  handlers.error({ type: "error", target: { tagName: "IMG" }, message: "yüklenemedi" });

  const rej = new Event("unhandledrejection");
  rej.reason = new Error("söz");
  win.dispatchEvent(rej);
  assert.equal(sent.at(-1)[1].kind, "rejection");

  errors.report(new Error("açılış"));
  assert.equal(sent.at(-1)[1].message, "açılış");

  for (let i = 0; i < 10; i += 1) win.dispatchEvent(errorEvent(win, new Error("hata " + i)));
  assert.equal(sent.length, MAX_REPORTS);

  errors.dispose();
  const before = sent.length;
  win.dispatchEvent(errorEvent(win, new Error("sonra")));
  assert.equal(sent.length, before);
});

test("installErrorReporting: gönderim hatası uygulamaya sızmaz", () => {
  const win = new EventTarget();
  installErrorReporting({ win, send: () => { throw new Error("ağ yok"); } });
  assert.doesNotThrow(() => win.dispatchEvent(errorEvent(win, new Error("x"))));
});

const post = (body, headers = {}) =>
  new Request("https://istanbululasim.org/api/err", { method: "POST", body, headers: { "Content-Type": "text/plain", ...headers } });

test("/api/err: geçerli bildirimi tek satır JSON olarak loglar, alanları kırpar", async () => {
  const lines = [];
  const res = await handleErrorReport(post(JSON.stringify({ message: "m".repeat(400), line: "7", extra: "atılır" }), { Origin: "capacitor://localhost" }), { log: (l) => lines.push(l) });
  assert.equal(res.status, 204);
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.type, "client_error");
  assert.equal(entry.message.length, 300);
  assert.equal(entry.line, 7);
  assert.equal(entry.extra, undefined);
});

test("/api/err: yanlış yöntem, yabancı origin, bozuk ve büyük gövde reddedilir", async () => {
  const log = () => assert.fail("loglanmamalı");
  assert.equal((await handleErrorReport(new Request("https://istanbululasim.org/api/err"), { log })).status, 405);
  assert.equal((await handleErrorReport(post('{"message":"x"}', { Origin: "https://kotu.example" }), { log })).status, 403);
  assert.equal((await handleErrorReport(post("{bozuk"), { log })).status, 400);
  assert.equal((await handleErrorReport(post('{"message":""}'), { log })).status, 400);
  assert.equal((await handleErrorReport(post(JSON.stringify({ message: "x".repeat(5000) })), { log })).status, 413);
});

test("worker /api/err yolunu hata ucuna yönlendirir", async (t) => {
  const original = console.log;
  console.log = () => {};
  t.after(() => { console.log = original; });
  const res = await worker.fetch(post('{"message":"x"}'), { ASSETS: { fetch: () => assert.fail("statik dosyaya düşmemeli") } }, {});
  assert.equal(res.status, 204);
});

test("scrub: kısa ondalık, boşluklu sorgu, e-posta ve adres kaçmaz; sürüm ve satır:sütun kalır", () => {
  const cases = [
    ["konum 41.012,28.97.", "konum #,#."],
    ["GET /api/x?q=Bağdat Caddesi 12: Kadıköy", "GET /api/x"],
    ["at f (https://istanbululasim.org/a.js?q=ev adresim:10:5)", "at f (/a.js:10:5)"],
    ["arama ?from=Ev Adresi: Moda", "arama "],
    ["kullanıcı ali.veli+1@example.com.tr yok", "kullanıcı <e-posta> yok"],
    ["bulunamadı: Caferağa Mah. Moda Cad. No:12", "bulunamadı: <adres>"],
    ["?q=12:30:00 Moda Sahil", ""],
    ["ŞAİR NEFİ SOKAK 5", "<adres>"],
    ["sürüm 8.7.1, at /assets/a.js:12:3456", "sürüm 8.7.1, at /assets/a.js:12:3456"],
    ["Cannot read properties of undefined (reading 'x')?", "Cannot read properties of undefined (reading 'x')?"],
  ];
  for (const [input, expected] of cases) {
    assert.equal(scrub(input, 500), expected, input);
    assert.equal(scrub(expected, 500), expected, "ikinci geçiş: " + input);
  }
});

test("/api/err: maskesiz gelen bildirim sunucuda maskelenip saklanır", async () => {
  const db = fakeD1();
  const lines = [];
  const body = { message: "x@example.com 41.0082", stack: "at f (/a.js?q=Moda Sahil:1:2)", name: "y@example.com" };
  await handleErrorReport(post(JSON.stringify(body)), { db, log: (l) => lines.push(l) });
  const row = db.sql.prepare("SELECT name, message, stack FROM client_errors").get();
  assert.deepEqual({ ...row }, { name: "<e-posta>", message: "<e-posta> #", stack: "at f (/a.js:1:2)" });
  assert.doesNotMatch(lines[0], /example|41\.0|Moda/);
});

test("temizlik Worker'ı: bildirim gelmeden 30 günlük kayıtları siler", async () => {
  const db = fakeD1();
  const insert = db.sql.prepare("INSERT INTO client_errors VALUES (date('now', ?1), '', '', ?1, '', 0, 0, '', '', '', 1)");
  for (const age of ["-90 days", "-30 days", "-29 days", "-0 days"]) insert.run(age);
  await cleanup.scheduled({}, { DB: db });
  const left = db.sql.prepare("SELECT message FROM client_errors ORDER BY day").all();
  assert.deepEqual(left.map((r) => r.message), ["-29 days", "-0 days"]);
});

// D1 arayüzünün kullanılan kısmı, gerçek SQLite üzerinde.
function fakeD1() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("../../migrations/0002_client_errors.sql", import.meta.url), "utf8"));
  return {
    sql,
    prepare: (q) => ({ bind: (...args) => ({ run: () => sql.prepare(q).run(...args) }) }),
    batch: async (list) => list.map((s) => s.run()),
  };
}

test("/api/err: D1'e yazar, tekrarı sayar, sınırlara uyar, 30 günden eskiyi siler", async () => {
  const db = fakeD1();
  const send = (message) => handleErrorReport(post(JSON.stringify({ message })), { db, log: () => {} });
  db.sql.exec("INSERT INTO client_errors VALUES ('2000-01-01','','','eski','',0,0,'','','',1)");

  for (let i = 0; i < MAX_COUNT + 5; i += 1) assert.equal((await send("aynı")).status, 204);
  const rows = () => db.sql.prepare("SELECT message, count FROM client_errors").all();
  assert.deepEqual(rows().map((r) => [r.message, r.count]), [["aynı", MAX_COUNT]]);

  for (let i = 0; i < MAX_DAILY_ROWS + 5; i += 1) await send("hata " + i);
  assert.equal(rows().length, MAX_DAILY_ROWS);
});

test("/api/err: D1 hatası yanıtı bozmaz", async () => {
  const lines = [];
  const db = { prepare: () => ({ bind: () => ({}) }), batch: async () => { throw new Error("no such table"); } };
  const res = await handleErrorReport(post('{"message":"x"}'), { db, log: (l) => lines.push(l) });
  assert.equal(res.status, 204);
  assert.equal(JSON.parse(lines[1]).type, "client_error_store");
});
