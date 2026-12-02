import { t } from "../i18n/index.js";
import { formatStopDirection } from "../core/stopDirection.js";
import { iconSvg } from "./icons.js";
import { syncPageTitle } from "./pageTitle.js";

export function appearanceOptions(name, selected) {
  return ["a", "b"].map((theme) => `
    <label class="appearance-option">
      <input type="radio" name="${name}" value="${theme}"${selected === theme ? " checked" : ""}>
      <span class="appearance-preview" data-theme="${theme}" aria-hidden="true">
        <span class="preview-mast">Kadıköy</span>
        <span class="preview-map"></span>
        <span class="preview-panel"><i></i><i></i></span>
        <span class="preview-tabs"><i></i><i></i><i></i></span>
      </span>
      <span class="appearance-name">${t(`appearance.${theme}`)}</span>
    </label>`).join("");
}

export function showAppearanceWelcome(dialog, appearance) {
  if (!appearance.needsWelcome()) return;
  dialog.innerHTML = `
    <form>
      <div class="welcome-heading">
        <p class="welcome-brand">${t("app.title")}</p>
        <h1 id="appearanceWelcomeTitle">${t("appearance.welcome")}</h1>
        <p id="appearanceWelcomeHint">${t("appearance.hint")}</p>
      </div>
      <fieldset class="appearance-options" aria-describedby="appearanceWelcomeHint">
        <legend class="sr-only">${t("appearance.title")}</legend>
        ${appearanceOptions("welcome-theme", null)}
      </fieldset>
      <div class="welcome-actions">
        <button class="btn birincil" type="submit">${t("appearance.continue")}</button>
        <button class="btn hayalet welcome-skip" type="button">${t("appearance.skip")}</button>
      </div>
    </form>`;

  function finish(theme) {
    if (!dialog.open) return;
    appearance.select(theme);
    dialog.close();
  }

  const form = dialog.querySelector("form");
  form.addEventListener("change", (event) => {
    if (event.target.name === "welcome-theme") dialog.dataset.theme = event.target.value;
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    finish(form.elements.namedItem("welcome-theme").value);
  });
  dialog.querySelector(".welcome-skip").addEventListener("click", () => finish("a"));
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    finish("a");
  }, { once: true });
  dialog.showModal();
  const heading = dialog.querySelector("h1");
  heading.tabIndex = -1;
  heading.focus();
  return () => finish("a");
}

export function renderHomeHeader(state, page, defaultHub) {
  if (typeof document === "undefined") return;
  if (document.body?.dataset) document.body.dataset.page = page;
  const place = document.querySelector("#homePlace");
  if (place) {
    const remoteArea = state.kesifBolge || state.semt;
    const currentStop = !remoteArea ? state.bulundugumDurak : null;
    if (remoteArea?.ad) {
      place.textContent = remoteArea.ad;
      place.classList?.remove?.("is-current-stop");
      place.removeAttribute?.("role");
      place.removeAttribute?.("tabindex");
      place.removeAttribute?.("data-bulundugum-durak");
      place.removeAttribute?.("aria-label");
    } else if (currentStop?.ad) {
      const stopDir = formatStopDirection(currentStop);
      const headingText = stopDir
        ? t("nearby.atStopHeadingDir", { ad: currentStop.ad, dir: stopDir })
        : t("nearby.atStopHeading", { ad: currentStop.ad });
      const headingAria = stopDir
        ? t("nearby.atStopAriaDir", { ad: currentStop.ad, dir: stopDir })
        : t("nearby.atStopAria", { ad: currentStop.ad });
      place.textContent = headingText;
      place.classList?.add?.("is-current-stop");
      place.setAttribute?.("role", "button");
      place.setAttribute?.("tabindex", "0");
      place.setAttribute?.("data-bulundugum-durak", "");
      place.setAttribute?.("aria-label", headingAria);
    } else {
      place.textContent = state.ben ? t("nearby.title") : defaultHub.ad;
      place.classList?.remove?.("is-current-stop");
      place.removeAttribute?.("role");
      place.removeAttribute?.("tabindex");
      place.removeAttribute?.("data-bulundugum-durak");
      place.removeAttribute?.("aria-label");
    }
  }
  const brand = document.querySelector("#homeBrand");
  if (brand) brand.textContent = t("app.title");
  if (page === "yakin") syncPageTitle({ tur: "yakin" });
  const searchInput = document.querySelector("#homeSearchInput");
  if (searchInput) {
    const label = t("appearance.search");
    searchInput.placeholder = t("appearance.searchPlaceholder");
    searchInput.setAttribute?.("aria-label", label);
  }
  const clearBtn = document.querySelector("#homeSearchClear");
  if (clearBtn) clearBtn.setAttribute?.("aria-label", t("common.clear"));
  const areaBtn = document.querySelector("#haritaAlanAraBtn");
  if (areaBtn) {
    areaBtn.hidden = !(page === "yakin" && state.haritaAlanDegisti);
    areaBtn.innerHTML = `${iconSvg("search", 15)} <span>${t("discovery.searchThisArea")}</span>`;
    areaBtn.setAttribute?.("aria-label", t("discovery.searchThisArea"));
  }
}
