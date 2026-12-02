import { Map as GLMap, Marker } from "maplibre-gl";
import { MAX_PLACES, PLACE_ICONS } from "../../shared/placeFields.js";
import { searchAddresses } from "../core/addressSearch.js";
import { API } from "../core/api.js";
import { Bridge } from "../core/bridge.js";
import { fixedIcon, placeLabel } from "../core/savedPlaces.js";
import { getLang, t } from "../i18n/index.js";
import { createBasemap } from "../map/basemapStyle.js";
import { esc } from "../ui/html.js";
import { iconSvg } from "../ui/icons.js";
const label = (key) => esc(t(key));
const button = (key, action, classes = "", glyph) => `<button type="button" class="btn ${classes}" data-place-action="${action}">${glyph ? iconSvg(glyph, 17) : ""}${label(key)}</button>`;

function message(error) {
  const key = error.message;
  if (key === "limit") return t("places.limit");
  if (["credentials", "rate", "input", "unauthorized", "conflict"].includes(key)) return t(`account.${key}`);
  return t("account.error");
}

/**
 * Giriş / kayıt formu. Şifre kuralı (en az 12 karakter) her iki kipte de alanın
 * hemen altında görünür ve aria-describedby ile alana bağlanır.
 */
export function accountFormHTML({ register = false, email = "" } = {}) {
  return `<form class="places-form" id="account-form">
      <label for="account-email">${label("account.email")}</label>
      <input class="giris" id="account-email" type="email" name="email" required maxlength="254" autocomplete="username" value="${esc(email)}">
      <label for="account-password">${label("account.password")}</label>
      <input class="giris" id="account-password" type="password" name="password" required minlength="12" maxlength="128" autocomplete="${register ? "new-password" : "current-password"}" aria-describedby="account-password-rule">
      <p class="places-caption account-rule" id="account-password-rule">${label("account.passwordHint")}</p>
      <button type="submit" class="btn birincil">${label(register ? "account.register" : "account.login")}</button>
    </form>`;
}

/** Hesap silme onayı: yerel <dialog> (odak tuzağı ve Esc tarayıcıdan gelir). */
export function accountDeleteDialogHTML() {
  return `<dialog class="account-dialog" aria-labelledby="accountDeleteTitle" aria-describedby="accountDeleteDesc">
      <h4 id="accountDeleteTitle">${label("account.delete")}</h4>
      <p id="accountDeleteDesc">${label("account.deleteConfirm")} ${label("account.deleteIrreversible")}</p>
      <div class="places-actions">
        <button type="button" class="btn" data-dialog-cancel>${label("account.cancel")}</button>
        <button type="button" class="btn places-danger" data-dialog-confirm>${label("account.delete")}</button>
      </div>
    </dialog>`;
}

