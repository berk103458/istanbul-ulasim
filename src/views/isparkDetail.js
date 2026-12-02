/**
 * İSPARK otopark detay modalı.
 */
import { Core } from "../core/geo.js";
import { iconSvg } from "../ui/icons.js";
import { t } from "../i18n/index.js";
import { esc } from "../ui/html.js";
import { bas, metre } from "../ui/format.js";

export function createIsparkDetail({ S, callbacks, renderBox, close }) {
  function openIspark(park) {
    const kap = Math.max(1, park.kapasite || 0);
    const bos = Math.max(0, park.bos || 0);
    const doluOran = Math.min(100, Math.max(0, Math.round(((kap - bos) / kap) * 100)));
    const bosOran = park.kapasite > 0 ? bos / park.kapasite : 0;
    const barRenk = bosOran > 0.3 ? "var(--iyi)" : bosOran >= 0.1 ? "var(--uyari)" : "var(--hata)";
    const mesafeYazi = S.ben ? ` · ${metre(Core.mesafe(S.ben, park))}` : "";

    renderBox(`
      <div class="modal-baslik">
        <div>
          <h3 id="modalBaslik">${iconSvg("ispark", 18)} ${esc(bas(park.ad))}</h3>
          <div class="alt">${esc(park.ilce || "İstanbul")}${park.tip ? ` · ${esc(park.tip)}` : ""}${mesafeYazi}</div>
        </div>
        <button type="button" class="btn ikon" data-modal-kapat aria-label="${esc(t("common.close"))}">${iconSvg("close", 18)}</button>
      </div>
      <div class="kart">
        <div class="u-justify-between bas">
          <span>${esc(t("modal.isparkEmpty"))}</span>
          <span class="sure ${bosOran > 0.3 ? "yakin" : ""}">${esc(t("modal.isparkSpaces", { empty: bos, cap: park.kapasite || "–" }))}</span>
        </div>
        <div class="doluluk-bar"><span style="--fill:${doluOran}%;--bg:${barRenk}"></span></div>
        <div class="u-justify-between u-mt-4 alt">
          <span>${esc(t("modal.isparkOccupancy", { pct: doluOran }))}</span>
          <span>${esc(park.isOpen ? t("modal.isparkOpen") : t("modal.isparkClosed"))}</span>
        </div>
      </div>
      <div class="kart">
        <div class="alt">${iconSvg("clock", 14)} ${esc(t("modal.isparkHours"))}: <b class="u-ink">${esc(park.saatler || t("modal.ispark24h"))}</b></div>
        ${park.ucretsizDk ? `<div class="alt">${esc(t("modal.isparkFree"))}: <b class="u-ink">${esc(t("modal.isparkFirstMin", { n: park.ucretsizDk }))}</b></div>` : ""}
      </div>
      <div class="u-flex u-gap-8 u-mt-12">
        <button type="button" class="u-grow btn birincil" id="isparkRotaBtn">${iconSvg("rota", 16)} ${esc(t("modal.isparkRoute"))}</button>
      </div>
    `);

    document.querySelector("#isparkRotaBtn")?.addEventListener("click", () => {
      close();
      callbacks.setRoutePlace("nereye", {
        ad: bas(park.ad),
        alt: t("modal.isparkParking"),
        lat: park.lat,
        lon: park.lon,
        tur: "yer",
      });
    });
  }

  return { openIspark };
}
