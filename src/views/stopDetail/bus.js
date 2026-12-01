/**
 * Otobüs durağı panosu: Transitous tarife/RT kalkışları + İETT canlı yaklaşan otobüsler,
 * geçen hatlar ve durak duyuruları.
 */
import { Zaman } from "../../core/time.js";
import { Core } from "../../core/geo.js";
import {
  filterStopAnnouncements,
  getDirectionForStop,
  getLinesForStop,
  loadIettStopCatalog,
} from "../../core/stopDiscovery.js";
import { API } from "../../core/api.js";
import { nextWidgetGpsEta, nextWidgetScheduledEta } from "../../core/favoriteWidget.js";
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { emptyState, lineBadge, statusPill } from "../../ui/components/index.js";
import { bas, saat, renkKod } from "../../ui/format.js";
import { renderAnnouncementsHTML } from "./announcements.js";
import { renderPassingLinesHTML, renderStopBoardRowHTML } from "./rows.js";

/**
 * Tarife yedeği: her hat ve yön için bugünkü gün tipinde hat başından sıradaki kalkış.
 * İETT tarifesi duraktan değil hattın ilk durağından verildiği için böyle etiketlenir.
 */
export async function scheduleFallback(mc, lines, simdi, { fetchSeferler = (hat) => API.iett.seferler(hat), gunTipi = Zaman.gunTipi() } = {}) {
  const rows = [];
  await Promise.all(
    (lines || []).map(async (hat) => {
      try {
        const v = await mc.hatHazirla(hat);
        if (!v.seferler) v.seferler = await fetchSeferler(hat).catch(() => ({}));
        for (const [yon, gunler] of Object.entries(v.seferler || {})) {
          const next = (gunler?.[gunTipi] || []).find((s) => Zaman.dk(s) >= simdi);
          if (!next) continue;
          const liste = v.duraklar?.[yon] || [];
          rows.push({ hat, hedef: bas(liste[liste.length - 1]?.ad || ""), saat: next, dk: Zaman.dk(next), renk: v.renk || renkKod(hat) });
        }
      } catch {
        // hat verisi yoksa atla
      }
    })
  );
  return rows.sort((a, b) => a.dk - b.dk).slice(0, 6);
}

export function renderScheduleFallbackHTML(rows) {
  return `<div class="stop-schedule-fallback">
            <div class="alt">${statusPill({ kind: "tarife", text: t("eta.sourceSchedule") })} <b class="u-ink">${esc(t("modal.scheduleFallbackTitle"))}</b></div>
            <p class="alt u-mt-4">${esc(t("modal.scheduleFallbackHint"))}</p>
            <div class="liste u-mt-8">${rows
    .map((r) => `
              <div class="kart satir">
                <span class="kart-sol">
                  <span class="bas">${lineBadge({ code: r.hat, color: r.renk })}${r.hedef ? ` <span>→ ${esc(r.hedef)}</span>` : ""}</span>
                  <span class="alt">${esc(t("modal.fromLineStart", { time: r.saat }))}</span>
                </span>
              </div>`)
    .join("")}</div>
          </div>`;
}

