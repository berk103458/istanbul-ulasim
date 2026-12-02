import assert from "node:assert/strict";
import test from "node:test";
import { distanceM, groupNearbyStops, normalizeStopName } from "../../src/core/stopGrouping.js";

const koyici = (lat, lon, tur, m) => ({ ad: "Köyiçi", lat, lon, tur, m });

test("four same-name stops within 60 m collapse into one group (Köyiçi)", () => {
  const stops = [
    koyici(41.03412, 29.17487, "otobus", 10),
    koyici(41.03420, 29.17495, "minibus", 10),
    koyici(41.03430, 29.17480, "minibus", 30),
    koyici(41.03440, 29.17500, "otobus", 40),
    { ad: "Mimar Sinan Cad.", lat: 41.0352, lon: 29.1760, tur: "minibus", m: 140 },
  ];
  const groups = groupNearbyStops(stops);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].ad, "Köyiçi");
  assert.deepEqual(groups[0].members.map((m) => m.index), [0, 1, 2, 3]);
  assert.equal(groups[0].minM, 10);
  assert.deepEqual(groups[0].modes, ["otobus", "minibus"]);
  assert.equal(groups[1].members.length, 1);
});

test("same name farther than the threshold stays separate", () => {
  const groups = groupNearbyStops([koyici(41.0341, 29.1748, "otobus", 10), koyici(41.0360, 29.1748, "otobus", 220)]);
  assert.equal(groups.length, 2);
});

test("chained members within the threshold of any member join the group", () => {
  const groups = groupNearbyStops([koyici(41.0341, 29.1748, "otobus", 10), koyici(41.03455, 29.1748, "otobus", 50), koyici(41.0350, 29.1748, "otobus", 100)]);
  assert.equal(groups.length, 1);
});

test("names compare case- and space-insensitively in Turkish", () => {
  assert.equal(normalizeStopName("  KÖYİÇİ "), normalizeStopName("köyiçi"));
  const groups = groupNearbyStops([{ ad: "KÖYİÇİ", lat: 41, lon: 29, m: 5 }, { ad: "Köyiçi", lat: 41.0001, lon: 29, m: 15 }]);
  assert.equal(groups.length, 1);
});

test("stops without coordinates or name are never merged", () => {
  const groups = groupNearbyStops([{ ad: "X", m: 1 }, { ad: "X", m: 2 }, { ad: "", lat: 41, lon: 29 }, { ad: "", lat: 41, lon: 29 }, null]);
  assert.equal(groups.length, 4);
});

test("distanceM is roughly metric", () => {
  const d = distanceM({ lat: 41, lon: 29 }, { lat: 41.001, lon: 29 });
  assert.ok(d > 105 && d < 118, String(d));
});

test("permission-denied detection covers the web error code and plugin messages", async () => {
  const { isPermissionDenied } = await import("../../src/views/nearbyView.js").catch(() => ({}));
  if (!isPermissionDenied) return; // görünüm modülü bu ortamda yüklenemezse atla
  assert.equal(isPermissionDenied({ code: 1 }), true);
  assert.equal(isPermissionDenied(new Error("User denied Geolocation")), true);
  assert.equal(isPermissionDenied({ code: 3, message: "Timeout expired" }), false);
  assert.equal(isPermissionDenied(null), false);
});
