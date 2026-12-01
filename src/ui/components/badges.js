/**
 * Rozet ve çipler.
 *   lineBadge({ code, color, icon })      — hat rozeti; zemin/yazı rengi WCAG AA (--line-color/--line-ink)
 *   statusPill({ kind, text })            — kind: canli|tarife|eski → var olan .durum-rozet türleri
 *   chip({ label, active, attrs })        — filtre çipi (.cip)
 */
import { html } from "../html.js";
import { accessibleBadgeStyle } from "../../views/a11y.js";
import { attrs } from "./controls.js";

export function lineBadge({ code, color, icon, className } = {}) {
  const cls = ["rozet", className].filter(Boolean).join(" ");
  return html`<span class="${cls}" style="${accessibleBadgeStyle(color)}">${icon ? html`${icon} ` : ""}${code}</span>`;
}

const PILL = { canli: "iyi", tarife: "tarife", eski: "eski", uyari: "uyari", hata: "hata", bilgi: "bilgi" };

export function statusPill({ kind = "bilgi", text } = {}) {
  return html`<span class="durum-rozet ${PILL[kind] || "bilgi"}">${text}</span>`;
}

export function chip({ label, active = false, className, attrs: extra } = {}) {
  const cls = ["cip", active ? "aktif" : "", className].filter(Boolean).join(" ");
  return html`<button type="button" class="${cls}" aria-pressed="${active ? "true" : "false"}"${attrs(extra)}>${label}</button>`;
}
