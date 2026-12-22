/**
 * Tek "Nereye?" araması: yer, istasyon, iskele, durak, hat. Kutuya dokununca tam ekran listeye geçer
 * (body.arama-acik); boşken kayıtlı yerler ve son aramalar durur. Yer satırı rota kurar, durak satırı
 * panosunu, hat satırı hat sayfasını açar; satırın sağındaki düğme öbür eylemdir.
 * Ayrıca harita durak katmanını yükler ve "Bu alanda ara"yı yönetir.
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
import { placeLabel, routePlace } from "../core/savedPlaces.js";
import { SIDE_PANEL_MIN_WIDTH } from "./bottomSheet.js";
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

const ISTASYON = new Set(["rayli", "tram", "marmaray", "vapur"]);
const grupAdi = (item) => (item.kind === "line" ? "ara.grupHat" : item.kind === "area" ? "ara.grupYer" : ISTASYON.has(item.tur) ? "ara.grupIstasyon" : "ara.grupDurak");

/** Sonuçları bölümlere dizer: yer, istasyon/iskele, durak, hat. Tam yazılmış hat kodu ("500T") en üsttedir. */
export function aramaSirala(items) {
  const tam = items.some((i) => i.kind === "line" && i.exact);
  const sira = ["ara.grupYer", "ara.grupIstasyon", "ara.grupDurak", "ara.grupHat"];
  if (tam) sira.unshift(sira.pop());
  return [...items].sort((a, b) => sira.indexOf(grupAdi(a)) - sira.indexOf(grupAdi(b)));
}

