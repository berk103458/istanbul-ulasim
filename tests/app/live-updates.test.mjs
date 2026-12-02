import assert from "node:assert/strict";
import test from "node:test";
import { createLiveUpdates, LIVE_POLL_DELAYS_SN } from "../../src/app/liveUpdates.js";
import { NotificationEngine } from "../../src/engines/notificationEngine.js";
import { FIXED_MS, freezeTime } from "../fixtures/helpers.mjs";

// Lets an async poll finish and schedule its successor.
async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

// A manual clock: timers fire only when the test advances it.
function fakeTimers() {
  let now = 0;
  let nextId = 1;
  const pending = new Map();
  const add = (fn, ms, repeat) => {
    const id = nextId++;
    pending.set(id, { fn, at: now + ms, every: repeat ? ms : null });
    return id;
  };
  return {
    setTimeout: (fn, ms) => add(fn, ms, false),
    clearTimeout: (id) => { pending.delete(id); },
    setInterval: (fn, ms) => add(fn, ms, true),
    timeouts: () => [...pending.values()].filter((timer) => timer.every === null).map((timer) => timer.at - now),
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...pending.entries()]
          .filter(([, timer]) => timer.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, timer] = due;
        now = timer.at;
        if (timer.every === null) pending.delete(id);
        else timer.at += timer.every;
        timer.fn();
        await settle();
      }
      now = end;
      await settle();
    },
  };
}

function fakeDocument({ elements = [] } = {}) {
  const listeners = new Map();
  return {
    hidden: false,
    addEventListener: (type, fn) => listeners.set(type, fn),
    querySelectorAll: () => elements,
    setHidden(hidden) {
      this.hidden = hidden;
      listeners.get("visibilitychange")?.();
    },
  };
}

function setup(t, { lines = ["500T"], elements, canliTur } = {}) {
  NotificationEngine.clearWatches();
  t.after(() => NotificationEngine.clearWatches());
  const timers = fakeTimers();
  const doc = fakeDocument({ elements });
  const state = { aktifHatlar: new Set(lines), canliHata: {}, arac: new Map() };
  const calls = { canliTur: 0, oluHesap: 0, tahminiCiz: 0, ciz: 0 };
  // true fails every line; a Set fails only the listed lines.
  let failing = false;
  const map = {
    // Like the map controller: request errors are swallowed and recorded per line.
    async canliTur() {
      calls.canliTur++;
      if (canliTur) return canliTur();
      for (const hat of state.aktifHatlar) {
        if (failing === true || failing?.has?.(hat)) state.canliHata[hat] = { kind: "network" };
        else delete state.canliHata[hat];
      }
    },
    oluHesap() { calls.oluHesap++; },
    tahminiCiz() { calls.tahminiCiz++; },
  };
  const liveUpdates = createLiveUpdates(state, map, {
    sayfa: () => ({ tur: "hat" }), ciz: () => { calls.ciz++; }, timers, doc,
  });
  liveUpdates.startTimers();
  return { timers, doc, state, calls, liveUpdates, setFailing(value) { failing = value; } };
}

test("live polling runs every 5 s while requests succeed", async (t) => {
  const ctx = setup(t);
  assert.deepEqual(LIVE_POLL_DELAYS_SN, [5, 10, 20, 60]);
  assert.deepEqual(ctx.timers.timeouts(), [5000]);
  await ctx.timers.advance(4999);
  assert.equal(ctx.calls.canliTur, 0);
  await ctx.timers.advance(1);
  assert.equal(ctx.calls.canliTur, 1);
  await ctx.timers.advance(15_000);
  assert.equal(ctx.calls.canliTur, 4);
});

test("failed polls back off 5 → 10 → 20 → 60 s and one success returns to 5 s", async (t) => {
  const ctx = setup(t);
  ctx.setFailing(true);
  await ctx.timers.advance(5000);
  assert.equal(ctx.calls.canliTur, 1);
  assert.deepEqual(ctx.timers.timeouts(), [10_000]);
  await ctx.timers.advance(10_000);
  assert.deepEqual(ctx.timers.timeouts(), [20_000]);
  await ctx.timers.advance(20_000);
  assert.deepEqual(ctx.timers.timeouts(), [60_000]);
  await ctx.timers.advance(60_000);
  assert.deepEqual(ctx.timers.timeouts(), [60_000], "the delay is capped at 60 s");
  assert.equal(ctx.calls.canliTur, 4);

  ctx.setFailing(false);
  await ctx.timers.advance(60_000);
  assert.equal(ctx.calls.canliTur, 5);
  assert.deepEqual(ctx.timers.timeouts(), [5000]);
});

test("a poll with nothing to request, or with one working line, does not back off", async (t) => {
  const idle = setup(t, { lines: [] });
  await idle.timers.advance(5000);
  assert.deepEqual(idle.timers.timeouts(), [5000]);

  const partial = setup(t, { lines: ["500T", "34"] });
  partial.setFailing(new Set(["34"]));
  await partial.timers.advance(5000);
  assert.deepEqual(Object.keys(partial.state.canliHata), ["34"]);
  assert.deepEqual(partial.timers.timeouts(), [5000]);
});

