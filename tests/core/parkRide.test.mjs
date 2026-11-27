import assert from "node:assert/strict";
import { test } from "node:test";
import { buildParkRideCandidates, PARK_RIDE_MAX_AGE_MS } from "../../src/core/parkRide.js";

const GIYIMKENT = 3401;
const YENIMAHALLE = 3404;
const measuredAt = Date.parse("2026-11-27T21:40:01Z");
const nowMs = Date.parse("2026-11-27T21:44:35Z");
const yenimahalle = { lat: 41.0839, lon: 28.8926 };

function listRow(parkID, overrides = {}) {
  return { parkID, capacity: 100, emptyCapacity: 10, isOpen: 1, workHours: "24 Saat", ...overrides };
}

function detailRow(parkID, overrides = {}) {
  return {
    parkID, capacity: 100, emptyCapacity: 10, workHours: "24 Saat",
    updateDate: "28.11.2026 00:40:01", ...overrides,
  };
}

function candidates(overrides = {}) {
  return buildParkRideCandidates({ nowMs, ...overrides });
}

function giyimkent(overrides = {}) {
  return candidates({
    parkRows: [listRow(GIYIMKENT)],
    detailRows: [detailRow(GIYIMKENT)],
    listFetchedAtMs: overrides.nowMs ?? nowMs,
    ...overrides,
  }).find((park) => park.parkId === GIYIMKENT);
}

test("only curated park IDs join their line-specific Metro İstanbul stations", () => {
  const result = candidates({
    parkRows: [listRow(3261, { parkName: "Yenimahalle Metro Zemin Altı PD Otoparkı" })],
    detailRows: [detailRow(3261), detailRow(2036), detailRow(3406)],
    listFetchedAtMs: nowMs,
  });
  assert.deepEqual(result.map(({ parkId, station, availability }) => [
    parkId, station.provider, station.lineId, station.lineCode, station.stationId, availability,
  ]), [
    [GIYIMKENT, "metro-istanbul", 7, "M7", 157, "unknown"],
    [YENIMAHALLE, "metro-istanbul", 7, "M7", 155, "unknown"],
  ]);
  for (const candidate of result) {
    assert.match(candidate.detailSource, new RegExp(`id=${candidate.parkId}$`));
    assert.ok(candidate.walk.from && candidate.walk.to && candidate.walk.sources.length);
    assert.equal(candidate.walk.durationSeconds, null);
    assert.equal(candidate.walk.stepFree, null);
    assert.equal(candidate.straightLineMeters, null);
    assert.equal(candidate.totalDurationSeconds, undefined);
  }
});

test("missing, untimestamped and impossible measurements yield unknown occupancy", () => {
  for (const overrides of [
    { detailRows: [] },
    { detailRows: [detailRow(GIYIMKENT, { updateDate: null })] },
    { detailRows: [detailRow(GIYIMKENT, { emptyCapacity: null })] },
    { detailRows: [detailRow(GIYIMKENT, { emptyCapacity: "" })] },
    { detailRows: [detailRow(GIYIMKENT, { capacity: 0, emptyCapacity: 0 })] },
    { detailRows: [detailRow(GIYIMKENT, { emptyCapacity: -1 })] },
    { detailRows: [detailRow(GIYIMKENT, { emptyCapacity: 101 })] },
    { detailRows: [detailRow(GIYIMKENT, { updateDate: "31.10.2025 25:00:00" })] },
    { detailRows: [detailRow(GIYIMKENT, { updateDate: "31.11.2026 00:40:01" })] },
    { detailRows: [detailRow(GIYIMKENT, { updateDate: "28.11.2026 00:50:00" })] },
    { detailRows: [detailRow(GIYIMKENT), detailRow(GIYIMKENT)] },
  ]) {
    const candidate = giyimkent(overrides);
    assert.deepEqual(candidate.occupancy, { status: "unknown" });
    assert.equal(candidate.availability, "unknown");
  }
});

