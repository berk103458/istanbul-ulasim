import { hizmetGunu } from "../core/time.js";

const METRO_URL = "https://www.metro.istanbul/icerik/Gece-Metrosu";
const IETT_URL = "https://iett.istanbul/icerik/gece-hatlari";
const FERRY_WINTER_URL = "https://sehirhatlari.istanbul/tr/duyurular/sehir-hatlari-kis-tarifesine-geciyor-3788";
const METRO_LINES = new Set(["M1A", "M1B", "M2", "M4", "M5", "M6", "M7"]);
const IETT_LINES = new Set([
  "25G", "40", "11ÜS", "19S", "15F", "130A", "E-10", "H-2", "H-6", "KM13", "UM73", "50G", "55G",
]);
export const NIGHT_SERVICE_LINES = Object.freeze({
  metro: Object.freeze([...METRO_LINES]),
  iett: Object.freeze([...IETT_LINES]),
  sehirhatlari: Object.freeze(["768", "770"]),
});
const WEEKEND_NIGHTS = [5, 6];
const MIDNIGHT = 24 * 60;
const FERRY_FIRST_DEPARTURE = 23 * 60 + 45;
const FERRY_LAST_DEPARTURE = MIDNIGHT + 5 * 60 + 30;

/**
 * Returns a published regular-night rule for the given instant, or null for unknown lines.
 * serviceDate is the evening date. serviceDays uses Sunday = 0, with null for unknown days.
 * inWindow describes the regular schedule; null requires a line/direction timetable lookup.
 */
export function getNightService(operator, line, at = new Date(), { station } = {}) {
  const day = hizmetGunu(at, 6 * 60);
  if (!day) return null;
  const code = String(line ?? "").trim().toUpperCase();
  const { tarih: serviceDate, haftaGunu, dakika } = day;
  const weekendNight = WEEKEND_NIGHTS.includes(haftaGunu);

  if (operator === "metro" && METRO_LINES.has(code)) {
    const excludedStations = code === "M2" ? ["Seyrantepe"] : [];
    return {
      serviceDate,
      serviceDays: [...WEEKEND_NIGHTS],
      sourceUrl: METRO_URL,
      inWindow: weekendNight && dakika >= MIDNIGHT &&
        !excludedStations.some((name) => name.toUpperCase() === station?.trim().toUpperCase()),
      headwayMin: 30,
      excludedStations,
    };
  }

  if (operator === "iett" && IETT_LINES.has(code)) {
    const saturdayOnly = code === "KM13" || code === "UM73";
    return {
      serviceDate,
      serviceDays: saturdayOnly ? [6] : null,
      sourceUrl: IETT_URL,
      inWindow: saturdayOnly && haftaGunu !== 6 ? false : null,
    };
  }

  if (operator === "sehirhatlari" && NIGHT_SERVICE_LINES.sehirhatlari.includes(code)) {
    if (serviceDate < "2026-09-07" || serviceDate > "2027-06-27") return null;
    return {
      serviceDate,
      serviceDays: code === "768" ? [...WEEKEND_NIGHTS] : [0, 1, 2, 3, 4, 5, 6],
      sourceUrl: FERRY_WINTER_URL,
      timetableUrl: code === "768"
        ? "https://sehirhatlari.istanbul/tr/seferler/ic-hatlar/istanbul-ici-hatlar/kadikoy-karakoy-besiktas-768"
        : "https://sehirhatlari.istanbul/tr/seferler/ic-hatlar/adalar-hatlari/bostanci-adalar-ring-hatti-770",
      inWindow: code === "768"
        ? weekendNight && dakika >= FERRY_FIRST_DEPARTURE && dakika <= FERRY_LAST_DEPARTURE
        : null,
    };
  }

  return null;
}
