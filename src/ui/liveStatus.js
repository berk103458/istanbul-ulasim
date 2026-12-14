// Canlı konum hata/eski veri göstergeleri: hat, araç ve Yakınımda ekranları aynı metin ve işaretlemeyi kullanır.
import { t } from "../i18n/index.js";
import { statusPill } from "./components/index.js";

const TEXT_KEYS = {
  timeout: { message: "bus.liveTimeoutError", badge: "bus.timeoutBadge" },
  offline: { message: "bus.liveOfflineError", badge: "bus.offlineBadge" },
  service_unavailable: { message: "bus.liveServiceUnavailable", badge: "bus.serviceUnavailableBadge" },
  network: { message: "bus.liveNetworkError", badge: "bus.networkErrorBadge" },
};

const keysFor = (kind) => TEXT_KEYS[kind] || TEXT_KEYS.network;

export const liveErrorMessage = (kind) => t(keysFor(kind).message);
export const liveErrorBadge = (kind) => t(keysFor(kind).badge);

function clock(ms) {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":");
}

/** "Eski veri · son güncelleme 12:34" rozeti; zaman bilinmiyorsa yalnız "Eski veri". */
export function staleDataPill(lastOkMs) {
  const known = Number.isFinite(lastOkMs) && lastOkMs > 0;
  return statusPill({
    kind: "eski",
    text: known ? t("bus.staleDataSince", { time: clock(lastOkMs) }) : t("bus.staleData"),
  });
}

/**
 * Canlı veri kesintisi kullanıcıya rozet ya da bantla anlatılmaz: araçlar son konumdan tahminle
 * sürer, yenileme otomatiktir. İmza çağıranlar için korunur.
 */
export function liveErrorPill() {
  return "";
}

export function liveErrorBanner() {
  return "";
}
