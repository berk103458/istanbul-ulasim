/**
 * Rota ücret özeti: kart tipine göre doğrulanmış tutarlar, kart tipi seçici,
 * sonuç kartındaki satır içi özet ve detay sayfasındaki ücret dökümü kartı.
 */
import { Plan } from "../../core/router.js";
import { iconSvg } from "../../ui/icons.js";
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";

export const FARE_CARD_TYPES = ["tam", "ogrenci", "ogrenci30", "sosyal"];

export function formatTL(value) {
  return Number.isFinite(value) ? Number(value).toFixed(2) : null;
}

/** Kart tipi seçilmemişse (null) ücret tam tarifeyle hesaplanır, çipler basılı görünmez. */
export function summarizeRouteFare(route, options = {}) {
  const selectedCard = FARE_CARD_TYPES.includes(options.kartTipi) ? options.kartTipi : null;
  const card = selectedCard || "tam";
  const raw =
    typeof Plan.ucretHesapla === "function"
      ? Plan.ucretHesapla(route, { ...options, kartTipi: card })
      : null;

  if (!raw || typeof raw !== "object") {
    return {
      card,
      selectedCard,
      isComplete: false,
      hasVerifiedLegs: false,
      verifiedSelectedTL: null,
      verifiedFullTL: null,
      verifiedStudentTL: null,
      rankingFloorTL: Number.POSITIVE_INFINITY,
      sortTL: Number.POSITIVE_INFINITY,
      ucretsizAktarma: false,
      transfers: 0,
      transferWindowExceeded: false,
      tariffDate: null,
      tariffDecision: null,
      tariffStale: false,
      legs: [],
      verifiedLegs: [],
      unverifiedLegs: [],
      refundItems: [],
      marmarayRefund: null,
      abonman: null,
      warnings: ["tariff_unavailable"],
    };
  }

  const legs = Array.isArray(raw.bacaklar) ? raw.bacaklar : [];
  const verifiedLegs = legs.filter((b) => b.dogrulandi);
  const unverifiedLegs = legs.filter((b) => !b.dogrulandi);
  const warnings = Array.isArray(raw.tarifeMeta?.uyarilar) ? raw.tarifeMeta.uyarilar : [];
  const hasUnverified =
    unverifiedLegs.length > 0 ||
    raw.tarifeMeta?.dogrulandi === false ||
    raw.tarifeMeta?.tahmini === true;
  const isComplete = !hasUnverified;
  const hasVerifiedLegs = verifiedLegs.length > 0 || (isComplete && Number.isFinite(raw.tamTL));

  const verifiedTotals = raw.dogrulanmisToplamlar || (isComplete
    ? {
        tam: raw.tamTL ?? 0,
        ogrenci: raw.ogrenciTL ?? 0,
        ogrenci30: raw.toplamlar?.ogrenci30 ?? raw.tamTL ?? 0,
        sosyal: raw.toplamlar?.sosyal ?? raw.tamTL ?? 0,
      }
    : { tam: 0, ogrenci: 0, ogrenci30: 0, sosyal: 0 });

  const verifiedSelectedTL = hasVerifiedLegs && Number.isFinite(verifiedTotals[card]) ? verifiedTotals[card] : null;
  const verifiedFullTL = hasVerifiedLegs && Number.isFinite(verifiedTotals.tam) ? verifiedTotals.tam : null;
  const verifiedStudentTL = hasVerifiedLegs && Number.isFinite(verifiedTotals.ogrenci) ? verifiedTotals.ogrenci : null;
  const rankingFloorTL = Number.isFinite(raw.seciliTL)
    ? raw.seciliTL
    : Number.isFinite(raw.tamTL)
    ? raw.tamTL
    : Number.POSITIVE_INFINITY;

  return {
    card,
    selectedCard,
    isComplete,
    hasVerifiedLegs,
    verifiedSelectedTL,
    verifiedFullTL,
    verifiedStudentTL,
    rankingFloorTL,
    sortTL: isComplete && Number.isFinite(verifiedSelectedTL) ? verifiedSelectedTL : Number.POSITIVE_INFINITY,
    ucretsizAktarma: Boolean(raw.ucretsizAktarma),
    transfers: raw.aktarmaSayisi || 0,
    transferWindowExceeded: Boolean(raw.aktarmaSuresiAsildi),
    tariffDate: raw.tarifeMeta?.yururlukTarihi || null,
    tariffDecision: raw.tarifeMeta?.kararNo || null,
    tariffStale: raw.tarifeMeta?.durum === "stale" || warnings.includes("stale_tariff"),
    legs,
    verifiedLegs,
    unverifiedLegs,
    refundItems: Array.isArray(raw.iade?.kalemler) ? raw.iade.kalemler : [],
    marmarayRefund: raw.marmarayIade || null,
    abonman: raw.abonman || null,
    warnings,
  };
}

