/**
 * Favori klasörleri yönetim modalı (oluştur, yeniden adlandır, sil, üye ata).
 */
import { favoriteFoldersFor, favoriteStopId } from "../core/favorites.js";
import { saveFavoriteFolders } from "../state/store.js";
import { iconSvg } from "../ui/icons.js";
import { t } from "../i18n/index.js";
import { esc } from "../ui/html.js";
import { emptyState } from "../ui/components/index.js";
import { bas } from "../ui/format.js";
import { escapeAttrValue } from "./modalHelpers.js";

function createFolderId(name, existingFolders) {
  const existing = new Set((existingFolders || []).map((f) => f.id));
  const base =
    String(name || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "folder";
  let candidate = base;
  let i = 2;
  while (existing.has(candidate) || Object.hasOwn(Object.prototype, candidate)) {
    candidate = `${base}-${i++}`;
  }
  return candidate;
}

export function createFavoriteFolders({ S, callbacks, resolvedStore, renderBox, openSettings, openStopBoard }) {
  function openFavoriteFolders(options = {}) {
    const returnToSettings = Boolean(options.returnToSettings);
    const targetStop = options.targetStop || null;
    const targetLine = options.line || null;
    const initialFolders = favoriteFoldersFor(S);
    let expandedId = options.folderId || initialFolders[0]?.id || null;
    let editingId = null;
    let statusMsg = "";
    let errorMsg = "";

    function refreshUnderlyingPanel() {
      callbacks.ciz?.(false);
    }

    function renderManager(renderOptions = {}) {
      const folders = favoriteFoldersFor(S);
      if (expandedId && !folders.some((f) => f.id === expandedId)) {
        expandedId = folders[0]?.id || null;
      }
      if (editingId && !folders.some((f) => f.id === editingId)) {
        editingId = null;
      }

      const favLines = Array.isArray(S.favoriler) ? S.favoriler : [];
      const favStops = Array.isArray(S.favoriDuraklar)
        ? S.favoriDuraklar.map((st) => ({ stop: st, id: favoriteStopId(st) })).filter((entry) => Boolean(entry.id))
        : [];
      const backBtn =
        returnToSettings || targetStop
          ? `<button type="button" class="btn ikon" id="klasorGeriBtn" aria-label="${esc(returnToSettings ? t("favorites.backToSettings") : t("common.back"))}">${iconSvg("chevronLeft", 18)}</button>`
          : "";

      const foldersHTML = folders.length
        ? `<div class="liste" id="klasorListe">
            ${folders
              .map((folder) => {
                const isExpanded = expandedId === folder.id;
                const isEditing = editingId === folder.id;
                const summary = t("favorites.folderSummary", {
                  lines: folder.lines.length,
                  stops: folder.stops.length,
                });
                return `
                  <div class="kart klasor-kart" data-klasor-kart="${esc(folder.id)}">
                    <div class="klasor-baslik">
                      <div class="klasor-bilgi">
                        <div class="bas">${iconSvg("folder", 15)} <span>${esc(folder.name)}</span></div>
                        <div class="alt">${esc(summary)}</div>
                      </div>
                      <div class="klasor-aksiyonlar">
                        <button type="button" class="btn kucuk ${isExpanded ? "birincil" : ""}" data-klasor-uyeler="${esc(folder.id)}" aria-expanded="${isExpanded ? "true" : "false"}" aria-label="${esc(t("favorites.membersToggleAria", { name: folder.name }))}">${esc(t("favorites.membersToggle"))}</button>
                        <button type="button" class="btn kucuk" data-klasor-adlandir="${esc(folder.id)}" title="${esc(t("favorites.renameFolderAria", { name: folder.name }))}" aria-label="${esc(t("favorites.renameFolderAria", { name: folder.name }))}">${iconSvg("edit", 14)} ${esc(t("common.rename"))}</button>
                        <button type="button" class="btn kucuk tehlike" data-klasor-sil="${esc(folder.id)}" title="${esc(t("favorites.deleteFolderAria", { name: folder.name }))}" aria-label="${esc(t("favorites.deleteFolderAria", { name: folder.name }))}">${iconSvg("trash", 14)} ${esc(t("common.delete"))}</button>
                      </div>
                    </div>
                    ${
                      isEditing
                        ? `<form class="klasor-form" data-klasor-ad-form="${esc(folder.id)}" novalidate>
                            <label class="sr-only" for="klasorAdDuzenleInput">${esc(t("favorites.renameFolderLabel", { name: folder.name }))}</label>
                            <input class="giris" id="klasorAdDuzenleInput" data-klasor-ad-input="${esc(folder.id)}" type="text" maxlength="48" autocomplete="off" enterkeyhint="done" value="${esc(folder.name)}">
                            <button type="submit" class="btn birincil kucuk" data-klasor-ad-kaydet="${esc(folder.id)}">${esc(t("common.save"))}</button>
                            <button type="button" class="btn kucuk" data-klasor-ad-iptal="${esc(folder.id)}">${esc(t("common.cancel"))}</button>
                          </form>`
                        : ""
                    }
                    ${
                      isExpanded
                        ? `<div class="klasor-uyeler">
                            <div class="klasor-uye-grup">
                              <div class="klasor-uye-baslik">${esc(t("favorites.folderLines"))}</div>
                              ${
                                favLines.length
                                  ? `<div class="klasor-uye-grid" role="group" aria-label="${esc(t("favorites.folderLines"))}">
                                      ${favLines
                                        .map((line) => {
                                          const inFolder = folder.lines.includes(line);
                                          const isTarget = targetLine === line;
                                          return `<button type="button" class="cip klasor-uye-cip ${inFolder ? "aktif" : ""}" data-klasor-id="${esc(folder.id)}" data-klasor-hat="${esc(line)}" aria-pressed="${inFolder ? "true" : "false"}"${isTarget ? ' data-hedef-oge="true"' : ""}>${inFolder ? iconSvg("check", 13) : iconSvg("otobus", 13)} ${esc(line)}</button>`;
                                        })
                                        .join("")}
                                    </div>`
                                  : `<div class="alt">${esc(t("favorites.noLinesToAssign"))}</div>`
                              }
                            </div>
                            <div class="klasor-uye-grup">
                              <div class="klasor-uye-baslik">${esc(t("favorites.folderStops"))}</div>
                              ${
                                favStops.length
                                  ? `<div class="klasor-uye-grid" role="group" aria-label="${esc(t("favorites.folderStops"))}">
                                      ${favStops
                                        .map(({ stop, id }) => {
                                          const inFolder = folder.stops.includes(id);
                                          const label = stop.kod ? `${bas(stop.ad || t("common.stop"))} (${stop.kod})` : bas(stop.ad || t("common.stop"));
                                          return `<button type="button" class="cip klasor-uye-cip ${inFolder ? "aktif" : ""}" data-klasor-id="${esc(folder.id)}" data-klasor-durak="${esc(id)}" aria-pressed="${inFolder ? "true" : "false"}">${inFolder ? iconSvg("check", 13) : iconSvg("busStop", 13)} ${esc(label)}</button>`;
                                        })
                                        .join("")}
                                    </div>`
                                  : `<div class="alt">${esc(t("favorites.noStopsToAssign"))}</div>`
                              }
                            </div>
                          </div>`
                        : ""
                    }
                  </div>`;
              })
              .join("")}
          </div>`
        : `${emptyState({ message: t("favorites.noFolders") })}`;

      renderBox(
        `
        <div class="modal-baslik">
          <div class="u-flex u-items-center u-gap-8 u-min-w-0 u-grow">
            ${backBtn}
            <h2 id="modalBaslik">${iconSvg("folder", 18)} ${esc(t("favorites.manageFolders"))}</h2>
          </div>
          <button type="button" class="btn ikon" data-modal-kapat aria-label="${esc(t("common.close"))}">${iconSvg("close", 18)}</button>
        </div>

        ${statusMsg ? `<div class="duyuru bilgi" id="klasorDurum" role="status" aria-live="polite"><span class="duyuru-ikon">${iconSvg("check", 16)}</span><span>${esc(statusMsg)}</span></div>` : '<div id="klasorDurum" class="sr-only" role="status" aria-live="polite"></div>'}
        ${errorMsg ? `<div class="duyuru hata" id="klasorHata" role="alert"><span class="duyuru-ikon">${iconSvg("alert", 16)}</span><span>${esc(errorMsg)}</span></div>` : ""}

        <div class="u-mb-12 kart">
          <label class="alt" for="klasorAdInput">${esc(t("favorites.newFolderLabel"))}</label>
          <form class="klasor-form" id="klasorOlusturForm" novalidate>
            <input class="giris" id="klasorAdInput" type="text" maxlength="48" autocomplete="off" enterkeyhint="done" placeholder="${esc(t("favorites.newFolderPlaceholder"))}">
            <button type="submit" class="btn birincil" id="klasorOlusturBtn">${iconSvg("plus", 15)} ${esc(t("common.create"))}</button>
          </form>
        </div>

        ${foldersHTML}
      `,
        renderOptions
      );

      document.querySelector("#klasorGeriBtn")?.addEventListener("click", () => {
        if (returnToSettings) openSettings();
        else if (targetStop) openStopBoard(targetStop);
      });

      document.querySelector("#klasorOlusturForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const input = document.querySelector("#klasorAdInput");
        const name = (input?.value || "").trim();
        if (!name) {
          statusMsg = "";
          errorMsg = t("favorites.errEmptyName");
          renderManager({ focusSelector: "#klasorAdInput" });
          return;
        }
        const current = favoriteFoldersFor(S);
        const id = createFolderId(name, current);
        const initialLines = targetLine && favLines.includes(targetLine) ? [targetLine] : [];
        const targetStopId = targetStop ? favoriteStopId(targetStop) : null;
        const initialStops = targetStopId && favStops.some((entry) => entry.id === targetStopId) ? [targetStopId] : [];
        const nextFolders = [...current, { id, name, lines: initialLines, stops: initialStops }];
        try {
          await saveFavoriteFolders(resolvedStore, nextFolders);
          expandedId = id;
          editingId = null;
          errorMsg = "";
          statusMsg = t("favorites.statusCreated", { name });
          refreshUnderlyingPanel();
          renderManager({ focusSelector: `[data-klasor-uyeler="${id}"]` });
        } catch {
          statusMsg = "";
          errorMsg = t("favorites.errStorage");
          renderManager({ focusSelector: "#klasorAdInput" });
        }
      });

      document.querySelectorAll("[data-klasor-uyeler]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.klasorUyeler;
          expandedId = expandedId === id ? null : id;
          editingId = null;
          errorMsg = "";
          renderManager({ focusSelector: `[data-klasor-uyeler="${id}"]` });
        });
      });

      document.querySelectorAll("[data-klasor-adlandir]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.klasorAdlandir;
          editingId = id;
          errorMsg = "";
          renderManager({ focusSelector: "#klasorAdDuzenleInput", selectInput: true });
        });
      });

      document.querySelectorAll("[data-klasor-ad-iptal]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.klasorAdIptal;
          editingId = null;
          errorMsg = "";
          renderManager({ focusSelector: `[data-klasor-adlandir="${id}"]` });
        });
      });

      document.querySelectorAll("[data-klasor-ad-form]").forEach((form) => {
        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          const id = form.dataset.klasorAdForm;
          const input = form.querySelector?.("[data-klasor-ad-input]") || document.querySelector("#klasorAdDuzenleInput");
          const name = (input?.value || "").trim();
          if (!name) {
            statusMsg = "";
            errorMsg = t("favorites.errEmptyName");
            renderManager({ focusSelector: "#klasorAdDuzenleInput" });
            return;
          }
          const current = favoriteFoldersFor(S);
          const nextFolders = current.map((folder) => (folder.id === id ? { ...folder, name } : folder));
          try {
            await saveFavoriteFolders(resolvedStore, nextFolders);
            editingId = null;
            errorMsg = "";
            statusMsg = t("favorites.statusRenamed", { name });
            refreshUnderlyingPanel();
            renderManager({ focusSelector: `[data-klasor-adlandir="${id}"]` });
          } catch {
            statusMsg = "";
            errorMsg = t("favorites.errStorage");
            renderManager({ focusSelector: "#klasorAdDuzenleInput" });
          }
        });
      });

      document.querySelectorAll("[data-klasor-sil]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.klasorSil;
          const current = favoriteFoldersFor(S);
          const removed = current.find((folder) => folder.id === id);
          if (!removed) return;
          const nextFolders = current.filter((folder) => folder.id !== id);
          try {
            await saveFavoriteFolders(resolvedStore, nextFolders);
            if (S.favKlasor === id) S.favKlasor = null;
            if (expandedId === id) expandedId = nextFolders[0]?.id || null;
            if (editingId === id) editingId = null;
            errorMsg = "";
            statusMsg = t("favorites.statusDeleted", { name: removed.name });
            refreshUnderlyingPanel();
            const nextFocus = nextFolders[0] ? `[data-klasor-uyeler="${nextFolders[0].id}"]` : "#klasorAdInput";
            renderManager({ focusSelector: nextFocus });
          } catch {
            statusMsg = "";
            errorMsg = t("favorites.errStorage");
            renderManager({ focusSelector: `[data-klasor-sil="${id}"]` });
          }
        });
      });

      document.querySelectorAll("[data-klasor-hat]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const folderId = btn.dataset.klasorId;
          const line = btn.dataset.klasorHat;
          const current = favoriteFoldersFor(S);
          const target = current.find((folder) => folder.id === folderId);
          if (!target) return;
          const nextFolders = current.map((folder) => {
            if (folder.id !== folderId) return folder;
            const exists = folder.lines.includes(line);
            return {
              ...folder,
              lines: exists ? folder.lines.filter((item) => item !== line) : [...folder.lines, line],
            };
          });
          try {
            await saveFavoriteFolders(resolvedStore, nextFolders);
            errorMsg = "";
            statusMsg = t("favorites.statusMembersUpdated", { name: target.name });
            refreshUnderlyingPanel();
            renderManager({ focusSelector: `[data-klasor-id="${escapeAttrValue(folderId)}"][data-klasor-hat="${escapeAttrValue(line)}"]` });
          } catch {
            statusMsg = "";
            errorMsg = t("favorites.errStorage");
            renderManager({ focusSelector: `[data-klasor-id="${escapeAttrValue(folderId)}"][data-klasor-hat="${escapeAttrValue(line)}"]` });
          }
        });
      });

      document.querySelectorAll("[data-klasor-durak]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const folderId = btn.dataset.klasorId;
          const stopKey = btn.dataset.klasorDurak;
          const current = favoriteFoldersFor(S);
          const target = current.find((folder) => folder.id === folderId);
          if (!target) return;
          const nextFolders = current.map((folder) => {
            if (folder.id !== folderId) return folder;
            const exists = folder.stops.includes(stopKey);
            return {
              ...folder,
              stops: exists ? folder.stops.filter((item) => item !== stopKey) : [...folder.stops, stopKey],
            };
          });
          try {
            await saveFavoriteFolders(resolvedStore, nextFolders);
            errorMsg = "";
            statusMsg = t("favorites.statusMembersUpdated", { name: target.name });
            refreshUnderlyingPanel();
            renderManager({ focusSelector: `[data-klasor-id="${escapeAttrValue(folderId)}"][data-klasor-durak="${escapeAttrValue(stopKey)}"]` });
          } catch {
            statusMsg = "";
            errorMsg = t("favorites.errStorage");
            renderManager({ focusSelector: `[data-klasor-id="${escapeAttrValue(folderId)}"][data-klasor-durak="${escapeAttrValue(stopKey)}"]` });
          }
        });
      });
    }

    renderManager({ focusSelector: "#klasorAdInput" });
  }

  return { openFavoriteFolders };
}
