/**
 * İstanbul Ulaşım v5.0 — Slide-up Modal (Stop Departure Board, Favorite Stops, Settings & Provider Health)
 *
 * Bu dosya modal kabuğudur (renderBox/close/odak tuzağı/arka plan gizleme) ve özellik
 * modüllerini birbirine bağlar: stopDetail/, favoriteFolders.js, settingsPanel.js,
 * accountPanel.js, isparkDetail.js. Hepsi aynı lazy chunk'ta kalmalı — bu modülleri
 * hevesle yüklenen dosyalardan import etmeyin.
 */
import { bindKeyboardActivators } from "./a11y.js";
import { createAccountPanel } from "./accountPanel.js";
import { createFavoriteFolders } from "./favoriteFolders.js";
import { createIsparkDetail } from "./isparkDetail.js";
import { createSettingsPanel } from "./settingsPanel.js";
import { createStopDetail } from "./stopDetail/index.js";

export { renderStopBoardRowHTML } from "./stopDetail/rows.js";
export { backupErrorMessage } from "./favoriteBackup.js";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

const BACKGROUND_REGIONS = ["#homeHeader", "#routeMast", "#routeMapSummary", "#harita", ".harita-ust-sol", ".harita-ust-sag", "#secimBandi", "#panel", "#sekmeler"];

function resolveStore(S, callbacks) {
  if (callbacks?.store && typeof callbacks.store.get === "function" && typeof callbacks.store.set === "function") {
    return callbacks.store;
  }
  return {
    get: () => S,
    set(patch) {
      if (patch && typeof patch === "object") Object.assign(S, patch);
    },
  };
}