export function createPlacesPanel({ saved, state, show, setDisposer }) {
  function page(title, content, back) {
    const box = show(`
      <div class="modal-baslik places-heading">
        ${back ? `<button type="button" class="btn ikon places-back" aria-label="${label("account.back")}">←</button>` : ""}
        <h3 id="modalBaslik" tabindex="-1">${esc(title)}</h3>
        <button type="button" class="btn ikon" data-modal-kapat aria-label="${label("common.close")}">${iconSvg("close", 18)}</button>
      </div>
      <div class="places-body">${content}<p class="places-feedback" role="status"></p></div>`);
    box.querySelector(".places-back")?.addEventListener("click", back);
    return box;
  }

  function feedback(box, text, error = false) {
    const output = box.querySelector(".places-feedback");
    output.textContent = text;
    output.classList.toggle("places-error", error);
  }

  async function action(box, callback) {
    if (box.inert) return;
    const active = document.activeElement;
    box.inert = true;
    feedback(box, "");
    try {
      await callback();
    } catch (error) {
      feedback(box, message(error), true);
    } finally {
      box.inert = false;
      if (box.isConnected && active !== document.body) active?.focus();
    }
  }

  function bind(box, name, action) {
    box.querySelector(`[data-place-action="${name}"]`)?.addEventListener("click", action);
  }

  function placesContent() {
    const current = saved.places;
    const slots = ["ev", "is"].filter((type) => !current.some((place) => place.type === type));
    const rows = current.map((p, index) => `
      <li class="place-row">
        <button class="place-main" type="button" data-edit-place="${esc(p.id)}">
          <span class="place-symbol">${iconSvg(p.icon, 19)}</span>
          <span><strong>${esc(placeLabel(p.type, p.name))}</strong><small>${esc(p.address)}</small></span>
        </button>
        <div class="place-order">
          <button type="button" class="btn ikon" data-move-place="${index}" data-step="-1" ${index === 0 ? "disabled" : ""} aria-label="${label("places.up")}">↑</button>
          <button type="button" class="btn ikon" data-move-place="${index}" data-step="1" ${index === current.length - 1 ? "disabled" : ""} aria-label="${label("places.down")}">↓</button>
        </div>
      </li>`);
    for (const type of slots) rows.push(`
      <li class="place-row"><button class="place-main" type="button" data-edit-place="${type}">
        <span class="place-symbol">${iconSvg(fixedIcon(type), 19)}</span>
        <span><strong>${esc(placeLabel(type))}</strong><small>${label("places.noAddress")}</small></span>
        </button></li>`);
    return `
      <p class="places-caption">${label(saved.hasSession ? "places.synced" : "places.guest")}</p>
      <ul class="place-list" aria-label="${label("places.title")}">${rows.join("")}</ul>
      ${current.length < MAX_PLACES ? button("places.add", "add", "birincil") : `<p>${label("places.limit")}</p>`}`;
  }

  function list(back) {
    const box = page(t("places.title"), placesContent(), back);
    bindList(box, () => list(back));
  }

  function bindList(box, returnToList) {
    bind(box, "add", () => edit("ozel", returnToList));
    box.querySelectorAll("[data-edit-place]").forEach((control) => {
      control.addEventListener("click", () => edit(control.dataset.editPlace, returnToList));
    });
    box.querySelectorAll("[data-move-place]").forEach((control) => {
      control.addEventListener("click", () => action(box, async () => {
        const index = Number(control.dataset.movePlace);
        const next = index + Number(control.dataset.step);
        await saved.change((places) => {
          const ordered = [...places];
          [ordered[index], ordered[next]] = [ordered[next], ordered[index]];
          return ordered;
        });
        returnToList();
      }));
    });
  }

  function edit(id, back = () => list()) {
    const existing = saved.places.find((place) => place.id === id);
    const type = existing?.type || (fixedIcon(id) ? id : "ozel");
    const title = type === "ozel" ? t(existing ? "places.edit" : "places.add") : placeLabel(type);
    let point = existing && { lat: existing.lat, lng: existing.lng };
    let map;
    let marker;
    let searchId = 0;
    const box = page(title, `
      <form class="places-form" id="saved-place-form">
        ${type === "ozel" ? `<label>${label("places.name")}<input class="giris" required name="name" maxlength="80" value="${esc(existing?.name || "")}" placeholder="${label("places.nameExample")}"></label>
          <label>${label("places.icon")}<select class="giris" name="icon">${PLACE_ICONS.map((icon) => `<option value="${icon}" ${existing?.icon === icon ? "selected" : ""}>${label(`places.icon.${icon}`)}</option>`).join("")}</select></label>` : ""}
        <label>${label("places.address")}<input class="giris" name="address" maxlength="300" minlength="3" required value="${esc(existing?.address || "")}" autocomplete="off" placeholder="${label("places.addressExample")}"></label>
        <div class="places-actions">${button("places.search", "search")}${button("places.pickMap", "map", "", "konum")}</div>
        <div class="places-results" aria-live="polite"></div>
        <div class="places-map-area" hidden>
          <p class="places-caption" id="saved-pin-hint"></p>
          <div class="places-map" role="region" aria-label="${label("places.pickMap")}" aria-describedby="saved-pin-hint"></div>
          <details class="places-map-coordinates">
            <summary>${label("places.coordinate")}</summary>
            <div class="places-coordinate">
              <label>${label("places.lat")}<input class="giris" type="number" name="lat" step="any" min="-90" max="90" inputmode="decimal"></label>
              <label>${label("places.lng")}<input class="giris" type="number" name="lng" step="any" min="-180" max="180" inputmode="decimal"></label>
            </div>
          </details>
        </div>
        <button class="btn birincil" type="submit">${label("places.save")}</button>
      </form>
      ${existing ? button("places.delete", "delete", "places-danger") : ""}`, back);
    const form = box.querySelector("form");
    const { address, lat, lng } = form.elements;
    const results = box.querySelector(".places-results");
    const mapArea = box.querySelector(".places-map-area");
    const hint = box.querySelector("#saved-pin-hint");
    let acceptedAddress = address.value;

    function pin(next, center = false) {
      point = next;
      lat.value = next.lat.toFixed(7);
      lng.value = next.lng.toFixed(7);
      marker?.setLngLat([next.lng, next.lat]);
      if (center) map?.jumpTo({ center: [next.lng, next.lat] });
    }

    function placeOnMap(next, approximate = false) {
      results.replaceChildren();
      mapArea.hidden = false;
      hint.textContent = t(approximate ? "places.street" : "places.pin");
      acceptedAddress = address.value;
      if (!map) {
        const root = document.documentElement.dataset;
        try {
          map = new GLMap({ container: box.querySelector(".places-map"), center: [next.lng, next.lat],
            style: createBasemap(root.theme, root.colorMode, state.mapStyle, true), zoom: 16, pitchWithRotate: false });
          marker = new Marker({ draggable: true }).setLngLat([next.lng, next.lat]).addTo(map);
          marker.on("dragend", () => pin(marker.getLngLat().wrap()));
          map.on("click", (event) => pin(event.lngLat.wrap()));
        } catch {
          map?.remove();
          map = marker = undefined;
          hint.textContent = t("places.mapError");
          box.querySelector(".places-map-coordinates").open = true;
        }
      }
      pin(next, true);
      hint.scrollIntoView({ block: "nearest" });
    }

    let searchTimer = null;
    const openMapPicker = () => {
      clearTimeout(searchTimer);
      searchId++;
      placeOnMap(point || (state.ben ? { lat: state.ben.lat, lng: state.ben.lon } : { lat: 41.01, lng: 28.98 }));
    };

    setDisposer(() => {
      clearTimeout(searchTimer);
      searchId++;
      map?.remove();
    });
    address.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchId++;
      const trimmed = address.value.trim();
      if (trimmed.length < 3) {
        results.replaceChildren();
        return;
      }
      searchTimer = setTimeout(() => {
        void lookup({ auto: true });
      }, 320);
    });
    for (const input of [lat, lng]) input.addEventListener("input", () => {
      if ([lat, lng].every((field) => field.value && field.validity.valid)) {
        point = { lat: lat.valueAsNumber, lng: lng.valueAsNumber };
        marker?.setLngLat([point.lng, point.lat]);
      } else point = null;
    });

    async function lookup({ auto = false } = {}) {
      clearTimeout(searchTimer);
      if (auto) {
        if (address.value.trim().length < 3) return;
      } else if (!address.reportValidity()) {
        return;
      }
      const key = ++searchId;
      const query = address.value;
      results.textContent = t("places.searching");
      try {
        const hits = await searchAddresses(query, (text) =>
          API.transitous.geocode(text, state.ben, getLang(), true, true, { types: ["ADDRESS", "PLACE"] })
        );
        if (key !== searchId) return;
        results.innerHTML = hits.length ? hits.map((hit, i) => `
          <button type="button" class="place-main" data-address-result="${i}">${iconSvg("konum", 17)}
            <span><strong>${esc(hit.title)}${hit.approximate ? ` <span class="home-search-tag">${label("places.approximate")}</span>` : ""}</strong><small>${esc(hit.area)}</small></span>
          </button>`).join("") : `<div class="places-empty"><p class="places-caption">${label("places.noResult")}</p>${button("places.pickMap", "map-empty", "", "konum")}</div>`;
        results.querySelectorAll("[data-address-result]").forEach((control) => control.addEventListener("click", () => {
          const hit = hits[Number(control.dataset.addressResult)];
          address.value = hit.address;
          placeOnMap(hit, hit.approximate);
        }));
        results.querySelector('[data-place-action="map-empty"]')?.addEventListener("click", openMapPicker);
      } catch {
        if (key === searchId) results.textContent = t("places.searchError");
      }
    }

    address.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      void lookup();
    });
    bind(box, "search", () => void lookup());
    bind(box, "map", openMapPicker);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!point || (acceptedAddress !== address.value && mapArea.hidden)) {
        feedback(box, t("places.choosePoint"), true);
        return;
      }
      const name = type === "ozel" ? form.elements.name.value.trim() : type === "ev" ? "Ev" : "İş";
      if (!name || address.value.trim().length < 3) return;
      const place = { id: existing?.id || (type === "ozel" ? crypto.randomUUID() : type), type, name,
        address: address.value.trim(), lat: point.lat, lng: point.lng, icon: fixedIcon(type) || form.elements.icon.value };
      void action(box, async () => {
        await saved.change((places) => places.some((p) => p.id === place.id) ?
          places.map((p) => p.id === place.id ? place : p) : [...places, place]);
        back();
      });
    });
    bind(box, "delete", () => confirmation("places.delete", "places.deleteConfirm", () => edit(id, back), async () => {
      await saved.change((places) => places.filter((p) => p.id !== id));
      back();
    }));
  }

  function confirmation(title, description, back, confirm) {
    const box = page(t(title), `<p>${label(description)}</p>
      <div class="places-actions">${button("account.cancel", "cancel")}${button(title, "confirm", "places-danger")}</div>`, back);
    bind(box, "cancel", back);
    bind(box, "confirm", () => action(box, confirm));
  }

  function privacy(back) {
    page(t("account.privacy"), `<p>${label("account.data")}</p><p>${label("account.addressData")}</p><p>${label("account.rights")}</p>`, back);
  }

  function conflict(conflicts, back) {
    const cancel = () => {
      back();
      void saved.cancelImport().catch(() => {});
    };
    const box = page(t("account.choose"), `<p>${label("account.chooseHint")}</p><form class="places-form">
      ${conflicts.map(({ guest, account }) => `<fieldset class="place-conflict"><legend>${esc(placeLabel(guest.type, guest.name))}</legend>
        <label><input required type="radio" name="${esc(guest.id)}" value="guest"><span>${label("account.deviceChoice")}<small>${esc(guest.address)}</small></span></label>
        <label><input required type="radio" name="${esc(guest.id)}" value="account"><span>${label("account.accountChoice")}<small>${esc(account.address)}</small></span></label>
      </fieldset>`).join("")}
      <div class="places-actions">${button("account.cancel", "cancel")}<button class="btn birincil">${label("account.merge")}</button></div></form>`, cancel);
    bind(box, "cancel", cancel);
    box.querySelector("form").addEventListener("submit", (event) => {
      event.preventDefault();
      const choices = Object.fromEntries(new FormData(event.target));
      void action(box, async () => {
        try {
          const next = await saved.completeImport(choices);
          if (next.length) conflict(next, back);
          else back();
        } catch (error) {
          if (error.status !== 409) throw error;
          const next = await saved.completeImport();
          if (next.length) conflict(next, back);
          else back();
        }
      });
    });
  }

  function account(back, mode = "login", notice = "", email = "") {
    const user = saved.user;
    const register = mode === "register";
    const reopen = () => account(back);
    const form = `${accountFormHTML({ register, email })}${button(register ? "account.login" : "account.register", "switch")}`;
    const box = page(t(user || saved.hasSession ? "account.title" : register ? "account.register" : "account.login"), `
      ${user ? `<p class="places-email">${esc(user.email)}</p>
        <section class="account-places" aria-labelledby="accountPlacesTitle">
          <h4 id="accountPlacesTitle">${label("places.title")}</h4>
          ${placesContent()}
        </section>
        <section class="account-data" aria-labelledby="accountDataTitle">
          <h4 id="accountDataTitle">${label("account.dataSection")}</h4>
          ${button("account.export", "export", "", "download")}${button("account.logout", "logout")}${button("account.delete", "delete", "places-danger")}
        </section>
        ${accountDeleteDialogHTML()}` :
        saved.hasSession ? `${button("account.retry", "retry")}${button("account.logout", "logout")}` : form}
      ${button("account.privacy", "privacy")}`, back);
    if (notice) feedback(box, notice);
    if (user) bindList(box, reopen);
    bind(box, "privacy", () => privacy(reopen));
    bind(box, "switch", () => account(back, register ? "login" : "register"));
    bind(box, "retry", () => action(box, async () => { await saved.reconnect(); reopen(); }));
    bind(box, "logout", () => action(box, async () => { await saved.logout(); reopen(); }));
    const removeAccount = async () => {
      await saved.removeAccount();
      reopen();
    };
    const dialog = box.querySelector(".account-dialog");
    dialog?.querySelector("[data-dialog-cancel]")?.addEventListener("click", () => dialog.close());
    dialog?.querySelector("[data-dialog-confirm]")?.addEventListener("click", () => {
      dialog.close();
      void action(box, removeAccount);
    });
    bind(box, "delete", () => {
      // Yerel <dialog> yoksa (eski WebView) önceki onay sayfasına düş.
      if (typeof dialog?.showModal !== "function") return confirmation("account.delete", "account.deleteConfirm", reopen, removeAccount);
      dialog.showModal();
      dialog.querySelector("[data-dialog-cancel]")?.focus();
    });
    bind(box, "export", () => action(box, async () => {
      const data = await saved.exportAccount();
      const result = await Bridge.saveFile({ filename: "istanbul-ulasim-account.json", content: JSON.stringify(data, null, 2) });
      if (!result?.cancelled) feedback(box, t("account.exported"));
    }));
    box.querySelector("form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const body = Object.fromEntries(new FormData(event.target));
      event.target.elements.password.value = "";
      void action(box, async () => {
        if (register) {
          await saved.register(body);
          account(back, "login", t("account.registered"), body.email);
        } else {
          const conflicts = await saved.login(body);
          if (conflicts.length) conflict(conflicts, reopen);
          else reopen();
        }
      });
    });
  }

  return { list, edit, account };
}
