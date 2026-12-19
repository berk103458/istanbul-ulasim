/**
 * Raylı sistem istasyon panoları: Metro İstanbul ve Marmaray.
 */
import { Zaman } from "../../core/time.js";
import { Core } from "../../core/geo.js";
import { normalizeSearchText } from "../../core/stopDiscovery.js";
import { inferMarmarayStationDirection, inferRailStationDirection, yonHedefTemizle } from "../../core/stopDirection.js";
import { API } from "../../core/api.js";
import { iconSvg } from "../../ui/icons.js";
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { emptyState, errorState } from "../../ui/components/index.js";
import { hataMesaji, kalanSonra } from "../../ui/format.js";
import { accessibleBadgeStyle } from "../a11y.js";
import { renderAnnouncementsHTML, renderClosureNoticeHTML } from "./announcements.js";
import { lineClosure } from "../../../shared/lineClosures.js";

export async function renderRailBoard({ stop, govde, updateModalDirection, bindModalNavigation }) {
  const [hatlar, istasyonlar, durum] = await Promise.all([
    API.metro.hatlar().catch(() => []),
    API.metro.istasyonlar().catch(() => []),
    API.metro.durum().catch(() => []),
  ]);
  const rawMetroId = stop.id != null ? Number(stop.id) : String(stop.stopId || "").startsWith("metro:") ? Number(String(stop.stopId).slice(6)) : NaN;
  const station =
    istasyonlar.find((s) => s.id === rawMetroId) ||
    istasyonlar.find((s) => normalizeSearchText(s.ad) === normalizeSearchText(stop.ad) && (!stop.hat || s.hat === stop.hat)) ||
    (Core.gecerliKonum(stop) ? istasyonlar.find((s) => Core.mesafe(s, stop) < 120) : null);
  const hat = station ? hatlar.find((h) => h.id === station.hatId) : null;
  if (!station || !hat) {
    govde.innerHTML = `${errorState({ message: t("rail.stationDataError") })}`;
    return;
  }
  updateModalDirection(inferRailStationDirection(station, istasyonlar));

  // Kapalı hatta Metro İstanbul tarifesi yine saat dönebilir; sefer saati sorulmaz, uyarı gösterilir.
  const closure = lineClosure(hat.ad);
  const yonler = closure ? [] : await API.metro.yonler(station.hatId).catch(() => []);
  const timesPerDir = await Promise.all(
    yonler.map((y) =>
      API.metro.saatler(station.id, station.hatId, y.id).then(
        (res) => ({ y, res }),
        (err) => ({ y, err })
      )
    )
  );
  if (document.querySelector("#modalGovde") !== govde) return;

  const lineAlerts = (durum || [])
    .filter((d) => d.hatId === hat.id || d.hat === hat.ad)
    .map((d) => ({ hat: hat.ad, mesaj: d.metin, saat: d.saat || "" }));
  const transfers = istasyonlar.filter((x) => x.hatId !== station.hatId && Core.mesafe(x, station) < 250);
  const hatMap = new Map(hatlar.map((h) => [h.id, h]));

  let html = `
        <div class="u-mb-8 stop-passing-lines">
          <span class="rozet" style="${accessibleBadgeStyle(hat.renk)}">${iconSvg("metro", 13)} ${esc(hat.ad)}</span>
          ${hat.ilk && hat.son ? `<span class="alt">${esc(t("rail.firstLast", { first: hat.ilk, last: hat.son }))}</span>` : ""}
        </div>`;
  html += renderClosureNoticeHTML(closure ? [closure] : []);
  html += renderAnnouncementsHTML(lineAlerts);

  if (timesPerDir.length) {
    html += `<div class="liste">`;
    for (const { y, res, err } of timesPerDir) {
      const dest = (res?.hedef || y.ad.split("->").pop() || y.ad).trim();
      html += `<div class="kart"><div class="bas">→ ${esc(t("rail.dirTo", { dest: yonHedefTemizle(dest) }))}</div>`;
      if (err) {
        html += `<div class="alt">${esc(hataMesaji(err))}</div>`;
      } else if (!res?.saatler?.length) {
        html += `<div class="alt">${esc(t("rail.noUpcoming"))}</div>`;
      } else {
        const first = res.saatler[0];
        const rem = Zaman.kalan(first);
        if (res.kayitli) html += `<div class="alt">${esc(t("rail.savedTimes"))}</div>`;
        html += `<div class="alt">${esc(t("rail.nextTrain"))} <b class="u-ink">${esc(first)}</b>${rem != null ? ` · ${esc(kalanSonra(rem))}` : ""}</div>`;
        html += `<div class="u-flex u-wrap u-gap-6 u-mt-4">${res.saatler
          .slice(0, 8)
          .map((tm, i) => `<span class="sure ${i === 0 ? "yakin" : "tarife"}">${esc(tm)}</span>`)
          .join("")}</div>`;
      }
      html += `</div>`;
    }
    html += `</div>`;
  } else if (!closure) {
    // Kapalı hatta uyarı yeterli: "yaklaşan sefer yok" boş durumu kapanışı tekrar etmez.
    html += `${emptyState({ message: t("modal.noDepartures") })}`;
  }

  if (transfers.length) {
    html += `<div class="stop-section"><h4 class="departures-title">${esc(t("rail.transfers"))}</h4><div class="stop-passing-lines">${transfers
      .map((x) => {
        const th = hatMap.get(x.hatId);
        return `<button type="button" class="rozet tik stop-line-chip" data-modal-ist="${esc(x.id)}" style="${accessibleBadgeStyle(th?.renk || "#333333")}">${esc(x.hat)} · ${esc(x.ad)}</button>`;
      })
      .join("")}</div></div>`;
  }

  html += `<div class="u-mt-10"><button type="button" class="btn kucuk" data-modal-ist="${esc(station.id)}">${esc(t("modal.fullStationSchedule"))} ›</button></div>`;
  govde.innerHTML = html;
  bindModalNavigation(govde);
}

export async function renderMarmarayBoard({ stop, govde, updateModalDirection, bindModalNavigation }) {
  const [mrIst, metroIst, metroHat] = await Promise.all([
    typeof API.marmaray?.istasyonlar === "function" ? API.marmaray.istasyonlar().catch(() => []) : Promise.resolve(API.marmaray?.istasyonlar || []),
    API.metro.istasyonlar().catch(() => []),
    API.metro.hatlar().catch(() => []),
  ]);
  if (document.querySelector("#modalGovde") !== govde) return;
  const rawName = String(stop.id || stop.stopId || "").startsWith("mr:") ? String(stop.id || stop.stopId).slice(3) : stop.ad;
  let idx = Number.isInteger(stop.idx) ? stop.idx : mrIst.findIndex((s) => normalizeSearchText(s.ad) === normalizeSearchText(rawName));
  if (idx < 0 && Core.gecerliKonum(stop)) {
    const nearest = Core.enYakinIndex(mrIst, stop);
    if (nearest.index >= 0 && nearest.metre < 300) idx = nearest.index;
  }
  const station = mrIst[idx];
  if (!station) {
    govde.innerHTML = `${emptyState({ message: t("rail.stationNotFoundDesc") })}`;
    return;
  }
  updateModalDirection(inferMarmarayStationDirection({ ...station, idx }, mrIst));

  const dirs = typeof API.marmaray?.saatler === "function" ? API.marmaray.saatler(idx) : [];
  const hatMap = new Map((metroHat || []).map((h) => [h.id, h]));
  const transfers = (metroIst || []).filter((x) => Core.mesafe(x, station) < 350);

  let html = `
        <div class="u-mb-8 stop-passing-lines">
          <span class="rozet marmaray">${iconSvg("marmaray", 13)} MR</span>
          <span class="alt">${esc(t("rail.marmarayMeta"))}</span>
        </div>
        <div class="liste">`;
  for (const dir of dirs) {
    if (!dir.saatler?.length) continue;
    const first = dir.saatler[0];
    const rem = Zaman.kalan(first);
    html += `
          <div class="kart">
            <div class="bas">→ ${esc(t("rail.dirTo", { dest: yonHedefTemizle(dir.hedef) }))}</div>
            <div class="alt">${esc(t("rail.nextTrain"))} <b class="u-ink">${esc(first)}</b>${rem != null ? ` · ${esc(kalanSonra(rem))}` : ""}</div>
            <div class="u-flex u-wrap u-gap-6 u-mt-4">
              ${dir.saatler.slice(0, 8).map((tm, i) => `<span class="sure ${i === 0 ? "yakin" : "tarife"}">${esc(tm)}</span>`).join("")}
            </div>
          </div>`;
  }
  html += `</div>`;

  if (transfers.length) {
    html += `<div class="stop-section"><h4 class="departures-title">${esc(t("rail.transfers"))}</h4><div class="stop-passing-lines">${transfers
      .map((x) => {
        const th = hatMap.get(x.hatId);
        return `<button type="button" class="rozet tik stop-line-chip" data-modal-ist="${esc(x.id)}" style="${accessibleBadgeStyle(th?.renk || "#333333")}">${esc(x.hat)} · ${esc(x.ad)}</button>`;
      })
      .join("")}</div></div>`;
  }

  html += `<div class="u-mt-10"><button type="button" class="btn kucuk" data-modal-ist="mr:${esc(station.ad)}">${esc(t("modal.fullStationSchedule"))} ›</button></div>`;
  govde.innerHTML = html;
  bindModalNavigation(govde);
}
