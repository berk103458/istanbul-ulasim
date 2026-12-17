import assert from "node:assert/strict";
import test from "node:test";
import { I18N_SOURCES, hasKey, t, tarayiciIngilizce } from "../../src/i18n/index.js";
import { tPilot } from "../../src/map/pilotLayersI18n.js";
import { tParkRide } from "../../src/ui/parkRidePanel.js";
import { getJourneyMessage, describeJourneyError } from "../../src/ui/journeyPanel.js";

const all = [I18N_SOURCES.base, ...I18N_SOURCES.namespaces];

test("every dictionary has identical TR and EN key sets", () => {
  for (const dict of all) {
    const tr = Object.keys(dict.tr).sort();
    const en = Object.keys(dict.en).sort();
    assert.deepEqual(en.filter((k) => !dict.tr[k]), [], "EN-only keys");
    assert.deepEqual(tr.filter((k) => !dict.en[k]), [], "TR-only keys");
  }
});

test("namespaced dictionaries never collide with each other or the base dictionary", () => {
  const seen = new Map();
  for (const [i, dict] of all.entries()) {
    for (const key of Object.keys(dict.tr)) {
      assert.ok(!seen.has(key), `${key} is defined twice (dictionaries ${seen.get(key)} and ${i})`);
      seen.set(key, i);
    }
  }
});

test("t() resolves every namespace with an explicit language", () => {
  assert.equal(t("pilot.close", null, "tr"), "Kapat");
  assert.equal(t("pilot.close", null, "en"), "Close");
  assert.equal(t("journey.title", null, "en"), "Live Journey");
  assert.ok(hasKey("pr.title"));
  assert.equal(hasKey("yok.boyle.bir.anahtar"), false);
  assert.equal(t("yok.boyle.bir.anahtar"), "yok.boyle.bir.anahtar");
});

test("legacy helpers are thin wrappers over t()", () => {
  assert.equal(tPilot("pilot.close", {}, "en"), t("pilot.close", null, "en"));
  assert.equal(tParkRide("pr.title", null, "tr"), t("pr.title", null, "tr"));
  assert.equal(getJourneyMessage("remainingStopsMany", { n: 3 }, "en"), "3 stops");
  assert.equal(getJourneyMessage("remainingStopsVal", { n: 3 }, "tr"), "3 durak");
  assert.equal(describeJourneyError("nope", "en"), t("journey.error.unknown", null, "en"));
});

test("otomatik İngilizce yalnız gerçek tarayıcıda açılır, botlar Türkçe sayfayı görür", () => {
  const chrome = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";
  const googlebot = "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
  assert.equal(tarayiciIngilizce({ language: "en-US", userAgent: chrome }), true);
  assert.equal(tarayiciIngilizce({ language: "tr-TR", userAgent: chrome }), false);
  assert.equal(tarayiciIngilizce({ language: "en-US", userAgent: googlebot }), false);
  assert.equal(tarayiciIngilizce({ language: "en-US", userAgent: "Mozilla/5.0 (compatible; bingbot/2.0)" }), false);
  assert.equal(tarayiciIngilizce(null), false);
});