/** Kart tipi çipleri. Etkin çipe yeniden basmak seçimi kaldırır (activeCard null: hiçbiri basılı değil). */
export function renderCardTypeSelectorHTML(activeCard) {
  const card = FARE_CARD_TYPES.includes(activeCard) ? activeCard : null;
  return `
    <div class="ucret-kart-bar" id="ucretKartSecici" role="group" aria-label="${esc(t("route.fareCardAria"))}">
      ${FARE_CARD_TYPES.map(
        (c) =>
          `<button type="button" class="cip ${card === c ? "aktif" : ""}" data-kart-tipi="${c}" aria-pressed="${card === c ? "true" : "false"}">${esc(t(`route.card.${c}`))}</button>`
      ).join("")}
    </div>`;
}

export function renderFareSummaryInlineHTML(summary) {
  const cardLabel = t(`route.card.${summary.card}`);
  const parts = [];

  if (summary.isComplete && summary.verifiedSelectedTL != null) {
    if (summary.card === "tam") {
      parts.push(`<span class="ucret-tutar">${esc(t("route.fareFull", { tl: formatTL(summary.verifiedFullTL) }))}</span>`);
      if (summary.verifiedStudentTL != null) {
        parts.push(`<span>· ${esc(t("route.fareStudent", { tl: formatTL(summary.verifiedStudentTL) }))}</span>`);
      }
    } else {
      parts.push(`<span class="ucret-tutar">${esc(t("route.fareSelected", { card: cardLabel, tl: formatTL(summary.verifiedSelectedTL) }))}</span>`);
      if (summary.verifiedFullTL != null) {
        parts.push(`<span>· ${esc(t("route.fareFull", { tl: formatTL(summary.verifiedFullTL) }))}</span>`);
      }
    }
  } else if (summary.hasVerifiedLegs && summary.verifiedSelectedTL != null) {
    parts.push(`<span class="ucret-tutar">${esc(t("route.fareVerifiedOnly", { card: cardLabel, tl: formatTL(summary.verifiedSelectedTL) }))}</span>`);
    parts.push(`<span class="durum-rozet uyari">${esc(t("route.fareIncompleteBadge"))}</span>`);
  } else {
    parts.push(`<span class="durum-rozet uyari">${esc(t("route.fareIncompleteBadge"))}</span>`);
    parts.push(`<span>${esc(t("route.fareUnverifiedOnly"))}</span>`);
  }

  if (summary.transfers > 0) {
    parts.push(`<span class="durum-rozet iyi">${esc(t("route.fareTransfersApplied", { n: summary.transfers }))}</span>`);
  }
  if (summary.ucretsizAktarma) {
    parts.push(`<span class="durum-rozet iyi">${esc(t("route.freeTransfer"))}</span>`);
  }
  if (summary.tariffDate) {
    parts.push(`<span class="ucret-tarih">${esc(t("route.fareTariffDate", { date: summary.tariffDate }))}</span>`);
  }

  return `<div class="ucret-ozet-satir">${parts.join("")}</div>`;
}

