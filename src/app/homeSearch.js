/**
 * Istanbul-wide home search box (all 39 districts, neighborhoods, stops) with flyTo,
 * single clustered GeoJSON stop layer bootstrap, and debounced moveend/zoomend area search.
 */
import { API } from "../core/api.js";
import { FIRST_PAINT_BUDGET_MS, withinBudget } from "../core/budget.js";
import { Core } from "../core/geo.js";
import {
  collectAreaStops,
  inferAreaName,
  loadAllIstanbulStops,
  loadIettStopCatalog,
  loadMinibusStopCatalog,
  searchAreasAndStops,
} from "../core/stopDiscovery.js";
import { t } from "../i18n/index.js";
import { formatStopDirection } from "../core/stopDirection.js";
import { esc } from "../ui/html.js";
import { iconSvg } from "../ui/icons.js";
import { DEFAULT_HUB } from "../views/nearbyView.js";

const AREA_MOVE_THRESHOLD_M = 250;
export const MAP_MOVE_DEBOUNCE_MS = 220;

function resultIcon(item) {
  if (item.kind === "area") return iconSvg("konum", 16);
  if (item.kind === "line") return iconSvg(item.rayId != null ? "metro" : "otobus", 16);
  if (item.tur === "vapur") return iconSvg("vapur", 16);
  if (item.tur === "marmaray") return iconSvg("marmaray", 16);
  if (item.tur === "tram") return iconSvg("tram", 16);
  if (item.tur === "rayli") return iconSvg("metro", 16);
  if (item.tur === "minibus") return iconSvg("otobus", 16);
  return iconSvg("busStop", 16);
}

/**
 * Hat kodu araması ("500T", "15f", "34as"): kod tam eşleşen önce, sonra kodla başlayanlar (en çok 4).
 * Yalnız rakam içeren kısa sorgularda çalışır; semt/durak adlarını gölgelemez.
 */
export function lineMatches(query, lines, limit = 4) {
  const q = String(query || "").trim().toLocaleUpperCase("tr").replace(/\s+/g, "");
  if (!q || q.length > 7 || !/\d/.test(q) || !Array.isArray(lines)) return [];
  const out = [];
  for (const h of lines) {
    const kod = String(h?.kod || "").toLocaleUpperCase("tr");
    if (!kod.startsWith(q)) continue;
    out.push({ kind: "line", hat: h.kod, ad: h.kod, alt: h.ad || "", tur: h.rayId != null ? "metro" : "otobus", rayId: h.rayId ?? null, exact: kod === q });
  }
  return out.sort((a, b) => Number(b.exact) - Number(a.exact) || a.ad.length - b.ad.length || a.ad.localeCompare(b.ad, "tr")).slice(0, limit);
}

