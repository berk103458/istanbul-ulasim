import assert from "node:assert/strict";
import test from "node:test";
import { durakTarifesi, sonSeferler, tarifeVarislari, yayinTarifesi } from "../../src/core/scheduledArrivals.js";
import { LINE_CLOSURES, lineClosure } from "../../shared/lineClosures.js";

const ag = {
  duraklar: { 1: [41.0, 29.0, "BİR"], 2: [41.01, 29.0, "İKİ"], 3: [41.02, 29.0, "ÜÇ"] },
  hatlar: [{ kod: "9S", mb: false, yon: { G: ["1", "2", "3"] } }, { kod: "14", mb: false, yon: { G: ["1", "2", "3"] } }],
};
const sefer = { hatlar: { "9S": { G: { I: "600,630,720", C: "900" } }, 14: { G: { I: "605" } } } };
const sor = (o) => tarifeVarislari({ ag, sefer, kod: "2", hatlar: ["9S", "14"], simdi: 601, gunTipi: "I", ...o });

test("ilk durak kalkışına yol süresi eklenir, yakından uzağa sıralanır", () => {
  const r = sor();
  assert.deepEqual(r.map((x) => x.hat), ["9S", "14"]);
  assert.ok(r.every((x) => x.kaynak === "tarife"));
  const [ofset] = [tarifeVarislari({ ag, sefer, kod: "2", hatlar: ["9S"], simdi: 600, gunTipi: "I" })[0].dk];
  assert.ok(ofset >= 3 && ofset <= 8, `~1,3 km yol süresi (${ofset} dk)`);
});

test("geçmiş sefer gösterilmez; sıradaki sefer alınır", () => {
  const [r] = sor({ simdi: 615, hatlar: ["9S"] });
  assert.ok(r.dk > 15 && r.dk < 25);
});

test("kapalı hat için dakika yazılmaz", (t) => {
  const kapali = LINE_CLOSURES[0];
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(`${kapali.baslangic}T12:00:00Z`) });
  assert.ok(lineClosure(kapali.hat));
  const g = { ag: { ...ag, hatlar: [{ ...ag.hatlar[0], kod: kapali.hat }] }, sefer: { hatlar: { [kapali.hat]: sefer.hatlar["9S"] } } };
  assert.deepEqual(tarifeVarislari({ ...g, kod: "2", hatlar: [kapali.hat], simdi: 601, gunTipi: "I" }), []);
});

test("son durak, uzak sefer, başka gün ve bilinmeyen hat boş döner", () => {
  assert.deepEqual(sor({ kod: "3" }), []);
  assert.deepEqual(sor({ simdi: 500 }), []);
  assert.deepEqual(sor({ gunTipi: "P" }), []);
  assert.deepEqual(sor({ hatlar: ["YOK"] }), []);
  assert.deepEqual(sor({ sefer: null }), []);
});

test("son sefer: hat başından son kalkış yazılır; yola çıkan işaretlenir, gece süren hat uyarılmaz", () => {
  const g = { ag, sefer, kod: "2", hatlar: ["9S", "14"], gunTipi: "I" };
  assert.deepEqual(sonSeferler({ ...g, simdi: 600 }), [{ hat: "14", kalkisDk: 605, cikti: false }]);
  assert.deepEqual(sonSeferler({ ...g, simdi: 607 }), [{ hat: "14", kalkisDk: 605, cikti: true }]);
  assert.deepEqual(sonSeferler({ ...g, simdi: 640 }), [{ hat: "9S", kalkisDk: 720, cikti: false }]);
  assert.deepEqual(sonSeferler({ ...g, simdi: 740 }), []);
  assert.equal(tarifeVarislari({ ...g, hatlar: ["9S"], simdi: 700 })[0].son, true);
  assert.equal(tarifeVarislari({ ...g, hatlar: ["9S"], simdi: 601 })[0].son, undefined);
  const gece = { hatlar: { "9S": { G: { I: "360,900,1440,1740" } } } };
  assert.deepEqual(sonSeferler({ ...g, sefer: gece, hatlar: ["9S"], simdi: 1700 }), []);
});

test("hat başından 20 dakikadan uzak durakta yol süresi tahmini kullanılmaz", () => {
  const uzakAg = { ...ag, duraklar: { ...ag.duraklar, 2: [41.3, 29.0, "UZAK"], 3: [41.31, 29.0, "SON"] } };
  const now = Date.parse("2026-12-18T10:20:00+03:00");
  assert.deepEqual(tarifeVarislari({ ag: uzakAg, sefer, kod: "2", hatlar: ["9S"], simdi: 601, gunTipi: "I", ufuk: 300 }), []);
  assert.equal(durakTarifesi({ ag: uzakAg, sefer, kod: "2", now }), null);
});

test("yayınlanmış durak saatleri widget biçimine çevrilir; geçmiş ve hatsız kayıt atılır", () => {
  const now = Date.parse("2026-12-18T10:20:00+03:00");
  const iso = (dk) => new Date(now + dk * 60000).toISOString();
  assert.deepEqual(
    yayinTarifesi([{ hat: "9S", kalkisISO: iso(30) }, { hat: "14", kalkisISO: iso(5) }, { hat: "9S", kalkisISO: iso(-3) }, { hat: "", kalkisISO: iso(9) }, { hat: "14", kalkisISO: "bozuk" }], now),
    { baseMs: now, lines: ["14", "9S"], items: [[5, 0], [30, 1]] }
  );
  assert.equal(yayinTarifesi([], now), null);
});

test("widget tarifesi: günler gün tipine göre, zamana göre sıralı ve gelecekte", () => {
  const now = Date.parse("2026-12-18T10:20:00+03:00"); // cuma
  const s = durakTarifesi({ ag, sefer, kod: "2", now, gun: 3 });
  assert.equal(s.baseMs, Date.parse("2026-12-18T00:00:00+03:00"));
  // 14'ün 10:05 seferi durağı geçti, cumartesi seferi yok.
  assert.deepEqual(s.lines, ["9S"]);
  const dk = s.items.map(([m]) => m);
  assert.deepEqual(dk, [...dk].sort((a, b) => a - b));
  assert.ok(dk.every((m) => m >= 620));
  // Cuma 10:30 ve 12:00 ile cumartesi 15:00 (900) seferleri; pazar tarifesi yok.
  assert.equal(s.items.length, 3);
  assert.ok(dk[2] > 1440 + 900 && dk[2] < 1440 + 910);
  assert.equal(durakTarifesi({ ag, sefer, kod: "3", now }), null);
  assert.equal(durakTarifesi({ ag, sefer, kod: "yok", now }), null);
});
