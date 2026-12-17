// Sahadaki yakalanmamış JS hatalarını (window "error" ve "unhandledrejection") kendi /api/err
// ucumuza bildirir. Üçüncü parti SDK ve secret yok; uç yalnız Cloudflare loguna yazar.
// Gönderilmeden önce sorgu dizesi, e-posta, adres ve koordinat maskelenir (shared/scrub.js);
// aynı hata oturumda bir kez, oturum başına en çok MAX_REPORTS bildirim gider.

import { scrub } from "../../shared/scrub.js";

export { scrub };
export const MAX_REPORTS = 5;
const MESSAGE_MAX = 300;
const STACK_MAX = 1500;

// Tarayıcının kendi ürettiği, uygulamayı bozmayan gürültü.
const IGNORED = [/^ResizeObserver loop/i, /^Script error\.?$/i];

export function errorPayload(event, { version = "", runtime = "web" } = {}) {
  const isRejection = event?.type === "unhandledrejection";
  const err = isRejection ? event.reason : event?.error;
  const message = err?.message ?? (isRejection ? String(event?.reason ?? "") : event?.message) ?? "";
  if (!message || IGNORED.some((re) => re.test(message))) return null;
  return {
    kind: isRejection ? "rejection" : "error",
    name: scrub(err?.name ?? "", 60),
    message: scrub(message, MESSAGE_MAX),
    source: scrub(event?.filename ?? "", 200),
    line: Number(event?.lineno) || 0,
    col: Number(event?.colno) || 0,
    stack: scrub(err?.stack ?? "", STACK_MAX),
    version: String(version).slice(0, 20),
    runtime: String(runtime).slice(0, 20),
  };
}

function defaultSend(url, payload) {
  const body = JSON.stringify(payload);
  // text/plain: CORS ön isteği (preflight) gerektirmez; yerel uygulamadan da tek istekle gider.
  if (typeof navigator !== "undefined" && navigator.sendBeacon?.(url, new Blob([body], { type: "text/plain" }))) return;
  globalThis.fetch?.(url, { method: "POST", body, keepalive: true, mode: "no-cors", headers: { "Content-Type": "text/plain" } }).catch(() => {});
}

/**
 * Dinleyicileri kurar. report(error): yakalanıp yutulan ama bilinmesi gereken bir hatayı elle
 * bildirir (ör. uygulama açılışı). dispose(): dinleyicileri kaldırır.
 * @param {{ win?: EventTarget, url?: string, version?: string, runtime?: string, send?: (url: string, payload: object) => void }} opts
 */
export function installErrorReporting({ win = globalThis.window, url = "/api/err", version = "", runtime = "web", send = defaultSend } = {}) {
  if (!win?.addEventListener) return { report() {}, dispose() {} };
  const seen = new Set();
  let sent = 0;
  const onEvent = (event) => {
    // Kaynak yükleme hataları (img/script 404) da "error" olarak gelir; onlar burada değil.
    if (event?.type === "error" && event.target && event.target !== win) return;
    if (sent >= MAX_REPORTS) return;
    let payload;
    try {
      payload = errorPayload(event, { version, runtime });
    } catch {
      return;
    }
    if (!payload) return;
    const key = `${payload.kind}|${payload.message}|${payload.source}|${payload.line}`;
    if (seen.has(key)) return;
    seen.add(key);
    sent += 1;
    try {
      send(url, payload);
    } catch {
      // Bildirim gönderilemezse uygulama etkilenmez.
    }
  };
  win.addEventListener("error", onEvent);
  win.addEventListener("unhandledrejection", onEvent);
  return {
    report: (error) => onEvent({ type: "error", error, message: error?.message, target: win }),
    dispose() {
      win.removeEventListener("error", onEvent);
      win.removeEventListener("unhandledrejection", onEvent);
    },
  };
}
