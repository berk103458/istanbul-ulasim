import { API } from "../core/api.js";
import { DataProvider } from "../engines/dataProvider.js";
import { parseIettGpsTimestamp } from "../engines/etaEngine.js";
import { NotificationEngine } from "../engines/notificationEngine.js";
import { formatGpsAge, FRESH_GPS_SEC, STALE_GPS_SEC } from "../ui/etaIndicators.js";

const CANLI_SN = 5;

export function createLiveUpdates(S, mc, { sayfa, ciz, refreshWidgetExpiry }) {
  let panelZamanlayici = null;
  const checkingLines = new Set();

  function refreshLiveAges() {
    const ic = document.querySelector("#icerik");
    if (!ic) return;

    const now = Date.now();
    let becameStale = false;
    ic.querySelectorAll("[data-live-age]").forEach((el) => {
      const ms = Number(el.dataset.liveAge);
      if (!Number.isFinite(ms) || ms <= 0) return;
      const age = Math.round((now - ms) / 1000);
      el.textContent = formatGpsAge(age);
      const badge = el.closest(".gps-yas");
      if (age > STALE_GPS_SEC && badge?.matches(".taze, .orta")) becameStale = true;
      else if (age > FRESH_GPS_SEC) badge?.classList.replace("taze", "orta");
    });
    if (becameStale) panelYenile();
  }

  async function checkLineWatches(hat, watches, liveUpdate) {
    if (checkingLines.has(hat)) return;
    checkingLines.add(hat);
    try {
      if (S.aktifHatlar.has(hat)) await liveUpdate;
      // The regular map poll only fetches lines visible on the map.
      const vehicles = S.aktifHatlar.has(hat) ? undefined : await API.iett.konum(hat);
      if (document.hidden) return;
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
    } catch {
      // A failed refresh leaves the watch active for the next poll.
    } finally {
      checkingLines.delete(hat);
    }
  }

  function refreshLiveVehicles() {
    if (document.hidden) return;
    void refreshWidgetExpiry?.();
    const liveUpdate = mc.canliTur();
    const watchesByLine = new Map();
    for (const watch of NotificationEngine.getWatches()) {
      if (!watch.durakKod) continue;
      if (!watchesByLine.has(watch.hat)) watchesByLine.set(watch.hat, []);
      watchesByLine.get(watch.hat).push(watch);
    }
    return Promise.allSettled([
      liveUpdate,
      ...Array.from(watchesByLine, ([hat, watches]) => checkLineWatches(hat, watches, liveUpdate)),
    ]);
  }

  function panelYenile() {
    clearTimeout(panelZamanlayici);
    panelZamanlayici = setTimeout(() => ciz(false), 120);
  }

  function startTimers() {
    setInterval(refreshLiveVehicles, CANLI_SN * 1000);
    setInterval(() => {
      if (!document.hidden) {
        mc.oluHesap();
        mc.tahminiCiz();
        refreshLiveAges();
      }
    }, 1000);
    setInterval(() => {
      if (!document.hidden) {
        if (S.trafik) mc.trafikYukle(true);
        if (S.ispark) mc.isparkYukle(true);
        if (S.filoRadar) mc.filoRadarYukle(true);
      }
    }, 120e3);
    setInterval(() => {
      const p = sayfa();
      if (!document.hidden && (p.tur === "ist" || p.tur === "yakin")) ciz(false);
    }, 60e3);
  }

  function connectStream() {
    if (typeof DataProvider?.connectStream === "function") {
      DataProvider.connectStream({
        onVehicles: (payload) => {
          if (payload?.hat && Array.isArray(payload.vehicles) && S.aktifHatlar.has(payload.hat)) {
            if (mc.konumIsle(payload.hat, payload.vehicles)) {
              mc.aracCiz(payload.hat);
              panelYenile();
            }
          }
        },
        onTraffic: () => {
          if (S.trafik) mc.trafikYukle(true);
        },
      });
    }
  }

  return { panelYenile, startTimers, connectStream };
}