export function createHomeSearch(store, mc, { ciz, openStopBoard, openLine, openRail, rotaKur, rotaAc, sayfa, moveDebounceMs = MAP_MOVE_DEBOUNCE_MS }) {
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

  const tamEkran = () => Boolean(document.body?.classList?.contains("arama-acik"));

  function aramaAc() {
    document.body?.classList?.add("arama-acik");
  }

  /** Tam ekran aramayı kapatır; açık değilse false döner (donanım geri tuşu zinciri). */
  function aramaKapat() {
    const acikti = tamEkran();
    document.body?.classList?.remove("arama-acik");
    closeDropdown();
    if (acikti) {
      // Süren arama listeyi yeniden açmasın; yarım kalan yazı kutuda kalmasın (seçili bölgenin adı kalır).
      searchSeq++;
      clearTimeout(remoteTimer);
      const inp = inputEl();
      if (inp) {
        inp.value = S.kesifBolge?.kaynak === "arama" ? S.kesifBolge.ad || "" : "";
        inp.blur?.();
      }
      updateClearButton();
    }
    return acikti;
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

  /** Yazılmadan önce: kayıtlı yerler ve son aranan yerler; dokununca doğrudan rota. */
  function baslangicOgeleri() {
    // Kayıtlı yer kaydı boylamı `lng` diye saklar; rota ucu biçimine (lat/lon) routePlace çevirir.
    const kayitli = (S.placeList || [])
      .map((p) => {
        const ad = placeLabel(p.type, p.name);
        return { kind: "area", grup: "ara.kayitli", ikon: p.type === "ev" ? "home" : p.type === "is" ? "work" : p.icon, ad, alt: p.address || "", lat: p.lat, lon: p.lng, yer: routePlace(p, ad) };
      })
      .filter((p) => Core.gecerliKonum(p));
    const son = (S.rota?.son || [])
      .filter((p) => Core.gecerliKonum(p))
      .slice(0, 6)
      .map((p) => ({ kind: "area", grup: "ara.son", ikon: "clock", ad: p.ad, alt: p.alt || "", lat: p.lat, lon: p.lon, yer: p }));
    // Başlangıcı, saati ve Park Et ve Devam Et'i seçmek isteyen için boş rota formu.
    const planla = rotaAc ? [{ kind: "planla", grup: "ara.planla", ikon: "rota", ad: t("ara.planlaAd"), alt: t("ara.planlaAlt") }] : [];
    return [...kayitli, ...son, ...planla];
  }

  function ikinciEylem(item) {
    if (item.kind === "line" || item.grup) return "";
    const [metin, aria] = item.kind === "area" ? ["ara.cevre", "ara.cevreAria"] : ["ara.git", "ara.gitAria"];
    return { metin: t(metin), aria: t(aria, { ad: item.ad }) };
  }

  function satirHTML(item, idx) {
    const dirLabel = item.kind === "stop" ? formatStopDirection(item) : "";
    const ikinci = ikinciEylem(item);
    return `<div class="home-search-line" role="none">
            <button type="button" class="home-search-item" role="option" id="homeSearchOpt-${idx}" data-home-result="${idx}" aria-selected="false">
              <span class="home-search-item-icon" data-kind="${esc(item.kind)}" data-mode="${esc(item.tur || "area")}" aria-hidden="true">${item.ikon ? iconSvg(item.ikon, 18) : resultIcon(item)}</span>
              <span class="home-search-item-body">
                <span class="home-search-item-title">${esc(item.ad)}</span>
                ${dirLabel ? `<span class="home-search-item-dir"><span class="stop-dir-arrow" aria-hidden="true">→</span><span>${esc(dirLabel)}</span></span>` : ""}
                ${item.alt ? `<span class="home-search-item-sub">${esc(item.alt)}</span>` : ""}
              </span>
            </button>
            ${ikinci ? `<button type="button" class="home-search-ikinci" role="option" aria-selected="false" data-home-ikinci="${idx}" aria-label="${esc(`${ikinci.metin}: ${ikinci.aria}`)}">${esc(ikinci.metin)}</button>` : ""}
          </div>`;
  }

  function listele(items, bos) {
    const list = resultsEl();
    const inp = inputEl();
    if (!list || !inp) return;
    currentResults = items;
    activeIndex = -1;
    const gruplar = [];
    items.forEach((item, idx) => {
      const ad = item.grup || grupAdi(item);
      if (gruplar.at(-1)?.ad !== ad) gruplar.push({ ad, html: "" });
      gruplar.at(-1).html += satirHTML(item, idx);
    });
    list.innerHTML = gruplar
      .map((g) => `<div role="group" class="home-search-group" aria-label="${esc(t(g.ad))}"><div class="home-search-group-title" aria-hidden="true">${esc(t(g.ad))}</div>${g.html}</div>`)
      .join("") || `<div class="home-search-empty" role="option" aria-disabled="true" aria-selected="false">${esc(bos)}</div>`;
    list.hidden = false;
    inp.setAttribute("aria-expanded", "true");
  }

  function renderDropdown(query, items) {
    if (!query.trim()) {
      currentResults = [];
      if (tamEkran()) listele(baslangicOgeleri(), t("ara.bosIpucu"));
      else closeDropdown();
      return;
    }
    listele(items, t("discovery.noMatches"));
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
      renderDropdown("", []);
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
    const birlestir = (results) => aramaSirala(hatSonuclari.concat(results));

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
    const onHome = ["yakin", "duraklar"].includes(sayfa().tur);
    const visible = Boolean(onHome && S.haritaAlanDegisti);
    btn.hidden = !visible;
    btn.innerHTML = `${iconSvg("search", 15)} <span>${esc(t("discovery.searchThisArea"))}</span>`;
    btn.setAttribute("aria-label", t("discovery.searchThisArea"));
  }

  /** Satıra dokunma: yer → rota, durak → pano, hat → hat sayfası. `ikinci`: satırın sağındaki düğme. */
  async function sonucSec(item, ikinci = false) {
    if (!item) return;
    if (item.kind === "planla") {
      aramaKapat();
      return rotaAc();
    }
    const rota = rotaKur && (item.kind === "area") !== ikinci && item.kind !== "line";
    if (!rota) {
      const sonuc = await selectResult(item);
      return sonuc;
    }
    searchSeq++;
    clearTimeout(remoteTimer);
    aramaKapat();
    clearSearch();
    return rotaKur(item.yer || { ad: item.ad, alt: item.alt || "", lat: item.lat, lon: item.lon, tur: item.tur || "yer", ...(item.kod && { kod: item.kod, durak: true }) });
  }

  async function selectResult(item) {
    document.body?.classList?.remove("arama-acik");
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
    if (!["yakin", "duraklar"].includes(sayfa().tur)) {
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
      aramaAc();
      void runSearch(inp.value);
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
        aramaKapat();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const items =
          currentResults.length && currentResults[0]?.kind === "area"
            ? currentResults
            : await runSearch(inp.value, { waitGeocode: true });
        const chosen = items[activeIndex >= 0 ? activeIndex : 0];
        if (chosen) await sonucSec(chosen);
      }
    });

    clr?.addEventListener("click", () => {
      clearSearch();
      inp?.focus();
    });

    list?.addEventListener("click", (e) => {
      const btn = e.target.closest?.("[data-home-result]");
      const ikinci = !btn && e.target.closest?.("[data-home-ikinci]");
      const item = currentResults[Number(btn ? btn.dataset.homeResult : ikinci ? ikinci.dataset.homeIkinci : NaN)];
      if (item) void sonucSec(item, Boolean(ikinci));
    });

    document.addEventListener("click", (e) => {
      // Telefonda liste ekranı kaplar; geri düğmesi, Escape ya da seçimle kapanır.
      if (e.target.closest?.("#homeHeader, #homeSearch") || (tamEkran() && globalThis.innerWidth < SIDE_PANEL_MIN_WIDTH)) return;
      aramaKapat();
    });

    document.querySelector("#aramaKapat")?.addEventListener?.("click", aramaKapat);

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
    sonucSec,
    aramaKapat,
    searchMapArea,
    loadIstanbulStopLayer,
    handleMapMove,
    syncAreaSearchButton,
    clearSearch,
  };
}
