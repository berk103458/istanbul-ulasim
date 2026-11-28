/**
 * Home search box (districts, neighborhoods, stops) and MapLibre "Search this area" discovery.
 */
import { API } from "../core/api.js";
import { Core } from "../core/geo.js";
import {
  collectAreaStops,
  inferAreaName,
  loadIettStopCatalog,
  searchAreasAndStops,
} from "../core/stopDiscovery.js";
import { t } from "../i18n/index.js";
import { esc } from "../map/mapController.js";
import { iconSvg } from "../ui/icons.js";
import { DEFAULT_HUB } from "../views/nearbyView.js";

const AREA_MOVE_THRESHOLD_M = 250;
const MIN_MAP_STOP_ZOOM = 13;

function resultIcon(item) {
  if (item.kind === "area") return iconSvg("konum", 16);
  if (item.tur === "vapur") return iconSvg("vapur", 16);
  if (item.tur === "marmaray") return iconSvg("marmaray", 16);
  if (item.tur === "rayli") return iconSvg("metro", 16);
  return iconSvg("busStop", 16);
}

export function createHomeSearch(store, mc, { ciz, openStopBoard, sayfa }) {
  const S = store.get();
  let currentResults = [];
  let activeIndex = -1;
  let remoteTimer = null;
  let mapMoveTimer = null;
  let searchSeq = 0;
  let viewportSeq = 0;
  let staticRailCache = null;

  const inputEl = () => document.querySelector("#homeSearchInput");
  const clearEl = () => document.querySelector("#homeSearchClear");
  const resultsEl = () => document.querySelector("#homeSearchResults");
  const areaBtnEl = () => document.querySelector("#haritaAlanAraBtn");

  async function ensureRailData() {
    if (staticRailCache) return staticRailCache;
    const [metroIst, metroHat, mrIst, iskeleler] = await Promise.all([
      API.metro.istasyonlar().catch(() => []),
      API.metro.hatlar().catch(() => []),
      typeof API.marmaray?.istasyonlar === "function"
        ? API.marmaray.istasyonlar().catch(() => [])
        : Promise.resolve(API.marmaray?.istasyonlar || []),
      API.iskeleler().catch(() => []),
    ]);
    staticRailCache = { metroIst, metroHat, mrIst, iskeleler };
    return staticRailCache;
  }

  function updateClearButton() {
    const inp = inputEl();
    const clr = clearEl();
    if (!clr || !inp) return;
    const hasVal = Boolean(inp.value.trim());
    clr.hidden = !hasVal;
  }

  function closeDropdown() {
    const list = resultsEl();
    if (list) {
      list.hidden = true;
      list.innerHTML = "";
    }
    inputEl()?.setAttribute("aria-expanded", "false");
    activeIndex = -1;
  }

  function renderDropdown(query, items) {
    const list = resultsEl();
    const inp = inputEl();
    if (!list || !inp) return;
    currentResults = items;
    activeIndex = -1;

    if (!query.trim()) {
      closeDropdown();
      return;
    }

    if (!items.length) {
      list.innerHTML = `<div class="home-search-empty">${esc(t("discovery.noMatches"))}</div>`;
      list.hidden = false;
      inp.setAttribute("aria-expanded", "true");
      return;
    }

    list.innerHTML = items
      .map((item, idx) => {
        const badge =
          item.kind === "area"
            ? `<span class="home-search-tag">${esc(t("discovery.areaTag"))}</span>`
            : "";
        return `
          <button type="button" class="home-search-item" role="option" id="homeSearchOpt-${idx}" data-home-result="${idx}" aria-selected="false">
            <span class="home-search-item-icon" data-kind="${esc(item.kind)}" data-mode="${esc(item.tur || "area")}" aria-hidden="true">${resultIcon(item)}</span>
            <span class="home-search-item-body">
              <span class="home-search-item-title">${esc(item.ad)} ${badge}</span>
              <span class="home-search-item-sub">${esc(item.alt || "")}</span>
            </span>
          </button>`;
      })
      .join("");
    list.hidden = false;
    inp.setAttribute("aria-expanded", "true");
  }

  function highlightOption(nextIndex) {
    const list = resultsEl();
    if (!list || !currentResults.length) return;
    activeIndex = ((nextIndex % currentResults.length) + currentResults.length) % currentResults.length;
    list.querySelectorAll("[data-home-result]").forEach((btn, idx) => {
      const selected = idx === activeIndex;
      btn.setAttribute("aria-selected", selected ? "true" : "false");
      btn.classList.toggle("aktif", selected);
    });
  }

  async function runSearch(rawQuery) {
    const query = String(rawQuery || "").trim();
    updateClearButton();
    clearTimeout(remoteTimer);
    if (!query) {
      currentResults = [];
      closeDropdown();
      return [];
    }

    const seq = ++searchSeq;
    const [iettCatalog, rail] = await Promise.all([loadIettStopCatalog(S), ensureRailData()]);
    if (seq !== searchSeq) return currentResults;

    const { areas, results } = searchAreasAndStops(query, {
      iettCatalog,
      metroIst: rail.metroIst,
      metroHat: rail.metroHat,
      mrIst: rail.mrIst,
      iskeleler: rail.iskeleler,
    });
    renderDropdown(query, results);

    // Enrich with Transitous geocoder if query is >= 3 chars and no exact area hit
    const hasExactArea = areas.some((a) => a.score >= 95);
    if (query.length >= 3 && !hasExactArea && typeof API.transitous?.yerAra === "function") {
      remoteTimer = setTimeout(async () => {
        try {
          const ref = S.kesifBolge || S.semt || S.ben || DEFAULT_HUB;
          const places = await API.transitous.yerAra(query, ref);
          if (seq !== searchSeq) return;
          const merged = [...results];
          for (const place of places.slice(0, 4)) {
            if (!Core.gecerliKonum(place)) continue;
            const dup = merged.some(
              (existing) => Core.mesafe(existing, place) < 120 && existing.ad.toLocaleLowerCase("tr") === place.ad.toLocaleLowerCase("tr")
            );
            if (dup) continue;
            merged.push({
              kind: place.tur === "durak" ? "stop" : "area",
              tur: place.tur === "durak" ? "otobus" : undefined,
              ad: place.ad,
              alt: place.alt || t("discovery.areaTag"),
              lat: place.lat,
              lon: place.lon,
              zoom: 15,
            });
          }
          if (merged.length > results.length) {
            renderDropdown(query, merged.slice(0, 12));
          }
        } catch {
          // ignore remote geocode errors
        }
      }, 240);
    }

    return results;
  }

  function syncAreaSearchButton() {
    const btn = areaBtnEl();
    if (!btn) return;
    const onHome = sayfa().tur === "yakin";
    const visible = Boolean(onHome && S.haritaAlanDegisti);
    btn.hidden = !visible;
    btn.innerHTML = `${iconSvg("search", 15)} <span>${esc(t("discovery.searchThisArea"))}</span>`;
    btn.setAttribute("aria-label", t("discovery.searchThisArea"));
  }

  async function selectResult(item) {
    if (!item || !Core.gecerliKonum(item)) return;
    closeDropdown();
    const inp = inputEl();
    if (inp) {
      inp.value = item.ad;
      inp.blur?.();
    }
    updateClearButton();

    const zoom = item.kind === "stop" ? 16 : item.zoom || 15;
    const areaName = item.kind === "area" ? item.ad : inferAreaName(item, item.ad);
    store.set({
      semt: null,
      kesifBolge: {
        ad: areaName,
        lat: item.lat,
        lon: item.lon,
        zoom,
        kaynak: "arama",
      },
      haritaAlanDegisti: false,
    });
    syncAreaSearchButton();
    mc.map.setView([item.lat, item.lon], zoom, { animate: true });
    await ciz(false);

    if (item.kind === "stop") {
      await openStopBoard(item);
    }
  }

  async function refreshViewportStops() {
    if (sayfa().tur !== "yakin") return [];
    const zoom = mc.map.getZoom();
    if (zoom < MIN_MAP_STOP_ZOOM) {
      mc.kesifKatmani?.clearLayers?.();
      return [];
    }
    const center = mc.map.getCenter();
    const bounds = mc.map.getBounds();
    if (!Core.gecerliKonum(center)) return [];

    const seq = ++viewportSeq;
    const [iettCatalog, rail] = await Promise.all([loadIettStopCatalog(S), ensureRailData()]);
    if (seq !== viewportSeq || sayfa().tur !== "yakin") return [];

    const stops = await collectAreaStops(center, {
      bounds,
      radiusM: 1200,
      railRadiusM: 1800,
      limit: 90,
      state: S,
      iettCatalog,
      metroIst: rail.metroIst,
      metroHat: rail.metroHat,
      mrIst: rail.mrIst,
      iskeleler: rail.iskeleler,
      includeTransitous: false,
    });
    if (seq !== viewportSeq || sayfa().tur !== "yakin") return [];

    mc.kesifDuraklariCiz?.(stops, (stop) => {
      void openStopBoard(stop);
    });
    return stops;
  }

  async function searchMapArea() {
    const center = mc.map.getCenter();
    if (!Core.gecerliKonum(center)) return;
    const zoom = mc.map.getZoom();
    const areaName = inferAreaName(center);

    store.set({
      semt: null,
      kesifBolge: {
        ad: areaName,
        lat: center.lat,
        lon: center.lon,
        zoom,
        kaynak: "harita",
      },
      haritaAlanDegisti: false,
    });
    syncAreaSearchButton();

    const inp = inputEl();
    if (inp) inp.value = "";
    updateClearButton();

    await Promise.all([ciz(false), refreshViewportStops()]);
  }

  function handleMapMove(event = {}) {
    if (sayfa().tur !== "yakin") {
      if (S.haritaAlanDegisti) {
        store.set({ haritaAlanDegisti: false });
        syncAreaSearchButton();
      }
      return;
    }

    clearTimeout(mapMoveTimer);
    mapMoveTimer = setTimeout(() => {
      void refreshViewportStops();
    }, 180);

    const center = mc.map.getCenter();
    const refPoint = S.kesifBolge || S.semt || S.ben || DEFAULT_HUB;
    const movedFar = Core.gecerliKonum(center) && Core.gecerliKonum(refPoint) && Core.mesafe(center, refPoint) >= AREA_MOVE_THRESHOLD_M;

    if (event.userInitiated && movedFar) {
      if (!S.haritaAlanDegisti) {
        store.set({ haritaAlanDegisti: true });
        syncAreaSearchButton();
      }
    } else if (!movedFar && S.haritaAlanDegisti) {
      store.set({ haritaAlanDegisti: false });
      syncAreaSearchButton();
    }
  }

  function clearSearch() {
    const inp = inputEl();
    if (inp) inp.value = "";
    updateClearButton();
    closeDropdown();
  }

  function bind() {
    const inp = inputEl();
    const clr = clearEl();
    const list = resultsEl();
    const areaBtn = areaBtnEl();

    inp?.addEventListener("input", (e) => {
      void runSearch(e.target.value);
    });

    inp?.addEventListener("focus", () => {
      if (inp.value.trim()) void runSearch(inp.value);
    });

    inp?.addEventListener("keydown", async (e) => {
      if (e.key === "ArrowDown" && currentResults.length) {
        e.preventDefault();
        highlightOption(activeIndex + 1);
        return;
      }
      if (e.key === "ArrowUp" && currentResults.length) {
        e.preventDefault();
        highlightOption(activeIndex <= 0 ? currentResults.length - 1 : activeIndex - 1);
        return;
      }
      if (e.key === "Escape") {
        closeDropdown();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const items = currentResults.length ? currentResults : await runSearch(inp.value);
        const chosen = items[activeIndex >= 0 ? activeIndex : 0];
        if (chosen) await selectResult(chosen);
      }
    });

    clr?.addEventListener("click", () => {
      clearSearch();
      inp?.focus();
    });

    list?.addEventListener("click", (e) => {
      const btn = e.target.closest?.("[data-home-result]");
      if (!btn) return;
      const item = currentResults[Number(btn.dataset.homeResult)];
      if (item) void selectResult(item);
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest?.("#homeSearch")) closeDropdown();
    });

    areaBtn?.addEventListener("click", () => {
      void searchMapArea();
    });

    mc.map.on("moveend", (event) => handleMapMove(event));
    mc.map.on("zoomend", (event) => handleMapMove(event));
    syncAreaSearchButton();
  }

  return {
    bind,
    runSearch,
    selectResult,
    searchMapArea,
    refreshViewportStops,
    handleMapMove,
    syncAreaSearchButton,
    clearSearch,
  };
}
