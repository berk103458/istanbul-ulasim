import { API, normalizeIettKonum } from "../core/api.js";
import { nextLivePollDelayMs, runLimited } from "../core/liveError.js";
import { DataProvider } from "../engines/dataProvider.js";
import { parseIettGpsTimestamp } from "../engines/etaEngine.js";
import { NotificationEngine } from "../engines/notificationEngine.js";
import { formatGpsAge, FRESH_GPS_SEC, STALE_GPS_SEC } from "../ui/etaIndicators.js";

// Delay before the next live poll: 5 s normally, then 10 → 20 → 60 s while every request of a
// poll keeps failing. One successful poll returns to 5 s. A Retry-After from the server replaces
// the guessed delay (never below 5 s, never above 60 s).
export const LIVE_POLL_DELAYS_SN = [5, 10, 20, 60];
// Stop watches on lines that are not on the map are fetched a few at a time.
const WATCH_CONCURRENCY = 3;

const defaultTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id),
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
};

export function createLiveUpdates(S, mc, {
  sayfa, ciz, refreshWidgetExpiry, timers = defaultTimers, doc = globalThis.document,
}) {
  let panelZamanlayici = null;
  let pollTimer = null;
  let pollRunning = false;
  let pollFailures = 0;
  let watchRetryAfterSec = null;
  let started = false;
  const checkingLines = new Set();
  const isHidden = () => Boolean(doc?.hidden);

  function refreshLiveAges() {
    const elements = doc.querySelectorAll?.("#icerik [data-live-age]");
    if (!elements?.length) return;

    const now = Date.now();
    let becameStale = false;
    elements.forEach((el) => {
      const ms = Number(el.dataset.liveAge);
      if (!Number.isFinite(ms) || ms <= 0) return;
      const age = Math.round((now - ms) / 1000);
      const text = formatGpsAge(age);
      // Most labels change once per minute; skip the write (and the layout work) otherwise.
      if (el.textContent !== text) el.textContent = text;
      if (age <= FRESH_GPS_SEC) return;
      const badge = el.closest(".gps-yas");
      if (age > STALE_GPS_SEC && badge?.matches(".taze, .orta")) becameStale = true;
      else if (badge?.classList.contains("taze")) badge.classList.replace("taze", "orta");
    });
    if (becameStale) panelYenile();
  }

  async function checkLineWatches(hat, watches, liveUpdate) {
    if (checkingLines.has(hat)) return null;
    checkingLines.add(hat);
    const active = S.aktifHatlar.has(hat);
    try {
      if (S.aktifHatlar.has(hat)) await liveUpdate;
      // The regular map poll only fetches lines visible on the map.
      const vehicles = S.aktifHatlar.has(hat) ? undefined : await API.iett.konum(hat);
      if (isHidden()) return null;
      const now = Date.now();
      for (const watch of watches) {
        const stops = S.hatVeri[hat]?.duraklar?.[watch.yon];
        const index = stops?.findIndex((stop) => String(stop.kod) === watch.durakKod) ?? -1;
        if (index < 0) continue;
        const etas = mc.yaklasanOtobusler(hat, watch.yon, index, vehicles).map(({ bus, t }) => ({
          ...t,
          plaka: bus.kapino || t.plaka,
          gpsMs: parseIettGpsTimestamp(bus.zaman, now),
        }));
        NotificationEngine.checkEtas(watch, etas);
      }
      // Active lines are fetched by the map poll, which reports its own result.
      return active ? null : true;
    } catch (err) {
      // A failed refresh leaves the watch active for the next poll.
      if (!active) noteRetryAfter(err?.retryAfter);
      return active ? null : false;
    } finally {
      checkingLines.delete(hat);
    }
  }

  // Resolves to true when a request succeeded, false when every request failed and null when
  // nothing was requested.
  async function refreshLiveVehicles() {
    if (isHidden()) return null;
    void refreshWidgetExpiry?.();
    const liveUpdate = mc.canliTur();
    const watchesByLine = new Map();
    for (const watch of NotificationEngine.getWatches()) {
      if (!watch.durakKod) continue;
      if (!watchesByLine.has(watch.hat)) watchesByLine.set(watch.hat, []);
      watchesByLine.get(watch.hat).push(watch);
    }
    watchRetryAfterSec = null;
    const [, watchRun] = await Promise.allSettled([
      liveUpdate,
      runLimited(watchesByLine, WATCH_CONCURRENCY, ([hat, watches]) =>
        checkLineWatches(hat, watches, liveUpdate).then(
          (value) => ({ status: "fulfilled", value }),
          () => ({ status: "rejected" }),
        )),
    ]);
    const watchResults = watchRun.status === "fulfilled" ? watchRun.value : [];
    // canliTur() swallows request errors and records them per line in S.canliHata.
    const results = [
      ...Array.from(S.aktifHatlar, (hat) => !S.canliHata?.[hat]),
      ...watchResults.map((result) => (result.status === "fulfilled" ? result.value : false)),
    ].filter((result) => result !== null);
    if (!results.length) return null;
    return results.some(Boolean);
  }

  function noteRetryAfter(value) {
    const sec = Number(value);
    if (value == null || value === "" || !Number.isFinite(sec) || sec < 0) return;
    watchRetryAfterSec = watchRetryAfterSec == null ? sec : Math.min(watchRetryAfterSec, sec);
  }

  // The soonest moment the server allows a retry, across the lines that failed in the last poll.
  function retryAfterHintSec() {
    let hint = watchRetryAfterSec;
    for (const hat of S.aktifHatlar) {
      const sec = S.canliHata?.[hat]?.retryAfter;
      if (typeof sec === "number" && Number.isFinite(sec)) hint = hint == null ? sec : Math.min(hint, sec);
    }
    return hint;
  }

  function nextPollDelayMs() {
    return nextLivePollDelayMs(pollFailures, LIVE_POLL_DELAYS_SN, pollFailures ? retryAfterHintSec() : null);
  }

  function schedulePoll() {
    timers.clearTimeout(pollTimer);
    pollTimer = null;
    // Polling pauses while the page is hidden; becoming visible polls immediately.
    if (!started || isHidden()) return;
    pollTimer = timers.setTimeout(pollNow, nextPollDelayMs());
  }

  async function pollNow() {
    timers.clearTimeout(pollTimer);
    pollTimer = null;
    if (pollRunning) return;
    pollRunning = true;
    syncStream();
    try {
      const succeeded = await refreshLiveVehicles();
      if (succeeded === false) pollFailures++;
      else pollFailures = 0;
    } catch {
      pollFailures++;
    } finally {
      pollRunning = false;
      schedulePoll();
    }
  }

  function onVisibilityChange() {
    if (isHidden()) {
      timers.clearTimeout(pollTimer);
      pollTimer = null;
      return;
    }
    refreshEverySecond();
    void pollNow();
  }

  function refreshEverySecond() {
    if (isHidden()) return;
    // oluHesap() only moves live vehicle markers; tahminiCiz() returns early without a source.
    if (S.arac?.size) mc.oluHesap();
    mc.tahminiCiz();
    refreshLiveAges();
  }

  function panelYenile() {
    timers.clearTimeout(panelZamanlayici);
    panelZamanlayici = timers.setTimeout(() => ciz(false), 120);
  }

  function startTimers() {
    if (started) return;
    started = true;
    schedulePoll();
    doc?.addEventListener?.("visibilitychange", onVisibilityChange);
    timers.setInterval(refreshEverySecond, 1000);
    timers.setInterval(() => {
      if (!isHidden()) {
        if (S.trafik) mc.trafikYukle(true);
        if (S.ispark) mc.isparkYukle(true);
        if (S.filoRadar) mc.filoRadarYukle(true);
      }
    }, 120e3);
    timers.setInterval(() => {
      const p = sayfa();
      if (!isHidden() && (p.tur === "ist" || p.tur === "yakin" || p.tur === "duraklar")) ciz(false);
    }, 60e3);
  }

  let streamOff = null;
  let streamKey = null;
  const streamKeyNow = () => [...S.aktifHatlar].sort().join(",") + "|" + Boolean(S.trafik);

  // The proxy stream is subscribed per line: reconnect (closing the old one) when the set changes.
  function connectStream() {
    if (typeof DataProvider?.connectStream !== "function") return;
    streamOff?.();
    streamKey = streamKeyNow();
    const off = DataProvider.connectStream({
      lines: [...S.aktifHatlar],
      traffic: Boolean(S.trafik),
      onVehicles: (data) => {
        let changed = false;
        for (const [hat, rows] of Object.entries(data?.lines || {})) {
          if (!S.aktifHatlar.has(hat) || !Array.isArray(rows)) continue;
          if (mc.konumIsle(hat, normalizeIettKonum(rows, hat))) {
            mc.aracCiz(hat);
            changed = true;
          }
        }
        if (changed) panelYenile();
      },
      onTraffic: () => {
        if (S.trafik) mc.trafikYukle(true);
      },
    });
    streamOff = typeof off === "function" ? off : null;
  }

  function syncStream() {
    if (streamKey != null && streamKey !== streamKeyNow()) connectStream();
  }

  function disconnectStream() {
    streamOff?.();
    streamOff = null;
    streamKey = null;
  }

  return { panelYenile, startTimers, connectStream, disconnectStream, refreshLiveVehicles, pollNow };
}
