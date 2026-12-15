import test from "node:test";
import assert from "node:assert/strict";
import { sonucBayatMi, BAYAT_MS } from "../../src/views/route/staleness.js";

const now = Date.parse("2026-12-16T09:00:00Z");
const sonuc = [{}];

test("'Şimdi' araması 10 dakika sonra bayat: ertesi gün açılınca yeniden hesaplanır", () => {
  assert.equal(sonucBayatMi({ sonuclar: sonuc, hesaplandi: now - 5 * 60e3 }, now), false);
  assert.equal(sonucBayatMi({ sonuclar: sonuc, hesaplandi: now - BAYAT_MS - 1 }, now), true);
  assert.equal(sonucBayatMi({ sonuclar: sonuc, hesaplandi: now - 24 * 3600e3 }, now), true);
});

test("ileri tarihli arama seçilen saate kadar geçerli", () => {
  const yarin = new Date(now + 20 * 3600e3).toISOString();
  assert.equal(sonucBayatMi({ sonuclar: sonuc, hesaplandi: now - 3600e3, zaman: yarin }, now), false);
  const gecti = new Date(now - 30 * 60e3).toISOString();
  assert.equal(sonucBayatMi({ sonuclar: sonuc, hesaplandi: now - 3600e3, zaman: gecti }, now), true);
});

test("sonuç yoksa ya da henüz hesaplanmadıysa bayat sayılmaz", () => {
  assert.equal(sonucBayatMi({ sonuclar: [], hesaplandi: 0 }, now), false);
  assert.equal(sonucBayatMi({ sonuclar: sonuc }, now), false);
  assert.equal(sonucBayatMi(null, now), false);
});
