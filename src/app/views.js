import { createNearbyView } from "../views/nearbyView.js";

/**
 * Tembel görünüm: modül ilk ihtiyaçta yüklenir. preload() yalnız modülü indirir (görünüm
 * kurulmaz); ilk ekrandan sonra boşta çağrılır ki dokununca beklenmesin.
 */
function lazyView(load, make = (m) => m) {
  let instance;
  let pending;
  let module;

  const loadModule = () => (module ??= load());
  return {
    async get() {
      if (instance) return instance;
      // Başarısız yükleme (çevrimdışı, yayın sonrası eski parça) önbelleğe alınmaz: "Yeniden dene" gerçekten
      // yeniden indirir.
      pending ??= loadModule().then(
        (m) => {
          instance = make(m);
          return instance;
        },
        (err) => {
          pending = module = undefined;
          throw err;
        }
      );
      return pending;
    },
    preload: () => loadModule().then(() => undefined, () => { module = undefined; }),
    peek: () => instance,
  };
}

/**
 * Yeni yayından sonra açık sekme eski karma adlı bir parçayı isterse (silinmiş → 404) sayfa bir kez
 * yenilenir; oturum başına tek deneme, döngü olmaz.
 */
function reloadOnStaleChunk() {
  if (typeof window === "undefined" || !window.addEventListener) return;
  window.addEventListener("vite:preloadError", (event) => {
    try {
      if (sessionStorage.getItem("ulasim.chunkReload")) return;
      sessionStorage.setItem("ulasim.chunkReload", "1");
    } catch {
      return;
    }
    event.preventDefault?.();
    window.location.reload();
  });
}

export function createViews(S, mc, callbacks) {
  reloadOnStaleChunk();
  return {
    nearbyView: createNearbyView(S, mc, callbacks),
    modal: lazyView(() => import("../views/stopModal.js"), (m) => m.createStopModal(S, mc, callbacks)),
    routeView: lazyView(() => import("../views/routeView.js"), (m) => m.createRouteView(S, mc, callbacks)),
    busView: lazyView(() => import("../views/busView.js"), (m) => m.createBusView(S, mc, callbacks)),
    railView: lazyView(() => import("../views/railView.js"), (m) => m.createRailView(S, mc, callbacks)),
    offlineRailView: lazyView(() => import("../views/offlineRailScreen.js")),
    ferryView: lazyView(() => import("../views/ferryView.js"), (m) => m.createFerryView(S, mc, callbacks)),
    disruptionView: lazyView(() => import("../views/disruptionView.js"), (m) => m.createDisruptionView({ ...callbacks, state: S })),
  };
}
