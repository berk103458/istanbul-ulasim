/**
 * Minibüs durağı panosu: canlı veri yok, yakındaki aktarmalar listelenir.
 */
import { Core } from "../../core/geo.js";
import { collectAreaStops } from "../../core/stopDiscovery.js";
import { formatStopDirection } from "../../core/stopDirection.js";
import { iconSvg } from "../../ui/icons.js";
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { emptyState } from "../../ui/components/index.js";
import { metre } from "../../ui/format.js";
import { accessibleBadgeStyle } from "../a11y.js";

export async function renderMinibusBoard({ S, stop, govde, isStale, openStopBoard }) {
  const nearby = Core.gecerliKonum(stop)
    ? await collectAreaStops(stop, {
        radiusM: 220,
        railRadiusM: 350,
        limit: 6,
        state: S,
        includeTransitous: false,
        includeMinibus: false,
      }).catch(() => [])
    : [];
  if (isStale()) return;

  let html = `
        <div class="u-mb-8 stop-passing-lines">
          <span class="rozet" style="${accessibleBadgeStyle("var(--mod-aktarma)")}">${iconSvg("otobus", 13)} ${esc(t("discovery.minibusLabel"))}</span>
        </div>
        ${emptyState({ message: t("modal.minibusNoLive") })}`;

  if (nearby.length) {
    html += `
          <div class="stop-section">
            <h4 class="departures-title">${esc(t("modal.nearbyTransfers"))}</h4>
            <div class="liste">
              ${nearby
            .map((n, idx) => {
              const nDir = formatStopDirection(n);
              return `
                <div class="kart satir tik" role="button" tabindex="0" data-modal-nearby="${idx}">
                  <div class="kart-sol">
                    <div class="bas">${esc(n.ad)}</div>
                    ${nDir ? `<div class="stop-dir"><span class="stop-dir-arrow" aria-hidden="true">→</span><span>${esc(nDir)}</span></div>` : ""}
                    <div class="alt">${esc(n.alt || "")}</div>
                  </div>
                  <div class="kart-sag"><span class="sure tarife">${metre(n.m)}</span>${iconSvg("chevronRight", 16)}</div>
                </div>`;
            })
            .join("")}
            </div>
          </div>`;
  }

  govde.innerHTML = html;
  govde.querySelectorAll("[data-modal-nearby]").forEach((row) => {
    row.addEventListener("click", () => {
      const target = nearby[Number(row.dataset.modalNearby)];
      if (target) void openStopBoard(target);
    });
  });
}