// widget: openStopBoard'un sahip olduğu { vehicles, gps, schedule } durumu (favori widget ETA'ları).
export async function renderBusBoard({
  S,
  mc,
  stop,
  govde,
  isStale,
  updateModalDirection,
  initialDirLabel,
  widget,
  publishWidgetEtas,
  bindModalNavigation,
}) {
  const kalkislar = [];
  const simdi = Zaman.simdi();

  // Ensure stop-to-line & direction catalog is loaded when needed
  let iettCatalog = null;
  if (stop.kod && ((!stop.hatlar?.length && !S.stopLinesIndex) || (!initialDirLabel && !S.stopDirectionsIndex))) {
    iettCatalog = await loadIettStopCatalog(S);
    if (!isStale()) {
      const catalogDir = getDirectionForStop(stop, S, iettCatalog);
      if (catalogDir) updateModalDirection(catalogDir);
    }
  }

  const trStopId = stop.stopId || stop.id;
  const validTrId = trStopId && !String(trStopId).startsWith("metro:") && !String(trStopId).startsWith("mr:") ? trStopId : "";

  const [trTimes, duyurular] = await Promise.all([
    validTrId && typeof API.transitous?.durakSaatleri === "function"
      ? API.transitous.durakSaatleri(validTrId).catch(() => [])
      : Promise.resolve([]),
    API.iett?.duyurular ? API.iett.duyurular().catch(() => []) : Promise.resolve([]),
  ]);

  // 1) Transitous stop times if available (scheduled + RT)
  const hatlar = new Set(getLinesForStop(stop, S, iettCatalog));
  if (widget.vehicles && trTimes.length) widget.schedule = nextWidgetScheduledEta(trTimes, Date.now());
  for (const item of trTimes || []) {
    const lineName = item.hat || item.routeShortName || "";
    if (lineName && item.mod !== "FERRY") hatlar.add(lineName);
    const isoRaw = item.kalkisISO || item.iso || item.scheduledTime || item.realTimeDeparture;
    let dk = item.zaman ? Zaman.dk(item.zaman) : null;
    if (dk == null && isoRaw) {
      const parsed = new Date(isoRaw).getTime();
      if (isFinite(parsed)) dk = Math.round((parsed - Date.now()) / 60000 + simdi);
    }
    const kalan = dk != null ? dk - simdi : item.kalanDk;
    if (kalan != null && kalan >= -1 && kalan <= 180) {
      const isRealTime = Boolean(item.canli || item.realTime);
      const kalanDk = Math.max(0, Math.round(kalan));
      kalkislar.push({
        hat: lineName || "?",
        yon: item.yon || item.headsign || "",
        kalan: kalanDk,
        saatStr: dk != null ? saat(dk) : "",
        canli: isRealTime,
        scheduled: !isRealTime,
        ferry: item.mod === "FERRY",
        eta: { dakika: kalanDk },
        renk: item.mod === "FERRY" ? "var(--mod-vapur)" : renkKod(lineName),
      });
    }
  }

  // 2) Live IETT approaching buses (prioritize favorite lines first, query up to 6 lines)
  const favSet = new Set(S.favoriler || []);
  const allPassingLines = [...hatlar];
  const prioritizedLines = [
    ...allPassingLines.filter((h) => favSet.has(h)),
    ...allPassingLines.filter((h) => !favSet.has(h)),
  ].slice(0, 6);

  await Promise.all(
    prioritizedLines.map(async (hat) => {
      try {
        const v = await mc.hatHazirla(hat);
        if (!v.zaman || Date.now() - v.zaman > 20e3) {
          mc.konumIsle(hat, await API.iett.konum(hat));
        }
        for (const [yon, liste] of Object.entries(v.duraklar || {})) {
          const i = stop.kod
            ? liste.findIndex((d) => String(d.kod) === String(stop.kod))
            : Core.enYakinIndex(liste, stop).metre < 120
            ? Core.enYakinIndex(liste, stop).index
            : -1;
          if (i < 0) continue;
          const gel = mc.yaklasanOtobusler(hat, yon, i).slice(0, 2);
          widget.vehicles?.push(...gel);
          for (const g of gel) {
            const dakika = Number.isFinite(g.t?.dakika) ? g.t.dakika : null;
            kalkislar.push({
              hat,
              yon: bas(liste[liste.length - 1]?.ad || g.bus?.yonAdi || ""),
              kalan: dakika,
              saatStr: dakika != null ? saat(simdi + dakika) : "",
              canli: false,
              scheduled: false,
              eta: g.t || null,
              busZaman: g.bus?.zaman ?? null,
              kapino: g.bus?.kapino || "",
              renk: v.renk || renkKod(hat),
            });
          }
        }
      } catch {
        // ignore line error
      }
    })
  );

  if (isStale()) return;
  if (widget.vehicles) widget.gps = nextWidgetGpsEta(widget.vehicles, Date.now());
  publishWidgetEtas();

  kalkislar.sort((a, b) => (a.kalan ?? Infinity) - (b.kalan ?? Infinity));
  const tekil = [];
  const gor = new Set();
  for (const k of kalkislar) {
    const key = `${k.hat}|${k.kapino || k.saatStr}`;
    if (gor.has(key)) continue;
    gor.add(key);
    tekil.push(k);
  }

  const stopAlerts = filterStopAnnouncements(duyurular, stop, allPassingLines);
  let departuresHTML;
  if (tekil.length) {
    departuresHTML = `<div class="liste">${renderStopBoardRowHTML(tekil[0], true)}
            ${tekil.length > 1 ? `<h4 class="departures-title">${esc(t("appearance.departures"))}</h4>` : ""}
            ${tekil.slice(1, 15).map((departure) => renderStopBoardRowHTML(departure)).join("")}</div>`;
  } else {
    // Canlı/tarifeli kalkış yok: geçen hatların hat başından sıradaki kalkışları (tarife yedeği).
    const fallback = await scheduleFallback(mc, prioritizedLines, simdi);
    if (isStale()) return;
    departuresHTML = fallback.length
      ? renderScheduleFallbackHTML(fallback)
      : `${emptyState({ message: t("modal.noDepartures") })}`;
  }

  govde.innerHTML = departuresHTML + renderPassingLinesHTML(allPassingLines) + renderAnnouncementsHTML(stopAlerts);
  bindModalNavigation(govde);
}
