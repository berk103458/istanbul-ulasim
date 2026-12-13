// Regression tests for the engine audit fixes (traffic double count, clock skew, incident cache,
// proxy probe retry, SSE stream callbacks).
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { stubFetch, fakeResponse, freezeTime, freshImport } from "../fixtures/helpers.mjs";
import { EtaEngine, parseIettGpsTimestamp, CLOCK_SKEW_MS } from "../../src/engines/etaEngine.js";
import { buildParkRideCandidates } from "../../src/core/parkRide.js";

const NOW = Date.parse("2026-11-26T12:00:00+03:00");
const STOPS = [
  { lat: 41.0, lon: 29.0, ad: "A", kod: "A" },
  { lat: 41.0, lon: 29.01, ad: "B", kod: "B" },
  { lat: 41.0, lon: 29.02, ad: "C", kod: "C" },
];

describe("EtaEngine: corridor traffic is counted once", () => {
  test("a slow corridor adds exactly its own delay over the free-run time", (t) => {
    freezeTime(t, NOW);
    const bus = { lat: 41.0, lon: 29.0 };
    const free = EtaEngine.predict(STOPS, bus, 2);
    const slow = EtaEngine.predict(STOPS, bus, 2, { trafficEngine: { getCorridorSpeed: () => ({ speedKmH: 10 }) } });
    assert.ok(slow.trafikEtkisiDk > 0);
    // Free run (no traffic) + the traffic delay: the slowdown must not be applied a second time
    // through a blended speed.
    const freeSec = free.saniye;
    const expectedSec = freeSec + slow.trafikEtkisiDk * 60;
    assert.ok(Math.abs(slow.saniye - expectedSec) <= 6, `${slow.saniye} vs ${expectedSec}`);
  });
});

describe("clock skew tolerance", () => {
  test("parseIettGpsTimestamp accepts a fix up to 2 min ahead and clamps it to now", () => {
    assert.equal(parseIettGpsTimestamp(NOW + 30_000, NOW), NOW);
    assert.equal(parseIettGpsTimestamp(NOW + CLOCK_SKEW_MS, NOW), NOW);
    assert.equal(parseIettGpsTimestamp(NOW + CLOCK_SKEW_MS + 1, NOW), null);
    assert.equal(parseIettGpsTimestamp(NOW - 5_000, NOW), NOW - 5_000);
  });

  test("a stop watch alarm fires for a GPS fix slightly ahead of the device clock", async (t) => {
    freezeTime(t, NOW);
    const { NotificationEngine: N } = await freshImport("../../src/engines/notificationEngine.js");
    const created = [];
    const orig = globalThis.Notification;
    globalThis.Notification = class { constructor(title) { created.push(title); } static permission = "granted"; };
    t.after(() => { if (orig === undefined) delete globalThis.Notification; else globalThis.Notification = orig; });
    N.watchStopBus({ hat: "500", durakKod: "123", yon: "G", durakAd: "X" }, undefined, 3);
    const [watch] = N.getWatches();
    N.checkEtas(watch, [{ dakika: 2, saniye: 120, durumKod: "ON_TIME", gpsMs: NOW + 20_000, plaka: "B1" }]);
    assert.equal(created.length, 1);
  });

  test("park-and-ride occupancy measured slightly in the future is fresh, not unknown", () => {
    // Detail timestamps are Istanbul wall time; 28.11.2026 00:41:00 = 2026-11-27T21:41:00Z.
    const nowMs = Date.parse("2026-11-27T21:40:30Z");
    const park = buildParkRideCandidates({
      nowMs,
      detailRows: [{ parkID: 3401, capacity: 100, emptyCapacity: 10, workHours: "24 Saat", updateDate: "28.11.2026 00:41:00" }],
    }).find((p) => p.parkId === 3401);
    assert.equal(park.occupancy.status, "fresh");
    assert.equal(park.occupancy.ageMs, 0);
  });
});

