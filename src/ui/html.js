/**
 * HTML kaçışı ve güvenli şablon yardımcıları — uygulamadaki tek kaynak.
 *
 *   esc(value)            → metni HTML'e güvenle gömülecek hale getirir.
 *   html`<b>${ad}</b>`    → değerleri otomatik kaçışlayan şablon; SafeHtml döner.
 *   raw(markup)           → bilinçli olarak kaçışlanmayacak, güvenilir HTML.
 *
 * İç içe kullanım: html`<ul>${items.map((i) => html`<li>${i}</li>`)}</ul>`
 * - SafeHtml değerleri olduğu gibi eklenir (iki kez kaçışlanmaz).
 * - Diziler birleştirilir; null, undefined ve false boş yazılır; 0 "0" yazılır.
 * - Sonuç el.innerHTML = … ile ya da String(…) ile kullanılabilir.
 */
export const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);

export class SafeHtml {
  constructor(markup) {
    this.markup = String(markup ?? "");
  }
  toString() {
    return this.markup;
  }
}

/** Güvenilir (uygulamanın ürettiği) HTML'i kaçışlamadan işaretler. Kullanıcı/API verisi için KULLANMA. */
export const raw = (markup) => (markup instanceof SafeHtml ? markup : new SafeHtml(markup));

const part = (value) => {
  if (value == null || value === false) return "";
  if (value instanceof SafeHtml) return value.markup;
  if (Array.isArray(value)) return value.map(part).join("");
  return esc(value);
};

export const html = (strings, ...values) => {
  let out = strings[0];
  for (let i = 0; i < values.length; i += 1) out += part(values[i]) + strings[i + 1];
  return new SafeHtml(out);
};
