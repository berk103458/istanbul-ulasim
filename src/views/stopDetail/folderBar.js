/**
 * Durak panosundaki "klasörler" şeridi: favori durağı klasörlere ekler/çıkarır.
 */
import { favoriteFoldersFor, favoriteStopId } from "../../core/favorites.js";
import { saveFavoriteFolders } from "../../state/store.js";
import { iconSvg } from "../../ui/icons.js";
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { escapeAttrValue } from "../modalHelpers.js";
import { findFavStopIndex } from "./favorites.js";

export function createStopFoldersBar({ S, stop, resolvedStore, callbacks, openFavoriteFolders }) {
  function renderStopFoldersBar(focusSelector) {
    const bar = document.querySelector("#durakKlasorBar");
    if (!bar) return;
    const favIdx = findFavStopIndex(S, stop);
    if (favIdx < 0) {
      bar.setAttribute("hidden", "");
      bar.innerHTML = "";
      return;
    }
    const savedStop = S.favoriDuraklar[favIdx];
    const stopKey = favoriteStopId(savedStop);
    const folders = favoriteFoldersFor(S);
    bar.removeAttribute("hidden");
    bar.innerHTML = `
        <div class="u-justify-between u-w-full alt">
          <span>${iconSvg("folder", 14)} ${esc(t("favorites.stopFolders"))}</span>
          <button type="button" class="btn kucuk" id="durakKlasorYonetBtn">${iconSvg("plus", 13)} ${esc(t("favorites.folders"))}</button>
        </div>
        ${
        folders.length
          ? `<div class="klasor-uye-grid" role="group" aria-label="${esc(t("favorites.stopFolders"))}">
                ${folders
                .map((folder) => {
                  const active = Boolean(stopKey && folder.stops.includes(stopKey));
                  return `<button type="button" class="cip klasor-uye-cip ${active ? "aktif" : ""}" data-durak-klasor="${esc(folder.id)}" aria-pressed="${active ? "true" : "false"}">${active ? iconSvg("check", 13) : iconSvg("folder", 13)} ${esc(folder.name)}</button>`;
                })
                .join("")}
              </div>`
          : ""
      }
        <div id="durakKlasorHata" class="u-text-danger alt" role="alert" hidden></div>`;

    bar.querySelector("#durakKlasorYonetBtn")?.addEventListener("click", () => {
      openFavoriteFolders({ targetStop: savedStop });
    });

    bar.querySelectorAll?.("[data-durak-klasor]").forEach((chip) => {
      chip.addEventListener("click", async () => {
        const folderId = chip.dataset.durakKlasor;
        if (!stopKey || !folderId) return;
        const currentFolders = favoriteFoldersFor(S);
        const nextFolders = currentFolders.map((folder) => {
          if (folder.id !== folderId) return folder;
          const hasStop = folder.stops.includes(stopKey);
          return {
            ...folder,
            stops: hasStop ? folder.stops.filter((id) => id !== stopKey) : [...folder.stops, stopKey],
          };
        });
        try {
          await saveFavoriteFolders(resolvedStore, nextFolders);
          renderStopFoldersBar(`[data-durak-klasor="${escapeAttrValue(folderId)}"]`);
          if (["yakin", "duraklar"].includes(callbacks.sayfa?.()?.tur)) callbacks.panelYenile?.();
        } catch {
          const errEl = bar.querySelector("#durakKlasorHata");
          if (errEl) {
            errEl.textContent = t("favorites.errStorage");
            errEl.removeAttribute("hidden");
          }
        }
      });
    });

    if (focusSelector) {
      const target = bar.querySelector?.(focusSelector);
      target?.focus?.();
    }
  }

  return renderStopFoldersBar;
}
