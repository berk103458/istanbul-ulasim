/**
 * Favori durak yardımcıları (durak panosu).
 */
import { Core } from "../../core/geo.js";
import { favoriteStopId } from "../../core/favorites.js";
import { t } from "../../i18n/index.js";
import { bas } from "../../ui/format.js";

export function normalizeStopForFavorites(stop) {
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

export function findFavStopIndex(S, stop) {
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

export function isFavStop(S, stop) {
  return findFavStopIndex(S, stop) >= 0;
}
