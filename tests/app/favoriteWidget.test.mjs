import assert from "node:assert/strict";
import { test } from "node:test";
import { createFavoriteWidgetSync } from "../../src/app/favoriteWidgetSync.js";
import {
  androidFavoriteWidget, createFavoriteWidgetPublisher, nextWidgetGpsEta, nextWidgetScheduledEta,
  widgetGpsEta, widgetLine, widgetScheduledEta, widgetStop,
} from "../../src/core/favoriteWidget.js";

const start = Date.parse("2026-11-28T08:00:00Z");
const line = widgetLine("18K");
const stop = { kod: 42, stopId: "tr:42", ad: "Kadıköy" };
const gps = { durumKod: "ON_TIME", guven: "high", sonGuncellemeSn: 30, dakika: 6, saniye: 360 };

function publisher(getFavorites, now = () => start) {
  const snapshots = [];
  const plugin = { async replaceSnapshot({ snapshot }) {
    snapshots.push(snapshot);
    return { replaced: true };
  } };
  return { snapshots, ...createFavoriteWidgetPublisher({ plugin, getFavorites, now }) };
}

test("publishes the complete ordered version 1 snapshot, including a cleared list", async () => {
  const { snapshots, publish } = publisher(() => ({ favoriler: ["18K", " 18K ", "14BK"], favoriDuraklar: [stop, stop, null, { stopId: "rail", ad: "Üsküdar" }] }));
  await publish();
  await publish({ favoriler: [], favoriDuraklar: [] });
  assert.deepEqual(snapshots, [
    { version: 1, capturedAtMs: start, validUntilMs: start + 86400000, favorites: [
      { kind: "stop", provider: "iett", id: "42", title: "Kadıköy" },
      { kind: "stop", provider: "transitous", id: "rail", title: "Üsküdar" },
      line, widgetLine("14BK"),
    ] },
    { version: 1, capturedAtMs: start, validUntilMs: start + 86400000, favorites: [] },
  ]);
});

test("preserves GPS observation, arrival and expiry when re-saving, expiring or re-rendering", async () => {
  let now = start;
  const favorites = { favoriler: ["18K"], favoriDuraklar: [] };
  const { snapshots, publish } = publisher(() => favorites, () => now);
  const observedAtMs = start - 30000;
  const eta = widgetGpsEta(gps, observedAtMs, start);
  assert.deepEqual(eta, { source: "iett-gps", mode: "live", observedAtMs, arrivalAtMs: start + 360000, validUntilMs: observedAtMs + 240000 });
  await publish(undefined, [{ favorite: line, eta }]);
  now += 60000;
  await publish(undefined, [{ favorite: line, eta: widgetGpsEta(gps, observedAtMs, now) }]);
  assert.equal(snapshots.length, 1);
  favorites.favoriDuraklar = [stop];
  await publish();
  assert.deepEqual(snapshots.at(-1).favorites[1].eta, eta);
  now = eta.validUntilMs;
  await publish();
  assert.equal(snapshots.length, 3);
  assert.deepEqual(snapshots.at(-1).favorites[1].eta, eta);
});

test("keeps verified schedules distinct, and rejects unverified realtime or timestamp-less GPS", async () => {
  let now = start;
  const { snapshots, publish } = publisher(() => ({ favoriDuraklar: [stop] }), () => now);
  const item = { kalkisISO: new Date(start + 900000).toISOString() };
  const schedule = widgetScheduledEta(item, start);
  const favorite = widgetStop(stop);
  const eta = widgetGpsEta(gps, start - 30000, start);
  assert.equal(widgetScheduledEta({ ...item, canli: true }, start), null);
  assert.equal(widgetGpsEta(gps, null, start), null);
  assert.equal(widgetGpsEta({ dakika: 6 }, start - 30000, start), null);
  await publish(undefined, [{ favorite, eta: schedule }, { favorite, eta }]);
  assert.equal(snapshots.at(-1).favorites[0].eta.mode, "live");
  now = eta.validUntilMs;
  await publish();
  assert.deepEqual(snapshots.at(-1).favorites[0].eta, {
    source: "transitous-schedule", mode: "schedule", observedAtMs: start,
    arrivalAtMs: start + 900000, validUntilMs: start + 900000,
  });
});

test("selects the first usable arrival ahead of anomalous or expired vehicles", () => {
  const arriving = { bus: { zaman: start - 30000 }, t: gps };
  const stale = { bus: { zaman: start - 241000 }, t: { ...gps, dakika: 1, saniye: 60 } };
  const offRoute = { bus: { zaman: start - 10000 }, t: { ...gps, durumKod: "OFF_ROUTE", dakika: 2, saniye: 120 } };
  assert.deepEqual(nextWidgetGpsEta([stale, offRoute, arriving], start), widgetGpsEta(gps, arriving.bus.zaman, start));
  assert.equal(nextWidgetGpsEta([stale, offRoute], start).mode, "off_route");
  assert.equal(nextWidgetGpsEta([], start), null);
  const timetable = [
    { kalkisISO: new Date(start + 120000).toISOString() },
    { kalkisISO: new Date(start + 30000).toISOString(), canli: true },
    { kalkisISO: new Date(start + 60000).toISOString() },
  ];
  assert.equal(nextWidgetScheduledEta(timetable, start).arrivalAtMs, start + 60000);
});

