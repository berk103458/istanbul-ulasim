// The live proxy stream: liveUpdates subscribes with the active lines, applies "vehicles" events
// to the map and replaces its subscription (closing the old one) when the line set changes.
import assert from "node:assert/strict";
import test, { mock } from "node:test";

const subs = [];
mock.module("../../src/engines/dataProvider.js", {
  namedExports: {
    DataProvider: {
      connectStream(opts) {
        const sub = { opts, closed: false };
        subs.push(sub);
        return () => { sub.closed = true; };
      },
    },
  },
});
const { createLiveUpdates } = await import("../../src/app/liveUpdates.js");

test("stream vehicles reach the map, and a changed line set reconnects", async () => {
  const state = { aktifHatlar: new Set(["500T"]), canliHata: {}, arac: new Map(), trafik: false };
  const applied = [];
  const drawn = [];
  const mc = {
    async canliTur() {},
    konumIsle(hat, list) { applied.push([hat, list]); return true; },
    aracCiz(hat) { drawn.push(hat); },
    yaklasanOtobusler: () => [],
  };
  const timers = { setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1 };
  const doc = { hidden: false, addEventListener() {}, querySelectorAll: () => [] };
  const live = createLiveUpdates(state, mc, { sayfa: () => ({}), ciz() {}, timers, doc });

  live.connectStream();
  assert.equal(subs.length, 1);
  assert.deepEqual(subs[0].opts.lines, ["500T"]);

  subs[0].opts.onVehicles({
    ts: 1,
    lines: {
      "500T": [{ kapino: "A-1", enlem: "41.01", boylam: "29.02", guzergahkodu: "500T_G_D0", son_konum_zamani: "2026-11-26 12:00:00" }],
      "34": [{ kapino: "B-1", enlem: "41", boylam: "29" }],
    },
  });
  assert.equal(applied.length, 1, "only active lines are applied");
  assert.equal(applied[0][0], "500T");
  assert.equal(applied[0][1][0].kapino, "A-1");
  assert.equal(applied[0][1][0].lat, 41.01);
  assert.equal(applied[0][1][0].yon, "G");
  assert.deepEqual(drawn, ["500T"]);

  state.aktifHatlar = new Set(["500T", "34"]);
  await live.pollNow();
  assert.equal(subs.length, 2, "resubscribed with the new lines");
  assert.equal(subs[0].closed, true, "old subscription closed");
  assert.deepEqual(subs[1].opts.lines, ["500T", "34"]);

  await live.pollNow();
  assert.equal(subs.length, 2, "unchanged lines keep the subscription");
  live.disconnectStream();
  assert.equal(subs[1].closed, true);
});
