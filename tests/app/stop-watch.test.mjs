import assert from "node:assert/strict";
import test from "node:test";
import { createLiveUpdates } from "../../src/app/liveUpdates.js";
import { ensureToastContainer, toggleStopWatch } from "../../src/app/notifications.js";
import { API } from "../../src/core/api.js";
import { EtaEngine } from "../../src/engines/etaEngine.js";
import { NotificationEngine } from "../../src/engines/notificationEngine.js";
import { FIXED_MS, freezeTime } from "../fixtures/helpers.mjs";

const stops = [
  { kod: "1", lat: 41, lon: 29 },
  { kod: "2", lat: 41.001, lon: 29 },
  { kod: "3", lat: 41.002, lon: 29 },
];
const target = { bildirHat: " 500t ", bildirDurak: "3", bildirAd: "Hedef", bildirYon: "G" };

function setup(t, { active = false, permission = "granted" } = {}) {
  freezeTime(t, FIXED_MS);
  NotificationEngine.clearWatches();
  t.after(() => NotificationEngine.clearWatches());
  const shown = [];
  const notices = [];
  let permissionRequests = 0;
  let toast;
  globalThis.document = {
    hidden: false,
    querySelector: (selector) => selector === "#toastKutu" ? toast : null,
    createElement: () => ({
      dataset: {},
      appendChild: (el) => { if (el.textContent) shown.push(el.textContent); },
      replaceChildren() {},
      remove() {},
      setAttribute() {},
      classList: { add() {}, remove() {} },
    }),
    body: { appendChild: (el) => { toast = el; } },
  };
  globalThis.Notification = class {
    static permission = permission;
    static async requestPermission() { permissionRequests++; }
    constructor(title) { notices.push(title); }
  };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.Notification;
  });
  // Polls are invoked explicitly; the scheduled timers must not hold the test process open.
  t.mock.method(globalThis, "setInterval", () => {});
  t.mock.method(globalThis, "setTimeout", () => {});

  const state = {
    aktifHatlar: new Set(active ? ["500T"] : []),
    hatVeri: { "500T": { duraklar: { G: stops, D: [...stops].reverse() } } },
  };
  const vehicle = { kapino: "BUS1", lat: 41.0008, lon: 29, yon: "G", zaman: FIXED_MS };
  let vehicles = [vehicle];
  let mapVehicles = [];
  const network = t.mock.method(API.iett, "konum", async () => vehicles);
  const map = {
    async canliTur() { mapVehicles = vehicles; },
    yaklasanOtobusler(hat, yon, index, source = mapVehicles) {
      assert.equal(hat, "500T");
      const directionStops = state.hatVeri[hat].duraklar[yon];
      return source.filter((bus) => bus.yon === yon)
        .map((bus) => ({ bus, t: EtaEngine.predict(directionStops, bus, index) }))
        .filter((row) => row.t);
    },
  };
  const predict = t.mock.method(map, "yaklasanOtobusler");
  let page = { tur: active ? "hat" : "ayar" };
  ensureToastContainer();
  const liveUpdates = createLiveUpdates(state, map, { sayfa: () => page, ciz() {} });
  liveUpdates.startTimers();
  const poll = liveUpdates.refreshLiveVehicles;
  return {
    poll, vehicle, network, predict, shown, notices,
    get permissionRequests() { return permissionRequests; },
    setVehicles(value) { vehicles = value; },
    switchToSettings() {
      page = { tur: "ayar" };
      state.aktifHatlar.clear();
    },
  };
}

test("the stop button registers one watch and shows one confirmation", (t) => {
  const ctx = setup(t, { permission: "default" });
  toggleStopWatch(target);
  const [watch] = NotificationEngine.getWatches();
  assert.deepEqual(watch, {
    id: watch.id, hat: "500T", durakKod: "3", durakAd: "Hedef", yon: "G",
    thresholdMin: 3, createdAt: FIXED_MS,
  });
  assert.equal(NotificationEngine.watchStopBus(watch), watch.id);
  assert.equal(NotificationEngine.getWatches().length, 1);
  assert.deepEqual(ctx.shown.filter((text) => text === "Alarm Kuruldu"), ["Alarm Kuruldu"]);
  assert.equal(ctx.permissionRequests, 1);
  toggleStopWatch(target);
  assert.deepEqual(NotificationEngine.getWatches(), []);
  assert.deepEqual(ctx.notices, []);
});

test("live polling fires without ETA markup and reuses the active map feed", async (t) => {
  const ctx = setup(t, { active: true });
  toggleStopWatch(target);
  await ctx.poll();
  assert.equal(ctx.network.mock.callCount(), 0);
  assert.equal(ctx.notices.length, 1);
  assert.match(ctx.notices[0], /^500T Yaklaşıyor/);
  assert.equal(ctx.shown.filter((text) => text === ctx.notices[0]).length, 1);
  assert.equal(NotificationEngine.getWatches().length, 1);
});

