import test from "node:test";
import assert from "node:assert/strict";
import { JourneyEngine } from "../../src/engines/journeyEngine.js";

const A = { id: "A", lat: 41, lon: 29 };
const B = { id: "B", lat: 41.006, lon: 29 };
const C = { id: "C", lat: 41.012, lon: 29 };
const D = { id: "D", lat: 41.018, lon: 29 };
const transit = {
  kind: "transit",
  stops: [A, B, C, D],
  segmentDurationsMs: [60_000, 90_000, 120_000],
};
const start = (legs = [transit], options = {}) => JourneyEngine.start(legs, { nowMs: 1_000, ...options });
const locate = (journey, point, timestamp, nowMs = timestamp) =>
  journey.updatePosition({ accuracy: 10, ...point, timestamp }, nowMs);

test("projects onto the route and keeps confirmed stop order during GPS jitter", () => {
  const journey = start();
  const first = locate(journey, A, 1_000).progress;
  assert.equal(first.nextStop.id, "B");
  assert.equal(first.remainingStops, 3);

  const between = locate(journey, { lat: 41.003, lon: 29.0005 }, 2_000).progress;
  assert.equal(between.confirmedStopIndex, 0);
  assert.ok(between.remainingMeters < first.remainingMeters);
  const atB = locate(journey, B, 3_000).progress;
  assert.equal(atB.confirmedStopIndex, 1);
  assert.equal(atB.nextStop.id, "C");
  assert.equal(atB.remainingStops, 2);

  const jitter = locate(journey, { ...B, lat: 41.0055 }, 4_000).progress;
  assert.deepEqual(jitter, atB);
});

test("emits one stop-threshold alarm through duplicate fixes, jitter and arrival", () => {
  const journey = start();
  assert.equal(locate(journey, B, 1_000).alarm, null);
  assert.deepEqual(locate(journey, C, 2_000).alarm, {
    type: "alight", legIndex: 0, destination: { ...D, name: null }, source: "gps",
  });
  assert.equal(locate(journey, D, 2_000, 3_000).status, "active");
  assert.equal(locate(journey, B, 3_000).alarm, null);
  assert.equal(locate(journey, C, 4_000).alarm, null);
  const arrival = locate(journey, D, 5_000);
  assert.equal(arrival.status, "completed");
  assert.equal(arrival.alarm, null);
  assert.deepEqual(journey.tick(200_000), arrival);
});

test("supports the two-stop setting and the independent 300 m distance threshold", () => {
  const twoStops = start([transit], { alertStops: 2 });
  assert.equal(locate(twoStops, A, 1_000).alarm, null);
  assert.equal(locate(twoStops, B, 2_000).alarm?.source, "gps");

  const short = start([{ kind: "transit", stops: [A, { lat: 41.001, lon: 29 }, { lat: 41.003, lon: 29 }] }]);
  assert.equal(locate(short, A, 1_000).alarm, null);
  const near = locate(short, { lat: 41.0005, lon: 29 }, 2_000);
  assert.equal(near.progress.remainingStops, 2);
  assert.ok(near.progress.remainingMeters < 300);
  assert.equal(near.alarm?.source, "gps");
});

test("rejects stale, duplicate, out-of-order, future and imprecise fixes", () => {
  const journey = start();
  assert.equal(journey.tick(1_000).gpsStatus, "waiting");
  assert.equal(locate(journey, A, 0, 1_000).progress.source, "unavailable");
  assert.equal(locate(journey, A, 1_000, 46_001).progress.source, "unavailable");
  assert.equal(locate(journey, A, 47_000).progress.source, "gps");
  for (const point of [
    { ...D, timestamp: 47_000 },
    { ...D, timestamp: 46_999 },
    { ...D, timestamp: 50_001 },
    { ...D, timestamp: 49_000, accuracy: 101 },
    { ...D, timestamp: 49_000, lat: 91 },
  ]) {
    const result = journey.updatePosition(point, 50_000);
    assert.equal(result.gpsAgeMs, 3_000);
    assert.equal(result.progress.confirmedStopIndex, 0);
    assert.equal(result.alarm, null);
  }
  assert.equal(journey.tick(92_000).gpsStatus, "fresh");
  assert.equal(locate(journey, A, 47_000, 92_001).gpsStatus, "stale");
});

