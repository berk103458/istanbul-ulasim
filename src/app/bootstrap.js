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
import { yarimPay, yerlesimiUygula } from "./gorunumYerlesimi.js";
import { kisayollariBagla } from "./kisayollar.js";
import { createBottomSheet } from "./bottomSheet.js";
import { createFavoriteWidgetSync } from "./favoriteWidgetSync.js";
import { hatlariIzle } from "./lineAlerts.js";
import { createOfflineStrip } from "./offlineStrip.js";
import { createLiveLocation } from "./liveLocation.js";
import { durakTarifesi, yayinTarifesi } from "../core/scheduledArrivals.js";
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
import { bindViewEvents, yeniRota } from "./viewEvents.js";
import { createViews } from "./views.js";

export async function bootstrap() {
  perfMark("app:bootstrap-start");
  setWorkerUrl(mapWorkerUrl);
  setWorkerCount(2);
  const store = createAppStore();
  const S = store.get();
  let sonSayfa = "";
  const ciz = (degisti) => {
    // Başka sayfa açıldı: harita takibi bırakılır, yoksa açılan hattan sana geri kaçardı.
    const p = navigation.sayfa();
    const anahtar = [p.tur, p.hat, p.id, p.kapino, p.url, S.yigin.length].join("|");
    if (sonSayfa && anahtar !== sonSayfa) callbacks.liveLocation?.follow(false);
    sonSayfa = anahtar;
    const sonuc = panelView.ciz(degisti);
    callbacks.journeyStrip?.refresh();
    callbacks.offlineStrip?.refresh();
    return sonuc;
  };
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
    sekmeAc: (sekme) => {
      yeniRota(S, sekme);
      navigation.selectTab(sekme);
      return ciz(true);
    },
    openStopBoard: async (stop) => (await views.modal.get()).openStopBoard(stop),
    openFavoriteFolders: async (options) => (await views.modal.get()).openFavoriteFolders(options),
    openIspark: async (park) => (await views.modal.get()).openIspark(park),
    openSettings: async () => (await views.modal.get()).openSettings(),
    setRoutePlace: async (alan, yer) => (await views.routeView.get()).setRoutePlace(alan, yer),
    yolSuresi: async (a, b) => (await views.routeView.get()).yolSuresi(a, b),
    applyTheme: (gorunum) => {
      const result = appearance.select(gorunum);
      syncChrome();
      // Ana panosu Harita Öncelikli'de durak durak, diğerlerinde hat + yön başına tek satırdır.
      if (navigation.sayfa().tur === "yakin") ciz(false);
      return result;
    },
    setNearbyCache: (list) => panelView.setNearbyCache(list),
  };

  const syncChrome = () => {
    const { theme, colorMode } = document.documentElement.dataset;
    syncThemeMeta({ theme, colorMode, modePreference: S.gorunum === "otomatik" ? "system" : "sabit" });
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
      yerlesimiUygula(change.theme);
      syncChrome();
      // Yerel eklenti yalnız "a" temasını ve açık/koyu modu bilir; renkler onun kendi kaynaklarındadır.
      widgetPlugin?.setAppearance?.({ theme: "a", colorMode: change.colorMode })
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
    // Widget uygulama açılmadan da sıradaki kalkışları gösterir: önce durağın yayınlanmış saatleri, kaynak
    // yoksa son alınanlar, o da yoksa gömülü tarife (yalnız hat başına yakın durakta).
    loadSchedule: async (kod) => {
      const ag = await API.loadIettAg();
      const konum = ag?.duraklar?.[kod];
      const saatler = !konum ? [] : await API.transitous.yakinDuraklar(konum[0], konum[1], 80)
        .then((l) => l.find((d) => String(d.kod) === String(kod)))
        .then((d) => (d?.stopId ? API.transitous.durakSaatleri(d.stopId, 400) : []))
        .catch(() => []);
      const yayin = yayinTarifesi(saatler);
      if (yayin) {
        void KV.set("widgetTarife", { kod, yayin });
        return yayin;
      }
      const eski = await KV.get("widgetTarife").catch(() => null);
      if (eski?.kod === kod && eski.yayin?.items?.some(([dk]) => eski.yayin.baseMs + dk * 60_000 > Date.now())) return eski.yayin;
      return durakTarifesi({ ag, sefer: await API.ag.sefer(), kod });
    },
    onError: (error) => console.warn("Favorite widget snapshot could not be saved", error),
  });
  if (favoriteWidget) {
    callbacks.onWidgetVehicles = favoriteWidget.refreshVehicles;
    callbacks.onWidgetStopEtas = favoriteWidget.refreshStopEtas;
  }
  const views = createViews(S, mc, callbacks);
  const bottomSheet = createBottomSheet(mc, {
    getHalf: () => yarimPay(),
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
    rotaAc: () => callbacks.sekmeAc("rota"),
    rotaKur: (yer) => callbacks.setRoutePlace("nereye", yer),
    openLine: (hat) => navigation.git({ tur: "hat", hat }),
    openRail: (id) => navigation.git({ tur: "rhat", id }),
    sayfa: navigation.sayfa,
  });
  homeSearch.bind();
  settings.bind();
  const liveLocation = createLiveLocation({
    S, mc,
    onMoved() {
      const p = navigation.sayfa();
      if (["yakin", "duraklar"].includes(p.tur) && !S.semt && !S.kesifBolge && !views.modal.peek()?.isOpen?.()) ciz(false);
    },
  });
  callbacks.liveLocation = liveLocation;
  // Panel tam açıksa yarıya iner: canlı yolculukta harita da görünür.
  callbacks.panelNormal = () => {
    if (navigation.panelKonum?.() !== "normal") navigation.panelAyarla?.("normal");
  };
  void liveLocation.start();
  // Süren yolculuk şeridi yalnız Android uygulamasında çalışır: kodu ayrı parçada, yalnız orada yüklenir.
  if (window.Capacitor?.getPlatform?.() === "android") {
    void import("./journeyStrip.js").then(({ createJourneyStrip }) => {
      callbacks.journeyStrip = createJourneyStrip({
        sayfa: navigation.sayfa,
        openJourney() {
          navigation.selectTab("rota");
          ciz(true);
          liveLocation.follow(true);
        },
        // Uygulama yolculuk sürerken yeniden açıldı: varış bilgisi ve sapma düzeltmesi sekme beklemeden sürer.
        onActive: async () => (await views.routeView.get()).yolculukSurdur(),
      });
      return callbacks.journeyStrip.start();
    }).catch(() => {});
  }
  callbacks.offlineStrip = createOfflineStrip({ onChange: () => ciz(false) });
  callbacks.offlineStrip.start();
  bindViewEvents(store, mc, { navigation, panelView, views, pwaInstall, homeSearch, liveLocation });
  bottomSheet.bind();
  kisayollariBagla(S, { ciz, sema: () => navigation.git({ tur: "raysem" }), kesinti: () => callbacks.sekmeAc("kesinti") });
  createLineFocusUi(S, mc, { odakKapat: navigation.odakKapat }).bind();
  bindPlatformEvents({
    getModalInstance: views.modal.peek,
    aramaKapat: homeSearch.aramaKapat,
    hasHistory: navigation.hasHistory,
    geri: navigation.geri,
    anayaDon: navigation.anayaDon,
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
  KV.onFavoritesSaved((f) => void hatlariIzle({ ...S, ...f }).catch(() => {}));
  void hatlariIzle(S).catch(() => {});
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
