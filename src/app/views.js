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
      pending ??= loadModule().then((m) => {
        instance = make(m);
        return instance;
      });
      return pending;
    },
    preload: () => loadModule().then(() => undefined, () => { module = undefined; }),
    peek: () => instance,
  };
}

export function createViews(S, mc, callbacks) {
  return {
    nearbyView: createNearbyView(S, mc, callbacks),
    modal: lazyView(() => import("../views/stopModal.js"), (m) => m.createStopModal(S, mc, callbacks)),
    routeView: lazyView(() => import("../views/routeView.js"), (m) => m.createRouteView(S, mc, callbacks)),
    busView: lazyView(() => import("../views/busView.js"), (m) => m.createBusView(S, mc, callbacks)),
    railView: lazyView(() => import("../views/railView.js"), (m) => m.createRailView(S, mc, callbacks)),
    offlineRailView: lazyView(() => import("../views/offlineRailScreen.js")),
    ferryView: lazyView(() => import("../views/ferryView.js"), (m) => m.createFerryView(S, mc, callbacks)),
    disruptionView: lazyView(() => import("../views/disruptionView.js"), (m) => m.createDisruptionView(callbacks)),
  };
}
