/**
 * Yakınımda listesi için durak gruplama (Faz 5).
 *
 * Aynı adlı ve birbirine en fazla `maxDistanceM` metre uzaklıktaki noktalar
 * (ör. Çekmeköy'de otobüs ve minibüs için 4 ayrı "Köyiçi") tek grup olur.
 * Saf fonksiyon: DOM'a ve uygulama durumuna dokunmaz.
 *
 * Girdi: [{ ad, lat, lon, tur, m, ... }] (mesafeye göre sıralı olması beklenir)
 * Çıktı: [{ key, ad, members: [{ stop, index }], minM, modes: [...] }]
 *   - index: girdi dizisindeki sıra (satır açılınca hangi durağın açılacağı)
 *   - grupların sırası, her grubun en yakın üyesinin sırasıdır
 */

const EARTH_M = 6371000;

export function distanceM(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat = toRad((a.lat + b.lat) / 2);
  const x = dLon * Math.cos(lat);
  return Math.sqrt(x * x + dLat * dLat) * EARTH_M;
}

export function normalizeStopName(name) {
  return String(name || "")
    .toLocaleLowerCase("tr")
    .replace(/\s+/g, " ")
    .trim();
}

export function groupNearbyStops(stops, { maxDistanceM = 60 } = {}) {
  const groups = [];
  (stops || []).forEach((stop, index) => {
    if (!stop) return;
    const name = normalizeStopName(stop.ad);
    const hasPos = Number.isFinite(stop.lat) && Number.isFinite(stop.lon);
    const target = name && hasPos
      ? groups.find((g) => g.name === name && g.members.some(({ stop: s }) =>
        Number.isFinite(s.lat) && Number.isFinite(s.lon) && distanceM(s, stop) <= maxDistanceM))
      : null;
    if (target) {
      target.members.push({ stop, index });
      return;
    }
    groups.push({ name, members: [{ stop, index }] });
  });
  return groups.map((g) => {
    const ms = g.members.map(({ stop }) => stop.m).filter(Number.isFinite);
    const modes = [...new Set(g.members.map(({ stop }) => stop.tur).filter(Boolean))];
    return {
      key: `${g.name}#${g.members[0].index}`,
      ad: g.members[0].stop.ad,
      members: g.members,
      minM: ms.length ? Math.min(...ms) : null,
      modes,
    };
  });
}
