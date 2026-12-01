/**
 * Yerleşim parçaları.
 *   card({ body, className })                         — .kart
 *   listRow({ title, meta, trailing, attrs })         — tıklanabilir satır (gerçek <button>)
 *   sectionHeader({ title, level, trailing })         — .baslik-satir başlık satırı
 */
import { html, raw } from "../html.js";
import { attrs } from "./controls.js";

export function card({ body, className } = {}) {
  return html`<div class="${["kart", className].filter(Boolean).join(" ")}">${body}</div>`;
}

export function listRow({ title, meta, leading, trailing, className, attrs: extra } = {}) {
  const cls = ["kart", "satir", "tik", className].filter(Boolean).join(" ");
  return html`<button type="button" class="${cls}"${attrs(extra)}>${leading || ""}<span class="kart-sol"><span class="bas">${title}</span>${meta ? html`<span class="alt">${meta}</span>` : ""}</span>${trailing ? html`<span class="kart-sag">${trailing}</span>` : ""}</button>`;
}

export function sectionHeader({ title, level = 2, trailing } = {}) {
  const tag = raw(level === 3 ? "h3" : "h2");
  return html`<div class="baslik-satir"><${tag}>${title}</${tag}>${trailing || ""}</div>`;
}
