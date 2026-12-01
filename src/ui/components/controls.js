/**
 * Düğmeler. Var olan .btn sınıflarını üretir.
 *   button({ label, variant: "birincil"|"tehlike", size: "kucuk", attrs })
 *   iconButton({ icon, label, attrs })   — yalnız ikonlu; label erişilebilir ad olur
 * attrs: { "data-x": "y", "aria-pressed": "true" } — değerler kaçışlanır.
 */
import { html, raw } from "../html.js";

export function attrs(map = {}) {
  return html`${Object.entries(map)
    .filter(([, v]) => v !== false && v != null)
    .map(([k, v]) => (v === true ? html` ${raw(k.replace(/[^\w:-]/g, ""))}` : html` ${raw(k.replace(/[^\w:-]/g, ""))}="${v}"`))}`;
}

export function button({ label, variant, size, className, attrs: extra } = {}) {
  const cls = ["btn", size, variant, className].filter(Boolean).join(" ");
  return html`<button type="button" class="${cls}"${attrs(extra)}>${label}</button>`;
}

export function iconButton({ icon, label, className, attrs: extra } = {}) {
  const cls = ["btn", "ikon", className].filter(Boolean).join(" ");
  return html`<button type="button" class="${cls}" aria-label="${label}" title="${label}"${attrs(extra)}>${icon}</button>`;
}
