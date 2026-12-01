/**
 * İstanbul Ulaşım v5.0 — Slide-up Modal (Stop Departure Board, Favorite Stops, Settings & Provider Health)
 */
import { Zaman } from "../core/time.js";
import appPackage from "../../package.json" with { type: "json" };
import { Core } from "../core/geo.js";
import { KV } from "../core/storage.js";
import { Plan } from "../core/router.js";
import {
  collectAreaStops,
  filterStopAnnouncements,
  getDirectionForStop,
  getLinesForStop,
  loadIettStopCatalog,
  normalizeSearchText,
} from "../core/stopDiscovery.js";
import {
  formatStopDirection,
  inferFerryPierDirection,
  inferMarmarayStationDirection,
  inferRailStationDirection,
} from "../core/stopDirection.js";
import { favoriteFoldersFor, favoriteStopId } from "../core/favorites.js";
import { exportFavoriteBackup, importFavoriteBackup, saveFavoriteFolders } from "../state/store.js";
import { applyMapStyle, saveProxyUrl } from "../app/settings.js";
import { API } from "../core/api.js";
import { nextWidgetGpsEta, nextWidgetScheduledEta } from "../core/favoriteWidget.js";
import { Bridge } from "../core/bridge.js";
import { createPlacesPanel } from "./placesPanel.js";
import { iconSvg } from "../ui/icons.js";
import { appearanceOptions } from "../ui/appearance.js";
import { t, getLang, setLang } from "../i18n/index.js";
import { DataProvider } from "../engines/dataProvider.js";
import { GoogleMapsService } from "../services/googleMapsService.js";
import { esc } from "../ui/html.js";
import { bas, metre, saat, renkKod, hataMesaji } from "../ui/format.js";
import { summarizeOpenDataLayer } from "../map/mapController.js";
import {
  describeEtaTrust,
  parseGpsAgeSec,
  parseGpsTimestampMs,
  renderTrustBadgesHTML,
  renderGpsAgeHTML,
  renderEtaPillHTML,
} from "../ui/etaIndicators.js";
import { accessibleBadgeStyle, bindKeyboardActivators } from "./a11y.js";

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

function escapeAttrValue(val) {
  return String(val ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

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

function normalizeStopForFavorites(stop) {
  const latNum = stop?.lat != null && stop.lat !== "" ? Number(stop.lat) : null;
  const lonNum = stop?.lon != null && stop.lon !== "" ? Number(stop.lon) : null;
  return {
    kod: stop?.kod != null ? String(stop.kod) : "",
    stopId: stop?.stopId != null ? String(stop.stopId) : "",
    ad: bas(stop?.ad || t("common.stop")),
    lat: latNum != null && Number.isFinite(latNum) ? latNum : null,
    lon: lonNum != null && Number.isFinite(lonNum) ? lonNum : null,
    tur: typeof stop?.tur === "string" && stop.tur ? stop.tur : "otobus",
  };
}

export function backupErrorMessage(err) {
  const code = err?.code;
  if (code === "invalid-json") return t("settings.backupErrInvalidJson");
  if (code === "unsupported-version") return t("settings.backupErrUnsupportedVersion");
  if (code === "invalid-data") return t("settings.backupErrInvalidData");
  if (code === "storage-failed") return t("settings.backupErrStorage");
  return t("settings.backupErrRead");
}

function backupCounts(state) {
  const folders = favoriteFoldersFor(state);
  return {
    lines: Array.isArray(state?.favoriler) ? state.favoriler.length : 0,
    stops: Array.isArray(state?.favoriDuraklar) ? state.favoriDuraklar.length : 0,
    folders: folders.length,
  };
}

function formatBackupFilename() {
  const now = new Date();
  const p2 = (n) => String(n).padStart(2, "0");
  return `istanbul-ulasim-favoriler-${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}.json`;
}

async function saveJsonBackupFile(filename, content) {
  return Bridge.saveFile({
    filename,
    content,
    mimeType: "application/json;charset=utf-8",
  });
}

async function readFileText(file) {
  if (!file) return null;
  if (typeof file.text === "function") return file.text();
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(new Error("read-failed"));
      reader.readAsText(file);
    });
  }
  throw new Error("read-failed");
}

export function renderStopBoardRowHTML(k, featured = false) {
  const isScheduled = k.scheduled ?? (!k.canli && !k.eta?.durumKod && !k.kapino);
  const etaObj = k.eta || (Number.isFinite(k.kalan) ? { dakika: k.kalan } : null);
  const fallbackAgeSec = etaObj?.sonGuncellemeSn != null ? etaObj.sonGuncellemeSn : parseGpsAgeSec(k.busZaman);
  const validMs = isScheduled ? null : parseGpsTimestampMs(k.busZaman);
  const trust = describeEtaTrust(etaObj, {
    scheduled: isScheduled,
    realtimeFeed: Boolean(k.canli && !k.kapino && !k.eta?.durumKod),
    fallbackAgeSec,
    saatStr: k.saatStr || "",
  });

  const badgesHTML = renderTrustBadgesHTML(trust, { compact: true });
  const gpsAgeHTML = renderGpsAgeHTML(trust, { prefix: true, liveMs: validMs });
  const pillHTML = renderEtaPillHTML(trust);
  const rowCls = trust.rowClass ? ` ${trust.rowClass}` : "";
  const clockPrefix = !trust.isScheduled && !trust.isLive ? "~" : "";

  const metaParts = [badgesHTML];
  if (k.kapino) metaParts.push(`<span>${esc(k.kapino)}</span>`);
  if (gpsAgeHTML) metaParts.push(gpsAgeHTML);
  if (k.saatStr) metaParts.push(`<span>${esc(clockPrefix + k.saatStr)}</span>`);

  return `
          <div class="kart satir tik eta-satir${rowCls}${featured ? " stop-next" : ""}" role="button" tabindex="0" data-modal-hat="${esc(k.hat)}" ${k.kapino ? `data-modal-arac="${esc(k.kapino)}"` : ""}${k.ferry ? " data-modal-ferry" : ""}${k.vhatUrl ? ` data-modal-vhat-url="${esc(k.vhatUrl)}"` : ""}>
            ${k.ferry ? `<span class="stop-mode-icon" aria-label="${esc(t("nav.vapur"))}">${iconSvg("vapur", 19)}</span>` : ""}
            <div class="kart-sol">
              ${featured ? `<div class="stop-next-label">${esc(t("appearance.nextDeparture"))}</div>` : ""}
              <div class="bas">
                ${!k.ferry || (k.yon && k.hat !== k.yon) ? `<span class="rozet" style="${accessibleBadgeStyle(k.renk)}">${esc(k.hat)}</span>` : ""}
                <span>${esc(k.yon || (k.ferry ? k.hat : t("modal.center")))}</span>
              </div>
              <div class="alt">
                ${metaParts.filter(Boolean).join('<span aria-hidden="true">·</span>')}
              </div>
            </div>
            <div class="kart-sag">
              ${featured && k.saatStr ? `<time class="stop-next-time">${esc(clockPrefix + k.saatStr)}</time>` : ""}
              ${pillHTML}
            </div>
          </div>`;
}

