/**
 * Durak kalkış panosu (durak detayı): başlık, favori/klasör şeridi, mini harita ve
 * durak türüne göre (otobüs, raylı, Marmaray, vapur, minibüs) kalkış gövdesi.
 * Modal kabuğu (renderBox/close/harita temizleyici/pano sırası) stopModal.js'ten açıkça verilir.
 */
import { Core } from "../../core/geo.js";
import { KV } from "../../core/storage.js";
import { getDirectionForStop } from "../../core/stopDiscovery.js";
import { formatStopDirection } from "../../core/stopDirection.js";
import { favoriteFoldersFor } from "../../core/favorites.js";
import { iconSvg } from "../../ui/icons.js";
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { bas, metre, hataMesaji, saat } from "../../ui/format.js";
import { button, errorState } from "../../ui/components/index.js";
import { Zaman } from "../../core/time.js";
import { yonDinleyici } from "./yonSekmeleri.js";
import { renderBusBoard } from "./bus.js";
import { findFavStopIndex, isFavStop, normalizeStopForFavorites } from "./favorites.js";
import { renderFerryBoard } from "./ferry.js";
import { createStopFoldersBar } from "./folderBar.js";
import { renderMinibusBoard } from "./minibus.js";
import { bindModalNavigation } from "./navigation.js";
import { renderMarmarayBoard, renderRailBoard } from "./rail.js";

function detectStopMode(st) {
  if (st?.tur === "tram") return "rayli";
  if (st?.tur === "rayli" || st?.tur === "marmaray" || st?.tur === "vapur" || st?.tur === "otobus" || st?.tur === "minibus") return st.tur;
  const rawId = String(st?.stopId || st?.id || "");
  if (rawId.startsWith("mr:")) return "marmaray";
  if (rawId.startsWith("metro:")) return "rayli";
  if (rawId.startsWith("mb:")) return "minibus";
  return "otobus";
}

