import { t } from "../i18n/index.js";
import { iconSvg } from "./icons.js";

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
        <p>${t("app.title")}</p>
        <h1 id="appearanceWelcomeTitle">${t("appearance.welcome")}</h1>
        <p>${t("appearance.hint")}</p>
      </div>
      <fieldset class="appearance-options">
        <legend class="sr-only">${t("appearance.title")}</legend>
        ${appearanceOptions("welcome-theme", null)}
      </fieldset>
      <button class="btn birincil" type="submit">${t("appearance.continue")}</button>
      <button class="btn welcome-skip" type="button">${t("appearance.skip")}</button>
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
  document.body.dataset.page = page;
  const place = document.querySelector("#homePlace");
  place.textContent = state.semt?.ad || (state.ben ? t("nearby.title") : defaultHub.ad);
  document.querySelector("#homeBrand").textContent = t("app.title");
  document.querySelector("#homeSearch").innerHTML = `
    ${iconSvg("search", 19)} <span>${t("appearance.search")}</span> ${iconSvg("chevronRight", 17)}`;
}
