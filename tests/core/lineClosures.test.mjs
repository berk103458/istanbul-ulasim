// Kapalı hat kaydı: tarihe göre açılır/kapanır, kod eşleşmesi büyük/küçük harf duyarsızdır.
import assert from "node:assert/strict";
import test from "node:test";
import { LINE_CLOSURES, activeClosures, closedLineCodes, closedLinesForStop, closureText, istanbulDate, lineClosure } from "../../shared/lineClosures.js";

const kayit = { hat: "T9", baslangic: "2026-03-01", bitis: "2026-03-31", metin: { tr: "T9 kapalı.", en: "T9 closed." }, kaynak: "test" };
const liste = [kayit];

test("istanbulDate İstanbul takvim gününü verir", () => {
  assert.equal(istanbulDate(new Date("2026-03-31T21:30:00Z")), "2026-04-01");
  assert.equal(istanbulDate(new Date("2026-03-31T20:30:00Z")), "2026-03-31");
});

test("kapanış yalnız başlangıç ile bitiş arasında etkin", () => {
  assert.equal(lineClosure("T9", new Date("2026-02-28T12:00:00Z"), liste), null);
  assert.equal(lineClosure("T9", new Date("2026-03-01T12:00:00Z"), liste), kayit);
  assert.equal(lineClosure("T9", new Date("2026-03-31T12:00:00Z"), liste), kayit);
  assert.equal(lineClosure("T9", new Date("2026-04-01T12:00:00Z"), liste), null);
  assert.equal(activeClosures(new Date("2026-04-02"), liste).length, 0);
});

test("hat kodu büyük/küçük harf ve boşluk duyarsız eşleşir", () => {
  const gun = new Date("2026-03-10");
  assert.equal(lineClosure(" t9 ", gun, liste), kayit);
  assert.equal(lineClosure("T1", gun, liste), null);
  assert.equal(lineClosure("", gun, liste), null);
  assert.equal(lineClosure(undefined, gun, liste), null);
});

test("durak ve rota yardımcıları", () => {
  const gun = new Date("2026-03-10");
  assert.deepEqual([...closedLineCodes(gun, liste)], ["T9"]);
  assert.deepEqual(closedLinesForStop({ hat: "T9", hatlar: ["t9", "500T"] }, gun, liste), [kayit]);
  assert.deepEqual(closedLinesForStop({ hatlar: ["500T"] }, gun, liste), []);
  assert.deepEqual(closedLinesForStop(null, gun, liste), []);
  assert.equal(closureText(kayit, "en"), "T9 closed.");
  assert.equal(closureText(kayit, "de"), "T9 kapalı.");
  assert.equal(closureText(null), "");
});

test("T3 kaydı kaynaklı, iki dilli ve 19.10.2026'dan itibaren etkin", () => {
  const t3 = LINE_CLOSURES.find((c) => c.hat === "T3");
  assert.ok(t3?.kaynak && t3.metin.tr && t3.metin.en);
  assert.equal(lineClosure("T3", new Date("2026-10-18T12:00:00Z")), null);
  assert.equal(lineClosure("T3", new Date("2026-10-19T12:00:00Z")), t3);
  assert.ok(Object.isFrozen(LINE_CLOSURES));
});

test("closureWarnings: süresi geçen, 90 günü aşan ve Metro'nun bildirmediği kayıtları uyarır", async () => {
  const { closureWarnings } = await import("../../shared/lineClosures.js");
  const acik = { hat: "T9", baslangic: "2026-01-01", bitis: null, metin: { tr: "x", en: "x" }, kaynak: "test" };
  const kinds = (opts) => closureWarnings(opts).map((w) => `${w.hat}:${w.kind}`);
  // 89 gün: uyarı yok; 91 gün: stale.
  assert.deepEqual(kinds({ now: new Date("2026-03-31T09:00:00Z"), list: [acik] }), []);
  assert.deepEqual(kinds({ now: new Date("2026-04-02T09:00:00Z"), list: [acik] }), ["T9:stale"]);
  // Bitişi geçmiş kayıt yalnız "sil" uyarısı alır.
  assert.deepEqual(kinds({ now: new Date("2026-04-02T09:00:00Z"), list: [kayit] }), ["T9:expired"]);
  // Başlamamış kayıt denetlenmez.
  assert.deepEqual(kinds({ now: new Date("2026-02-01T09:00:00Z"), list: [kayit], liveLines: [] }), []);
  // Canlı liste: Metro hattı yoksa uyarı; Metro dışı hat (metroLines'ta yok) denetlenmez; kod eşleşmesi harf duyarsız.
  const now = new Date("2026-01-10T09:00:00Z");
  assert.deepEqual(kinds({ now, list: [acik], liveLines: ["M7"], metroLines: ["T9", "M7"] }), ["T9:notLive"]);
  assert.deepEqual(kinds({ now, list: [acik], liveLines: ["t9"], metroLines: ["T9"] }), []);
  assert.deepEqual(kinds({ now, list: [acik], liveLines: [], metroLines: ["M7"] }), []);
});
