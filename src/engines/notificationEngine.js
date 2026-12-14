/**
 * Notification & Alert Engine:
 * - Stop/Bus arrival alerts
 * - Favorite line disruption alerts
 * - Web Notification API + `#toastKutu` in-app toast banner
 */
import { CLOCK_SKEW_MS, STALE_GPS_SEC } from "./etaEngine.js";
import { bildirimKimligi, destekleniyor, goster, iptal, izinDurumu, izinIste, izinYenile, yerelMi, zamanla } from "../core/systemNotify.js";

const BILDIRIM_KAPALI_BASLIK = "Bildirim izni kapalı";
const BILDIRIM_KAPALI = "Sistem bildirimi gelmez; uyarı yalnız uygulama açıkken ekranda görünür.";

export const NotificationEngine = (() => {
  const watches = new Map();
  const notifiedKeys = new Map();
  const seenDisruptions = new Set();
  let nextId = 1;
  let toastTimer = null;

  function showToast(title, message = "", type = "info") {
    if (typeof document === "undefined") return;
    const box = document.querySelector("#toastKutu");
    if (!box) return;

    // Kutu yalnız konumlandırır; görünen kart (arka plan, çerçeve) .toast-oge öğesidir.
    // Önceden metin doğrudan saydam kutuya yazılıyordu: harita ve durak başlığının üstünde
    // okunmaz biçimde duruyordu.
    const item = document.createElement("div");
    item.className = "toast-oge";
    item.dataset.type = type;
    const strong = document.createElement("strong");
    strong.textContent = title;
    item.appendChild(strong);
    if (message) {
      const span = document.createElement("span");
      span.textContent = message;
      item.appendChild(span);
    }
    box.replaceChildren(item);

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (item.isConnected) item.remove();
    }, 5500);
  }

  function fireWebNotification(title, body, id = bildirimKimligi(title)) {
    goster(id, title, body);
  }

  /** Alarmın sistem bildirimi kimliği (aynı alarmın bildirimi tekrar gelirse öncekinin yerine geçer). */
  const alarmKimligi = (watch) => bildirimKimligi("alarm:" + watch.id);

  /**
   * Android: en yakın aracın tahmini varışından eşik kadar önceye sistem bildirimi kurar. Uygulama
   * arka planda/kapalıyken de gelir; her yeni tahminde yeniden kurulur (yalnız taze GPS'li araç).
   */
  function zamanlaAlarm(watch, etas) {
    if (!watch.durakKod || !Array.isArray(etas)) return;
    const now = Date.now();
    const esik = watch.thresholdMin * 60;
    const aday = etas
      .filter((e) => Number.isFinite(e?.saniye) && e.saniye > esik &&
        (e.durumKod === "ON_TIME" || e.durumKod === "DELAYED") &&
        Number.isFinite(e.gpsMs) && now - e.gpsMs <= STALE_GPS_SEC * 1000)
      .sort((a, b) => a.saniye - b.saniye)[0];
    const id = alarmKimligi(watch);
    if (!aday) {
      if (watch.zamanlandi) {
        iptal(id);
        watch.zamanlandi = false;
      }
      return;
    }
    const zaman = now + (aday.saniye - esik) * 1000;
    // Tahmin 20 sn'den az değiştiyse yeniden kurulmaz.
    if (watch.zamanlandi && Math.abs(zaman - watch.zamanlandi) < 20e3) return;
    const title = `${watch.hat} Yaklaşıyor (~${watch.thresholdMin} dk)`;
    const body = `${watch.durakAd} durağına yaklaşık ${watch.thresholdMin} dakika kaldı (tahmini).`;
    if (zamanla(id, zaman, title, body)) watch.zamanlandi = zaman;
  }

  /**
   * Watches a specific bus/transit line at a stop and alerts when ETA <= `thresholdMin`.
   * @param {{ hat: string, durakKod: string, durakAd?: string, yon: string, thresholdMin?: number } | string} target
   * @param {string} durakAd Legacy positional stop name
   * @param {number} [thresholdMin=3]
   * @returns {string|null} Watch ID
   */
  function watchStopBus(target, durakAd, thresholdMin = 3) {
    const options = target && typeof target === "object" ? target : { hat: target, durakAd, thresholdMin };
    const hat = String(options.hat ?? "").trim().toUpperCase();
    const ad = String(options.durakAd ?? "").trim();
    const durakKod = String(options.durakKod ?? "").trim();
    const yon = String(options.yon ?? "").trim();
    if (options === target) {
      if (!hat || !durakKod) return null;
      const existing = getStopWatch(hat, durakKod, yon);
      if (existing) return existing.id;
    }
    const id = "w_" + nextId++;
    const input = options.thresholdMin;
    const threshold = typeof input === "string" && input.trim() ? Number(input) : input;
    const alertThreshold = Math.max(1, Number.isFinite(threshold) ? threshold : 3);
    watches.set(id, {
      id,
      hat,
      durakAd: ad || durakKod,
      ...(durakKod ? { durakKod, yon } : {}),
      thresholdMin: alertThreshold,
      createdAt: Date.now(),
    });

    // Sistem bildirimi izni yoksa alarm yine kurulur ama kullanıcı bunu bilmeli: uyarı yalnız uygulama
    // açıkken ekranda çıkar. İzin sorulup reddedilirse ayrıca söylenir.
    const izin = destekleniyor() ? izinDurumu() : "yok";
    if (izin === "default") {
      // Android'de son bilinen durum "default" olabilir: önce cihazdan okunur, gerekirse sorulur.
      // Web'de izin penceresi kullanıcı eylemi içinde hemen açılır.
      Promise.resolve(yerelMi() ? izinYenile().then((d) => (d === "default" ? izinIste() : d)) : izinIste())
        .then((r) => {
          if (r === "denied") showToast(BILDIRIM_KAPALI_BASLIK, BILDIRIM_KAPALI, "warning");
        })
        .catch(() => {});
    }

    const bilgi = `${hat} · ${ad || durakKod} (≤ ${alertThreshold} dk)`;
    showToast("Alarm Kuruldu", izin === "denied" || izin === "yok" ? `${bilgi}. ${BILDIRIM_KAPALI}` : bilgi, izin === "denied" ? "warning" : "info");
    return id;
  }

  function unwatch(id) {
    notifiedKeys.delete(id);
    const w = watches.get(id);
    if (w?.zamanlandi) iptal(alarmKimligi(w));
    return watches.delete(id);
  }

  function getWatches() {
    return [...watches.values()];
  }

  function getStopWatch(hat, durakKod, yon) {
    const line = String(hat ?? "").trim().toUpperCase();
    const stop = String(durakKod ?? "").trim();
    const direction = String(yon ?? "").trim();
    return getWatches().find((watch) => watch.hat === line && watch.durakKod === stop && watch.yon === direction);
  }

  function clearWatches() {
    for (const w of watches.values()) if (w.zamanlandi) iptal(alarmKimligi(w));
    watches.clear();
    notifiedKeys.clear();
  }

  function alertForEta(watch, etas, durakAd = watch.durakAd) {
    if (!Array.isArray(etas) || !etas.length) return;
    zamanlaAlarm(watch, etas);
    const now = Date.now();
    const notified = notifiedKeys.get(watch.id) || new Map();
    for (const eta of etas) {
      if (!Number.isFinite(eta?.dakika) || eta.dakika < 0 || eta.dakika > watch.thresholdMin) continue;
      if (watch.durakKod) {
        if (!Number.isFinite(eta.gpsMs) || eta.gpsMs <= 0 || eta.gpsMs > now + CLOCK_SKEW_MS ||
            Math.round((now - eta.gpsMs) / 1000) > STALE_GPS_SEC) continue;
        if (eta.durumKod !== "ON_TIME" && eta.durumKod !== "DELAYED") continue;
        if (!Number.isFinite(eta.saniye) || eta.saniye < 0 || eta.saniye > watch.thresholdMin * 60) continue;
      }
      const key = eta.plaka || "next";
      const last = notified.get(key);
      if (last && (now - last.at < 90e3 || (watch.durakKod && eta.gpsMs <= last.gpsMs))) {
        if (!watch.durakKod) return;
        continue;
      }

      notified.set(key, { at: now, gpsMs: eta.gpsMs });
      notifiedKeys.set(watch.id, notified);
      const title = `${watch.hat} Yaklaşıyor (${eta.dakika} dk)`;
      const body = `${watch.durakAd || durakAd} durağına ${eta.dakika} dakika kaldı.`;
      showToast(title, body, "alert");
      // Kurulu (önceden zamanlanmış) bildirimin yerine geçer: aynı alarm iki kez çalmaz.
      if (watch.zamanlandi) {
        iptal(alarmKimligi(watch));
        watch.zamanlandi = false;
      }
      fireWebNotification(title, body, alarmKimligi(watch));
      return;
    }
  }

  /**
   * Evaluate live ETAs for a registered watch, or match legacy positional ETAs by line and stop name.
   * Live ETAs include the source GPS timestamp in `gpsMs` and prediction status from EtaEngine.
   */
  function checkEtas(target, durakAd, etas = []) {
    if (target && typeof target === "object") {
      const watch = watches.get(target.id);
      if (watch?.durakKod) alertForEta(watch, durakAd);
      return;
    }
    if (!watches.size || !Array.isArray(etas) || !etas.length) return;
    const normHat = String(target || "").trim().toUpperCase();
    const normDurak = String(durakAd || "").trim().toLowerCase();

    for (const w of watches.values()) {
      if (w.durakKod || w.hat !== normHat) continue;
      if (w.durakAd && normDurak && w.durakAd.toLowerCase() !== normDurak) continue;
      alertForEta(w, etas, durakAd);
    }
  }

  /**
   * Checks live announcements for new disruptions affecting any favorite line.
   * @param {string[]} favoriteLines
   * @param {Array<{ hatKod?: string, hat?: string, mesaj?: string, saat?: string }>} duyurular
   */
  function checkDisruptions(favoriteLines = [], duyurular = []) {
    if (!Array.isArray(favoriteLines) || !favoriteLines.length || !Array.isArray(duyurular)) return;
    const favSet = new Set(favoriteLines.map((h) => String(h).trim().toUpperCase()));

    for (const d of duyurular) {
      const hat = String(d.hatKod || d.hat || "").trim().toUpperCase();
      if (!hat || !favSet.has(hat)) continue;
      const key = `${hat}|${d.saat || ""}|${(d.mesaj || "").slice(0, 60)}`;
      if (seenDisruptions.has(key)) continue;
      seenDisruptions.add(key);

      const title = `${hat} Hat Duyurusu`;
      const body = String(d.mesaj || "Sefer değişikliği / aksama bildirimi").slice(0, 140);
      showToast(title, body, "warning");
      fireWebNotification(title, body);
    }
  }

  return {
    watchStopBus,
    unwatch,
    getWatches,
    getStopWatch,
    clearWatches,
    checkEtas,
    checkDisruptions,
    showToast,
  };
})();
