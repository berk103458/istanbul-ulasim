import { NotificationEngine } from "../engines/notificationEngine.js";
import { t } from "../i18n/index.js";

export function ensureToastContainer() {
  if (typeof document === "undefined") return null;
  let el = document.querySelector("#toastKutu");
  if (!el) {
    el = document.createElement("div");
    el.id = "toastKutu";
    el.className = "toast-kutu";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  return el;
}

/** "Yaklaşınca bildir" düğmesinin metni; busView şablonu ile aynı anahtarlar. */
export function stopWatchLabel(watched) {
  return `🔔 ${t(watched ? "eta.notifying" : "eta.notify3m")}`;
}

/** Paneli yeniden çizmeden yalnız ilgili düğmeyi günceller (durum, metin, aria-pressed). */
export function syncStopWatchButton(button, watched) {
  if (!button) return;
  button.classList?.toggle("birincil", watched);
  button.setAttribute?.("aria-pressed", watched ? "true" : "false");
  button.textContent = stopWatchLabel(watched);
}

/** @returns {boolean|undefined} yeni izleme durumu; geçersiz hedefte undefined */
export function toggleStopWatch(d, button = null) {
  const hat = d.bildirHat?.trim().toUpperCase();
  const durakKod = d.bildirDurak?.trim();
  if (!hat || !durakKod) return undefined;
  const durakAd = d.bildirAd || durakKod;
  const yon = d.bildirYon || "";
  const existing = NotificationEngine.getStopWatch(hat, durakKod, yon);
  if (existing) {
    NotificationEngine.unwatch(existing.id);
  } else {
    NotificationEngine.watchStopBus({ hat, durakKod, durakAd, yon, thresholdMin: 3 });
  }
  syncStopWatchButton(button, !existing);
  return !existing;
}
