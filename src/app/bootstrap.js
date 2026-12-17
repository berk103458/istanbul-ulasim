import { setWorkerCount, setWorkerUrl } from "maplibre-gl";
import mapWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url&no-inline";
import { API } from "../core/api.js";
import { androidFavoriteWidget } from "../core/favoriteWidget.js";
import { perfMark } from "../core/perfMarks.js";
import { loadIettStopCatalog } from "../core/stopDiscovery.js";
import { KV } from "../core/storage.js";
import { createSavedPlaces } from "../core/savedPlaces.js";
import { initLang } from "../i18n/index.js";
import { createMapController } from "../map/mapController.js";
import { createPilotLayersController } from "../map/pilotLayersController.js";
import "../map/pilotLayersStyles.css";
import { createAppStore } from "../state/store.js";
import { DEFAULT_HUB } from "../views/nearbyView.js";
import { createAppearance } from "./appearance.js";
import { createBottomSheet } from "./bottomSheet.js";
import { createFavoriteWidgetSync } from "./favoriteWidgetSync.js";
import { createHomeSearch } from "./homeSearch.js";
import { createLiveUpdates } from "./liveUpdates.js";
import { createNavigation } from "./navigation.js";
import { createLineFocusUi } from "./lineFocus.js";
import { ensureToastContainer } from "./notifications.js";
import { baslikHTML, createPanelView, onYukle } from "./panelView.js";
import { locationParams, parseDeepLink } from "./deepLink.js";
import { bindPlatformEvents } from "./platformEvents.js";
import { createPwaInstall, syncThemeMeta } from "./pwa.js";
import { createSettings } from "./settings.js";
import { bindViewEvents } from "./viewEvents.js";
import { createViews } from "./views.js";