test("serializes equal-time writes and discards ETA for deleted favorites", async () => {
  const calls = [];
  let release;
  const writing = new Promise((resolve) => { release = resolve; });
  const plugin = { async replaceSnapshot({ snapshot }) {
    calls.push(snapshot);
    if (calls.length === 1) await writing;
    return { replaced: true };
  } };
  let favorites = { favoriler: ["18K"] };
  const { publish } = createFavoriteWidgetPublisher({ plugin, getFavorites: () => favorites, now: () => start });
  const update = { favorite: line, eta: widgetGpsEta(gps, start - 30000, start) };
  const first = publish(undefined, [update]);
  favorites = { favoriler: [] };
  const deletion = publish();
  const lateUpdate = publish(undefined, [update]);
  await Promise.resolve();
  assert.equal(calls.length, 1);
  release();
  await Promise.all([first, deletion, lateUpdate]);
  assert.deepEqual(calls.map(({ favorites }) => favorites), [[{ ...line, eta: update.eta }], []]);
  await publish({ favoriler: ["18K"] });
  assert.deepEqual(calls.at(-1).favorites, [line]);
});

test("recovers after bridge failure and is inert without an Android plugin", async () => {
  const failures = [];
  let attempts = 0;
  const plugin = { async replaceSnapshot() {
    if (++attempts === 1) throw new Error("write failed");
    return { replaced: true };
  } };
  const cap = (platform) => ({ getPlatform: () => platform, Plugins: { FavoriteWidget: plugin } });
  assert.equal(androidFavoriteWidget(cap("ios")), null);
  assert.equal(androidFavoriteWidget(cap("web")), null);
  assert.equal(androidFavoriteWidget(cap("android")), plugin);
  assert.equal(androidFavoriteWidget({ getPlatform: () => "android" }), null);
  const { publish } = createFavoriteWidgetPublisher({ plugin, getFavorites: () => ({}), now: () => start, onError: (error) => failures.push(error.message) });
  await publish();
  await publish();
  await publish();
  assert.deepEqual(failures, ["write failed"]);
  assert.equal(attempts, 2);
  await createFavoriteWidgetPublisher({ plugin: null, getFavorites: () => assert.fail("unexpected read") }).publish();
});

test("uses committed favorites and consumes foreground vehicle refreshes for both kinds", async () => {
  const snapshots = [];
  const plugin = { async replaceSnapshot({ snapshot }) {
    snapshots.push(snapshot);
    return { replaced: true };
  } };
  const reference = { lat: 41, lon: 29 };
  const state = {
    aktifHatlar: new Set(["18K"]), favoriler: ["18K"], favoriDuraklar: [stop],
    hatVeri: { "18K": { duraklar: { G: [{ kod: 41 }, { kod: "42" }] } } },
  };
  let foreground = true;
  let now = start;
  let observedAt = start - 30000;
  const map = {
    hedefDurak(hat, direction, point) {
      assert.deepEqual([hat, direction, point], ["18K", "G", reference]);
      return { i: 0 };
    },
    yaklasanOtobusler(hat, direction, index) {
      assert.deepEqual([hat, direction], ["18K", "G"]);
      return [{ bus: { zaman: observedAt }, t: { ...gps, saniye: 360 + index * 60 } }];
    },
  };
  const sync = createFavoriteWidgetSync({
    plugin, state, map, getReference: () => reference, isForeground: () => foreground, now: () => now,
  });
  await sync.refreshVehicles("18K");
  assert.deepEqual(snapshots, []);
  await sync.save(state);
  assert.deepEqual(snapshots.at(-1).favorites.map(({ eta }) => eta.arrivalAtMs), [start + 420000, start + 360000]);

  state.favoriler.splice(0, 1);
  foreground = false;
  now += 60000;
  observedAt += 60000;
  await sync.refreshVehicles("18K");
  assert.equal(snapshots.length, 1);
  foreground = true;
  await sync.refreshVehicles("18K");
  assert.deepEqual(snapshots.at(-1).favorites.map(({ kind, eta }) => [kind, eta.observedAtMs]), [
    ["stop", observedAt], ["line", observedAt],
  ]);
  await sync.save({ favoriler: [] });
  assert.deepEqual(snapshots.at(-1).favorites.map(({ kind }) => kind), ["stop"]);
  const schedule = widgetScheduledEta({ kalkisISO: new Date(now + 900000).toISOString() }, now);
  await sync.refreshStopEtas(stop, [schedule]);
  assert.equal(snapshots.at(-1).favorites[0].eta.mode, "live");
  now = observedAt + 240000;
  await sync.refreshExpiry();
  assert.deepEqual(snapshots.at(-1).favorites[0].eta, schedule);
});

test("publishes the first favorite stop's timetable once and keeps it on later saves", async () => {
  const snapshots = [];
  const plugin = { async replaceSnapshot({ snapshot }) { snapshots.push(snapshot); return { replaced: true }; } };
  const schedule = { baseMs: start, lines: ["14"], items: [[5, 0]] };
  const asked = [];
  let now = start;
  const state = { aktifHatlar: new Set(), favoriler: ["18K"], favoriDuraklar: [stop, { kod: 43, ad: "Moda" }], hatVeri: {} };
  const sync = createFavoriteWidgetSync({
    plugin, state, map: {}, getReference: () => null, isForeground: () => true, now: () => now,
    loadSchedule: async (id) => { asked.push(id); return schedule; },
  });
  await sync.save(state);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(asked, ["42"]);
  assert.deepEqual(snapshots.at(-1).favorites.map((f) => f.schedule), [schedule, undefined, undefined]);
  now += 60000;
  await sync.refreshExpiry();
  assert.deepEqual(asked, ["42"]);
  now += 13 * 3600000;
  await sync.refreshExpiry();
  assert.deepEqual(asked, ["42", "42"]);
});
