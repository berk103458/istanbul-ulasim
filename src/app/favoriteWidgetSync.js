import {
  createFavoriteWidgetPublisher, nextWidgetGpsEta, widgetLine, widgetStop,
} from "../core/favoriteWidget.js";

// Only reuse trips already refreshed by the app. A widget must not start its own polling.
export function createFavoriteWidgetSync({ plugin, state, map, getReference, isForeground, now = Date.now, onError }) {
  let favorites;
  const { publish } = createFavoriteWidgetPublisher({ plugin, getFavorites: () => favorites, now, onError });

  function collect(hat) {
    const directions = Object.entries(state.hatVeri[hat]?.duraklar || {});
    if (!directions.length) return [];
    const updates = [];
    const line = widgetLine(hat);
    const add = (favorite, approaching) => {
      const eta = nextWidgetGpsEta(approaching, now());
      if (eta) updates.push({ favorite, eta });
    };

    if (favorites.favoriler.includes(hat)) {
      add(line, directions.flatMap(([direction]) => {
        const target = map.hedefDurak(hat, direction, getReference());
        return target ? map.yaklasanOtobusler(hat, direction, target.i) : [];
      }));
    }

    for (const stop of favorites.favoriDuraklar) {
      const favorite = widgetStop(stop);
      if (favorite?.provider !== "iett") continue;
      add(favorite, directions.flatMap(([direction, stops]) => {
        const index = stops.findIndex((routeStop) => String(routeStop.kod) === favorite.id);
        return index >= 0 ? map.yaklasanOtobusler(hat, direction, index) : [];
      }));
    }
    return updates;
  }

  function save(stored) {
    const current = favorites ?? state;
    favorites = {
      favoriler: Array.isArray(stored.favoriler) ? [...stored.favoriler] : [...current.favoriler],
      favoriDuraklar: Array.isArray(stored.favoriDuraklar) ? [...stored.favoriDuraklar] : [...current.favoriDuraklar],
    };
    const loadedLines = new Set([...state.aktifHatlar, ...favorites.favoriler]);
    return publish(favorites, isForeground() ? [...loadedLines].flatMap(collect) : []);
  }

  function refreshVehicles(hat) {
    if (favorites && isForeground()) return publish(favorites, collect(hat));
  }

  function refreshStopEtas(stop, etas) {
    if (favorites && isForeground()) {
      const favorite = widgetStop(stop);
      return publish(favorites, etas.map((eta) => ({ favorite, eta })));
    }
  }

  function refreshExpiry() {
    if (favorites && isForeground()) return publish(favorites);
  }

  return { save, refreshVehicles, refreshStopEtas, refreshExpiry };
}
