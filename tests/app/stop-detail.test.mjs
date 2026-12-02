import assert from "node:assert/strict";
import test from "node:test";
import { readableAnnouncement, renderAnnouncementsHTML } from "../../src/views/stopDetail/announcements.js";
import { scheduleFallback, renderScheduleFallbackHTML } from "../../src/views/stopDetail/bus.js";

test("all-caps announcements become sentence case without inventing Turkish letters", () => {
  assert.equal(readableAnnouncement("HAT BAKIM CALISMASI NEDENIYLE GUZERGAH DEGISIKLIGI. ANLAYISINIZ ICIN TESEKKURLER."),
    "Hat bakim calismasi nedeniyle guzergah degisikligi. Anlayisiniz icin tesekkurler.");
  assert.equal(readableAnnouncement("İSTANBUL CADDESİ KAPALI, İŞLER SÜRÜYOR"), "İstanbul caddesi kapalı, işler sürüyor");
  assert.equal(readableAnnouncement("Karışık Harfli Metin olduğu gibi kalır"), "Karışık Harfli Metin olduğu gibi kalır");
  assert.equal(readableAnnouncement("KISA"), "KISA");
});

test("long announcements are clamped with a native read-more disclosure", () => {
  const long = "a".repeat(200);
  const html = renderAnnouncementsHTML([{ hat: "500T", mesaj: long }]);
  assert.match(html, /<details class="duyuru-uzun/);
  assert.doesNotMatch(renderAnnouncementsHTML([{ mesaj: "kısa duyuru" }]), /<details/);
});

test("schedule fallback lists the next departure from line start per direction, soonest first", async () => {
  const lines = {
    "500T": { renk: "#e4572e", duraklar: { G: [{ ad: "A" }, { ad: "CEVİZLİBAĞ" }], D: [{ ad: "B" }, { ad: "TUZLA" }] }, seferler: { G: { I: ["08:00", "10:30", "11:00"] }, D: { I: ["09:00"] } } },
    "14BK": { duraklar: { G: [{ ad: "X" }, { ad: "PARSELLER" }] } },
  };
  const mc = { hatHazirla: async (h) => lines[h] };
  const rows = await scheduleFallback(mc, ["500T", "14BK"], 10 * 60, {
    gunTipi: "I",
    fetchSeferler: async (h) => (h === "14BK" ? { G: { I: ["10:05"] } } : {}),
  });
  assert.deepEqual(rows.map((r) => [r.hat, r.saat]), [["14BK", "10:05"], ["500T", "10:30"]]);
  assert.equal(rows[1].hedef, "Cevizlibağ");
  const html = renderScheduleFallbackHTML(rows);
  assert.match(html, /durum-rozet tarife/);
  assert.match(html, /--line-color:/);
});

test("schedule fallback is empty when nothing runs later today", async () => {
  const mc = { hatHazirla: async () => ({ duraklar: {}, seferler: { G: { I: ["06:00"] } } }) };
  assert.deepEqual(await scheduleFallback(mc, ["X"], 23 * 60, { gunTipi: "I" }), []);
});
