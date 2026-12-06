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

/** İETT hat sayfası (durak listesi, canlı araçlar) olan bacak: otobüs ve İETT metrobüs hatları. */
export function hatSayfasiVar(b) {
  return Boolean((b.tur === "otobus" || b.iett) && b.hat && b.hat !== "Metrobüs");
}

/**
 * Bacak rozeti. Hat sayfası olan bacaklarda her hat ("18D / 18K" → 18D ve 18K) kendi
 * `data-hat` düğmesidir; yürüme, vapur ve raylı rozetleri düz metin kalır.
 * Rozet düğme içerdiğinden başka bir <button> içine konmamalıdır.
 */
export function bacakRozet(b) {
  const ikon = TUR_IKON[b.tur] || "otobus";
  if (hatSayfasiVar(b)) {
    const hatlar = [...new Set([b.hat, ...(b.ekHat || [])].filter(Boolean))];
    const dugmeler = hatlar
      .map((h) => `<button type="button" class="rozet-tikla" data-hat="${esc(h)}" aria-label="${esc(t("route.lineInfoAria", { hat: h }))}">${esc(h)}</button>`)
      .join('<span aria-hidden="true">/</span>');
    return `<span class="rozet rozet-grup" style="${accessibleBadgeStyle(b.renk || "#0a56e0")}">${iconSvg(ikon, 13)} ${dugmeler}</span>`;
  }
  const etiket = b.tur === "vapur" ? t("nav.vapur") : [b.hat, ...(b.ekHat || [])].join(" / ");
  return `<span class="rozet" style="${accessibleBadgeStyle(b.renk || "#0a56e0")}">${iconSvg(ikon, 13)} ${esc(etiket)}</span>`;
}

/**
 * Rota adımındaki bir durağın konumu: "from" / "to" bacağın uçları, "ara" k. ara durak.
 * Ara durak koordinatı bacağın `araKonum` dizisinden (Transitous) ya da durak dizisiyle
 * birebir örtüşen `yol`dan (yerel ağ) gelir; bilinmiyorsa null (ad düz metin kalır).
 */
export function bacakDurakKonumu(b, kind, k = 0) {
  const ok = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon);
  if (kind === "from" || kind === "to") return ok(b?.[kind]) ? { ad: b[kind].ad, lat: b[kind].lat, lon: b[kind].lon } : null;
  const ara = b?.araDuraklar || [];
  if (kind !== "ara" || !(k >= 0 && k < ara.length)) return null;
  if (Array.isArray(b.araKonum)) {
    const konum = b.araKonum[k];
    return ok(konum) ? { ad: ara[k], lat: konum.lat, lon: konum.lon } : null;
  }
  const yol = b.yol || [];
  const nokta = yol.length === ara.length + 2 ? yol[k + 1] : null;
  return nokta && Number.isFinite(nokta[0]) && Number.isFinite(nokta[1]) ? { ad: ara[k], lat: nokta[0], lon: nokta[1] } : null;
}

/**
 * Bir toplu taşıma bacağının haritada gösterilecek durakları: biniş, konumu bilinen ara
 * duraklar ve iniş (sırayla). Yürüme bacağında boş. Rota detayında şehir durakları yerine
 * yalnız bunlar çizilir.
 */
export function bacakDuraklari(b) {
  if (!b || b.tur === "yuru") return [];
  const ara = (b.araDuraklar || []).map((_, k) => bacakDurakKonumu(b, "ara", k));
  return [bacakDurakKonumu(b, "from"), ...ara, bacakDurakKonumu(b, "to")].filter(Boolean);
}

/** Durak adı: konumu biliniyorsa haritada gösteren düğme, değilse düz metin. */
export function durakAdiHTML(b, i, kind, k, ad, { strong = false } = {}) {
  const metin = esc(ad);
  if (!bacakDurakKonumu(b, kind, k)) return strong ? `<b class="u-ink">${metin}</b>` : `<span>${metin}</span>`;
  return `<button type="button" class="durak-link${strong ? " u-ink" : ""}" data-rota-durak="${i}:${kind}:${k}" aria-label="${esc(t("route.showStopOnMap", { ad }))}">${metin}</button>`;
}

/** Bacak zincirinin düz metni (kart düğmesinin erişilebilir adı için). */
export function zincirMetni(r) {
  return r.bacaklar
    .map((b) =>
      b.tur === "yuru"
        ? t("route.walkMinAria", { min: Math.max(1, Math.round(b.varis - b.kalkis)) })
        : b.tur === "vapur" ? t("nav.vapur") : [b.hat, ...(b.ekHat || [])].join(" / ")
    )
    .join(" › ");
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
  // Hat rozetleri düğme içerebilir: zincir bir <button> içine konmaz (kartta düğmenin kardeşidir).
  return `<span class="zincir">${p.join("")}</span>`;
}
