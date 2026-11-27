import assert from "node:assert/strict";
import test from "node:test";
import { hizmetDakikasi, hizmetGunu, Zaman } from "../../src/core/time.js";
import { getNightService } from "../../src/engines/nightService.js";

const at = (dateTime) => new Date(`${dateTime}:00+03:00`);

test("İstanbul hizmet günü gece yarısında korunur, 04:00'te devreder", () => {
  const friday = { tarih: "2026-11-27", haftaGunu: 5, gunTipi: "I" };
  assert.deepEqual(hizmetGunu(at("2026-11-27T23:59")), { ...friday, dakika: 1439 });
  assert.deepEqual(hizmetGunu(at("2026-11-28T00:00")), { ...friday, dakika: 1440 });
  assert.deepEqual(hizmetGunu(at("2026-11-28T03:59")), { ...friday, dakika: 1679 });
  assert.deepEqual(hizmetGunu(at("2026-11-28T04:00")), {
    tarih: "2026-11-28", haftaGunu: 6, gunTipi: "C", dakika: 240,
  });
  assert.equal(Zaman.gunTipi(at("2026-11-29T02:00")), "C");
  assert.equal(hizmetGunu(at("2027-01-01T00:10")).tarih, "2026-12-31");
});

test("gece yarısında kalan süre ve eksik/geçersiz saatler", () => {
  assert.equal(Zaman.kalan("00:10", at("2026-11-27T23:55")), 15);
  assert.equal(Zaman.kalan("24:10", at("2026-11-28T00:05")), 5);
  assert.equal(Zaman.dk("06:15 *"), 375);
  assert.equal(Zaman.dk("03:59"), 1679);
  assert.equal(Zaman.dk("04:00"), 240);
  assert.equal(hizmetDakikasi("05:30", 360), hizmetGunu(at("2026-11-28T05:30"), 360).dakika);
  for (const invalid of [undefined, "", "5:60", "48:00", "100:00", "4:001"]) {
    assert.equal(Zaman.dk(invalid), null);
  }
  assert.equal(hizmetGunu(new Date(NaN)), null);
});

test("Metro cuma ve cumartesi geceleri ile M2 Seyrantepe istisnası", () => {
  const metro = (line, when, station) => getNightService("metro", line, at(when), { station });
  assert.equal(metro("M4", "2026-11-27T00:30").inWindow, false);
  assert.equal(metro("M4", "2026-11-28T00:00").inWindow, true);
  assert.equal(metro("M4", "2026-11-29T05:59").inWindow, true);
  assert.equal(metro("M4", "2026-11-29T06:00").inWindow, false);
  assert.equal(metro("M2", "2026-11-29T05:30", "Seyrantepe").inWindow, false);
  assert.equal(metro("M2", "2026-11-29T05:30", "Sanayi Mahallesi").headwayMin, 30);
  assert.equal(metro("M8", "2026-11-29T05:30"), null);
});

test("Şehir Hatları kış tarifesi ve İETT gece hattı veri sınırları", () => {
  const ferry = (id, when) => getNightService("sehirhatlari", id, at(when));
  assert.equal(ferry(768, "2026-11-27T23:44").inWindow, false);
  assert.equal(ferry(768, "2026-11-27T23:45").inWindow, true);
  assert.equal(ferry(768, "2026-11-28T05:30").inWindow, true);
  assert.equal(ferry(768, "2026-11-28T05:31").inWindow, false);
  assert.equal(ferry(768, "2026-11-30T01:00").inWindow, false);
  assert.equal(ferry(770, "2026-11-30T01:00").inWindow, null);
  assert.deepEqual(ferry(770, "2026-11-30T01:00").serviceDays, [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(ferry(768, "2027-07-03T00:05"), null);
  assert.equal(getNightService("iett", "KM13", at("2026-11-28T02:00")).inWindow, false);
  assert.equal(getNightService("iett", "KM13", at("2026-11-29T02:00")).inWindow, null);
  assert.equal(getNightService("iett", "H-2", at("2026-11-30T02:00")).inWindow, null);
});
