import assert from "node:assert/strict";
import test, { describe } from "node:test";
import {
  createCurrentStopTracker,
  DEFAULT_ENTER_RADIUS_M,
  DEFAULT_EXIT_RADIUS_M,
  evaluateCurrentStop,
} from "../../src/core/currentStop.js";

// Helper: offset a point north by roughly `meters` meters (~111,320 m per degree latitude)
function offsetNorth(base, meters) {
  return { lat: base.lat + meters / 111320, lon: base.lon };
}

const KOY_ICI = { kod: "214431", ad: "Köy İçi", lat: 41.03407, lon: 29.17485, tur: "otobus" };
const KOY_ICI_KARSI = { kod: "214432", ad: "Köy İçi (Karşı)", lat: 41.03446, lon: 29.17493, tur: "otobus" };
const MIMAR_SINAN = { kod: "214441", ad: "Mimar Sinan", lat: 41.038, lon: 29.17485, tur: "otobus" };

describe("Faz 10 — Bulunduğum durak tespiti (eşik ve histerezis)", () => {
  test("60 m eşiğinde durağa girer; 65 m mesafede yalnızca en yakın durak gösterilir", () => {
    const tracker = createCurrentStopTracker();
    const stops = [KOY_ICI, MIMAR_SINAN];

    // 65 m away -> not at stop yet
    const s1 = tracker.update({ ...offsetNorth(KOY_ICI, 65), acc: 12 }, stops);
    assert.equal(s1.status, "nearby");
    assert.equal(s1.currentStop, null);
    assert.equal(s1.nearestStop?.kod, KOY_ICI.kod);
    assert.ok(s1.nearestDistanceM >= 60 && s1.nearestDistanceM <= 70);

    // 45 m away (<= 60 m) -> enters current stop
    const s2 = tracker.update({ ...offsetNorth(KOY_ICI, 45), acc: 12 }, stops);
    assert.equal(s2.status, "at-stop");
    assert.equal(s2.currentStop?.kod, KOY_ICI.kod);
    assert.ok(s2.distanceM <= DEFAULT_ENTER_RADIUS_M);
  });

  test("GPS sapması için çıkış histerezisi (60–95 m arası kilit korunur, >95 m çıkış yapar ve 75 m geri dönüşte hemen kilitlenmez)", () => {
    const tracker = createCurrentStopTracker();
    const stops = [KOY_ICI, MIMAR_SINAN];

    // Enter at 30 m
    const entered = tracker.update({ ...offsetNorth(KOY_ICI, 30), acc: 10 }, stops);
    assert.equal(entered.status, "at-stop");
    assert.equal(entered.currentStop?.kod, KOY_ICI.kod);

    // GPS drift to 75 m -> stays locked (inside exit hysteresis 95 m)
    const drift1 = tracker.update({ ...offsetNorth(KOY_ICI, 75), acc: 15 }, stops);
    assert.equal(drift1.status, "at-stop");
    assert.equal(drift1.currentStop?.kod, KOY_ICI.kod);

    // GPS drift to 90 m -> still locked
    const drift2 = tracker.update({ ...offsetNorth(KOY_ICI, 90), acc: 15 }, stops);
    assert.equal(drift2.status, "at-stop");
    assert.equal(drift2.currentStop?.kod, KOY_ICI.kod);

    // Walk away to 110 m (> 95 m) -> exits lock and reports nearest stop + distance
    const exited = tracker.update({ ...offsetNorth(KOY_ICI, 110), acc: 12 }, stops);
    assert.equal(exited.status, "nearby");
    assert.equal(exited.currentStop, null);
    assert.equal(exited.nearestStop?.kod, KOY_ICI.kod);
    assert.ok(exited.nearestDistanceM > DEFAULT_EXIT_RADIUS_M);

    // Step back to 75 m (between 60 m and 95 m while unlocked) -> remains nearby until <= 60 m
    const reentryBuffer = tracker.update({ ...offsetNorth(KOY_ICI, 75), acc: 12 }, stops);
    assert.equal(reentryBuffer.status, "nearby");
    assert.equal(reentryBuffer.currentStop, null);

    // Step inside 50 m -> locks again
    const reentered = tracker.update({ ...offsetNorth(KOY_ICI, 50), acc: 12 }, stops);
    assert.equal(reentered.status, "at-stop");
    assert.equal(reentered.currentStop?.kod, KOY_ICI.kod);
  });

  test("karşılıklı iki durak arasında GPS salınımında geçiş payı (15 m) çırpınmayı önler", () => {
    const tracker = createCurrentStopTracker();
    const stops = [KOY_ICI, KOY_ICI_KARSI]; // ~44 m apart

    // Stand near KOY_ICI (10 m north of KOY_ICI, ~34 m south of KOY_ICI_KARSI)
    const first = tracker.update({ ...offsetNorth(KOY_ICI, 10), acc: 10 }, stops);
    assert.equal(first.status, "at-stop");
    assert.equal(first.currentStop?.kod, KOY_ICI.kod);

    // Drift slightly closer to KOY_ICI_KARSI (25 m from KOY_ICI, 19 m from KOY_ICI_KARSI: diff = 6 m < 15 m)
    const midJitter = tracker.update({ ...offsetNorth(KOY_ICI, 25), acc: 10 }, stops);
    assert.equal(midJitter.status, "at-stop");
    assert.equal(midJitter.currentStop?.kod, KOY_ICI.kod, "küçük farkta durak değiştirmemeli");

    // Walk right up to KOY_ICI_KARSI (~40 m from KOY_ICI, ~4 m from KOY_ICI_KARSI: diff > 15 m)
    const switched = tracker.update({ ...offsetNorth(KOY_ICI, 40), acc: 10 }, stops);
    assert.equal(switched.status, "at-stop");
    assert.equal(switched.currentStop?.kod, KOY_ICI_KARSI.kod);
  });

  test("düşük doğruluklu (acc > 120 m) GPS ile yanlış durak kilidi açılmaz", () => {
    const res = evaluateCurrentStop(null, { lat: KOY_ICI.lat, lon: KOY_ICI.lon, acc: 250 }, [KOY_ICI]);
    assert.equal(res.status, "nearby");
    assert.equal(res.currentStop, null);
    assert.equal(res.nearestStop?.kod, KOY_ICI.kod);
  });

  test("konum izni yoksa (position null) no-location döner ve önceki kilit sıfırlanır", () => {
    const tracker = createCurrentStopTracker();
    const locked = tracker.update({ lat: KOY_ICI.lat, lon: KOY_ICI.lon, acc: 8 }, [KOY_ICI]);
    assert.equal(locked.status, "at-stop");

    const denied = tracker.update(null, [KOY_ICI]);
    assert.equal(denied.status, "no-location");
    assert.equal(denied.currentStop, null);
    assert.equal(denied.nearestStop, null);
    assert.equal(denied.nearestDistanceM, null);
  });
});