export function createStopDetail({
  S,
  mc,
  callbacks,
  resolvedStore,
  modalEl,
  renderBox,
  close,
  setDisposer,
  nextBoardSeq,
  currentBoardSeq,
  openFavoriteFolders,
}) {
  async function openStopBoard(stop) {
    const baslikAd = esc(bas(stop.ad || t("common.stop")));
    const mesafeYazi = S.ben && stop.lat ? ` · ${metre(Core.mesafe(S.ben, stop))}` : "";
    const favStop = isFavStop(S, stop);
    const favLabel = favStop ? t("modal.favStopRemove") : t("modal.favStopAdd");
    const hasMap = Number.isFinite(stop.lat) && Number.isFinite(stop.lon);
    const mapHTML = hasMap ? `<div id="stopContextMap" role="region" aria-label="${esc(t("appearance.stopMap"))}"></div>` : "";
    const subtitle = stop.kod ? t("common.stopCode", { kod: stop.kod }) : (stop.alt || t("modal.stopBoard"));
    const initialDirObj = getDirectionForStop(stop, S);
    const stopForMap = initialDirObj && stop.yonAci == null ? { ...stop, ...initialDirObj } : stop;
    const initialDirLabel = formatStopDirection(initialDirObj || stop);

    renderBox(`
      <div class="modal-baslik">
        <div class="modal-baslik-metin">
          <h2 id="modalBaslik" tabindex="-1" title="${baslikAd}">${baslikAd}</h2>
          <div id="modalDurakYon" class="stop-detail-dir"${initialDirLabel ? "" : " hidden"}>${initialDirLabel ? `<span class="stop-dir-arrow" aria-hidden="true">→</span><span>${esc(initialDirLabel)}</span>` : ""}</div>
          <div class="alt">${esc(subtitle)}${mesafeYazi}</div>
        </div>
        <div class="modal-baslik-aksiyon">
          <button type="button" class="btn kucuk ${favStop ? "birincil" : ""}" id="favDurakBtn" title="${esc(favLabel)}" aria-label="${esc(favLabel)}" aria-pressed="${favStop ? "true" : "false"}">
            ${iconSvg(favStop ? "starFill" : "star", 15)}
          </button>
          <button type="button" class="btn ikon" data-modal-kapat aria-label="${esc(t("common.close"))}">${iconSvg("close", 18)}</button>
        </div>
      </div>
      <div id="durakKlasorBar" class="klasor-durak-serit" ${favStop ? "" : "hidden"}></div>
      <div class="stop-content">
        <div id="modalGovde">
          <div class="skeleton skeleton-kart"></div>
          <div class="skeleton skeleton-kart"></div>
        </div>
        ${mapHTML}
      </div>
      <div class="u-flex u-gap-8 u-mt-12">
        <button type="button" class="u-grow btn" data-durak-rota="nereden">${iconSvg("rota", 16)} ${esc(t("modal.routeFrom"))}</button>
        <button type="button" class="u-grow btn birincil" data-durak-rota="nereye">${iconSvg("konum", 16)} ${esc(t("modal.routeTo"))}</button>
      </div>
    `, { kind: "stop", focusSelector: "#modalBaslik" });
    const stopMap = document.querySelector("#stopContextMap");
    if (stopMap) setDisposer(mc.mountStopMap?.(stopMap, stopForMap));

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

    const renderStopFoldersBar = createStopFoldersBar({ S, stop, resolvedStore, callbacks, openFavoriteFolders });

    renderStopFoldersBar();

    const widget = { vehicles: callbacks.onWidgetStopEtas ? [] : null, gps: undefined, schedule: undefined };
    function publishWidgetEtas() {
      if (!widget.vehicles) return;
      void callbacks.onWidgetStopEtas(normalizeStopForFavorites(stop), [widget.gps, widget.schedule]);
    }

    const favBtn = document.querySelector("#favDurakBtn");
    favBtn?.addEventListener("click", async () => {
      S.favoriDuraklar = S.favoriDuraklar || [];
      const idx = findFavStopIndex(S, stop);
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
      if (["yakin", "duraklar"].includes(callbacks.sayfa?.()?.tur)) callbacks.panelYenile?.();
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
    const seq = nextBoardSeq();
    const isStale = () => seq !== currentBoardSeq() || document.querySelector("#modalGovde") !== govde;

    const board = {
      S,
      mc,
      stop,
      govde,
      isStale,
      updateModalDirection,
      openStopBoard,
      bindModalNavigation: (rootEl) => bindModalNavigation(rootEl, { close, mc, callbacks }),
    };

    yonDinleyici(govde);
    // Panonun altında "Son güncelleme · Yenile"; hata durumunda yeniden dene.
    govde.addEventListener?.("click", (e) => {
      if (e.target.closest?.("[data-durak-yenile]")) void openStopBoard(stop);
    });
    const refreshButton = (label) => button({ label, size: "kucuk", attrs: { "data-durak-yenile": "" } });
    const appendFooter = () => {
      if (isStale()) return;
      const footer = `<div class="durak-guncelleme alt">${esc(t("modal.lastUpdated", { time: saat(Zaman.simdi()) }))} ${refreshButton(t("modal.refresh"))}</div>`;
      if (typeof govde.insertAdjacentHTML === "function") govde.insertAdjacentHTML("beforeend", footer);
      else govde.innerHTML += footer;
    };

    try {
      const mode = detectStopMode(stop);
      if (mode === "rayli") await renderRailBoard(board);
      else if (mode === "marmaray") await renderMarmarayBoard(board);
      else if (mode === "vapur") await renderFerryBoard(board);
      else if (mode === "minibus") await renderMinibusBoard(board);
      else await renderBusBoard({ ...board, initialDirLabel, widget, publishWidgetEtas });
      appendFooter();
    } catch (e) {
      if (govde && !isStale()) {
        govde.innerHTML = String(errorState({ message: hataMesaji(e), actions: [refreshButton(t("common.retry"))] }));
      }
    }
  }

  return { openStopBoard };
}
