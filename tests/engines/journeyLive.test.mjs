import { test } from "node:test";
import assert from "node:assert/strict";
import { yolculukCanli } from "../../src/engines/journeyLive.js";
import { Zaman } from "../../src/core/time.js";

const NOW = new Date(2026, 11, 15, 8, 0, 0).getTime();
const st = (lat, lon, name) => ({ lat, lon, name });
const legs = [
  { kind: "walk", stops: [st(41.0, 29.0, "Ev"), st(41.0, 29.003, "Durak A")] },
  {
    kind: "transit",
    stops: [st(41.0, 29.003, "Durak A"), st(41.0, 29.013, "Durak B"), st(41.0, 29.023, "Durak C")],
    segmentDurationsMs: [180_000, 180_000],
  },
  { kind: "walk", stops: [st(41.0, 29.023, "Durak C"), st(41.0, 29.025, "Durak D")] },
  { kind: "transit", stops: [st(41.0, 29.025, "Durak D"), st(41.01, 29.025, "Durak E")], segmentDurationsMs: [300_000] },
];
const legMeta = [
  { kind: "walk", mode: "yuru", line: "", toName: "Durak A" },
  { kind: "transit", mode: "otobus", line: "14ŞB", iett: true, yon: "G", durakKod: "1", fromName: "Durak A", toName: "Durak C" },
  { kind: "walk", mode: "yuru", line: "", toName: "Durak D" },
  { kind: "transit", mode: "otobus", line: "500T", iett: true, yon: "D", durakKod: "9", fromName: "Durak D", toName: "Durak E" },
];
const dayMin = (ms) => Zaman.simdi(new Date(ms));

test("gece yarısından sonra bekleme 24 saat fazla çıkmaz", () => {
  const now = Date.parse("2026-12-20T00:01:00+03:00");
  const live = yolculukCanli({
    now, legMeta, legs,
    state: { status: "active", boardedLegs: [], progress: { legIndex: 1, source: "gps", stopIndex: 0, remainingStops: 2, remainingMeters: 1680, progressValue: 0 } },
    deps: { gelis: () => ({ dk: 1447, kaynak: "plan" }) },
  });
  assert.equal(live.bekleme.dk, 6);
  assert.equal(live.bekleme.at, now + 6 * 60_000);
});

test("durakta beklerken otobüsün gelişi ve 'durağındasın' gösterilir", () => {
  const live = yolculukCanli({
    now: NOW,
    legMeta,
    legs,
    state: {
      status: "active",
      gpsStatus: "fresh",
      boardedLegs: [],
      position: { lat: 41.0, lon: 29.0031 },
      progress: { legIndex: 1, source: "gps", stopIndex: 0, atStop: { name: "Durak A", index: 0 }, nextStop: { name: "Durak B" }, remainingStops: 2, remainingMeters: 1680, progressValue: 0 },
    },
    deps: { gelis: (m) => (m.line === "14ŞB" ? { dk: dayMin(NOW) + 4, kaynak: "canlı" } : undefined) },
  });
  assert.equal(live.burada.tip, "wait");
  assert.equal(live.burada.stop, "Durak A");
  assert.equal(live.bekleme.dk, 4);
  assert.equal(live.bekleme.kaynak, "canlı");
  // İnişe: 4 dk bekleme + yol.
  assert.ok(live.inis.dk >= 6, `inis ${live.inis.dk}`);
  assert.equal(live.aktarma.line, "500T");
  assert.equal(live.aktarma.yukleniyor, true);
});

test("otobüsteyken: durakta isen sıradaki durak bir sonrakidir; araç, trafik ve aktarma hesaplanır", () => {
  const common = {
    now: NOW,
    legMeta,
    legs,
    deps: {
      aracBul: () => ({ kapino: "A-101", plaka: "34 AB 123", hiz: 25 }),
      gelis: (m, enErken) => (m.line === "500T" ? { dk: dayMin(enErken) + 5, kaynak: "tarife" } : null),
    },
  };
  const state = {
    status: "active",
    gpsStatus: "fresh",
    boardedLegs: [1],
    position: { lat: 41.0, lon: 29.0129, speedKmh: 20 },
    progress: { legIndex: 1, source: "gps", stopIndex: 1, atStop: { name: "Durak B", index: 1 }, nextStop: { name: "Durak C" }, remainingStops: 1, remainingMeters: 840, progressValue: 0.99 },
  };
  const serbest = yolculukCanli({ ...common, state, deps: { ...common.deps, koridorKmSa: () => 40 } });
  assert.deepEqual(serbest.burada, { tip: "at", stop: "Durak B", next: "Durak C" });
  assert.equal(serbest.arac.kapino, "A-101");
  assert.equal(serbest.yaklasiyor, 1);
  assert.equal(serbest.aktarma.stop, "Durak D");
  assert.equal(serbest.aktarma.durum, "yetisir");
  assert.ok(serbest.varis.saat > serbest.inis.saat);

  // Sıkışık trafik inişi geciktirir.
  const sikisik = yolculukCanli({ ...common, state, deps: { ...common.deps, koridorKmSa: () => 6 } });
  assert.ok(sikisik.inis.dk > serbest.inis.dk, `${sikisik.inis.dk} > ${serbest.inis.dk}`);
});

test("yürüyüşte kalan mesafe ve süre; son durakta 'in' denir", () => {
  const yuru = yolculukCanli({
    now: NOW,
    legMeta,
    legs,
    state: { status: "active", boardedLegs: [], position: { lat: 41.0, lon: 29.001 }, progress: { legIndex: 0, source: "gps", remainingMeters: 170 } },
  });
  assert.equal(yuru.burada.tip, "walk");
  assert.equal(yuru.burada.stop, "Durak A");
  assert.ok(yuru.burada.dk >= 2);

  const in_ = yolculukCanli({
    now: NOW,
    legMeta,
    legs,
    state: { status: "active", boardedLegs: [1], progress: { legIndex: 1, source: "gps", stopIndex: 2, atStop: { name: "Durak C", index: 2 }, remainingStops: 0, remainingMeters: 0 } },
  });
  assert.equal(in_.burada.tip, "alight");
});

test("farklı durakta inince aktarma durağına yürüme önerilir", () => {
  const live = yolculukCanli({
    now: NOW,
    legMeta,
    legs,
    state: {
      status: "active",
      gpsStatus: "off-route",
      boardedLegs: [1],
      position: { lat: 41.004, lon: 29.02 },
      progress: { legIndex: 1, source: "unavailable", confirmedStopIndex: 1 },
    },
  });
  assert.equal(live.disarida.hedef, "Durak D");
  assert.equal(live.disarida.aktarma, true);
  assert.ok(live.disarida.metre > 400);
});

test("etkin olmayan yolculukta hesap yok", () => {
  assert.equal(yolculukCanli({ state: { status: "idle" }, legMeta, legs }), null);
});
