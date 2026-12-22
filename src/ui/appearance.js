import { t } from "../i18n/index.js";
import { formatStopDirection } from "../core/stopDirection.js";
import { iconSvg } from "./icons.js";
import { syncPageTitle } from "./pageTitle.js";

export function renderHomeHeader(state, page, defaultHub) {
  if (typeof document === "undefined") return;
  if (document.body?.dataset) document.body.dataset.page = page;
  // #homePlace yalnız ekran okuyucuya bulunulan durağı/bölgeyi söyler; görünür düğme listede.
  const place = document.querySelector("#homePlace");
  if (place) {
    const remoteArea = state.kesifBolge || state.semt;
    const currentStop = !remoteArea ? state.bulundugumDurak : null;
    if (remoteArea?.ad) {
      place.textContent = remoteArea.ad;
      place.classList?.remove?.("is-current-stop");
    } else if (currentStop?.ad) {
      const stopDir = formatStopDirection(currentStop);
      const headingText = stopDir
        ? t("nearby.atStopHeadingDir", { ad: currentStop.ad, dir: stopDir })
        : t("nearby.atStopHeading", { ad: currentStop.ad });
      place.textContent = headingText;
      place.classList?.add?.("is-current-stop");
    } else {
      place.textContent = state.ben ? t("nearby.title") : defaultHub.ad;
      place.classList?.remove?.("is-current-stop");
    }
  }
  const brand = document.querySelector("#homeBrand");
  if (brand) brand.textContent = t("app.title");
  if (page === "yakin") syncPageTitle({ tur: "yakin" });
  const searchInput = document.querySelector("#homeSearchInput");
  if (searchInput) {
    const label = t("appearance.search");
    searchInput.placeholder = t(document.documentElement?.dataset?.theme === "harita" ? "ara.ornek" : "ara.nereye");
    searchInput.setAttribute?.("aria-label", label);
  }
  const clearBtn = document.querySelector("#homeSearchClear");
  if (clearBtn) clearBtn.setAttribute?.("aria-label", t("common.clear"));
  const areaBtn = document.querySelector("#haritaAlanAraBtn");
  if (areaBtn) {
    areaBtn.hidden = !(["yakin", "duraklar"].includes(page) && state.haritaAlanDegisti);
    areaBtn.innerHTML = `${iconSvg("search", 15)} <span>${t("discovery.searchThisArea")}</span>`;
    areaBtn.setAttribute?.("aria-label", t("discovery.searchThisArea"));
  }
}