test("ParkDetay wall time controls freshness even after a new fetch", () => {
  assert.deepEqual(giyimkent().occupancy, {
    status: "fresh",
    observedAt: "2026-11-27T21:40:01.000Z",
    ageMs: nowMs - measuredAt,
    capacity: 100,
    emptySpaces: 10,
  });
  assert.equal(giyimkent({ nowMs: measuredAt + PARK_RIDE_MAX_AGE_MS }).availability, "available");
  const stale = giyimkent({ nowMs: measuredAt + PARK_RIDE_MAX_AGE_MS + 1 });
  assert.equal(stale.availability, "stale");
  assert.equal(stale.occupancy.status, "stale");
  assert.equal(stale.occupancy.emptySpaces, 10);
  assert.equal(stale.occupancy.observedAt, "2026-11-27T21:40:01.000Z");
});

test("recent Park and ParkDetay must agree before availability is confirmed", () => {
  assert.equal(giyimkent().availability, "available");
  const full = giyimkent({
    parkRows: [listRow(GIYIMKENT, { emptyCapacity: 0 })],
    detailRows: [detailRow(GIYIMKENT, { emptyCapacity: 0 })],
  });
  assert.equal(full.availability, "full");
  assert.equal(full.occupancy.emptySpaces, 0);
  assert.equal(giyimkent({ parkRows: [listRow(GIYIMKENT, { isOpen: 0 })] }).availability, "closed");

  for (const overrides of [
    { parkRows: [] },
    { parkRows: [listRow(GIYIMKENT, { isOpen: null })] },
    { parkRows: [listRow(GIYIMKENT, { emptyCapacity: 0 })] },
    { parkRows: [listRow(GIYIMKENT, { capacity: 200 })] },
    { parkRows: [listRow(GIYIMKENT), listRow(GIYIMKENT, { isOpen: 0 })] },
    { parkRows: [listRow(GIYIMKENT, { workHours: "08:00-20:00" })] },
    { detailRows: [detailRow(GIYIMKENT, { workHours: "08:00-20:00" })] },
    { listFetchedAtMs: undefined },
    { listFetchedAtMs: nowMs - PARK_RIDE_MAX_AGE_MS - 1 },
    { listFetchedAtMs: nowMs + 1 },
  ]) {
    const candidate = giyimkent(overrides);
    assert.equal(candidate.occupancy.status, "fresh");
    assert.equal(candidate.availability, "unknown");
  }
  assert.equal(giyimkent({
    parkRows: [listRow(GIYIMKENT, { workHours: "23:00-02:00" })],
    detailRows: [detailRow(GIYIMKENT, { workHours: "23:00-02:00" })],
  }).availability, "available");
});

test("available candidates lead, followed by straight-line proximity and stable park IDs", () => {
  const ids = (result) => result.map((park) => park.parkId);
  const parkRows = [listRow(YENIMAHALLE), listRow(GIYIMKENT)];
  const detailRows = [detailRow(YENIMAHALLE), detailRow(GIYIMKENT)];
  const base = { parkRows, detailRows, listFetchedAtMs: nowMs };
  assert.deepEqual(ids(candidates(base)), [GIYIMKENT, YENIMAHALLE]);
  const nearby = candidates({ ...base, origin: yenimahalle });
  assert.deepEqual(ids(nearby), [YENIMAHALLE, GIYIMKENT]);
  assert.equal(nearby[0].straightLineMeters, 0);
  assert.deepEqual(ids(candidates({ ...base, origin: yenimahalle, detailRows: [detailRow(GIYIMKENT)] })),
    [GIYIMKENT, YENIMAHALLE]);
  assert.deepEqual(ids(candidates({
    ...base,
    origin: yenimahalle,
    detailRows: [detailRow(GIYIMKENT), detailRow(YENIMAHALLE, { updateDate: "28.11.2026 00:00:00" })],
  })), [GIYIMKENT, YENIMAHALLE]);
  assert.deepEqual(ids(candidates({
    ...base, origin: yenimahalle, parkRows: [listRow(GIYIMKENT), listRow(YENIMAHALLE, { isOpen: 0 })],
  })), [GIYIMKENT, YENIMAHALLE]);
  assert.deepEqual(ids(candidates({ ...base, origin: { lat: 100, lon: 29 } })), [GIYIMKENT, YENIMAHALLE]);
});