export function renderFareDetailCardHTML(summary) {
  const tariffBadge = summary.tariffDate
    ? `<span class="durum-rozet ${summary.tariffStale ? "uyari" : "soluk"}">${esc(t("route.fareTariffDate", { date: summary.tariffDate }))}</span>`
    : `<span class="durum-rozet soluk">${esc(t("route.fareTariffDateUnknown"))}</span>`;

  const notes = [];
  if (!summary.isComplete) {
    notes.push(`<div class="ucret-not uyari" role="status">${esc(t("route.fareIncompleteNote"))}</div>`);
  }
  if (summary.tariffStale) {
    notes.push(`<div class="ucret-not uyari">${esc(t("route.fareTariffStale"))}</div>`);
  }
  if (summary.transferWindowExceeded) {
    notes.push(`<div class="ucret-not">${esc(t("route.fareTransferWindowExceeded"))}</div>`);
  }

  for (const item of summary.refundItems) {
    const hatLabel = item.hat || t(item.tur === "marmaray" ? "journey.mode.marmaray" : "journey.mode.mb");
    if (item.tur === "marmaray" && !item.dogrulandi) {
      continue;
    } else if (item.dogrulandi && item.iadeGerekli && item.girisBlokeTL != null && item.netUcretTL != null && item.iadeTL != null) {
      notes.push(
        `<div class="ucret-not">${esc(t("route.fareRefundVerified", {
          hat: hatLabel,
          entry: formatTL(item.girisBlokeTL),
          net: formatTL(item.netUcretTL),
          refund: formatTL(item.iadeTL),
        }))}</div>`
      );
    } else if (item.dogrulandi && item.durum === "no_refund_night_flat" && item.netUcretTL != null) {
      notes.push(`<div class="ucret-not">${esc(t("route.fareRefundNightFlat", { hat: hatLabel, net: formatTL(item.netUcretTL) }))}</div>`);
    } else if (item.dogrulandi && item.durum === "no_refund_max_tier" && item.netUcretTL != null) {
      notes.push(`<div class="ucret-not">${esc(t("route.fareRefundMaxTier", { hat: hatLabel, net: formatTL(item.netUcretTL) }))}</div>`);
    }
  }

  const abonman = summary.abonman;
  let maviKartHTML = "";
  if (abonman && summary.legs.length) {
    if (abonman.uygulanabilir && abonman.toplamGecis != null) {
      maviKartHTML = `<div class="alt">${esc(t("route.fareMaviKart", { n: abonman.toplamGecis }))}</div>`;
    } else if (abonman.dogrulanmisGecis > 0) {
      maviKartHTML = `<div class="alt">${esc(t("route.fareMaviKartIncomplete", { n: abonman.dogrulanmisGecis }))}</div>`;
    } else {
      maviKartHTML = `<div class="alt">${esc(t("route.fareMaviKartUnverified"))}</div>`;
    }
  }

  const legRows = summary.legs.length
    ? `<div class="ucret-bacak-liste">
        ${summary.legs
          .map((leg) => {
            const label = leg.hat || Plan.TUR_ADI?.[leg.tur] || leg.tur;
            const tags = [];
            if (leg.aktarmaIndirimi) tags.push(t("route.fareLegTransferTag"));
            if (leg.geceTarifesi || leg.geceDuzTarife) tags.push(t("route.fareLegNightTag"));
            const tagText = tags.length ? ` · ${tags.join(", ")}` : "";
            const right =
              leg.dogrulandi && leg.seciliTL != null
                ? `<span class="ucret-tutar">${esc(t("route.fareLegVerified", { tl: formatTL(leg.seciliTL) }))}</span>`
                : `<span class="durum-rozet uyari">${esc(t("route.fareMarmarayLegUnverified"))}</span>`;
            return `<div class="ucret-bacak-satir"><span>${esc(label)}${esc(tagText)}</span>${right}</div>`;
          })
          .join("")}
      </div>`
    : "";

  return `
    <div class="kart ucret-detay-kart" id="rotaUcretKart">
      <div class="ucret-detay-baslik">
        <div class="bas">${iconSvg("card", 16)} <span>${esc(t("route.fareBreakdownTitle"))}</span></div>
        ${tariffBadge}
        <button type="button" class="btn kucuk" data-ucret-gizle aria-controls="rotaUcretKart">${esc(t("route.fareHide"))}</button>
      </div>
      ${renderCardTypeSelectorHTML(summary.selectedCard)}
      ${renderFareSummaryInlineHTML(summary)}
      ${maviKartHTML}
      ${legRows}
      ${notes.join("")}
    </div>`;
}

/** Ücret özeti gizliyken detayda kalan tek satır: özeti geri açan düğme. */
export function renderFareHiddenHTML() {
  return `
    <div class="kart ucret-detay-kart ucret-gizli" id="rotaUcretKart">
      <button type="button" class="btn kucuk" data-ucret-goster>${iconSvg("card", 14)} ${esc(t("route.fareShow"))}</button>
    </div>`;
}

/**
 * Ücret özeti gizliyken sonuç kartlarında kalan tek tutar (rota fiyatsız kalmasın diye):
 * doğrulanmış toplam varsa o, yoksa hiçbir şey.
 */
export function renderFareTotalBadgeHTML(summary) {
  const tl = summary.isComplete ? formatTL(summary.verifiedSelectedTL) : null;
  return tl ? `<div class="ucret-ozet-satir"><span class="ucret-tutar">${esc(t("route.fareTotal", { tl }))}</span></div>` : "";
}

/**
 * Sonuç kartındaki tek ücret satırı, kullanıcı diliyle: "Ücret 93,94 ₺", "Ücret en az 33,76 ₺ ·
 * bir kısmı bilinmiyor" ya da "Ücret bilinmiyor". İç terimler (doğrulanmış kısım, indirimli aktarma,
 * tarife tarihi) rota detayındaki ücret kartında kalır. Bilinmeyen ücret uydurulmaz; "en az" yalnız
 * doğrulanmış bacakların toplamıdır (diğer bacaklar ücreti azaltamaz).
 */
export function renderFareCardLineHTML(summary, { gizli = false } = {}) {
  if (gizli) return renderFareTotalBadgeHTML(summary);
  const kart = summary.card !== "tam" ? `${t(`route.card.${summary.card}`)} ` : "";
  let metin;
  let eksik = false;
  if (summary.isComplete && summary.verifiedSelectedTL != null) {
    metin = t("route.fareLine", { card: kart, tl: formatTL(summary.verifiedSelectedTL) });
  } else if (summary.hasVerifiedLegs && summary.verifiedSelectedTL != null) {
    metin = t("route.fareLineAtLeast", { card: kart, tl: formatTL(summary.verifiedSelectedTL) });
    eksik = true;
  } else {
    metin = t("route.fareLineUnknown");
    eksik = true;
  }
  return `<div class="ucret-ozet-satir"><span class="${eksik ? "ucret-eksik" : "ucret-tutar"}">${esc(metin)}</span></div>`;
}

/** Uygulama durumundaki (S.kartTipi) kart tipine göre rota ücret özetini üreten yardımcıyı döndürür. */
export function createRouteFare(S) {
  function routeFare(r) {
    return summarizeRouteFare(r, { kartTipi: S.kartTipi });
  }

  return routeFare;
}