export function createStopModal(S, mc, callbacks = {}) {
  bindKeyboardActivators();
  const modalEl = () => document.querySelector("#altModal");
  const resolvedStore = resolveStore(S, callbacks);
  let previousFocus = null;
  let disposeStopMap;
  let boardOpenSeq = 0;
  const setDisposer = (dispose) => { disposeStopMap = dispose; };
  const { places, openAccount } = createAccountPanel({ S, callbacks, renderBox, modalEl, setDisposer });

  function setBackgroundHidden(hidden) {
    for (const sel of BACKGROUND_REGIONS) {
      const node = document.querySelector(sel);
      if (!node) continue;
      if (hidden) node.setAttribute("aria-hidden", "true");
      else node.removeAttribute("aria-hidden");
    }
  }

  function getFocusable(container) {
    if (!container) return [];
    const getStyle = typeof window?.getComputedStyle === "function" ? window.getComputedStyle.bind(window) : null;
    return [...container.querySelectorAll(FOCUSABLE_SELECTOR)].filter((el) => {
      if (el.hasAttribute("hidden")) return false;
      if (getStyle) {
        const style = getStyle(el);
        return style.display !== "none" && style.visibility !== "hidden";
      }
      return true;
    });
  }

  function isOpen() {
    const el = modalEl();
    return Boolean(el && !el.hasAttribute("hidden"));
  }

  function close() {
    const el = modalEl();
    if (!el) return;
    const wasOpen = !el.hasAttribute("hidden");
    boardOpenSeq++;
    disposeStopMap?.();
    disposeStopMap = undefined;
    el.setAttribute("hidden", "");
    el.innerHTML = "";
    setBackgroundHidden(false);
    if (wasOpen && previousFocus && typeof previousFocus.focus === "function" && previousFocus.isConnected) {
      previousFocus.focus();
    }
    previousFocus = null;
  }

  function renderBox(html, options = {}) {
    const el = modalEl();
    if (!el) return;
    const alreadyOpen = !el.hasAttribute("hidden");
    disposeStopMap?.();
    disposeStopMap = undefined;
    if (!alreadyOpen && typeof HTMLElement !== "undefined" && document.activeElement instanceof HTMLElement) {
      previousFocus = document.activeElement;
    }
    el.innerHTML = `<div class="alt-modal-kutu${options.kind ? ` modal-${options.kind}` : ""}" role="dialog" aria-modal="true" aria-labelledby="modalBaslik" tabindex="-1">${html}</div>`;
    el.removeAttribute("hidden");
    setBackgroundHidden(true);

    const dialog = el.querySelector?.(".alt-modal-kutu");
    const explicitTarget = options.focusSelector ? dialog?.querySelector?.(options.focusSelector) : null;
    if (explicitTarget && typeof explicitTarget.focus === "function") {
      explicitTarget.focus();
      if (options.selectInput && typeof explicitTarget.select === "function") explicitTarget.select();
      if (typeof explicitTarget.scrollIntoView === "function") explicitTarget.scrollIntoView({ block: "nearest" });
      return;
    }
    const focusables = getFocusable(dialog);
    if (focusables.length) focusables[0].focus();
    else dialog?.focus?.();
  }

  // Backdrop click closes modal
  document.addEventListener("click", (e) => {
    const el = modalEl();
    if (!el || el.hasAttribute("hidden")) return;
    if (e.target === el || e.target.closest?.("[data-modal-kapat]")) {
      close();
    }
  });

  // İç içe yerel <dialog> (ör. hesap silme onayı) açıkken Esc ve odak tuzağı tarayıcıya bırakılır.
  // (Odak tarayıcı arayüzüne/gövdeye geçebildiği için hedef öğeye değil açık dialoga bakılır.)
  const nativeDialogOpen = (el) => {
    try {
      return Boolean(el?.querySelector?.("dialog[open]"));
    } catch {
      return false;
    }
  };

  // Escape key & Tab focus trap while modal is open
  document.addEventListener("keydown", (e) => {
    const el = modalEl();
    if (!el || el.hasAttribute("hidden")) return;
    if (nativeDialogOpen(el)) return;

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      const cancelInline = el.querySelector?.("[data-klasor-ad-iptal]");
      if (cancelInline && typeof cancelInline.click === "function") {
        cancelInline.click();
        return;
      }
      close();
      return;
    }

    if (e.key !== "Tab") return;
    const dialog = el.querySelector?.(".alt-modal-kutu");
    if (!dialog) return;
    const focusables = getFocusable(dialog);
    if (!focusables.length) {
      e.preventDefault();
      dialog.focus?.();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;

    if (e.shiftKey) {
      if (active === first || active === dialog || !dialog.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else if (active === last || !dialog.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  });

  // Keep focus trapped if external focus event escapes the open dialog
  document.addEventListener("focusin", (e) => {
    const el = modalEl();
    if (!el || el.hasAttribute("hidden")) return;
    if (nativeDialogOpen(el)) return;
    const dialog = el.querySelector?.(".alt-modal-kutu");
    if (!dialog || dialog.contains?.(e.target)) return;
    const focusables = getFocusable(dialog);
    if (focusables.length) focusables[0].focus();
    else dialog.focus?.();
  });

  // ---------------- 1) Durak Kalkış Panosu ----------------
  const { openStopBoard } = createStopDetail({
    S,
    mc,
    callbacks,
    resolvedStore,
    modalEl,
    renderBox,
    close,
    setDisposer,
    nextBoardSeq: () => ++boardOpenSeq,
    currentBoardSeq: () => boardOpenSeq,
    openFavoriteFolders: (options) => openFavoriteFolders(options),
  });

  // ---------------- 2) İSPARK Detay ----------------
  const { openIspark } = createIsparkDetail({ S, callbacks, renderBox, close });

  // ---------------- 2b) Favori Klasörleri Yönetimi ----------------
  const { openFavoriteFolders } = createFavoriteFolders({
    S,
    callbacks,
    resolvedStore,
    renderBox,
    openSettings: (options) => openSettings(options),
    openStopBoard: (stop) => openStopBoard(stop),
  });

  // ---------------- 3) Görünüm & Ayarlar ----------------
  const { openSettings } = createSettingsPanel({
    S,
    mc,
    callbacks,
    resolvedStore,
    renderBox,
    close,
    places,
    openAccount,
    openFavoriteFolders,
  });

  return {
    isOpen,
    close,
    openStopBoard,
    openFavoriteFolders,
    openIspark,
    openSettings,
    openAccount,
    savedPlaceEditor: (type) => places?.edit(type),
    savedPlacesList: () => places?.list(),
  };
}
