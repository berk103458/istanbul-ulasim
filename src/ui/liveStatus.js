// Canlı konum hata/eski veri göstergeleri: hat, araç ve Yakınımda ekranları aynı metin ve işaretlemeyi kullanır.
import { t } from "../i18n/index.js";
import { html, raw } from "./html.js";
import { iconSvg } from "./icons.js";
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
 * Hat başlığındaki tek rozet: hata var ve elde konum yoksa hata rozeti, elde son başarılı konumlar
 * varsa "eski veri" rozeti. Hata yoksa boş döner (çağıran normal canlı/tazelik durumunu gösterir).
 */
export function liveErrorPill(liveErr, { hasData = false, lastOkMs = null } = {}) {
  if (!liveErr) return "";
  return hasData ? staleDataPill(lastOkMs) : statusPill({ kind: "hata", text: liveErrorBadge(liveErr.kind) });
}

/**
 * Hata bandı. Son başarılı konumlar duruyorsa band uyarı tonundadır ve "eski veri" rozeti taşır;
 * hiç veri yoksa hata tonundadır. Her iki durumda da elle yenileme düğmesi vardır.
 */
export function liveErrorBanner(liveErr, { hasData = false, lastOkMs = null } = {}) {
  if (!liveErr) return "";
  const stale = hasData ? html` ${staleDataPill(lastOkMs)}` : "";
  return html`<div class="duyuru${hasData ? "" : " hata"}" role="status" data-live-error="${liveErr.kind}" data-live-stale="${hasData ? "1" : "0"}"><span class="duyuru-ikon">${raw(iconSvg("alert", 18))}</span><span class="u-grow">${liveErrorMessage(liveErr.kind)}${stale}</span><button type="button" class="btn kucuk" data-yenile>${t("common.retry")}</button></div>`;
}