test("a thrown poll counts as a failure and polling continues", async (t) => {
  const ctx = setup(t);
  t.mock.method(NotificationEngine, "getWatches", () => { throw new Error("boom"); }, { times: 1 });
  await ctx.timers.advance(5000);
  assert.deepEqual(ctx.timers.timeouts(), [10_000]);
  await ctx.timers.advance(10_000);
  assert.deepEqual(ctx.timers.timeouts(), [5000]);
});

test("hiding the page pauses polling; showing it polls immediately and keeps a single timer", async (t) => {
  const ctx = setup(t);
  await ctx.timers.advance(5000);
  assert.equal(ctx.calls.canliTur, 1);

  ctx.doc.setHidden(true);
  assert.deepEqual(ctx.timers.timeouts(), [], "no poll is scheduled while hidden");
  await ctx.timers.advance(120_000);
  assert.equal(ctx.calls.canliTur, 1);

  ctx.doc.setHidden(false);
  await ctx.timers.advance(0);
  assert.equal(ctx.calls.canliTur, 2, "becoming visible refreshes without waiting");
  assert.deepEqual(ctx.timers.timeouts(), [5000]);
  await ctx.timers.advance(5000);
  assert.equal(ctx.calls.canliTur, 3);
});

test("becoming visible retries at once even during a long backoff", async (t) => {
  const ctx = setup(t);
  ctx.setFailing(true);
  await ctx.timers.advance(5000 + 10_000 + 20_000);
  assert.deepEqual(ctx.timers.timeouts(), [60_000]);
  ctx.doc.setHidden(true);
  ctx.setFailing(false);
  ctx.doc.setHidden(false);
  await ctx.timers.advance(0);
  assert.equal(ctx.calls.canliTur, 4);
  assert.deepEqual(ctx.timers.timeouts(), [5000]);
});

test("a visibility change during a running poll does not start a second one", async (t) => {
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  const ctx = setup(t, { canliTur: () => pending });
  await ctx.timers.advance(5000);
  assert.equal(ctx.calls.canliTur, 1);
  ctx.doc.setHidden(true);
  ctx.doc.setHidden(false);
  await ctx.timers.advance(0);
  assert.equal(ctx.calls.canliTur, 1);
  assert.deepEqual(ctx.timers.timeouts(), []);
  finish();
  await ctx.timers.advance(0);
  assert.deepEqual(ctx.timers.timeouts(), [5000]);
});

function ageElement(liveAge, text, badgeClasses = ["taze"]) {
  const classes = new Set(badgeClasses);
  const badge = {
    matches: () => classes.has("taze") || classes.has("orta"),
    classList: {
      contains: (name) => classes.has(name),
      replace(from, to) { classes.delete(from); classes.add(to); },
    },
  };
  let value = text;
  const el = {
    writes: 0,
    dataset: { liveAge: String(liveAge) },
    get textContent() { return value; },
    set textContent(next) { value = next; this.writes++; },
    closest: () => badge,
    classes,
  };
  return el;
}

test("the 1 s loop writes age labels only when their text changes and skips idle map work", async (t) => {
  freezeTime(t, FIXED_MS);
  const fresh = ageElement(FIXED_MS - 10_000, "");
  const ctx = setup(t, { elements: [fresh] });

  await ctx.timers.advance(1000);
  assert.equal(fresh.writes, 1);
  const label = fresh.textContent;
  assert.ok(label.length > 0);
  await ctx.timers.advance(1000);
  assert.equal(fresh.writes, 1, "an unchanged label is not rewritten");
  assert.equal(fresh.textContent, label);
  assert.equal(ctx.calls.oluHesap, 0, "vehicle extrapolation is skipped without live vehicles");
  assert.equal(ctx.calls.tahminiCiz, 2);

  ctx.state.arac.set("BUS1", {});
  await ctx.timers.advance(1000);
  assert.equal(ctx.calls.oluHesap, 1);

  ctx.doc.hidden = true;
  await ctx.timers.advance(3000);
  assert.equal(ctx.calls.tahminiCiz, 3, "the loop is idle while the page is hidden");
});

test("the 1 s loop downgrades ageing GPS badges and redraws the panel once a badge turns stale", async (t) => {
  freezeTime(t, FIXED_MS);
  const ageing = ageElement(FIXED_MS - 90_000, "");
  const stale = ageElement(FIXED_MS - 600_000, "", ["orta"]);
  const ctx = setup(t, { elements: [ageing, stale] });
  await ctx.timers.advance(1000);
  assert.equal(ageing.classes.has("orta"), true);
  assert.equal(ageing.classes.has("taze"), false);
  await ctx.timers.advance(120);
  assert.equal(ctx.calls.ciz, 1);
});