test("the same stop has independent direction watches and canceling one leaves the other active", async (t) => {
  const ctx = setup(t);
  const opposite = { ...target, bildirYon: "D" };
  toggleStopWatch(target);
  toggleStopWatch(opposite);
  const oppositeWatch = NotificationEngine.getStopWatch("500T", "3", "D");
  assert.ok(oppositeWatch);
  assert.equal(NotificationEngine.getWatches().length, 2);
  await ctx.poll();
  assert.equal(ctx.network.mock.callCount(), 1);
  assert.equal(ctx.notices.length, 1);
  assert.deepEqual(ctx.predict.mock.calls.map(({ arguments: args }) => args.slice(0, 3)), [
    ["500T", "G", 2],
    ["500T", "D", 0],
  ]);
  toggleStopWatch(target);
  assert.deepEqual(NotificationEngine.getWatches(), [oppositeWatch]);
  t.mock.timers.setTime(FIXED_MS + 91_000);
  ctx.setVehicles([{ ...ctx.vehicle, zaman: FIXED_MS + 91_000 }]);
  await ctx.poll();
  assert.equal(ctx.notices.length, 1);
});

test("switching app tabs keeps the watch while a hidden browser tab suppresses pending and new polls", async (t) => {
  const ctx = setup(t, { active: true });
  toggleStopWatch(target);
  ctx.setVehicles([]);
  await ctx.poll();
  assert.equal(ctx.network.mock.callCount(), 0);

  ctx.switchToSettings();
  let finishRequest;
  ctx.network.mock.mockImplementationOnce(() => new Promise((resolve) => { finishRequest = resolve; }));
  const pending = ctx.poll();
  document.hidden = true;
  finishRequest([ctx.vehicle]);
  await pending;
  await ctx.poll();
  assert.equal(ctx.network.mock.callCount(), 1);
  assert.deepEqual(ctx.notices, []);

  document.hidden = false;
  ctx.setVehicles([ctx.vehicle]);
  await ctx.poll();
  assert.equal(ctx.network.mock.callCount(), 2);
  assert.equal(ctx.notices.length, 1);
});

test("an inactive line uses one request per poll and ignores stale, missing, off-route and opposite-direction data", async (t) => {
  const ctx = setup(t);
  toggleStopWatch(target);
  ctx.setVehicles([
    { ...ctx.vehicle, zaman: FIXED_MS - 241_000 },
    { ...ctx.vehicle, zaman: null },
    { ...ctx.vehicle, lat: 41.0055, lon: 29.009 },
    { ...ctx.vehicle, yon: "D" },
  ]);
  await ctx.poll();
  assert.deepEqual(ctx.notices, []);
  ctx.setVehicles([ctx.vehicle]);
  await ctx.poll();
  assert.equal(ctx.notices.length, 1);
  assert.equal(ctx.network.mock.callCount(), 2);
});

test("canceling during a pending poll blocks its ETA even after rearming", async (t) => {
  const ctx = setup(t);
  toggleStopWatch(target);
  let finishRequest;
  ctx.network.mock.mockImplementationOnce(() => new Promise((resolve) => { finishRequest = resolve; }));
  const pending = ctx.poll();
  await ctx.poll();
  assert.equal(ctx.network.mock.callCount(), 1, "overlapping ticks share the in-flight line check");
  toggleStopWatch(target);
  toggleStopWatch(target);
  finishRequest([ctx.vehicle]);
  await pending;
  assert.deepEqual(ctx.notices, []);
  await ctx.poll();
  assert.equal(ctx.notices.length, 1);
  toggleStopWatch(target);
  await ctx.poll();
  assert.equal(ctx.network.mock.callCount(), 2);
});

test("repeated polls suppress the same bus during cooldown and suppress the same GPS sample after cooldown", async (t) => {
  const ctx = setup(t);
  toggleStopWatch(target);
  await ctx.poll();
  await ctx.poll();
  t.mock.timers.setTime(FIXED_MS + 30_000);
  ctx.setVehicles([{ ...ctx.vehicle, zaman: FIXED_MS + 30_000 }]);
  await ctx.poll();
  t.mock.timers.setTime(FIXED_MS + 91_000);
  ctx.setVehicles([ctx.vehicle]);
  await ctx.poll();
  assert.equal(ctx.notices.length, 1);
  ctx.setVehicles([{ ...ctx.vehicle, kapino: "BUS2", zaman: FIXED_MS + 91_000 }]);
  await ctx.poll();
  assert.equal(ctx.notices.length, 2);
});

test("an unavailable web notification permission still shows the in-app alarm at the ETA threshold", (t) => {
  const ctx = setup(t, { permission: "denied" });
  toggleStopWatch(target);
  const [watch] = NotificationEngine.getWatches();
  const eta = { dakika: 3, saniye: 181, durumKod: "ON_TIME", gpsMs: FIXED_MS };
  NotificationEngine.checkEtas(watch, [eta]);
  assert.equal(ctx.shown.filter((text) => text.includes("Yaklaşıyor")).length, 0);
  NotificationEngine.checkEtas(watch, [{ ...eta, saniye: 180 }]);
  assert.equal(ctx.shown.filter((text) => text.includes("Yaklaşıyor")).length, 1);
  assert.equal(ctx.notices.length, 0);
});

test("bildirim izni reddedilmişse alarm kurulur ama sistem bildirimi gelmeyeceği söylenir", (t) => {
  const ctx = setup(t, { permission: "denied" });
  toggleStopWatch(target);
  assert.equal(NotificationEngine.getWatches().length, 1);
  assert.ok(ctx.shown.some((text) => /Sistem bildirimi gelmez/.test(text)), ctx.shown.join(" | "));
  assert.equal(ctx.permissionRequests, 0);
});

test("izin verilmişse uyarı metni çıkmaz", (t) => {
  const ctx = setup(t, { permission: "granted" });
  toggleStopWatch(target);
  assert.ok(!ctx.shown.some((text) => /Sistem bildirimi gelmez/.test(text)));
});
