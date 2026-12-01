/**
 * Durak panosu satırları: kalkış satırı ve "geçen hatlar" çipleri.
 */
import { iconSvg } from "../../ui/icons.js";
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { renkKod } from "../../ui/format.js";
import {
  describeEtaTrust,
  parseGpsAgeSec,
  parseGpsTimestampMs,
  renderTrustBadgesHTML,
  renderGpsAgeHTML,
  renderEtaPillHTML,
} from "../../ui/etaIndicators.js";
import { accessibleBadgeStyle } from "../a11y.js";

export function renderStopBoardRowHTML(k, featured = false) {
  const isScheduled = k.scheduled ?? (!k.canli && !k.eta?.durumKod && !k.kapino);
  const etaObj = k.eta || (Number.isFinite(k.kalan) ? { dakika: k.kalan } : null);
  const fallbackAgeSec = etaObj?.sonGuncellemeSn != null ? etaObj.sonGuncellemeSn : parseGpsAgeSec(k.busZaman);
  const validMs = isScheduled ? null : parseGpsTimestampMs(k.busZaman);
  const trust = describeEtaTrust(etaObj, {
    scheduled: isScheduled,
    realtimeFeed: Boolean(k.canli && !k.kapino && !k.eta?.durumKod),
    fallbackAgeSec,
    saatStr: k.saatStr || "",
  });

  const badgesHTML = renderTrustBadgesHTML(trust, { compact: true });
  const gpsAgeHTML = renderGpsAgeHTML(trust, { prefix: true, liveMs: validMs });
  const pillHTML = renderEtaPillHTML(trust);
  const rowCls = trust.rowClass ? ` ${trust.rowClass}` : "";
  const clockPrefix = !trust.isScheduled && !trust.isLive ? "~" : "";

  const metaParts = [badgesHTML];
  if (k.kapino) metaParts.push(`<span>${esc(k.kapino)}</span>`);
  if (gpsAgeHTML) metaParts.push(gpsAgeHTML);
  if (k.saatStr) metaParts.push(`<span>${esc(clockPrefix + k.saatStr)}</span>`);

  return `
          <button type="button" class="kart satir tik eta-satir${rowCls}${featured ? " stop-next" : ""}" data-modal-hat="${esc(k.hat)}" ${k.kapino ? `data-modal-arac="${esc(k.kapino)}"` : ""}${k.ferry ? " data-modal-ferry" : ""}${k.vhatUrl ? ` data-modal-vhat-url="${esc(k.vhatUrl)}"` : ""}>
            ${k.ferry ? `<span class="stop-mode-icon" aria-label="${esc(t("nav.vapur"))}">${iconSvg("vapur", 19)}</span>` : ""}
            <span class="kart-sol">
              ${featured ? `<span class="stop-next-label">${esc(t("appearance.nextDeparture"))}</span>` : ""}
              <span class="bas">
                ${!k.ferry || (k.yon && k.hat !== k.yon) ? `<span class="rozet" style="${accessibleBadgeStyle(k.renk)}">${esc(k.hat)}</span>` : ""}
                <span>${esc(k.yon || (k.ferry ? k.hat : t("modal.center")))}</span>
              </span>
              <span class="alt">
                ${metaParts.filter(Boolean).join('<span aria-hidden="true">·</span>')}
              </span>
            </span>
            <span class="kart-sag">
              ${featured && k.saatStr ? `<time class="stop-next-time">${esc(clockPrefix + k.saatStr)}</time>` : ""}
              ${pillHTML}
            </span>
          </button>`;
}

export function renderPassingLinesHTML(lines) {
  if (!lines?.length) return "";
  return `
        <div class="stop-section">
          <h4 class="departures-title">${esc(t("modal.passingLines"))}</h4>
          <div class="stop-passing-lines" role="list" aria-label="${esc(t("modal.passingLines"))}">
            ${lines
          .slice(0, 20)
          .map(
            (hat) =>
              `<button type="button" class="rozet tik stop-line-chip" role="listitem" data-modal-hat-chip="${esc(hat)}" style="${accessibleBadgeStyle(renkKod(hat))}">${esc(hat)}</button>`
          )
          .join("")}
            ${lines.length > 20 ? `<span class="rozet soluk">+${lines.length - 20}</span>` : ""}
          </div>
        </div>`;
}
