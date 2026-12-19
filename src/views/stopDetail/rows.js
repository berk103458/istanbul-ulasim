/**
 * Durak panosu satırları: kalkış satırı ve "geçen hatlar" çipleri.
 */
import { iconSvg } from "../../ui/icons.js";
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { bas, renkKod } from "../../ui/format.js";
import {
  describeEtaTrust,
  parseGpsAgeSec,
  parseGpsTimestampMs,
  renderTrustBadgesHTML,
  renderGpsAgeHTML,
  renderEtaPillHTML,
} from "../../ui/etaIndicators.js";
import { accessibleBadgeStyle } from "../a11y.js";

// Kaynaktan BÜYÜK HARFLE gelen son durak adı okunur yazılır; karışık yazılmış ada dokunulmaz.
// "(Ring)" gibi parantezli ek karara katılmaz.
const okunurAd = (ad) => {
  const oz = String(ad || "").replace(/\([^)]*\)/g, "");
  return ad && oz === oz.toLocaleUpperCase("tr") ? bas(ad) : ad;
};

/** Kalkış satırı. `sonraki`: aynı hattın sonraki kalkış saatleri ("17:41, 18:05"). */
export function renderStopBoardRowHTML(k, sonraki = []) {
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

  // Taze ve güvenilir canlı araçta "CANLI" yeter; kapı no, güven ve GPS yaşı yalnız şüphe varsa
  // yazılır (araç sayfasında hepsi durur).
  const guvenilir = trust.isLive && trust.guven === "high";
  const badgesHTML = guvenilir ? `<span class="canli">${esc(t("common.live"))}</span>` : renderTrustBadgesHTML(trust, { compact: true });
  const gpsAgeHTML = guvenilir ? "" : renderGpsAgeHTML(trust, { prefix: true, liveMs: validMs });
  // Bir saatten uzak tarifeli kalkış dakika değil saatle yazılır; saat satırda iki kez görünmez.
  const saatli = isScheduled && k.saatStr && k.kalan >= 60 ? { ...trust, pillText: k.saatStr } : trust;
  const pillHTML = renderEtaPillHTML(saatli);
  const rowCls = trust.rowClass ? ` ${trust.rowClass}` : "";
  const clockPrefix = !trust.isScheduled && !trust.isLive ? "~" : "";

  const metaParts = [badgesHTML];
  if (k.kapino && !guvenilir) metaParts.push(`<span>${esc(k.kapino)}</span>`);
  if (gpsAgeHTML) metaParts.push(gpsAgeHTML);
  if (k.saatStr && k.saatStr !== saatli.pillText) metaParts.push(`<span>${esc(clockPrefix + k.saatStr)}</span>`);

  return `
          <button type="button" class="kart satir tik eta-satir${rowCls}" data-modal-hat="${esc(k.hat)}" ${k.kapino ? `data-modal-arac="${esc(k.kapino)}"` : ""}${k.ferry ? " data-modal-ferry" : ""}${k.vhatUrl ? ` data-modal-vhat-url="${esc(k.vhatUrl)}"` : ""}>
            ${k.ferry ? `<span class="stop-mode-icon" aria-label="${esc(t("nav.vapur"))}">${iconSvg("vapur", 19)}</span>` : ""}
            <span class="kart-sol">
              <span class="bas">
                ${!k.ferry || (k.yon && k.hat !== k.yon) ? `<span class="rozet" style="${accessibleBadgeStyle(k.renk)}">${esc(k.hat)}</span>` : ""}
                <span>${esc(okunurAd(k.yon) || (k.ferry ? k.hat : t("modal.center")))}</span>
              </span>
              <span class="alt">
                ${metaParts.filter(Boolean).join('<span aria-hidden="true">·</span>')}
              </span>
            </span>
            <span class="kart-sag">
              ${pillHTML}
              ${sonraki.length ? `<span class="eta-sonraki"><span class="sr-only">${esc(t("route.nextDepartures"))} </span>${esc(sonraki.join(", "))}</span>` : ""}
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
