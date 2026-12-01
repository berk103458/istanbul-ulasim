/**
 * Boş, hata ve yükleniyor durumları. Var olan .bos ve .skeleton görünümünü üretir.
 *
 *   emptyState({ message, actions })   — "veri yok" (role=status)
 *   errorState({ message, actions })   — ağ/servis hatası (role=alert); veri yokluğundan ayrı tutulur
 *   skeleton({ cards, rows })          — yükleniyor iskeleti
 *
 * actions: güvenilir HTML (SafeHtml ya da button() çıktıları dizisi).
 */
import { html } from "../html.js";

function stateBlock({ message, actions, role, kind }) {
  const cls = kind ? `bos ${kind}` : "bos";
  if (!actions || (Array.isArray(actions) && !actions.length)) {
    return html`<div class="${cls}"${role ? html` role="${role}"` : ""}>${message}</div>`;
  }
  return html`<div class="${cls}"${role ? html` role="${role}"` : ""}><div>${message}</div><div class="bos-eylemler">${actions}</div></div>`;
}

export const emptyState = ({ message, actions } = {}) => stateBlock({ message, actions });

export const errorState = ({ message, actions } = {}) => stateBlock({ message, actions, role: "alert", kind: "bos-hata" });

export function skeleton({ cards = 2, rows = 0 } = {}) {
  const parts = [];
  for (let i = 0; i < cards; i += 1) parts.push(html`<div class="skeleton skeleton-kart"></div>`);
  for (let i = 0; i < rows; i += 1) parts.push(html`<div class="skeleton skeleton-satir"></div>`);
  return html`${parts}`;
}
