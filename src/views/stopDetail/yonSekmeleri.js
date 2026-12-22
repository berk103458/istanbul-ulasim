/**
 * Durak panosunun yön sekmeleri. Satırlar data-yon-satir taşır; sekme yalnız gösterir/gizler, istek
 * atmaz. Seçim gövdede (data-yon) durur: canlı veri gelip pano yeniden çizilince korunur.
 */
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { bas } from "../../ui/format.js";

/** Aynı son durağın BÜYÜK/küçük yazımları tek sekmedir. */
export const yonAnahtari = (ad) => bas(String(ad || "").replace(/\s+/g, " ").trim());

/** @param {string[]} yonler satır sırasıyla; iki farklı yön yoksa sekme çizilmez */
export function yonSekmeleriHTML(govde, yonler, { tumu = true } = {}) {
  const tekil = [...new Set(yonler.map(yonAnahtari).filter(Boolean))];
  if (tekil.length < 2) {
    if (govde.dataset) delete govde.dataset.yon;
    return "";
  }
  if (govde.dataset && !tekil.includes(govde.dataset.yon)) govde.dataset.yon = tumu ? "" : tekil[0];
  const secili = govde.dataset?.yon ?? (tumu ? "" : tekil[0]);
  const dugme = (yon, metin) => `<button type="button" data-yon-sec="${esc(yon)}" aria-pressed="${secili === yon}">${esc(metin)}</button>`;
  return `<div class="yon-sekmeler" role="group" aria-label="${esc(t("durak.yonlerAria"))}">${tumu ? dugme("", t("durak.tumYonler")) : ""}${tekil.map((y) => dugme(y, `→ ${y}`)).join("")}</div>`;
}

export const yonSatiriHTML = (yon, html) => `<div class="yon-satir" data-yon-satir="${esc(yonAnahtari(yon))}">${html}</div>`;

export function yonUygula(govde) {
  const satirlar = [...(govde.querySelectorAll?.("[data-yon-satir]") || [])];
  const sekmeler = [...(govde.querySelectorAll?.("[data-yon-sec]") || [])];
  const yon = sekmeler.length ? govde.dataset?.yon || "" : "";
  for (const s of satirlar) s.hidden = Boolean(yon) && s.dataset.yonSatir !== yon;
  for (const b of sekmeler) b.setAttribute("aria-pressed", String(b.dataset.yonSec === yon));
}

/** Gövdeye bir kez bağlanır (openStopBoard). */
export function yonDinleyici(govde) {
  govde.addEventListener?.("click", (e) => {
    const b = e.target.closest?.("[data-yon-sec]");
    if (!b) return;
    govde.dataset.yon = b.dataset.yonSec;
    yonUygula(govde);
  });
}