export function createHomeSearch(store, mc, { ciz, openStopBoard, openLine, openRail, sayfa, moveDebounceMs = MAP_MOVE_DEBOUNCE_MS }) {
  let hatListesi = null;
  // Otobüs hatları + raylı hatlar (M2, T1, M11…): raylı olanlar raylı hat sayfasına açılır.
  const hatlariYukle = () =>
    (hatListesi ||= Promise.all([
      API.iett.hatlar().catch(() => []),
      API.metro.hatlar().catch(() => []),
      API.metro.ekHatlar?.().catch?.(() => []) ?? [],
    ]).then(([otobus, ray, ek]) =>
      [...ray, ...ek.filter((e) => !ray.some((r) => r.ad === e.ad))]
        .map((r) => ({ kod: r.ad, ad: r.uzun, rayId: r.id }))
        .concat(otobus)
    ));
  const S = store.get();
  let currentResults = [];
  let activeIndex = -1;
  let remoteTimer = null;
  let mapMoveTimer = null;
  let pendingUserMoved = false;
  let searchSeq = 0;
  let staticRailCache = null;
  let stopLayerPromise = null;

  const inputEl = () => document.querySelector("#homeSearchInput");
  const clearEl = () => document.querySelector("#homeSearchClear");
  const resultsEl = () => document.querySelector("#homeSearchResults");
  const areaBtnEl = () => document.querySelector("#haritaAlanAraBtn");

  async function ensureRailData() {
    if (staticRailCache) return staticRailCache;
    // TKM iskele listesi aramayı en fazla bütçe kadar bekletir; gelmezse önbelleğe alınmaz ve
    // bir sonraki aramada yeniden denenir.
    const [metroIst, metroHat, mrIst, iskeleler] = await Promise.all([
      API.metro.istasyonlar().catch(() => []),
      API.metro.hatlar().catch(() => []),
      typeof API.marmaray?.istasyonlar === "function"
        ? API.marmaray.istasyonlar().catch(() => [])
        : Promise.resolve(API.marmaray?.istasyonlar || []),
      withinBudget(API.iskeleler().catch(() => []), FIRST_PAINT_BUDGET_MS, null),
    ]);
    const data = { metroIst, metroHat, mrIst, iskeleler: iskeleler || [] };
    if (iskeleler) staticRailCache = data;
    return data;
  }

  function loadIstanbulStopLayer() {
    if (stopLayerPromise) return stopLayerPromise;
    stopLayerPromise = loadAllIstanbulStops(S)
      .then((allStops) => {
        if (allStops.length) {
          mc.setIstanbulStops?.(allStops, (stop) => {
            void openStopBoard(stop);
          });
        }
        return allStops;
      })
      .catch(() => []);
    return stopLayerPromise;
  }

  function updateClearButton() {
    const inp = inputEl();
    const clr = clearEl();
    if (!clr || !inp) return;
    clr.hidden = !inp.value.trim();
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
            : item.kind === "line"
            ? `<span class="home-search-tag">${esc(t("discovery.lineTag"))}</span>`
            : "";
        const dirLabel = item.kind === "stop" ? formatStopDirection(item) : "";
        return `
          <button type="button" class="home-search-item" role="option" id="homeSearchOpt-${idx}" data-home-result="${idx}" aria-selected="false">
            <span class="home-search-item-icon" data-kind="${esc(item.kind)}" data-mode="${esc(item.tur || "area")}" aria-hidden="true">${resultIcon(item)}</span>
            <span class="home-search-item-body">
              <span class="home-search-item-title">${esc(item.ad)} ${badge}</span>
              ${dirLabel ? `<span class="home-search-item-dir"><span class="stop-dir-arrow" aria-hidden="true">→</span><span>${esc(dirLabel)}</span></span>` : ""}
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

  async function runSearch(rawQuery, { waitGeocode = false } = {}) {
    const query = String(rawQuery || "").trim();
    updateClearButton();
    clearTimeout(remoteTimer);
    if (!query) {
      currentResults = [];
      closeDropdown();
      return [];
    }

    const seq = ++searchSeq;
    const [iettCatalog, minibusCatalog, rail, hatlar] = await Promise.all([
      loadIettStopCatalog(S),
      loadMinibusStopCatalog(),
      ensureRailData(),
      openLine && /\d/.test(query) ? hatlariYukle() : [],
    ]);
    if (seq !== searchSeq) return currentResults;
    const hatSonuclari = lineMatches(query, hatlar);
    const birlestir = (results) => hatSonuclari.concat(results);

    const searchOpts = {
      iettCatalog,
      minibusCatalog,
      metroIst: rail.metroIst,
      metroHat: rail.metroHat,
      mrIst: rail.mrIst,
      iskeleler: rail.iskeleler,
    };

    if (waitGeocode && query.length >= 2 && typeof API.transitous?.yerAra === "function") {
      const ref = S.kesifBolge || S.semt || S.ben || DEFAULT_HUB;
      const geocoderPlaces = await API.transitous.yerAra(query, ref).catch(() => []);
      if (seq !== searchSeq) return currentResults;
      const results = birlestir(searchAreasAndStops(query, { ...searchOpts, geocoderPlaces }).results);
      renderDropdown(query, results);
      return results;
    }

    const results = birlestir(searchAreasAndStops(query, searchOpts).results);
    renderDropdown(query, results);

    // Query Transitous geocoder across all 39 Istanbul districts, neighborhoods, and streets
    if (query.length >= 2 && typeof API.transitous?.yerAra === "function") {
      remoteTimer = setTimeout(async () => {
        try {
          const ref = S.kesifBolge || S.semt || S.ben || DEFAULT_HUB;
          const geocoderPlaces = await API.transitous.yerAra(query, ref);
          if (seq !== searchSeq || !Array.isArray(geocoderPlaces) || !geocoderPlaces.length) return;
          const enriched = searchAreasAndStops(query, { ...searchOpts, geocoderPlaces });
          if (enriched.results.length) {
            renderDropdown(query, birlestir(enriched.results));
          }
        } catch {
          // ignore transient geocode errors; local catalog results remain usable
        }
      }, 180);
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
    if (item?.kind === "line" && (openLine || openRail)) {
      searchSeq++;
      clearTimeout(remoteTimer);
      closeDropdown();
      const inp = inputEl();
      if (inp) {
        inp.value = "";
        inp.blur?.();
      }
      updateClearButton();
      if (item.rayId != null && openRail) openRail(item.rayId);
      else openLine?.(item.hat);
      return;
    }
    if (!item || !Core.gecerliKonum(item)) return;
    // Bekleyen yerel/uzak arama yanıtı seçimden sonra listeyi yeniden açmasın.
    searchSeq++;
    clearTimeout(remoteTimer);
    closeDropdown();
    const inp = inputEl();
    if (inp) {
      inp.value = item.ad;
      inp.blur?.();
    }
    updateClearButton();

    // Semt seçiminde de durak düzeyine inilir; kamera sonra çevredeki durakları kadraja alır.
    const zoom = item.kind === "stop" ? 16 : Math.max(16, item.zoom || 0);
    const areaName = item.ad;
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

    if (typeof mc.map.flyTo === "function") {
      mc.map.flyTo([item.lat, item.lon], zoom);
    } else {
      mc.map.setView([item.lat, item.lon], zoom, { animate: true });
    }
    await ciz(false);
    if (item.kind !== "stop") mc.odakaSigdir?.({ lat: item.lat, lon: item.lon });

    if (item.kind === "stop") {
      await openStopBoard(item);
    }
  }

  async function searchMapArea() {
    const center = mc.map.getCenter();
    if (!Core.gecerliKonum(center)) return;
    const zoom = mc.map.getZoom();
    const rawBounds = mc.map.getBounds?.();
    const bounds =
      rawBounds && typeof rawBounds.getSouth === "function"
        ? {
            south: rawBounds.getSouth(),
            west: rawBounds.getWest(),
            north: rawBounds.getNorth(),
            east: rawBounds.getEast(),
          }
        : null;

    const previewStops = await collectAreaStops(center, {
      bounds,
      radiusM: 1200,
      railRadiusM: 1800,
      limit: 6,
      state: S,
      includeTransitous: false,
    });
    const areaName = inferAreaName(center, previewStops);

    store.set({
      semt: null,
      kesifBolge: {
        ad: areaName,
        lat: center.lat,
        lon: center.lon,
        bounds,
        zoom,
        kaynak: "harita",
      },
      haritaAlanDegisti: false,
    });
    syncAreaSearchButton();

    const inp = inputEl();
    if (inp) inp.value = "";
    updateClearButton();

    await ciz(false);
  }

  function evaluateMapMoveNow(userInitiated) {
    if (sayfa().tur !== "yakin") {
      if (S.haritaAlanDegisti) {
        store.set({ haritaAlanDegisti: false });
        syncAreaSearchButton();
      }
      return;
    }

    const center = mc.map.getCenter();
    const refPoint = S.kesifBolge || S.semt || S.ben || DEFAULT_HUB;
    const movedFar =
      Core.gecerliKonum(center) &&
      Core.gecerliKonum(refPoint) &&
      Core.mesafe(center, refPoint) >= AREA_MOVE_THRESHOLD_M;

    if (userInitiated && movedFar) {
      if (!S.haritaAlanDegisti) {
        store.set({ haritaAlanDegisti: true });
        syncAreaSearchButton();
      }
    } else if (!movedFar && S.haritaAlanDegisti) {
      store.set({ haritaAlanDegisti: false });
      syncAreaSearchButton();
    }
  }

  function handleMapMove(event = {}) {
    if (event.userInitiated) pendingUserMoved = true;
    clearTimeout(mapMoveTimer);
    if (moveDebounceMs <= 0) {
      const wasUser = pendingUserMoved;
      pendingUserMoved = false;
      evaluateMapMoveNow(wasUser);
      return;
    }
    mapMoveTimer = setTimeout(() => {
      const wasUser = pendingUserMoved;
      pendingUserMoved = false;
      evaluateMapMoveNow(wasUser);
    }, moveDebounceMs);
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
        const items =
          currentResults.length && currentResults[0]?.kind === "area"
            ? currentResults
            : await runSearch(inp.value, { waitGeocode: true });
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
    void loadIstanbulStopLayer();
  }

  return {
    bind,
    runSearch,
    selectResult,
    searchMapArea,
    loadIstanbulStopLayer,
    handleMapMove,
    syncAreaSearchButton,
    clearSearch,
  };
}