export async function bootstrap() {
  perfMark("app:bootstrap-start");
  setWorkerUrl(mapWorkerUrl);
  setWorkerCount(2);
  const store = createAppStore();
  const S = store.get();
  const ciz = (degisti) => panelView.ciz(degisti);
  const panelYenile = () => liveUpdates.panelYenile();
  const savedPlaces = createSavedPlaces(store, { redraw: () => ciz(false) });
  let accountReady;

  // Keep the callback interface used by the view and map factories.
  const callbacks = {
    store,
    savedPlaces,
    accountReady: () => accountReady,
    sayfa: () => navigation.sayfa(),
    getCizimNo: () => panelView.getCizimNo(),
    baslikHTML,
    onYukle,
    panelYenile,
    syncNav: () => navigation.syncNav(),
    ciz,
    git: (s) => navigation.git(s),
    geri: (fromPop) => navigation.geri(fromPop),
    aracAc: (hat, kapino) => navigation.aracAc(hat, kapino),
    odakKapat: () => navigation.odakKapat(),
    openStopBoard: async (stop) => (await views.modal.get()).openStopBoard(stop),
    openFavoriteFolders: async (options) => (await views.modal.get()).openFavoriteFolders(options),
    openIspark: async (park) => (await views.modal.get()).openIspark(park),
    openSettings: async () => (await views.modal.get()).openSettings(),
    setRoutePlace: async (alan, yer) => (await views.routeView.get()).setRoutePlace(alan, yer),
    applyTheme: (mode) => {
      const result = appearance.setColorMode(mode);
      const state = store.get();
      syncThemeMeta({
        theme: state.appearance.theme,
        colorMode: document.documentElement.dataset.colorMode || (state.theme === "dark" ? "dark" : "light"),
        modePreference: state.theme,
      });
      return result;
    },
    setNearbyCache: (list) => panelView.setNearbyCache(list),
  };

  const mc = createMapController(S, callbacks);
  mc.map.native?.once?.("render", () => perfMark("app:map-first-render"));
  mc.map.native?.once?.("idle", () => perfMark("app:map-first-idle"));
  const widgetPlugin = androidFavoriteWidget();
  let weather = null;
  const appearance = createAppearance(store, {
    root: document.documentElement,
    systemDark: window.matchMedia("(prefers-color-scheme: dark)"),
    forceDark: () => Boolean(weather?.isDark()),
    onChange(change) {
      mc.onThemeChange(change);
      syncThemeMeta({
        theme: change.theme,
        colorMode: change.colorMode,
        modePreference: store.get().theme,
      });
      widgetPlugin?.setAppearance?.({ theme: change.theme, colorMode: change.colorMode })
        .catch((error) => console.warn("Favorite widget appearance could not be saved", error));
    },
  });
  // Debounced: the map is full-bleed, so only real viewport/side-panel changes resize it.
  let resizeTimer = null;
  new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => mc.map.invalidateSize({ animate: false, debounceMoveend: true }), 120);
  }).observe(mc.map.getContainer());
  const favoriteWidget = widgetPlugin && createFavoriteWidgetSync({
    plugin: widgetPlugin,
    state: S,
    map: mc,
    getReference: () => S.kesifBolge || S.semt || S.ben || DEFAULT_HUB,
    isForeground: () => !document.hidden,
    onError: (error) => console.warn("Favorite widget snapshot could not be saved", error),
  });
  if (favoriteWidget) {
    callbacks.onWidgetVehicles = favoriteWidget.refreshVehicles;
    callbacks.onWidgetStopEtas = favoriteWidget.refreshStopEtas;
  }
  const views = createViews(S, mc, callbacks);
  const bottomSheet = createBottomSheet(mc, {
    getFocus: () => mc.getRailFocusPoint() || S.bulundugumDurak || S.ben || null,
  });
  const navigation = createNavigation(store, mc, bottomSheet, ciz);
  const liveUpdates = createLiveUpdates(S, mc, {
    sayfa: navigation.sayfa, ciz, refreshWidgetExpiry: favoriteWidget?.refreshExpiry,
  });
  const pwaInstall = createPwaInstall(S, { sayfa: navigation.sayfa, panelYenile });
  const panelView = createPanelView(S, mc, views, navigation, pwaInstall);
  const settings = createSettings(store, mc);

  const homeSearch = createHomeSearch(store, mc, {
    ciz,
    openStopBoard: callbacks.openStopBoard,
    openLine: (hat) => navigation.git({ tur: "hat", hat }),
    openRail: (id) => navigation.git({ tur: "rhat", id }),
    sayfa: navigation.sayfa,
  });
  homeSearch.bind();
  settings.bind();
  bindViewEvents(store, mc, { navigation, panelView, views, pwaInstall, homeSearch });
  bottomSheet.bind();
  createLineFocusUi(S, mc, { odakKapat: navigation.odakKapat }).bind();
  bindPlatformEvents({
    getModalInstance: views.modal.peek,
    hasHistory: navigation.hasHistory,
    geri: navigation.geri,
    panelKonum: bottomSheet.panelKonum,
    panelAyarla: bottomSheet.panelAyarla,
  });
  pwaInstall.bind();
  liveUpdates.startTimers();

  initLang();
  ensureToastContainer();
  loadIettStopCatalog(S).catch(() => {});
  API.tarife?.yukle?.({ canli: false }).catch(() => {});
  const preferencesReady = settings.restore();
  accountReady = preferencesReady.then(savedPlaces.restore).catch(() => {});
  await preferencesReady;
  if (favoriteWidget) {
    KV.onFavoritesSaved(favoriteWidget.save);
    void favoriteWidget.save(S);
  }
  const pilotLayers = createPilotLayersController({
    map: mc.map,
    storage: KV,
    container: document.querySelector("#pilotLayersControl"),
    statusContainer: document.querySelector("#pilotLayersStatus"),
  });
  // Hat odağı veya çevrimdışı raylı sistem ekranı açıkken pilot katmanlar (minibüs, taksi…)
  // da gizlenir; çıkışta geri gelir.
  const pilotGizli = () => Boolean(mc.getLineFocus()) || mc.isRailMode() || Boolean(mc.isLineView?.());
  pilotLayers.setSuppressed(pilotGizli());
  mc.map.on("linefocuschange", () => pilotLayers.setSuppressed(pilotGizli()));
  mc.map.on("railmodechange", () => pilotLayers.setSuppressed(pilotGizli()));
  mc.map.on("lineviewchange", () => pilotLayers.setSuppressed(pilotGizli()));
  void pilotLayers.restore();
  liveUpdates.connectStream();
  ciz(true);
  const deepLink = parseDeepLink(window.location.search) || parseDeepLink(locationParams(window.location));
  if (deepLink) navigation.git(deepLink);
  // Hava teması en son ve ayrı parça olarak: veri gelmezse uygulama normal temada kalır.
  void import("./weatherTheme.js").then(({ createWeatherTheme }) => {
    weather = createWeatherTheme({
      getLocation: () => S.ben,
      onChange() {
        appearance.refresh();
        const root = document.documentElement;
        mc.onThemeChange({ theme: root.dataset.theme, colorMode: root.dataset.colorMode });
      },
    });
    callbacks.weatherTheme = weather;
    weather.start();
    let lastBen = S.ben;
    store.subscribe(() => {
      if (S.ben === lastBen) return;
      lastBen = S.ben;
      weather.locationChanged();
    });
  }).catch(() => {});
  warmUpViews(views);
}

/**
 * İlk ekrandan sonra, tarayıcı boşta kalınca sık açılan ekranların kodunu önceden yükler: durağa,
 * rotaya ya da hatta dokununca parça indirilmeyi beklemesin (yavaş ağda saniyeler sürüyordu).
 * Görünüm nesneleri kurulmaz; yalnız modüller önbelleğe alınır.
 */
function warmUpViews(views) {
  if (typeof window === "undefined") return;
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1));
  setTimeout(() => idle(() => {
    for (const name of ["modal", "busView", "routeView", "railView"]) {
      void views[name]?.preload?.();
    }
  }, { timeout: 4000 }), 3000);
}
