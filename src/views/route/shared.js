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

/**
 * Kullanıcının çıkması gereken an: ilk binişten ilk yürüyüş kadar önce (yürüyüş-only rotada kalkış).
 * Gösterilen süre "çık → var" arasıdır; ilk aracı beklerken evde geçen süre yolculuğa sayılmaz.
 */
export function cikisAni(r) {
  const ilkBinis = r.bacaklar.find((b) => b.tur !== "yuru");
  const ilkYuru = r.bacaklar[0]?.tur === "yuru" ? r.bacaklar[0].varis - r.bacaklar[0].kalkis : 0;
  return ilkBinis ? Math.max(r.kalkis, ilkBinis.kalkis - ilkYuru) : r.kalkis;
}

/** Yolculuk süresi (dk): çıkış anından varışa. */
export function yolculukDk(r) {
  return Math.max(0, Math.round(r.varis - cikisAni(r)));
}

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
export function bacakRozet(b, { duz = false } = {}) {
  const ikon = TUR_IKON[b.tur] || "otobus";
  if (hatSayfasiVar(b) && !duz) {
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

/** Bacak zinciri. `kompakt`: yalnız binilen hatlar (sonuç satırı; yürüme özet satırında yazılı). */
export function zincirHTML(r, { kompakt = false } = {}) {
  const p = [];
  const bacaklar = kompakt && r.bacaklar.some((b) => b.tur !== "yuru") ? r.bacaklar.filter((b) => b.tur !== "yuru") : r.bacaklar;
  bacaklar.forEach((b, i) => {
    if (i) p.push('<span class="ok" aria-hidden="true">›</span>');
    p.push(
      b.tur === "yuru"
        ? `<span class="alt">${iconSvg("walk", 13)} ${Math.max(1, Math.round(b.varis - b.kalkis))}</span>`
        : bacakRozet(b, { duz: kompakt })
    );
  });
  // Sonuç kartındaki (kompakt) zincirde rozetler düz metindir: karta dokunan, ortadaki hat rozetine
  // basıp rota yerine hat sayfasına gidiyordu. Hat sayfasına geçiş rota detayındaki rozetlerden.
  return `<span class="zincir${kompakt ? " kompakt" : ""}">${p.join("")}</span>`;
}

/* ---- Final tasarım yardımcıları (FINAL.md: inline stroke SVG, 1.9 px) ---- */
const F_IKON = {
  canli: '<circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M8.3 8.3a5.2 5.2 0 0 0 0 7.4M15.7 8.3a5.2 5.2 0 0 1 0 7.4M5.4 5.4a9.3 9.3 0 0 0 0 13.2M18.6 5.4a9.3 9.3 0 0 1 0 13.2"/>',
  saat: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  bayrak: '<path d="M6 21V4M6 4h11l-2 4 2 4H6"/>',
  basla: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
};

/** Final tasarım ikonu: 1.9 px çizgili satır içi SVG. */
export function fIkon(ad, boyut = 16) {
  return `<svg class="f-ikon" width="${boyut}" height="${boyut}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${F_IKON[ad] || ""}</svg>`;
}

/** Canlı (yeşil yayın ikonu + "canlı") ya da tarife (gri saat + metin) durumu. */
export function kaynakHTML(canliMi, tarifeMetni = t("route.statusSchedule")) {
  return canliMi
    ? `<span class="f-durum canli-durum">${fIkon("canli")}${esc(t("route.statusLive"))}</span>`
    : `<span class="f-durum">${fIkon("saat")}${esc(tarifeMetni)}</span>`;
}

// Sayıların Türkçe okunuşunun son sözcüğüne göre bulunma eki: 3 "üç" → 'te, 40 "kırk" → 'ta.
const BIRLER_EK = ["da", "de", "de", "te", "te", "te", "da", "de", "de", "da"];
const ONLAR_EK = ["da", "da", "de", "da", "ta", "de", "ta", "te", "de", "da"];

/**
 * "HH:MM" saatine gelen bulunma eki ("08:43" → "'te", "09:40" → "'ta", "10:00" → "'da").
 * Saat dakikayla okunur; dakika 00 ise saatin kendisi okunur. Sayılar düzenli olduğu için ek hep doğrudur.
 */
export function saatEki(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ""));
  if (!m) return "";
  const n = Number(m[2]) || Number(m[1]);
  const ek = n % 10 ? BIRLER_EK[n % 10] : ONLAR_EK[Math.floor(n / 10) % 10];
  return `'${ek}`;
}
