/**
 * Canlı Yolculuk anlık hesapları (saf): Android takibinin durumundan (bacak, durak, konum, hız)
 * ve canlı veriden (araç, trafik, sıradaki otobüs) şunları çıkarır:
 * - şu an neredesin (durakta / sıradaki durak / yürüyüş / durakta bekleme),
 * - bindiğin araç, inişe kalan süre (trafik + durak beklemesi), toplam varış saati,
 * - sonraki aktarma: yürüyüş, otobüsün gelişi, yetişip yetişmeyeceğin,
 * - rotadan çıktıysan (farklı durakta indiysen) aktarmaya / varışa kalan yürüme.
 */
import { bacakHizi } from "./liveSim.js";
import { Zaman } from "../core/time.js";

const YURUME_MS = 1.33; // ~4.8 km/sa
const SOKAK_KATSAYI = 1.3; // kuş uçuşu → sokak
const DURAK_BEKLEME_MS = 18_000;
const TRAFIKLI_MODLAR = new Set(["otobus", "minibus"]);

function mesafe(a, b) {
  if (!a || !b) return null;
  const r = Math.PI / 180;
  const dLat = Math.sin(((b.lat - a.lat) * r) / 2);
  const dLon = Math.sin(((b.lon - a.lon) * r) / 2);
  const h = dLat * dLat + Math.cos(a.lat * r) * Math.cos(b.lat * r) * dLon * dLon;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

function bacakUzunluk(leg) {
  const s = leg?.stops || [];
  let m = 0;
  for (let k = 1; k < s.length; k++) m += mesafe(s[k - 1], s[k]) || 0;
  return m;
}

/** Bacağın planlanan süresi (ms). */
export function bacakSuresiMs(leg, meta) {
  const d = leg?.segmentDurationsMs;
  if (Array.isArray(d) && d.length) return d.reduce((a, b) => a + b, 0);
  if (Number.isFinite(meta?.sureMs) && meta.sureMs > 0) return meta.sureMs;
  const m = bacakUzunluk(leg);
  return meta?.kind === "walk" ? (m * SOKAK_KATSAYI) / YURUME_MS * 1000 : (m / (18 / 3.6)) * 1000;
}

/** Tarifeye göre ilerleme değerinden (ör. 2.4 = 2. ile 3. durak arası) kalan süre. */
function planKalanMs(leg, ilerleme) {
  const d = leg?.segmentDurationsMs;
  if (!Array.isArray(d) || !Number.isFinite(ilerleme)) return null;
  let ms = 0;
  for (let k = Math.floor(ilerleme); k < d.length; k++) ms += k === Math.floor(ilerleme) ? (1 - (ilerleme - k)) * d[k] : d[k];
  return ms;
}

/** gelis() sonucu (hizmet günü dakikası, 04:00 öncesi 1440+) → epoch ms. */
function gelisMs(g, nowMs) {
  if (!g || !Number.isFinite(g.dk)) return null;
  const d = new Date(nowMs);
  const kalan = g.dk - (Zaman.simdi(d) + d.getSeconds() / 60);
  return nowMs + (kalan < -720 ? kalan + 1440 : kalan) * 60_000;
}

/**
 * @param {object} p
 * @param {object} p.state Android takip durumu (status, progress, position, gpsStatus, boardedLegs)
 * @param {object[]} p.legMeta convertRouteToJourneyLegs().legMeta
 * @param {object[]} p.legs convertRouteToJourneyLegs().legs
 * @param {number} [p.now]
 * @param {object} [p.deps] aracBul(hat, konum) → {kapino, plaka, hiz}; koridorKmSa(a, b) → km/sa;
 *   gelis(meta, enErkenMs) → bu andan sonra durağa gelen ilk araç {dk (gün dakikası), kaynak, kapino}
 *   | null (yok) | undefined (henüz yükleniyor)
 */
export function yolculukCanli({ state, legMeta, legs, now = Date.now(), deps = {} } = {}) {
  const p = state?.progress;
  if (state?.status !== "active" || !p || !Array.isArray(legMeta) || !Array.isArray(legs)) return null;
  const i = Number.isInteger(p.legIndex) ? p.legIndex : 0;
  const meta = legMeta[i];
  const leg = legs[i];
  if (!meta || !leg) return null;
  const pos = state.position && Number.isFinite(state.position.lat) ? state.position : null;
  const boarded = Array.isArray(state.boardedLegs) && state.boardedLegs.includes(i);
  const transit = meta.kind === "transit";
  const stopIndex = Number.isInteger(p.stopIndex) ? p.stopIndex : null;
  const dest = leg.stops[leg.stops.length - 1];
  const kalanM = Number.isFinite(p.remainingMeters) ? p.remainingMeters : null;
  const kalanDurak = Number.isFinite(p.remainingStops) ? p.remainingStops : null;
  const gelis = (m, enErkenMs) => (typeof deps.gelis === "function" ? deps.gelis(m, enErkenMs) : undefined);

  // Durakta bekliyorsun: binmedin, bu hattın ilk durağındasın (ya da henüz ilerleme yok).
  const bekliyor = transit && !boarded && (stopIndex == null || stopIndex === 0) && p.source !== "estimated";

  // Bindiğin araç: konumuna en yakın canlı araç (aynı hat).
  let arac = null;
  if (transit && boarded && pos && meta.line && typeof deps.aracBul === "function") {
    arac = deps.aracBul(meta.line, pos) || null;
  }

  // Bu bacakta kalan süre.
  let legKalanMs;
  if (!transit) {
    // Sokak çizgisi biliniyorsa mesafe gerçektir; yoksa kuş uçuşuna sokak payı eklenir.
    const m = p.walk?.remainingM ?? ((kalanM ?? (pos ? mesafe(pos, dest) : bacakUzunluk(leg))) || 0) * SOKAK_KATSAYI;
    legKalanMs = m / YURUME_MS * 1000;
  } else if (TRAFIKLI_MODLAR.has(meta.mode) && kalanM != null) {
    const planMs = bacakSuresiMs(leg, meta);
    const uz = bacakUzunluk(leg);
    const tipik = planMs > 0 && uz > 0 ? Math.min(40, Math.max(8, (uz / 1000) / (planMs / 3_600_000))) : 15;
    const gozlenen = Number.isFinite(arac?.hiz) && arac.hiz > 0
      ? arac.hiz
      : p.source === "gps" && Number.isFinite(pos?.speedKmh) && pos.speedKmh > 3 ? pos.speedKmh : null;
    const nerede = pos || leg.stops[Math.max(0, stopIndex ?? 0)];
    const koridor = typeof deps.koridorKmSa === "function" ? deps.koridorKmSa(nerede, dest) : null;
    const v = bacakHizi({ gozlenen, tipik, koridor: Number.isFinite(koridor) ? koridor : null });
    legKalanMs = (kalanM / (v / 3.6)) * 1000 + Math.max(0, (kalanDurak ?? 1) - 1) * DURAK_BEKLEME_MS;
  } else {
    legKalanMs = planKalanMs(leg, p.progressValue) ?? bacakSuresiMs(leg, meta);
  }

  // Durakta beklerken otobüsün gelişi.
  let bekleme = null;
  if (bekliyor) {
    const g = gelis(meta, now);
    const at = gelisMs(g, now);
    bekleme = { line: meta.line, stop: leg.stops[0]?.name || meta.fromName || "", yukleniyor: g === undefined };
    if (at != null) {
      bekleme.dk = Math.max(0, Math.round((at - now) / 60_000));
      bekleme.kaynak = g.kaynak || null;
      bekleme.at = at;
      bekleme.durak = Number.isFinite(g.durak) ? g.durak : null;
      legKalanMs += Math.max(0, at - now);
    }
  }
  const legBitis = now + Math.max(0, legKalanMs);

  // Sonraki toplu taşıma bacağı (aktarma) ve toplam varış.
  let aktarma = null;
  let t = legBitis;
  for (let j = i + 1; j < legMeta.length; j++) {
    const mj = legMeta[j];
    if (!mj || !legs[j]) continue;
    if (mj.kind === "walk") {
      t += bacakSuresiMs(legs[j], mj);
      continue;
    }
    if (!aktarma) {
      const varis = t;
      // Durağa varmandan en çok 1 dk önce gelen araç da sayılır ("yetişmek zor").
      const g = gelis(mj, varis - 60_000);
      const at = gelisMs(g, now);
      aktarma = {
        legIndex: j,
        line: mj.line,
        color: mj.color || null,
        mode: mj.mode,
        stop: legs[j].stops[0]?.name || mj.fromName || "",
        // Daha önce hiç araca binilmediyse bu aktarma değil, ilk binilecek araçtır.
        ilk: !legMeta.slice(0, j).some((x) => x?.kind === "transit"),
        yurumeDk: Math.round((varis - legBitis) / 60_000),
        varisDk: Math.max(0, Math.round((varis - now) / 60_000)),
        yukleniyor: g === undefined,
      };
      if (at != null) {
        aktarma.otobusDk = Math.max(0, Math.round((at - now) / 60_000));
        aktarma.kaynak = g.kaynak || null;
        aktarma.at = at;
        aktarma.durum = at >= varis + 60_000 ? "yetisir" : at >= varis - 30_000 ? "zor" : "kacar";
        if (at > t) t = at;
      }
    }
    t += bacakSuresiMs(legs[j], mj);
  }

  // Şu an neredesin.
  let burada;
  if (!transit) {
    burada = { tip: "walk", stop: dest?.name || meta.toName || "", metre: p.walk?.remainingM ?? kalanM, dk: Math.max(1, Math.round(legKalanMs / 60_000)), yuru: state.gpsStatus === "stale" ? null : p.walk || null, son: i === legs.length - 1 };
  } else if (bekliyor) {
    burada = { tip: "wait", stop: leg.stops[0]?.name || meta.fromName || "", line: meta.line };
  } else if (p.atStop?.name) {
    const son = Number.isInteger(p.atStop.index) && p.atStop.index >= leg.stops.length - 1;
    burada = { tip: son ? "alight" : "at", stop: p.atStop.name, next: son ? null : p.nextStop?.name || null };
  } else {
    burada = { tip: "next", stop: p.nextStop?.name || dest?.name || "" };
  }

  // Rotadan çıktın (ör. farklı durakta indin): aktarma durağına ya da varışa kalan yürüme.
  let disarida = null;
  if (transit && state.gpsStatus === "off-route" && pos && (boarded || (p.confirmedStopIndex ?? 0) >= 1)) {
    const hedefLeg = aktarma ? legs[aktarma.legIndex] : legs[legs.length - 1];
    const hedef = aktarma ? hedefLeg.stops[0] : hedefLeg.stops[hedefLeg.stops.length - 1];
    const m = mesafe(pos, hedef);
    if (m != null) {
      disarida = {
        hedef: hedef?.name || "",
        aktarma: Boolean(aktarma),
        metre: Math.round(m * SOKAK_KATSAYI),
        dk: Math.max(1, Math.round((m * SOKAK_KATSAYI) / YURUME_MS / 60)),
      };
    }
  }

  return {
    legIndex: i,
    burada,
    arac,
    bekleme,
    inis: transit ? { dk: Math.max(0, Math.round((legBitis - now) / 60_000)), saat: legBitis, kalanDurak } : null,
    varis: { dk: Math.max(0, Math.round((t - now) / 60_000)), saat: t },
    aktarma,
    disarida,
    yaklasiyor: transit && boarded && kalanDurak != null && kalanDurak > 0 && kalanDurak <= 2 ? kalanDurak : null,
  };
}
