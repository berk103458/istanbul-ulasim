/**
 * Durak / hat duyuruları bölümü.
 */
import { iconSvg } from "../../ui/icons.js";
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { renkKod } from "../../ui/format.js";
import { accessibleBadgeStyle } from "../a11y.js";

export function renderAnnouncementsHTML(items) {
  if (!items?.length) return "";
  return `
        <div class="stop-section stop-announcements">
          <h4 class="departures-title">${esc(t("modal.stopAlerts"))}</h4>
          <div class="liste">
            ${items
          .slice(0, 4)
          .map(
            (a) => `
              <div class="duyuru">
                <span class="duyuru-ikon">${iconSvg("alert", 16)}</span>
                <div class="u-min-w-0 u-grow">
                  <div class="u-text-sm bas">
                    ${a.hat ? `<span class="rozet" style="${accessibleBadgeStyle(renkKod(a.hat))}">${esc(a.hat)}</span>` : ""}
                    ${a.saat ? `<span class="alt">${esc(a.saat)}</span>` : ""}
                  </div>
                  <div class="u-ink u-mt-2 alt">${esc(a.mesaj)}</div>
                </div>
              </div>`
          )
          .join("")}
          </div>
        </div>`;
}
