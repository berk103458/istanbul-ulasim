/**
 * "Hata bildir": yalnız bir mailto bağlantısı. Uygulama hiçbir veri göndermez; konu ve gövde
 * (hat/durak adı ve sürüm) önceden dolu bir e-posta taslağı açılır, göndermek kullanıcıya kalır.
 * Form, uç nokta ya da kişisel veri toplama yok.
 */
import { t } from "../i18n/index.js";
import { esc } from "./html.js";
import { iconSvg } from "./icons.js";

export const HATA_BILDIR_ADRES = "info@bemustudio.com";
const SURUM = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "";

export function hataBildirUrl(konu, surum = SURUM) {
  const k = String(konu || "").trim();
  const subject = t("report.subject", { konu: k });
  const body = t("report.body", { konu: k, surum: surum || "-" });
  return `mailto:${HATA_BILDIR_ADRES}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function hataBildirHTML(konu) {
  return `<p class="hata-bildir"><a class="btn kucuk" href="${esc(hataBildirUrl(konu))}" aria-label="${esc(t("report.aria"))}">${iconSvg("alert", 14)} <span>${esc(t("report.link"))}</span></a></p>`;
}
