import { NotificationEngine } from "../engines/notificationEngine.js";

export function ensureToastContainer() {
  if (typeof document === "undefined") return null;
  let el = document.querySelector("#toastKutu");
  if (!el) {
    el = document.createElement("div");
    el.id = "toastKutu";
    el.className = "toast-kutu";
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  return el;
}

export function toggleStopWatch(d) {
  const hat = d.bildirHat?.trim().toUpperCase();
  const durakKod = d.bildirDurak?.trim();
  if (!hat || !durakKod) return;
  const durakAd = d.bildirAd || durakKod;
  const yon = d.bildirYon || "";
  const existing = NotificationEngine.getStopWatch(hat, durakKod, yon);
  if (existing) {
    NotificationEngine.unwatch(existing.id);
  } else {
    NotificationEngine.watchStopBus({ hat, durakKod, durakAd, yon, thresholdMin: 3 });
  }
}
