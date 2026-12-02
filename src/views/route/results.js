/**
 * Rota sonuçları: sıralama/filtre ölçütleri, kart tipi çipleri, karşılaştırma şeridi,
 * sonuç kartları (bacak zinciri, süre şeridi, ücret özeti) ve boş sonuç durumu.
 */
import { Plan } from "../../core/router.js";
import { iconSvg } from "../../ui/icons.js";
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { emptyState, statusPill } from "../../ui/components/index.js";
import { metre, saat } from "../../ui/format.js";
import { safeColor } from "../a11y.js";
import { renderCardTypeSelectorHTML, renderFareSummaryInlineHTML, renderFareTotalBadgeHTML } from "./fare.js";
import { accessibilityHTML, zincirHTML, zincirMetni } from "./shared.js";

export function createRouteResults({ S, mc, routeFare }) {
  function filtreleSirala(sonuclar, filtre) {
    const gecerli = (sonuclar || []).filter((r) => !r.gecersiz);
    const gecersiz = (sonuclar || []).filter((r) => r.gecersiz);
    const kopya = gecerli.slice();
    const ti = mc.getTrafikIndeks?.()?.TI ?? 45;
    const trafficFactor = 1 + Math.max(0, (ti - 40) / 100);

    if (filtre === "cheapest") {
      kopya.sort((a, b) => {
        const fa = routeFare(a);
        const fb = routeFare(b);
        if (fa.sortTL !== fb.sortTL) return fa.sortTL - fb.sortTL;
        if (fa.rankingFloorTL !== fb.rankingFloorTL) return fa.rankingFloorTL - fb.rankingFloorTL;
        return a.sure - b.sure;
      });
      return kopya.concat(gecersiz);
    }

    if (typeof Plan.puanla === "function" && filtre !== "onerilen") {
      kopya.sort((a, b) => Plan.puanla(a, filtre, trafficFactor) - Plan.puanla(b, filtre, trafficFactor));
      return kopya.concat(gecersiz);
    }

    const waitMin = (r) => (r.bacaklar || []).reduce((s, b) => s + (b.bekleme || 0), 0);
    const roadShare = (r) =>
      (r.bacaklar || []).filter((b) => b.tur === "otobus").reduce((s, b) => s + (b.varis - b.kalkis), 0);

    if (filtre === "fastest" || filtre === "hizli") kopya.sort((a, b) => a.sure - b.sure);
    else if (filtre === "fewest_transfers" || filtre === "az_aktarma") kopya.sort((a, b) => a.aktarma - b.aktarma || a.sure - b.sure);
    else if (filtre === "least_walking" || filtre === "az_yuru") kopya.sort((a, b) => a.yurumeM - b.yurumeM || a.sure - b.sure);
    else if (filtre === "least_waiting") kopya.sort((a, b) => waitMin(a) - waitMin(b) || a.sure - b.sure);
    else if (filtre === "traffic_resilient") kopya.sort((a, b) => roadShare(a) - roadShare(b) || a.sure - b.sure);
    return kopya.concat(gecersiz);
  }
  /** Bacakların süresiyle orantılı, hat/tür renkli şerit (yürüme kesik çizgili). */
  function bacakSeridiHTML(r) {
    const toplam = r.bacaklar.reduce((s, b) => s + Math.max(0, b.varis - b.kalkis), 0);
    if (!toplam) return "";
    const parcalar = r.bacaklar
      .map((b) => {
        const pay = Math.max(3, Math.round(((b.varis - b.kalkis) / toplam) * 100));
        return b.tur === "yuru"
          ? `<span class="rota-serit-yuru" style="--w:${pay}"></span>`
          : `<span style="--w:${pay};--bg:${esc(safeColor(b.renk))}"></span>`;
      })
      .join("");
    return `<div class="rota-serit" aria-hidden="true">${parcalar}</div>`;
  }

  function rotaKart(r, i) {
    if (r.gecersiz) {
      return `
        <div class="u-o-55 kart">
          <div class="bas"><span class="sure tarife">${esc(t("route.noService"))}</span>${zincirHTML(r)}</div>
          <div class="alt">${esc(r.gecersiz)}</div>
        </div>`;
    }
    const ilkBinis = r.bacaklar.find((b) => b.tur !== "yuru");
    const ilkYuru = r.bacaklar[0]?.tur === "yuru" ? r.bacaklar[0].varis - r.bacaklar[0].kalkis : 0;
    const cikis = ilkBinis ? ilkBinis.kalkis - ilkYuru : r.kalkis;
    const gece = ilkBinis && cikis - r.kalkis > 40;
    const yolculuk = r.varis - (gece ? cikis : r.kalkis);
    const ilkB = r.bacaklar.find((x) => x.tur !== "yuru");
    const fare = routeFare(r);
    const minUnit = esc(t("unit.minShort"));
    const canli = r.canli
      ? `<div class="alt">${ilkB?.kaynak === "canlı" ? `<span class="canli">${esc(t("common.live"))}</span>` : iconSvg("clock", 13)} ${esc(r.canli)}</div>`
      : "";

    const enIyi = i === 0;
    const sureMetni = gece ? saat(cikis) : `${Math.round(r.sure)} ${minUnit}`;
    return `
      <div class="kart tik${enIyi ? " rota-kart-oneri" : ""}" data-rota="${i}">
        ${enIyi ? `<div class="rota-oneri-etiket">${statusPill({ kind: "bilgi", text: t("route.recommended") })}</div>` : ""}
        <div class="u-justify-between bas rota-kart-bas">
          <span class="u-grow u-min-w-0">${zincirHTML(r)}</span>
          <button type="button" class="kart-dugme rota-kart-ac" data-kart-ac="${i}" aria-label="${esc(t("route.cardOpenAria", { chain: zincirMetni(r), dur: sureMetni }))}" aria-describedby="rotaOzet${i}">
            <span class="sure ${i === 0 && !gece ? "yakin" : ""}">${sureMetni}</span>
          </button>
        </div>
        <div class="alt" id="rotaOzet${i}">
          ${gece ? `<b class="u-ink">${saat(cikis)}</b> · ${Math.round(yolculuk)} ${minUnit} · ` : `${saat(r.kalkis)} → `}
          <b class="u-ink">${saat(r.varis)}</b> ${esc(t("route.arrival"))} · ${esc(t("route.walkM", { m: metre(r.yurumeM) }))} · ${r.aktarma ? esc(t(r.aktarma === 1 ? "route.transferOne" : "route.transfers", { n: r.aktarma })) : `<b class="u-text-ok">${esc(t("route.direct"))}</b>`}
        </div>
        ${bacakSeridiHTML(r)}
        ${S.ucretOzetiGizli ? renderFareTotalBadgeHTML(fare) : renderFareSummaryInlineHTML(fare)}
        ${accessibilityHTML(r, true)}
        ${canli}
      </div>`;
  }

  /** Rota bul düğmesi, durum satırı, sıralama ve kart tipi çipleri, karşılaştırma şeridi ve sonuç kartları. */
  function resultsHTML() {
    const R = S.rota;
    let html = `<button type="button" class="u-w-full u-mb-10 btn birincil" data-rotabul>${iconSvg("rota", 18)} ${esc(t("route.findBtn"))}</button>`;
    if (R.durum) html += `<div class="u-mb-8 alt">${esc(R.durum)}</div>`;
    if (R.sonuclar) {
      const filtre = R.filtre || "onerilen";
      const criteriaKeys = [
        "onerilen",
        "fastest",
        "fewest_transfers",
        "least_walking",
        "least_waiting",
        "cheapest",
        "traffic_resilient",
      ];
      html += `
          <div class="cip-satir" role="group" aria-label="${esc(t("route.sortAria"))}">
            ${criteriaKeys
              .map(
                (k) =>
                  `<button type="button" class="cip ${filtre === k ? "aktif" : ""}" data-rfiltre="${k}" aria-pressed="${filtre === k ? "true" : "false"}">${esc(t(`route.criteria.${k}`))}</button>`
              )
              .join("")}
          </div>`;

      if (!S.ucretOzetiGizli) html += renderCardTypeSelectorHTML(S.kartTipi);

      const sirali = filtreleSirala(R.sonuclar, filtre);
      R.gosterilenSonuclar = sirali;

      const gecerliler = sirali.filter((x) => !x.gecersiz);
      if (gecerliler.length > 1) {
        const minDk = Math.round(Math.min(...gecerliler.map((x) => x.sure)));
        const minTr = Math.min(...gecerliler.map((x) => x.aktarma || 0));
        const verifiedFares = gecerliler
          .map((x) => routeFare(x))
          .filter((f) => f.isComplete && Number.isFinite(f.verifiedSelectedTL));
        if (verifiedFares.length) {
          const minTl = Math.min(...verifiedFares.map((f) => f.verifiedSelectedTL)).toFixed(2);
          html += `<div class="karsilastirma-serit">${esc(t("route.compareStrip", { min: minDk, tr: minTr, tl: minTl }))}</div>`;
        } else {
          html += `<div class="karsilastirma-serit">${esc(t("route.compareStripIncomplete", { min: minDk, tr: minTr }))}</div>`;
        }
      }

      if (!sirali.length) {
        html += `${emptyState({ message: t("route.noResults") })}`;
      } else {
        html += `<div class="liste">${sirali.map((r, i) => rotaKart(r, i)).join("")}</div>`;
      }
    }
    return html;
  }

  return { resultsHTML };
}
