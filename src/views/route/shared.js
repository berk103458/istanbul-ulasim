/**
 * Rota görünümlerinin ortak HTML yardımcıları: tür ikonları, yer adı,
 * hat rozeti, bacak zinciri ve erişilebilirlik özeti (sonuç kartı + detay birlikte kullanır).
 */
import { iconSvg } from "../../ui/icons.js";
import { getLang, t } from "../../i18n/index.js";
import { createRouteAccessibilitySummary } from "../../ui/routeAccessibility.js";
import { esc } from "../../ui/html.js";
import { accessibleBadgeStyle } from "../a11y.js";

export const TUR_IKON = {
  metro: "metro",
  marmaray: "marmaray",
  tram: "tram",
  fun: "fun",
  tf: "tf",
  mb: "mb",
  vapur: "vapur",
  otobus: "otobus",
  yuru: "walk",
  durak: "busStop",
  benim: "konum",
  harita: "katman",
  son: "clock",
};

export function yerAdi(y) {
  return !y ? "" : y.benim ? t("route.myLocation") : y.ad;
}

export function accessibilityHTML(route, compact = false) {
  return createRouteAccessibilitySummary(route, {
    enabled: route.accessibleSearch, compact, lang: getLang(),
  })?.outerHTML || "";
}

export function bacakRozet(b) {
  const ikon = TUR_IKON[b.tur] || "otobus";
  const etiket = b.tur === "vapur" ? t("nav.vapur") : [b.hat, ...(b.ekHat || [])].join(" / ");
  return `<span class="rozet" style="${accessibleBadgeStyle(b.renk || "#0a56e0")}">${iconSvg(ikon, 13)} ${esc(etiket)}</span>`;
}

export function zincirHTML(r) {
  const p = [];
  r.bacaklar.forEach((b, i) => {
    if (i) p.push('<span class="ok" aria-hidden="true">›</span>');
    p.push(
      b.tur === "yuru"
        ? `<span class="alt">${iconSvg("walk", 13)} ${Math.max(1, Math.round(b.varis - b.kalkis))}</span>`
        : bacakRozet(b)
    );
  });
  // <span>: the chain is also rendered inside the route card's <button>.
  return `<span class="zincir">${p.join("")}</span>`;
}