test("tunnel estimate stays separate from confirmed stops and yields to a fresh fix", () => {
  const journey = start();
  // Enter the tunnel halfway through A → B, with 30 s remaining on that segment.
  locate(journey, { lat: 41.003, lon: 29 }, 1_000);
  const estimate = journey.tick(46_001);
  assert.equal(estimate.gpsStatus, "stale");
  assert.equal(estimate.progress.source, "estimated");
  assert.equal(estimate.progress.confirmedStopIndex, 0);
  assert.equal(estimate.progress.nextStop.id, "C");
  assert.equal(estimate.progress.remainingStops, 2);

  const alarm = journey.tick(122_000);
  assert.equal(alarm.progress.remainingStops, 1);
  assert.equal(alarm.alarm?.source, "estimated");
  const end = journey.tick(250_000);
  assert.equal(end.progress.remainingStops, 0);
  assert.equal(end.progress.confirmedStopIndex, 0);
  assert.equal(end.status, "active");
  assert.equal(end.alarm, null);

  const recovered = locate(journey, B, 255_000);
  assert.equal(recovered.gpsStatus, "fresh");
  assert.equal(recovered.progress.source, "gps");
  assert.equal(recovered.progress.remainingStops, 2);
  assert.equal(recovered.progress.confirmedStopIndex, 1);
  assert.equal(locate(journey, D, 270_000).alarm, null);
});

test("GPS loss without complete timing leaves progress unavailable", () => {
  const journey = start([{ kind: "transit", stops: transit.stops }]);
  locate(journey, B, 1_000);
  const state = journey.tick(80_000);
  assert.equal(state.gpsStatus, "stale");
  assert.equal(state.progress.source, "unavailable");
  assert.equal(state.progress.confirmedStopIndex, 1);
  assert.equal(state.progress.remainingMeters, null);
  assert.equal(state.progress.remainingStops, null);
  assert.equal(state.alarm, null);
});

test("off-route GPS suppresses both progress and estimated alarms until an on-route fix", () => {
  const journey = start();
  locate(journey, B, 1_000);
  const outside = locate(journey, { ...C, lon: 29.004 }, 2_000);
  assert.equal(outside.gpsStatus, "off-route");
  assert.equal(outside.progress.source, "unavailable");
  assert.equal(outside.progress.confirmedStopIndex, 1);
  assert.equal(outside.alarm, null);

  const lost = journey.tick(200_000);
  assert.equal(lost.gpsStatus, "stale");
  assert.equal(lost.progress.source, "unavailable");
  assert.equal(lost.alarm, null);
  assert.equal(locate(journey, C, 201_000).alarm?.source, "gps");
});

test("does not confuse a loop's departure with its return to the same stop", () => {
  const journey = start([{ kind: "transit", stops: [A, B, { lat: 41.006, lon: 29.006 }, A] }]);
  assert.equal(locate(journey, A, 1_000).progress.remainingStops, 3);
  assert.equal(locate(journey, A, 2_000).alarm, null);
  assert.equal(locate(journey, B, 3_000).progress.confirmedStopIndex, 1);
  assert.equal(locate(journey, { lat: 41.006, lon: 29.006 }, 4_000).progress.confirmedStopIndex, 2);
  assert.equal(locate(journey, A, 5_000).status, "completed");
});

test("advances through transit and walk legs with a separate alarm for each transit leg", () => {
  const E = { id: "E", lat: 41.0061, lon: 29 };
  const journey = start([
    { kind: "transit", stops: [A, B] },
    { kind: "walk", stops: [B, E] },
    { kind: "transit", stops: [E, C] },
  ]);
  const transfer = locate(journey, B, 1_000);
  assert.equal(transfer.alarm?.legIndex, 0);
  assert.equal(transfer.progress.legIndex, 1);
  assert.equal(transfer.progress.source, "unavailable");
  assert.equal(locate(journey, E, 1_000, 2_000).progress.legIndex, 1);
  assert.equal(locate(journey, B, 2_000).progress.legIndex, 1);
  const boarded = locate(journey, E, 3_000);
  assert.equal(boarded.progress.legIndex, 2);
  assert.equal(boarded.alarm, null);
  assert.equal(locate(journey, E, 4_000).alarm?.legIndex, 2);
  assert.equal(locate(journey, C, 5_000).status, "completed");
});

test("cancellation is terminal and suppresses late GPS and scheduled ticks", () => {
  const journey = start();
  locate(journey, B, 1_000);
  const cancelled = journey.cancel();
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.progress, null);
  assert.equal(cancelled.alarm, null);
  assert.deepEqual(journey.cancel(), cancelled);
  assert.deepEqual(locate(journey, D, 2_000), cancelled);
  assert.deepEqual(journey.tick(300_000), cancelled);
  assert.equal(locate(start(), D, 310_000).alarm?.source, "gps");
});
