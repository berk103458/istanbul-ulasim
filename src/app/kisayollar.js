/**
 * Ana'nın sabit parçaları: Ev/İş düğmeleri, liste anahtarı (Yakınımda / Sık Hatlarım / Boğaz), Şema
 * düğmesi ve kesinti şeridi. Kabukta dururlar; panel yeniden çizilince kaybolmaz, odak bozulmaz.
 */
import { t } from "../i18n/index.js";
import { esc } from "../ui/html.js";
import { iconSvg } from "../ui/icons.js";

const SECIMLER = ["yakin", "sik", "bogaz"];

function yaz(el, html) {
  if (!el || el.sonHTML === html) return;
  const odak = el.contains?.(document.activeElement) ? [...el.children].indexOf(document.activeElement) : -1;
  el.innerHTML = html;
  el.sonHTML = html;
  if (odak >= 0) el.children[odak]?.focus({ preventScroll: true });
}

/** @param {Array<{type:"ev"|"is", var:boolean, ad:string, dk:number|null, metin:string}>} yerler */
export function evIsCiz(yerler) {
  if (typeof document === "undefined") return;
  yaz(document.querySelector("#evIs"), yerler.map((y) => {
    const etiket = t(y.type === "ev" ? "route.home" : "route.work");
    const alt = !y.var ? t("ana.ekle") : y.dk != null ? t("ana.sureKisa", { dk: y.dk }) : "";
    const uzun = [etiket, y.ad, y.metin || (y.var ? "" : t("places.noAddress"))].filter(Boolean).join(", ");
    return `<button type="button" class="kisayol${y.var ? "" : " is-empty"}" data-kayitli="${y.type}" aria-label="${esc(uzun)}" title="${esc(uzun)}">
        ${iconSvg(y.type === "ev" ? "home" : "work", 16)}<span class="kisayol-ad">${esc(etiket)}</span>${alt ? `<span class="kisayol-alt">${esc(alt)}</span>` : ""}
      </button>`;
  }).join(""));
}

export function anaSecimCiz(S) {
  if (typeof document === "undefined") return;
  const etkin = S.anaSecim || "yakin";
  yaz(document.querySelector("#anaSecim"), SECIMLER.map((id) =>
    `<button type="button" data-ana-secim="${id}" aria-pressed="${etkin === id}">${id === "bogaz"
      ? `<span class="secim-uzun">${esc(t("ana.bogaz"))}</span><span class="secim-kisa">${esc(t("ana.karsiYaka"))}</span>`
      : esc(t(`ana.${id}`))}</button>`).join(""));
}

export function kisayollariBagla(S, { ciz, sema, kesinti }) {
  anaSecimCiz(S);
  document.querySelector("#anaSecim")?.addEventListener("click", (e) => {
    const id = e.target.closest?.("[data-ana-secim]")?.dataset.anaSecim;
    if (!id) return;
    // Harita Öncelikli'de "Yakınımda" düğmesi yoktur: açık kısayola yeniden dokunmak yakındakilere döner.
    S.anaSecim = S.anaSecim === id && document.documentElement.dataset.theme === "harita" ? "yakin" : id;
    anaSecimCiz(S);
    document.querySelector("#icerik")?.scrollTo?.(0, 0);
    ciz(false);
  });
  document.querySelector("#semaBtn")?.addEventListener("click", sema);
  document.querySelector("#kesintiSeridi")?.addEventListener("click", kesinti);
}