describe("TrafficEngine: incident cache", () => {
  test("an empty incident list is cached for the TTL instead of refetched on every call", async (t) => {
    freezeTime(t, NOW);
    const { TrafficEngine: TE } = await freshImport("../../src/engines/trafficEngine.js");
    let calls = 0;
    stubFetch(t, async () => { calls++; return fakeResponse([], { status: 200 }); });
    await TE.fetchIncidents();
    await TE.fetchIncidents();
    await TE.fetchIncidents();
    assert.equal(calls, 1);
  });

  test("incidents are dropped once the source has been failing for over 15 minutes", async (t) => {
    freezeTime(t, NOW);
    const { TrafficEngine: TE } = await freshImport("../../src/engines/trafficEngine.js");
    stubFetch(t, async () => fakeResponse([{ ID: 1, LAT: 41.0, LON: 29.005, ONCELIK: 3, BASLIK: "k" }], { status: 200 }));
    await TE.fetchIncidents();
    assert.equal(TE.getIncidentPenalty({ lat: 41, lon: 29 }, { lat: 41, lon: 29.01 }).penaltyMin, 8);
    stubFetch(t, async () => { throw new Error("down"); });
    t.mock.timers.setTime(NOW + 5 * 60e3);
    assert.equal((await TE.fetchIncidents()).length, 1, "recent cache kept on error");
    t.mock.timers.setTime(NOW + 16 * 60e3);
    assert.equal(TE.getIncidentPenalty({ lat: 41, lon: 29 }, { lat: 41, lon: 29.01 }).penaltyMin, 0);
    assert.deepEqual(await TE.fetchIncidents(), []);
  });
});

describe("DataProvider: proxy probe and stream", () => {
  test("a failed proxy probe is retried after the backoff", async (t) => {
    freezeTime(t, NOW);
    const { DataProvider: P } = await freshImport("../../src/engines/dataProvider.js");
    const bbox = { minLat: 41.0, minLon: 29.0, maxLat: 41.01, maxLon: 29.01 };
    let probes = 0;
    let up = false;
    stubFetch(t, async (url) => {
      if (!String(url).includes("/api/health")) return fakeResponse({ vehicles: [{ id: 1 }] }, { status: 200 });
      probes++;
      if (!up) throw new Error("offline");
      return { ok: true, status: 200, headers: { get: () => "application/json" }, async text() { return "{}"; } };
    });
    assert.deepEqual(await P.fetchFleetBbox(bbox), []);
    assert.deepEqual(await P.fetchFleetBbox(bbox), []);
    assert.equal(probes, 1, "within backoff: cached");
    up = true;
    t.mock.timers.setTime(NOW + 61_000);
    assert.equal((await P.fetchFleetBbox(bbox)).length, 1, "proxy found after the retry");
    assert.equal(probes, 2);
    t.mock.timers.setTime(NOW + 600_000);
    await P.fetchFleetBbox(bbox);
    assert.equal(probes, 2, "a positive probe stays cached");
  });

  test("connectStream({ lines, onVehicles, onTraffic }) subscribes and routes typed events", async (t) => {
    const { DataProvider: P } = await freshImport("../../src/engines/dataProvider.js");
    stubFetch(t, async () => fakeResponse("{}", { status: 200 }));
    const created = [];
    class FakeES {
      constructor(url) { this.url = url; this.listeners = {}; created.push(this); }
      addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
      close() { this.closed = true; }
    }
    FakeES.CLOSED = 2;
    const origES = globalThis.EventSource;
    globalThis.EventSource = FakeES;
    t.after(() => { if (origES === undefined) delete globalThis.EventSource; else globalThis.EventSource = origES; });

    const vehicles = [];
    let traffic = 0;
    const off = P.connectStream({ lines: ["500"], traffic: true, onVehicles: (d) => vehicles.push(d), onTraffic: () => traffic++ });
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    assert.equal(created.length, 1);
    assert.ok(created[0].url.includes("lines=500"), created[0].url);
    assert.ok(created[0].url.includes("traffic=1"), created[0].url);
    created[0].listeners.vehicles[0]({ data: JSON.stringify({ lines: { 500: [] } }) });
    created[0].listeners.traffic[0]({ data: "{}" });
    assert.deepEqual(vehicles, [{ lines: { 500: [] } }]);
    assert.equal(traffic, 1);
    assert.equal(typeof off, "function");
    off();
    assert.equal(created[0].closed, true);
  });
});