export function createStopModal(S, mc, callbacks = {}) {
  bindKeyboardActivators();
  const modalEl = () => document.querySelector("#altModal");
  const resolvedStore = resolveStore(S, callbacks);
  let previousFocus = null;
  let disposeStopMap;
  let boardOpenSeq = 0;
  const places = callbacks.savedPlaces && createPlacesPanel({
    saved: callbacks.savedPlaces, state: S,
    show(html) {
      renderBox(html, { kind: "places", focusSelector: "#modalBaslik" });
      return modalEl().querySelector(".modal-places");
    },
    setDisposer(dispose) { disposeStopMap = dispose; },
  });

  async function openAccount(back) {
    await callbacks.accountReady?.();
    places?.account(back);
  }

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

  // Escape key & Tab focus trap while modal is open
  document.addEventListener("keydown", (e) => {
    const el = modalEl();
    if (!el || el.hasAttribute("hidden")) return;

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
    const dialog = el.querySelector?.(".alt-modal-kutu");
    if (!dialog || dialog.contains?.(e.target)) return;
    const focusables = getFocusable(dialog);
    if (focusables.length) focusables[0].focus();
    else dialog.focus?.();
  });

  // ---------------- 1) Durak Kalkış Panosu ----------------
  function findFavStopIndex(stop) {
    const list = S.favoriDuraklar || [];
    const targetId = favoriteStopId(stop);
    return list.findIndex(
      (d) =>
        (targetId && favoriteStopId(d) === targetId) ||
        (stop.kod && d.kod === stop.kod) ||
        (stop.stopId && d.stopId === stop.stopId) ||
        (d.ad === stop.ad && Number.isFinite(d.lat) && Number.isFinite(stop.lat) && Core.mesafe(d, stop) < 40)
    );
  }

  function isFavStop(stop) {
    return findFavStopIndex(stop) >= 0;
  }

  async function openStopBoard(stop) {
    const baslikAd = esc(bas(stop.ad || t("common.stop")));
    const mesafeYazi = S.ben && stop.lat ? ` · ${metre(Core.mesafe(S.ben, stop))}` : "";
    const favStop = isFavStop(stop);
    const favLabel = favStop ? t("modal.favStopRemove") : t("modal.favStopAdd");
    const hasMap = Number.isFinite(stop.lat) && Number.isFinite(stop.lon);
    const mapHTML = hasMap ? `<div id="stopContextMap" role="region" aria-label="${esc(t("appearance.stopMap"))}"></div>` : "";
    const mapAfterDepartures = S.appearance?.theme === "b";
    const subtitle = stop.kod ? t("common.stopCode", { kod: stop.kod }) : (stop.alt || t("modal.stopBoard"));
    const initialDirObj = getDirectionForStop(stop, S);
    const stopForMap = initialDirObj && stop.yonAci == null ? { ...stop, ...initialDirObj } : stop;
    const initialDirLabel = formatStopDirection(initialDirObj || stop);

    renderBox(`
      <div class="modal-baslik">
        <div style="min-width:0;flex:1">
          <h3 id="modalBaslik">${baslikAd}</h3>
          <div id="modalDurakYon" class="stop-detail-dir"${initialDirLabel ? "" : " hidden"}>${initialDirLabel ? `<span class="stop-dir-arrow" aria-hidden="true">→</span><span>${esc(initialDirLabel)}</span>` : ""}</div>
          <div class="alt">${esc(subtitle)}${mesafeYazi}</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          <button type="button" class="btn kucuk ${favStop ? "birincil" : ""}" id="favDurakBtn" title="${esc(favLabel)}" aria-label="${esc(favLabel)}" aria-pressed="${favStop ? "true" : "false"}">
            ${iconSvg(favStop ? "starFill" : "star", 15)}
          </button>
          <button type="button" class="btn ikon" data-modal-kapat aria-label="${esc(t("common.close"))}">${iconSvg("close", 18)}</button>
        </div>
      </div>
      <div id="durakKlasorBar" class="klasor-durak-serit" ${favStop ? "" : "hidden"}></div>
      <div class="stop-content">
        ${mapAfterDepartures ? "" : mapHTML}
        <div id="modalGovde">
          <div class="skeleton skeleton-kart"></div>
          <div class="skeleton skeleton-kart"></div>
        </div>
        ${mapAfterDepartures ? mapHTML : ""}
      </div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button type="button" class="btn" style="flex:1" data-durak-rota="nereden">${iconSvg("rota", 16)} ${esc(t("modal.routeFrom"))}</button>
        <button type="button" class="btn birincil" style="flex:1" data-durak-rota="nereye">${iconSvg("konum", 16)} ${esc(t("modal.routeTo"))}</button>
      </div>
    `, { kind: "stop" });
    const stopMap = document.querySelector("#stopContextMap");
    if (stopMap) disposeStopMap = mc.mountStopMap?.(stopMap, stopForMap);

    function updateModalDirection(dirObj) {
      const dirEl = document.querySelector("#modalDurakYon");
      if (!dirEl) return;
      const label = formatStopDirection(dirObj);
      if (label) {
        dirEl.innerHTML = `<span class="stop-dir-arrow" aria-hidden="true">→</span><span>${esc(label)}</span>`;
        dirEl.removeAttribute("hidden");
      } else {
        dirEl.innerHTML = "";
        dirEl.setAttribute("hidden", "");
      }
    }

    function renderStopFoldersBar(focusSelector) {
      const bar = document.querySelector("#durakKlasorBar");
      if (!bar) return;
      const favIdx = findFavStopIndex(stop);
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
        <div class="alt" style="justify-content:space-between;width:100%">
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
        <div id="durakKlasorHata" class="alt" role="alert" style="color:var(--hata)" hidden></div>`;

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
            if (callbacks.sayfa?.()?.tur === "yakin") callbacks.panelYenile?.();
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

    renderStopFoldersBar();

    const widgetVehicles = callbacks.onWidgetStopEtas ? [] : null;
    let widgetGps;
    let widgetSchedule;
    function publishWidgetEtas() {
      if (!widgetVehicles) return;
      void callbacks.onWidgetStopEtas(normalizeStopForFavorites(stop), [widgetGps, widgetSchedule]);
    }

    const favBtn = document.querySelector("#favDurakBtn");
    favBtn?.addEventListener("click", async () => {
      S.favoriDuraklar = S.favoriDuraklar || [];
      const idx = findFavStopIndex(stop);
      if (idx >= 0) S.favoriDuraklar.splice(idx, 1);
      else S.favoriDuraklar.unshift(normalizeStopForFavorites(stop));
      S.favoriteFolders = favoriteFoldersFor(S);
      const saved = await KV.set("favoriDuraklar", S.favoriDuraklar);
      if (saved && idx < 0) publishWidgetEtas();
      const nowFav = idx < 0;
      const nextLabel = nowFav ? t("modal.favStopRemove") : t("modal.favStopAdd");
      favBtn.classList.toggle("birincil", nowFav);
      favBtn.setAttribute("aria-pressed", nowFav ? "true" : "false");
      favBtn.setAttribute("aria-label", nextLabel);
      favBtn.title = nextLabel;
      favBtn.innerHTML = iconSvg(nowFav ? "starFill" : "star", 15);
      renderStopFoldersBar();
      if (callbacks.sayfa?.()?.tur === "yakin") callbacks.panelYenile?.();
    });

    const box = modalEl();
    box?.querySelectorAll?.("[data-durak-rota]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const alan = btn.dataset.durakRota;
        const yer = {
          ad: bas(stop.ad),
          alt: stop.kod ? t("common.stopCode", { kod: stop.kod }) : t("common.stop"),
          lat: stop.lat,
          lon: stop.lon,
          tur: stop.tur || "durak",
          durak: true,
          kod: stop.kod,
        };
        close();
        callbacks.setRoutePlace?.(alan, yer);
      });
    });

    const govde = document.querySelector("#modalGovde");
    if (!govde) return;
    const seq = ++boardOpenSeq;
    const isStale = () => seq !== boardOpenSeq || document.querySelector("#modalGovde") !== govde;

    function detectStopMode(st) {
      if (st?.tur === "tram") return "rayli";
      if (st?.tur === "rayli" || st?.tur === "marmaray" || st?.tur === "vapur" || st?.tur === "otobus" || st?.tur === "minibus") return st.tur;
      const rawId = String(st?.stopId || st?.id || "");
      if (rawId.startsWith("mr:")) return "marmaray";
      if (rawId.startsWith("metro:")) return "rayli";
      if (rawId.startsWith("mb:")) return "minibus";
      return "otobus";
    }

    function renderPassingLinesHTML(lines) {
      if (!lines?.length) return "";
      return `
        <div class="stop-section">
          <h4 class="departures-title">${esc(t("modal.passingLines"))}</h4>
          <div class="stop-passing-lines" role="list" aria-label="${esc(t("modal.passingLines"))}">
            ${lines
              .slice(0, 20)
              .map(
                (hat) =>
                  `<button type="button" class="rozet tik stop-line-chip" role="listitem" data-modal-hat-chip="${esc(hat)}" style="${accessibleBadgeStyle(renkKod(hat))}">${esc(hat)}</button>`
              )
              .join("")}
            ${lines.length > 20 ? `<span class="rozet soluk">+${lines.length - 20}</span>` : ""}
          </div>
        </div>`;
    }

    function renderAnnouncementsHTML(items) {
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
                <div style="min-width:0;flex:1">
                  <div class="bas" style="font-size:13px">
                    ${a.hat ? `<span class="rozet" style="${accessibleBadgeStyle(renkKod(a.hat))}">${esc(a.hat)}</span>` : ""}
                    ${a.saat ? `<span class="alt">${esc(a.saat)}</span>` : ""}
                  </div>
                  <div class="alt" style="color:var(--yazi);margin-top:2px">${esc(a.mesaj)}</div>
                </div>
              </div>`
              )
              .join("")}
          </div>
        </div>`;
    }

    function bindModalNavigation(rootEl) {
      rootEl.querySelectorAll("[data-modal-hat]").forEach((row) => {
        row.addEventListener("click", () => {
          const hat = row.dataset.modalHat;
          const kapino = row.dataset.modalArac;
          close();
          if (kapino) mc.aracOdakla(hat, kapino);
          else if (row.dataset.modalVhatUrl) callbacks.git?.({ tur: "vhat", url: row.dataset.modalVhatUrl });
          else if (row.hasAttribute("data-modal-ferry")) callbacks.git?.({ tur: "vapur" });
          else callbacks.git?.({ tur: "hat", hat });
        });
      });
      rootEl.querySelectorAll("[data-modal-hat-chip]").forEach((chip) => {
        chip.addEventListener("click", () => {
          const hat = chip.dataset.modalHatChip;
          if (!hat) return;
          close();
          callbacks.git?.({ tur: "hat", hat });
        });
      });
      rootEl.querySelectorAll("[data-modal-ist]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const rawId = btn.dataset.modalIst;
          if (!rawId) return;
          close();
          callbacks.git?.({ tur: "ist", id: rawId.startsWith("mr:") ? rawId : Number(rawId) });
        });
      });
      rootEl.querySelectorAll("[data-modal-vhat]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const url = btn.dataset.modalVhat;
          if (!url) return;
          close();
          callbacks.git?.({ tur: "vhat", url });
        });
      });
    }

    async function renderRailBoard() {
      const [hatlar, istasyonlar, durum] = await Promise.all([
        API.metro.hatlar().catch(() => []),
        API.metro.istasyonlar().catch(() => []),
        API.metro.durum().catch(() => []),
      ]);
      const rawMetroId = stop.id != null ? Number(stop.id) : String(stop.stopId || "").startsWith("metro:") ? Number(String(stop.stopId).slice(6)) : NaN;
      const station =
        istasyonlar.find((s) => s.id === rawMetroId) ||
        istasyonlar.find((s) => normalizeSearchText(s.ad) === normalizeSearchText(stop.ad) && (!stop.hat || s.hat === stop.hat)) ||
        (Core.gecerliKonum(stop) ? istasyonlar.find((s) => Core.mesafe(s, stop) < 120) : null);
      const hat = station ? hatlar.find((h) => h.id === station.hatId) : null;
      if (!station || !hat) {
        govde.innerHTML = `<div class="bos">${esc(t("rail.stationDataError"))}</div>`;
        return;
      }
      updateModalDirection(inferRailStationDirection(station, istasyonlar));

      const yonler = await API.metro.yonler(station.hatId).catch(() => []);
      const timesPerDir = await Promise.all(
        yonler.map((y) =>
          API.metro.saatler(station.id, station.hatId, y.id).then(
            (res) => ({ y, res }),
            (err) => ({ y, err })
          )
        )
      );
      if (document.querySelector("#modalGovde") !== govde) return;

      const lineAlerts = (durum || [])
        .filter((d) => d.hatId === hat.id || d.hat === hat.ad)
        .map((d) => ({ hat: hat.ad, mesaj: d.metin, saat: d.saat || "" }));
      const transfers = istasyonlar.filter((x) => x.hatId !== station.hatId && Core.mesafe(x, station) < 250);
      const hatMap = new Map(hatlar.map((h) => [h.id, h]));

      let html = `
        <div class="stop-passing-lines" style="margin-bottom:8px">
          <span class="rozet" style="${accessibleBadgeStyle(hat.renk)}">${iconSvg("metro", 13)} ${esc(hat.ad)}</span>
          ${hat.ilk && hat.son ? `<span class="alt">${esc(t("rail.firstLast", { first: hat.ilk, last: hat.son }))}</span>` : ""}
        </div>`;
      html += renderAnnouncementsHTML(lineAlerts);

      if (timesPerDir.length) {
        html += `<div class="liste">`;
        for (const { y, res, err } of timesPerDir) {
          const dest = (res?.hedef || y.ad.split("->").pop() || y.ad).trim();
          html += `<div class="kart"><div class="bas">→ ${esc(t("rail.dirTo", { dest }))}</div>`;
          if (err) {
            html += `<div class="alt">${esc(hataMesaji(err))}</div>`;
          } else if (!res?.saatler?.length) {
            html += `<div class="alt">${esc(t("rail.noUpcoming"))}</div>`;
          } else {
            const first = res.saatler[0];
            const rem = Zaman.kalan(first);
            html += `<div class="alt">${esc(t("rail.nextTrain"))} <b style="color:var(--yazi)">${esc(first)}</b>${rem != null ? ` · ${esc(Zaman.kalanYazi(rem))} ${esc(t("bus.later"))}` : ""}</div>`;
            html += `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">${res.saatler
              .slice(0, 8)
              .map((tm, i) => `<span class="sure ${i === 0 ? "yakin" : "tarife"}">${esc(tm)}</span>`)
              .join("")}</div>`;
          }
          html += `</div>`;
        }
        html += `</div>`;
      } else {
        html += `<div class="bos">${esc(t("modal.noDepartures"))}</div>`;
      }

      if (transfers.length) {
        html += `<div class="stop-section"><h4 class="departures-title">${esc(t("rail.transfers"))}</h4><div class="stop-passing-lines">${transfers
          .map((x) => {
            const th = hatMap.get(x.hatId);
            return `<button type="button" class="rozet tik stop-line-chip" data-modal-ist="${esc(x.id)}" style="${accessibleBadgeStyle(th?.renk || "#333333")}">${esc(x.hat)} · ${esc(x.ad)}</button>`;
          })
          .join("")}</div></div>`;
      }

      html += `<div style="margin-top:10px"><button type="button" class="btn kucuk" data-modal-ist="${esc(station.id)}">${esc(t("modal.fullStationSchedule"))} ›</button></div>`;
      govde.innerHTML = html;
      bindModalNavigation(govde);
    }

    async function renderMarmarayBoard() {
      const [mrIst, metroIst, metroHat] = await Promise.all([
        typeof API.marmaray?.istasyonlar === "function" ? API.marmaray.istasyonlar().catch(() => []) : Promise.resolve(API.marmaray?.istasyonlar || []),
        API.metro.istasyonlar().catch(() => []),
        API.metro.hatlar().catch(() => []),
      ]);
      if (document.querySelector("#modalGovde") !== govde) return;
      const rawName = String(stop.id || stop.stopId || "").startsWith("mr:") ? String(stop.id || stop.stopId).slice(3) : stop.ad;
      let idx = Number.isInteger(stop.idx) ? stop.idx : mrIst.findIndex((s) => normalizeSearchText(s.ad) === normalizeSearchText(rawName));
      if (idx < 0 && Core.gecerliKonum(stop)) {
        const nearest = Core.enYakinIndex(mrIst, stop);
        if (nearest.index >= 0 && nearest.metre < 300) idx = nearest.index;
      }
      const station = mrIst[idx];
      if (!station) {
        govde.innerHTML = `<div class="bos">${esc(t("rail.stationNotFoundDesc"))}</div>`;
        return;
      }
      updateModalDirection(inferMarmarayStationDirection({ ...station, idx }, mrIst));

      const dirs = typeof API.marmaray?.saatler === "function" ? API.marmaray.saatler(idx) : [];
      const hatMap = new Map((metroHat || []).map((h) => [h.id, h]));
      const transfers = (metroIst || []).filter((x) => Core.mesafe(x, station) < 350);

      let html = `
        <div class="stop-passing-lines" style="margin-bottom:8px">
          <span class="rozet marmaray">${iconSvg("marmaray", 13)} MR</span>
          <span class="alt">${esc(t("rail.marmarayMeta"))}</span>
        </div>
        <div class="liste">`;
      for (const dir of dirs) {
        if (!dir.saatler?.length) continue;
        const first = dir.saatler[0];
        const rem = Zaman.kalan(first);
        html += `
          <div class="kart">
            <div class="bas">→ ${esc(t("rail.dirTo", { dest: dir.hedef }))}</div>
            <div class="alt">${esc(t("rail.nextTrain"))} <b style="color:var(--yazi)">${esc(first)}</b>${rem != null ? ` · ${esc(Zaman.kalanYazi(rem))} ${esc(t("bus.later"))}` : ""}</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">
              ${dir.saatler.slice(0, 8).map((tm, i) => `<span class="sure ${i === 0 ? "yakin" : "tarife"}">${esc(tm)}</span>`).join("")}
            </div>
          </div>`;
      }
      html += `</div>`;

      if (transfers.length) {
        html += `<div class="stop-section"><h4 class="departures-title">${esc(t("rail.transfers"))}</h4><div class="stop-passing-lines">${transfers
          .map((x) => {
            const th = hatMap.get(x.hatId);
            return `<button type="button" class="rozet tik stop-line-chip" data-modal-ist="${esc(x.id)}" style="${accessibleBadgeStyle(th?.renk || "#333333")}">${esc(x.hat)} · ${esc(x.ad)}</button>`;
          })
          .join("")}</div></div>`;
      }

      html += `<div style="margin-top:10px"><button type="button" class="btn kucuk" data-modal-ist="mr:${esc(station.ad)}">${esc(t("modal.fullStationSchedule"))} ›</button></div>`;
      govde.innerHTML = html;
      bindModalNavigation(govde);
    }

    async function renderFerryBoard() {
      updateModalDirection(inferFerryPierDirection(stop));
      const simdi = Zaman.simdi();
      const pierNorm = normalizeSearchText(String(stop.ad || "").replace(/\b(iskelesi|iskele|pier)\b/gi, ""));
      const [hatlar, trTimes] = await Promise.all([
        API.vapur?.hatlar ? API.vapur.hatlar().catch(() => []) : Promise.resolve([]),
        stop.stopId && typeof API.transitous?.durakSaatleri === "function"
          ? API.transitous.durakSaatleri(stop.stopId).catch(() => [])
          : Promise.resolve([]),
      ]);
      if (document.querySelector("#modalGovde") !== govde) return;

      const matchedLines = pierNorm
        ? (hatlar || []).filter((h) => normalizeSearchText(h.ad).includes(pierNorm))
        : [];
      const kalkislar = [];

      // Transitous ferry departures if available
      for (const item of trTimes || []) {
        const isoRaw = item.kalkisISO || item.iso;
        let dk = item.zaman ? Zaman.dk(item.zaman) : null;
        if (dk == null && isoRaw) {
          const parsed = new Date(isoRaw).getTime();
          if (Number.isFinite(parsed)) dk = Math.round((parsed - Date.now()) / 60000 + simdi);
        }
        const kalan = dk != null ? dk - simdi : item.kalanDk;
        if (kalan != null && kalan >= -1 && kalan <= 240) {
          const kalanDk = Math.max(0, Math.round(kalan));
          kalkislar.push({
            hat: item.hat || t("nav.vapur"),
            yon: item.yon || "",
            kalan: kalanDk,
            saatStr: dk != null ? saat(dk) : "",
            canli: Boolean(item.canli),
            scheduled: !item.canli,
            ferry: true,
            eta: { dakika: kalanDk },
            renk: "var(--mod-vapur)",
          });
        }
      }

      // Şehir Hatları schedules for up to 5 matched lines
      const schedulePairs = await Promise.all(
        matchedLines.slice(0, 5).map(async (line) => ({
          line,
          tablolar: await API.vapur.tarife(line.url).catch(() => []),
        }))
      );
      if (document.querySelector("#modalGovde") !== govde) return;

      for (const { line, tablolar } of schedulePairs) {
        for (const tbl of tablolar || []) {
          if (!Plan.tabloGunUygun(tbl.not)) continue;
          const headerText = normalizeSearchText(tbl.baslik || "");
          // Find column matching this pier if available, else check first column when heading starts with this pier
          const colHeaders = tbl.basliklar?.[tbl.basliklar.length - 1] || [];
          let colIdx = colHeaders.findIndex((c) => pierNorm && normalizeSearchText(c).includes(pierNorm));
          if (colIdx < 0 && pierNorm && headerText.startsWith(pierNorm)) colIdx = 0;
          if (colIdx < 0) continue;
          const yok = Plan.bugunYapilmayanIsaretler(tbl.not);
          let foundForTable = 0;
          for (const row of tbl.satirlar || []) {
            if (Plan.satirYok(row, yok)) continue;
            const cell = row[colIdx];
            const dk = Zaman.dk(cell);
            if (dk == null || dk < simdi || dk > simdi + 240) continue;
            const kalanDk = Math.max(0, Math.round(dk - simdi));
            kalkislar.push({
              hat: bas(line.ad),
              yon: bas(tbl.baslik || line.ad),
              kalan: kalanDk,
              saatStr: saat(dk),
              canli: false,
              scheduled: true,
              ferry: true,
              vhatUrl: line.url,
              eta: { dakika: kalanDk },
              renk: "var(--mod-vapur)",
            });
            if (++foundForTable >= 3) break;
          }
        }
      }

      kalkislar.sort((a, b) => (a.kalan ?? Infinity) - (b.kalan ?? Infinity));
      const tekil = [];
      const gor = new Set();
      for (const k of kalkislar) {
        const key = `${k.yon || k.hat}|${k.saatStr}`;
        if (gor.has(key)) continue;
        gor.add(key);
        tekil.push(k);
      }

      let html = "";
      if (tekil.length) {
        html += `<div class="liste">${renderStopBoardRowHTML(tekil[0], true)}
          ${tekil.length > 1 ? `<h4 class="departures-title">${esc(t("appearance.departures"))}</h4>` : ""}
          ${tekil.slice(1, 12).map((dep) => renderStopBoardRowHTML(dep)).join("")}</div>`;
      } else {
        html += `<div class="bos">${esc(t("modal.noDepartures"))}</div>`;
      }

      if (matchedLines.length) {
        html += `
          <div class="stop-section">
            <h4 class="departures-title">${esc(t("modal.ferryLinesFromPier"))}</h4>
            <div class="liste">
              ${matchedLines
                .slice(0, 8)
                .map(
                  (line) => `
                <div class="kart satir tik" role="button" tabindex="0" data-modal-vhat="${esc(line.url)}">
                  <div class="kart-sol">
                    <div class="bas"><span class="rozet vapur">${iconSvg("vapur", 13)} ${esc(t("nav.vapur"))}</span> <span>${esc(bas(line.ad))}</span></div>
                    <div class="alt">${esc(line.grup || "")}</div>
                  </div>
                  <div class="kart-sag">${iconSvg("chevronRight", 16)}</div>
                </div>`
                )
                .join("")}
            </div>
          </div>`;
      }

      govde.innerHTML = html;
      bindModalNavigation(govde);
    }

    async function renderMinibusBoard() {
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
        <div class="stop-passing-lines" style="margin-bottom:8px">
          <span class="rozet" style="${accessibleBadgeStyle("var(--mod-aktarma)")}">${iconSvg("otobus", 13)} ${esc(t("discovery.minibusLabel"))}</span>
        </div>
        <div class="bos">${esc(t("modal.minibusNoLive"))}</div>`;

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

    try {
      const mode = detectStopMode(stop);
      if (mode === "rayli") {
        await renderRailBoard();
        return;
      }
      if (mode === "marmaray") {
        await renderMarmarayBoard();
        return;
      }
      if (mode === "vapur") {
        await renderFerryBoard();
        return;
      }
      if (mode === "minibus") {
        await renderMinibusBoard();
        return;
      }

      const kalkislar = [];
      const simdi = Zaman.simdi();

      // Ensure stop-to-line & direction catalog is loaded when needed
      let iettCatalog = null;
      if (stop.kod && ((!stop.hatlar?.length && !S.stopLinesIndex) || (!initialDirLabel && !S.stopDirectionsIndex))) {
        iettCatalog = await loadIettStopCatalog(S);
        if (!isStale()) {
          const catalogDir = getDirectionForStop(stop, S, iettCatalog);
          if (catalogDir) updateModalDirection(catalogDir);
        }
      }

      const trStopId = stop.stopId || stop.id;
      const validTrId = trStopId && !String(trStopId).startsWith("metro:") && !String(trStopId).startsWith("mr:") ? trStopId : "";

      const [trTimes, duyurular] = await Promise.all([
        validTrId && typeof API.transitous?.durakSaatleri === "function"
          ? API.transitous.durakSaatleri(validTrId).catch(() => [])
          : Promise.resolve([]),
        API.iett?.duyurular ? API.iett.duyurular().catch(() => []) : Promise.resolve([]),
      ]);

      // 1) Transitous stop times if available (scheduled + RT)
      const hatlar = new Set(getLinesForStop(stop, S, iettCatalog));
      if (widgetVehicles && trTimes.length) widgetSchedule = nextWidgetScheduledEta(trTimes, Date.now());
      for (const item of trTimes || []) {
        const lineName = item.hat || item.routeShortName || "";
        if (lineName && item.mod !== "FERRY") hatlar.add(lineName);
        const isoRaw = item.kalkisISO || item.iso || item.scheduledTime || item.realTimeDeparture;
        let dk = item.zaman ? Zaman.dk(item.zaman) : null;
        if (dk == null && isoRaw) {
          const parsed = new Date(isoRaw).getTime();
          if (isFinite(parsed)) dk = Math.round((parsed - Date.now()) / 60000 + simdi);
        }
        const kalan = dk != null ? dk - simdi : item.kalanDk;
        if (kalan != null && kalan >= -1 && kalan <= 180) {
          const isRealTime = Boolean(item.canli || item.realTime);
          const kalanDk = Math.max(0, Math.round(kalan));
          kalkislar.push({
            hat: lineName || "?",
            yon: item.yon || item.headsign || "",
            kalan: kalanDk,
            saatStr: dk != null ? saat(dk) : "",
            canli: isRealTime,
            scheduled: !isRealTime,
            ferry: item.mod === "FERRY",
            eta: { dakika: kalanDk },
            renk: item.mod === "FERRY" ? "var(--mod-vapur)" : renkKod(lineName),
          });
        }
      }

      // 2) Live IETT approaching buses (prioritize favorite lines first, query up to 6 lines)
      const favSet = new Set(S.favoriler || []);
      const allPassingLines = [...hatlar];
      const prioritizedLines = [
        ...allPassingLines.filter((h) => favSet.has(h)),
        ...allPassingLines.filter((h) => !favSet.has(h)),
      ].slice(0, 6);

      await Promise.all(
        prioritizedLines.map(async (hat) => {
          try {
            const v = await mc.hatHazirla(hat);
            if (!v.zaman || Date.now() - v.zaman > 20e3) {
              mc.konumIsle(hat, await API.iett.konum(hat));
            }
            for (const [yon, liste] of Object.entries(v.duraklar || {})) {
              const i = stop.kod
                ? liste.findIndex((d) => String(d.kod) === String(stop.kod))
                : Core.enYakinIndex(liste, stop).metre < 120
                ? Core.enYakinIndex(liste, stop).index
                : -1;
              if (i < 0) continue;
              const gel = mc.yaklasanOtobusler(hat, yon, i).slice(0, 2);
              widgetVehicles?.push(...gel);
              for (const g of gel) {
                const dakika = Number.isFinite(g.t?.dakika) ? g.t.dakika : null;
                kalkislar.push({
                  hat,
                  yon: bas(liste[liste.length - 1]?.ad || g.bus?.yonAdi || ""),
                  kalan: dakika,
                  saatStr: dakika != null ? saat(simdi + dakika) : "",
                  canli: false,
                  scheduled: false,
                  eta: g.t || null,
                  busZaman: g.bus?.zaman ?? null,
                  kapino: g.bus?.kapino || "",
                  renk: v.renk || renkKod(hat),
                });
              }
            }
          } catch {
            // ignore line error
          }
        })
      );

      if (isStale()) return;
      if (widgetVehicles) widgetGps = nextWidgetGpsEta(widgetVehicles, Date.now());
      publishWidgetEtas();

      kalkislar.sort((a, b) => (a.kalan ?? Infinity) - (b.kalan ?? Infinity));
      const tekil = [];
      const gor = new Set();
      for (const k of kalkislar) {
        const key = `${k.hat}|${k.kapino || k.saatStr}`;
        if (gor.has(key)) continue;
        gor.add(key);
        tekil.push(k);
      }

      const stopAlerts = filterStopAnnouncements(duyurular, stop, allPassingLines);
      const departuresHTML = tekil.length
        ? `<div class="liste">${renderStopBoardRowHTML(tekil[0], true)}
            ${tekil.length > 1 ? `<h4 class="departures-title">${esc(t("appearance.departures"))}</h4>` : ""}
            ${tekil.slice(1, 15).map((departure) => renderStopBoardRowHTML(departure)).join("")}</div>`
        : `<div class="bos">${esc(t("modal.noDepartures"))}</div>`;

      govde.innerHTML = departuresHTML + renderPassingLinesHTML(allPassingLines) + renderAnnouncementsHTML(stopAlerts);
      bindModalNavigation(govde);
    } catch (e) {
      if (govde) govde.innerHTML = `<div class="duyuru hata"><span class="duyuru-ikon">${iconSvg("alert", 18)}</span><span>${esc(hataMesaji(e))}</span></div>`;
    }
  }

  // ---------------- 2) İSPARK Detay ----------------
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
        <div class="bas" style="justify-content:space-between">
          <span>${esc(t("modal.isparkEmpty"))}</span>
          <span class="sure ${bosOran > 0.3 ? "yakin" : ""}">${esc(t("modal.isparkSpaces", { empty: bos, cap: park.kapasite || "–" }))}</span>
        </div>
        <div class="doluluk-bar"><span style="width:${doluOran}%;background:${barRenk}"></span></div>
        <div class="alt" style="justify-content:space-between;margin-top:4px">
          <span>${esc(t("modal.isparkOccupancy", { pct: doluOran }))}</span>
          <span>${esc(park.isOpen ? t("modal.isparkOpen") : t("modal.isparkClosed"))}</span>
        </div>
      </div>
      <div class="kart">
        <div class="alt">${iconSvg("clock", 14)} ${esc(t("modal.isparkHours"))}: <b style="color:var(--yazi)">${esc(park.saatler || t("modal.ispark24h"))}</b></div>
        ${park.ucretsizDk ? `<div class="alt">${esc(t("modal.isparkFree"))}: <b style="color:var(--yazi)">${esc(t("modal.isparkFirstMin", { n: park.ucretsizDk }))}</b></div>` : ""}
      </div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button type="button" class="btn birincil" style="flex:1" id="isparkRotaBtn">${iconSvg("rota", 16)} ${esc(t("modal.isparkRoute"))}</button>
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

  // ---------------- 2b) Favori Klasörleri Yönetimi ----------------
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
        : `<div class="bos">${esc(t("favorites.noFolders"))}</div>`;

      renderBox(
        `
        <div class="modal-baslik">
          <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1">
            ${backBtn}
            <h3 id="modalBaslik">${iconSvg("folder", 18)} ${esc(t("favorites.manageFolders"))}</h3>
          </div>
          <button type="button" class="btn ikon" data-modal-kapat aria-label="${esc(t("common.close"))}">${iconSvg("close", 18)}</button>
        </div>

        ${statusMsg ? `<div class="duyuru bilgi" id="klasorDurum" role="status" aria-live="polite"><span class="duyuru-ikon">${iconSvg("check", 16)}</span><span>${esc(statusMsg)}</span></div>` : '<div id="klasorDurum" class="sr-only" role="status" aria-live="polite"></div>'}
        ${errorMsg ? `<div class="duyuru hata" id="klasorHata" role="alert"><span class="duyuru-ikon">${iconSvg("alert", 16)}</span><span>${esc(errorMsg)}</span></div>` : ""}

        <div class="kart" style="margin-bottom:12px">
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

  // ---------------- 3) Görünüm & Ayarlar ----------------
  function renderHealthRows(health, gmaps) {
    const providers = [
      { key: "iett", label: "İETT" },
      { key: "metro", label: "Metro İstanbul" },
      { key: "tkm", label: "İBB Trafik (TKM)" },
      { key: "vapur", label: "Şehir Hatları / Vapur" },
      { key: "ispark", label: "İSPARK" },
      { key: "transitous", label: "Transitous / MOTIS" },
      { key: "sse", label: "SSE Live Stream" },
    ];

    const badge = (status) => {
      if (status === "ok" || status === "healthy" || status === true) {
        return `<span class="durum-rozet iyi">${esc(t("settings.statusOk"))}</span>`;
      }
      if (status === "degraded" || status === "warn" || status === "fallback") {
        return `<span class="durum-rozet uyari">${esc(t("settings.statusWarn"))}</span>`;
      }
      if (status === "unconfigured") {
        return `<span class="durum-rozet soluk">${esc(t("settings.statusUnconfigured"))}</span>`;
      }
      return `<span class="durum-rozet hata">${esc(t("settings.statusDown"))}</span>`;
    };

    const rows = providers.map((p) => {
      const info = health?.[p.key] || health?.providers?.[p.key];
      const st = info?.status ?? (info?.ok === true ? "ok" : info?.ok === false ? "down" : "ok");
      const lat = info?.latencyMs != null ? `<span class="alt">${Math.round(info.latencyMs)} ms</span>` : "";
      return `<div class="saglik-satir"><span>${esc(p.label)}</span><span style="display:flex;align-items:center;gap:6px">${lat}${badge(st)}</span></div>`;
    });

    const gmStatus = gmaps?.available ? "ok" : gmaps?.configured === false ? "unconfigured" : "down";
    rows.push(`<div class="saglik-satir"><span>Google Maps Platform</span><span>${badge(gmStatus)}</span></div>`);
    return rows.join("");
  }

  function renderOpenDataLayerStatusHTML(summary, loading = false) {
    if (loading) {
      return `<div class="katman-durum"><span class="durum-rozet soluk">${esc(t("settings.layerLoading"))}</span></div>`;
    }
    if (!summary || !summary.loaded) {
      return "";
    }
    if (summary.isSourceError) {
      return `<div class="katman-durum" role="status"><span class="durum-rozet hata">${esc(t("settings.layerSourceError"))}</span></div>`;
    }
    if (summary.isMissing) {
      return `<div class="katman-durum" role="status"><span class="durum-rozet hata">${esc(t("settings.layerMissing"))}</span></div>`;
    }
    const parts = [];
    if (summary.isStale) {
      parts.push(`<span class="durum-rozet uyari">${esc(t("settings.layerStaleWarn", { date: summary.updatedDate || "?" }))}</span>`);
      parts.push(`<span>${esc(t("settings.layerCountOnly", { n: summary.count }))}</span>`);
    } else {
      const countLabel = summary.updatedDate
        ? t("settings.layerCountDate", { n: summary.count, date: summary.updatedDate })
        : t("settings.layerCountOnly", { n: summary.count });
      parts.push(`<span class="durum-rozet iyi">${esc(countLabel)}</span>`);
    }
    const mobileNote =
      summary.kind === "wifi" && summary.mobileExcludedCount > 0
        ? `<div class="alt">${esc(t("settings.layerWifiMobileNote", { n: summary.mobileExcludedCount }))}</div>`
        : "";
    return `<div class="katman-durum" role="status">${parts.join("")}</div>${mobileNote}`;
  }

  function pilotLayersLabel() {
    const trigger = typeof document !== "undefined" ? document.querySelector?.("[data-pilot-open-toggle]") : null;
    return (trigger?.textContent || "").trim() || "Pilot Katmanlar";
  }

  function openSettings(options = {}) {
    const tema = S.theme || "system";
    const stil = S.mapStyle || "standart";
    const proxy = S.proxyUrl || "";
    const lang = getLang();
    const counts = backupCounts(S);
    const dolumAktif = Boolean(S.dolum);
    const wifiAktif = Boolean(S.wifi);
    const dolumSummary = typeof mc?.getDolumDurum === "function" ? mc.getDolumDurum() : summarizeOpenDataLayer("dolum", null);
    const wifiSummary = typeof mc?.getWifiDurum === "function" ? mc.getWifiDurum() : summarizeOpenDataLayer("wifi", null);

    renderBox(
      `
      <div class="modal-baslik">
        <h3 id="modalBaslik">${iconSvg("settings", 18)} ${esc(t("settings.title"))}</h3>
        <button type="button" class="btn ikon" data-modal-kapat aria-label="${esc(t("common.close"))}">${iconSvg("close", 18)}</button>
      </div>

      ${places ? `<div class="places-shortcuts">
        <button type="button" class="btn" id="settingsAccount">${esc(t(callbacks.savedPlaces.hasSession ? "account.title" : "account.open"))}</button>
        <button type="button" class="btn" id="settingsPlaces">${esc(t("places.title"))}</button>
      </div>` : ""}

      <fieldset class="appearance-options settings-appearance">
        <legend>${esc(t("appearance.title"))}</legend>
        ${appearanceOptions("settings-theme", S.appearance?.theme || "a")}
      </fieldset>

      <div class="baslik-satir"><h3>${esc(t("appearance.colorMode"))}</h3></div>
      <div class="segment" id="temaSegment" role="group" aria-label="${esc(t("appearance.colorMode"))}">
        <button type="button" data-tema="system" class="${tema === "system" ? "aktif" : ""}" aria-pressed="${tema === "system" ? "true" : "false"}">${esc(t("settings.themeSystem"))}</button>
        <button type="button" data-tema="light" class="${tema === "light" ? "aktif" : ""}" aria-pressed="${tema === "light" ? "true" : "false"}">${iconSvg("sun", 15)} ${esc(t("settings.themeLight"))}</button>
        <button type="button" data-tema="dark" class="${tema === "dark" ? "aktif" : ""}" aria-pressed="${tema === "dark" ? "true" : "false"}">${iconSvg("moon", 15)} ${esc(t("settings.themeDark"))}</button>
      </div>

      <div class="baslik-satir"><h3>${esc(t("settings.language"))}</h3></div>
      <div class="segment" id="langSegment" role="group" aria-label="${esc(t("settings.language"))}">
        <button type="button" data-lang="tr" class="${lang === "tr" ? "aktif" : ""}" aria-pressed="${lang === "tr" ? "true" : "false"}">Türkçe</button>
        <button type="button" data-lang="en" class="${lang === "en" ? "aktif" : ""}" aria-pressed="${lang === "en" ? "true" : "false"}">English</button>
      </div>

      <div class="baslik-satir"><h3>${esc(t("settings.mapStyle"))}</h3></div>
      <div class="segment" id="haritaStilSegment" role="group" aria-label="${esc(t("settings.mapStyle"))}">
        <button type="button" data-stil="standart" class="${stil === "standart" ? "aktif" : ""}" aria-pressed="${stil === "standart" ? "true" : "false"}">${esc(t("settings.styleStandard"))}</button>
        <button type="button" data-stil="sade" class="${stil === "sade" ? "aktif" : ""}" aria-pressed="${stil === "sade" ? "true" : "false"}">${esc(t("settings.styleClean"))}</button>
        <button type="button" data-stil="osm" class="${stil === "osm" ? "aktif" : ""}" aria-pressed="${stil === "osm" ? "true" : "false"}">${esc(t("settings.styleOsm"))}</button>
      </div>

      <div class="baslik-satir"><h3>${esc(t("settings.mapLayers"))}</h3></div>
      <div class="kart katman-kart" id="acikVeriKatmanKart">
        <div class="katman-satir">
          <div class="katman-bilgi">
            <div class="katman-baslik">${iconSvg("card", 16)} <span>${esc(t("settings.layerDolum"))}</span></div>
            <div class="alt">${esc(t("settings.layerDolumDesc"))}</div>
            <div id="dolumKatmanDurum">${renderOpenDataLayerStatusHTML(dolumSummary)}</div>
          </div>
          <button type="button" class="btn kucuk ${dolumAktif ? "birincil" : ""}" id="katmanDolumBtn" aria-pressed="${dolumAktif ? "true" : "false"}">${esc(dolumAktif ? t("settings.layerOn") : t("settings.layerOff"))}</button>
        </div>
        <div class="katman-satir">
          <div class="katman-bilgi">
            <div class="katman-baslik">${iconSvg("wifi", 16)} <span>${esc(t("settings.layerWifi"))}</span></div>
            <div class="alt">${esc(t("settings.layerWifiDesc"))}</div>
            <div id="wifiKatmanDurum">${renderOpenDataLayerStatusHTML(wifiSummary)}</div>
          </div>
          <button type="button" class="btn kucuk ${wifiAktif ? "birincil" : ""}" id="katmanWifiBtn" aria-pressed="${wifiAktif ? "true" : "false"}">${esc(wifiAktif ? t("settings.layerOn") : t("settings.layerOff"))}</button>
        </div>
        <div class="katman-satir settings-pilot-satir">
          <div class="katman-bilgi">
            <div class="katman-baslik">${iconSvg("katman", 16)} <span>${esc(pilotLayersLabel())}</span></div>
          </div>
          <button type="button" class="btn kucuk" id="katmanPilotBtn" aria-haspopup="dialog">${esc(t("common.open"))}</button>
        </div>
        <div class="katman-atif" id="ibbAcikVeriAtif">${esc(t("settings.layerIbbAttribution"))}</div>
      </div>

      <div class="baslik-satir"><h3>${esc(t("settings.providerHealth"))}</h3></div>
      <div class="kart" id="providerHealthBox" style="margin-bottom:10px">
        ${renderHealthRows(null, null)}
      </div>

      <div class="baslik-satir"><h3>${esc(t("settings.proxy"))}</h3></div>
      <div class="kart" style="margin-bottom:10px">
        <label class="alt" for="proxyInput">${esc(t("settings.proxyHint"))}</label>
        <div style="display:flex;gap:8px">
          <input class="giris" id="proxyInput" type="url" placeholder="https://ornek.pages.dev" value="${esc(proxy)}">
          <button type="button" class="btn" id="proxyKaydetBtn">${esc(t("common.save"))}</button>
        </div>
      </div>

      <div class="baslik-satir">
        <h3>${esc(t("settings.backupTitle"))}</h3>
        <button type="button" class="btn kucuk" id="ayarKlasorYonetBtn">${iconSvg("folder", 14)} ${esc(t("favorites.manageFoldersBtn"))}</button>
      </div>
      <div class="kart yedek-kart" id="favYedekKart">
        <div class="alt">${esc(t("settings.backupDesc"))}</div>
        <div class="alt" id="yedekOzet"><b style="color:var(--yazi)">${esc(t("favorites.backupSummary", counts))}</b></div>
        <div class="yedek-aksiyonlar">
          <button type="button" class="btn birincil" id="favYedekIndirBtn">${iconSvg("download", 15)} ${esc(t("settings.backupExport"))}</button>
          <button type="button" class="btn" id="favYedekIceAktarBtn">${iconSvg("upload", 15)} ${esc(t("settings.backupImport"))}</button>
          <input type="file" id="favYedekDosyaInput" class="sr-only" tabindex="-1" accept=".json,application/json" aria-label="${esc(t("settings.backupFileLabel"))}">
        </div>
        <div id="favYedekDurum" class="yedek-durum" role="status" aria-live="polite"></div>
      </div>

      <button type="button" class="ayar-satir tik" id="cacheTemizleBtn">
        <span class="ayar-bilgi">
          <span class="ayar-baslik">${esc(t("settings.clearCache"))}</span>
          <span class="ayar-alt">${esc(t("settings.clearCacheDesc"))}</span>
        </span>
        <span class="btn kucuk" aria-hidden="true">${iconSvg("refresh", 14)} ${esc(t("common.clear"))}</span>
      </button>

      <div class="kart" style="margin-top:12px">
        <div class="bas">${esc(t("settings.version", { version: appPackage.version.replace(/^(\d+\.\d+)\.0$/, "$1") }))}</div>
        <div class="alt">İETT · Metro İstanbul · TCDD Marmaray · Şehir Hatları · İSPARK · TKM · Transitous</div>
      </div>
    `,
      { ...options, kind: "settings" }
    );

    document.querySelector("#settingsAccount")?.addEventListener("click", () => openAccount(openSettings));
    document.querySelector("#settingsPlaces")?.addEventListener("click", () => places.list(openSettings));
    document.querySelectorAll('input[name="settings-theme"]').forEach((input) => {
      input.addEventListener("change", () => callbacks.selectAppearance?.(input.value));
    });

    // Populate live provider health asynchronously without blocking modal open
    Promise.all([
      typeof DataProvider?.getHealth === "function"
        ? Promise.resolve().then(() => DataProvider.getHealth()).catch(() => null)
        : Promise.resolve(null),
      typeof GoogleMapsService?.checkAvailability === "function" ? GoogleMapsService.checkAvailability().catch(() => null) : Promise.resolve(null),
    ]).then(([health, gmaps]) => {
      const box = document.querySelector("#providerHealthBox");
      if (box) box.innerHTML = renderHealthRows(health, gmaps);
    });

    document.querySelectorAll("#langSegment button").forEach((b) => {
      b.addEventListener("click", () => {
        const nextLang = b.dataset.lang;
        setLang(nextLang);
        KV.set("lang", nextLang);
        mc?.trafikBilgiYaz?.();
        mc?.isparkBilgiYaz?.();
        mc?.dolumBilgiYaz?.();
        mc?.wifiBilgiYaz?.();
        openSettings({ focusSelector: `#langSegment button[data-lang="${nextLang}"]` });
        callbacks.ciz?.(false);
      });
    });

    document.querySelectorAll("#temaSegment button").forEach((b) => {
      b.addEventListener("click", () => {
        callbacks.applyTheme?.(b.dataset.tema);
        document.querySelectorAll("#temaSegment button").forEach((x) => {
          const active = x === b;
          x.classList.toggle("aktif", active);
          x.setAttribute("aria-pressed", active ? "true" : "false");
        });
      });
    });

    document.querySelectorAll("#haritaStilSegment button").forEach((b) => {
      b.addEventListener("click", () => {
        applyMapStyle(S, mc, b.dataset.stil);
        document.querySelectorAll("#haritaStilSegment button").forEach((x) => {
          const active = x === b;
          x.classList.toggle("aktif", active);
          x.setAttribute("aria-pressed", active ? "true" : "false");
        });
      });
    });

    const syncLayerToggleBtn = (btn, active) => {
      if (!btn) return;
      btn.classList.toggle("birincil", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      btn.textContent = active ? t("settings.layerOn") : t("settings.layerOff");
    };

    document.querySelector("#katmanDolumBtn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget || document.querySelector("#katmanDolumBtn");
      const next = !S.dolum;
      resolvedStore.set({ dolum: next });
      KV.set("dolum", next);
      syncLayerToggleBtn(btn, next);
      const statusBox = document.querySelector("#dolumKatmanDurum");
      if (next) {
        if (statusBox) statusBox.innerHTML = renderOpenDataLayerStatusHTML(null, true);
        const summary = typeof mc?.dolumYukle === "function" ? await mc.dolumYukle() : summarizeOpenDataLayer("dolum", null);
        const latestBox = document.querySelector("#dolumKatmanDurum");
        if (latestBox) latestBox.innerHTML = renderOpenDataLayerStatusHTML(summary, false);
      } else {
        mc?.dolumKatmani?.clearLayers?.();
        mc?.dolumBilgiYaz?.();
      }
    });

    // Pilot layers live inside the layers menu (Faz 12): open the floating pilot panel.
    document.querySelector("#katmanPilotBtn")?.addEventListener("click", () => {
      close();
      document.querySelector("[data-pilot-open-toggle]")?.click();
    });

    document.querySelector("#katmanWifiBtn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget || document.querySelector("#katmanWifiBtn");
      const next = !S.wifi;
      resolvedStore.set({ wifi: next });
      KV.set("wifi", next);
      syncLayerToggleBtn(btn, next);
      const statusBox = document.querySelector("#wifiKatmanDurum");
      if (next) {
        if (statusBox) statusBox.innerHTML = renderOpenDataLayerStatusHTML(null, true);
        const summary = typeof mc?.wifiYukle === "function" ? await mc.wifiYukle() : summarizeOpenDataLayer("wifi", null);
        const latestBox = document.querySelector("#wifiKatmanDurum");
        if (latestBox) latestBox.innerHTML = renderOpenDataLayerStatusHTML(summary, false);
      } else {
        mc?.wifiKatmani?.clearLayers?.();
        mc?.wifiBilgiYaz?.();
      }
    });

    document.querySelector("#proxyKaydetBtn")?.addEventListener("click", () => {
      const val = document.querySelector("#proxyInput")?.value.trim() || "";
      saveProxyUrl(S, val);
      const btn = document.querySelector("#proxyKaydetBtn");
      if (btn) btn.textContent = t("common.saved");
    });

    function showBackupStatus(message, tone = "success") {
      const statusEl = document.querySelector("#favYedekDurum");
      if (!statusEl) return;
      const mode = typeof tone === "boolean" ? (tone ? "error" : "success") : tone;
      const isError = mode === "error";
      const cls = isError ? "hata" : mode === "success" ? "bilgi" : "";
      statusEl.className = `duyuru yedek-durum${cls ? ` ${cls}` : ""}`;
      statusEl.setAttribute("role", isError ? "alert" : "status");
      statusEl.setAttribute("aria-live", isError ? "assertive" : "polite");
      statusEl.innerHTML = `<span class="duyuru-ikon">${iconSvg(mode === "success" ? "check" : "alert", 16)}</span><span>${esc(message)}</span>`;
    }

    function updateBackupSummary() {
      const summaryEl = document.querySelector("#yedekOzet");
      if (!summaryEl) return;
      summaryEl.innerHTML = `<b style="color:var(--yazi)">${esc(t("favorites.backupSummary", backupCounts(S)))}</b>`;
    }

    document.querySelector("#ayarKlasorYonetBtn")?.addEventListener("click", () => {
      openFavoriteFolders({ returnToSettings: true });
    });

    const exportBtn = document.querySelector("#favYedekIndirBtn");
    exportBtn?.addEventListener("click", async () => {
      if (exportBtn.disabled || exportBtn.hasAttribute?.("disabled")) return;
      exportBtn.disabled = true;
      exportBtn.setAttribute?.("disabled", "");
      try {
        const json = exportFavoriteBackup(resolvedStore);
        const result = await saveJsonBackupFile(formatBackupFilename(), json);
        if (result?.cancelled) {
          showBackupStatus(t("settings.backupExportCancelled"), "warning");
        } else if (result?.saved) {
          showBackupStatus(t("settings.backupExportDone", backupCounts(S)), "success");
        } else {
          showBackupStatus(t("settings.backupExportError"), "error");
        }
      } catch (err) {
        const knownImportErr = ["invalid-json", "unsupported-version", "invalid-data", "storage-failed"].includes(err?.code);
        showBackupStatus(knownImportErr ? backupErrorMessage(err) : t("settings.backupExportError"), "error");
      } finally {
        exportBtn.disabled = false;
        exportBtn.removeAttribute?.("disabled");
      }
    });

    const fileInput = document.querySelector("#favYedekDosyaInput");
    document.querySelector("#favYedekIceAktarBtn")?.addEventListener("click", () => {
      fileInput?.click?.();
    });

    fileInput?.addEventListener("change", async (e) => {
      const input = e?.target || fileInput;
      const file = input?.files?.[0];
      if (!file) return;
      try {
        const text = await readFileText(file);
        const merged = await importFavoriteBackup(resolvedStore, text);
        if (S.favKlasor && !merged.favoriteFolders.some((f) => f.id === S.favKlasor)) {
          S.favKlasor = null;
        }
        updateBackupSummary();
        showBackupStatus(t("settings.backupImportDone", backupCounts(S)), false);
        callbacks.ciz?.(callbacks.sayfa?.()?.tur === "yakin");
      } catch (err) {
        showBackupStatus(backupErrorMessage(err), true);
      } finally {
        if (input && "value" in input) input.value = "";
      }
    });

    document.querySelector("#cacheTemizleBtn")?.addEventListener("click", async () => {
      try {
        await KV.clearCache();
        if ("caches" in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        const alt = document.querySelector("#cacheTemizleBtn .ayar-alt");
        if (alt) alt.textContent = t("settings.clearCacheDone");
      } catch {
        // ignore
      }
    });
  }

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
