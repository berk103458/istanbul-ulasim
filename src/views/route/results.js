/**
 * Rota sonuçları: seçili rotanın büyük cevabı ("08:43'te çık · varış 09:28"), sıralama ve kart
 * tipi çipleri, gerçek veriden etiketlenen seçenekler (süre, bacak zinciri, varış), tek birincil
 * "Başla" düğmesi ve boş sonuç durumu.
 */
import { Plan } from "../../core/router.js";
import { iconSvg } from "../../ui/icons.js";
import { getLang, t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { emptyState } from "../../ui/components/index.js";
import { metre, saat } from "../../ui/format.js";
import { renderCardTypeSelectorHTML, renderFareCardLineHTML } from "./fare.js";
import { tercihSuz } from "../../core/routePrefs.js";
import { accessibilityHTML, cikisAni, fIkon, saatEki, yolculukDk, zincirHTML, zincirMetni } from "./shared.js";

export function createRouteResults({ S, mc, routeFare, zamanHTML = () => "" }) {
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

    if (typeof Plan.puanla === "function" && !["onerilen", "earliest"].includes(filtre)) {
      kopya.sort((a, b) => Plan.puanla(a, filtre, trafficFactor) - Plan.puanla(b, filtre, trafficFactor));
      return kopya.concat(gecersiz);
    }

    const waitMin = (r) => (r.bacaklar || []).reduce((s, b) => s + (b.bekleme || 0), 0);
    const roadShare = (r) =>
      (r.bacaklar || []).filter((b) => b.tur === "otobus").reduce((s, b) => s + (b.varis - b.kalkis), 0);

    if (filtre === "earliest") kopya.sort((a, b) => a.varis - b.varis || a.sure - b.sure);
    else if (filtre === "fastest" || filtre === "hizli") kopya.sort((a, b) => a.sure - b.sure);
    else if (filtre === "fewest_transfers" || filtre === "az_aktarma") kopya.sort((a, b) => a.aktarma - b.aktarma || a.sure - b.sure);
    else if (filtre === "least_walking" || filtre === "az_yuru") kopya.sort((a, b) => a.yurumeM - b.yurumeM || a.sure - b.sure);
    else if (filtre === "least_waiting") kopya.sort((a, b) => waitMin(a) - waitMin(b) || a.sure - b.sure);
    else if (filtre === "traffic_resilient") kopya.sort((a, b) => roadShare(a) - roadShare(b) || a.sure - b.sure);
    return kopya.concat(gecersiz);
  }
  /** Kalkış anı: ilk binişe yürüme süresi düşülür. Gece (ilk sefer 40 dk'dan uzak) ayrıca işaretlenir. */
  function cikisBilgisi(r) {
    const ilkBinis = r.bacaklar.find((b) => b.tur !== "yuru");
    const cikis = cikisAni(r);
    const gece = Boolean(ilkBinis) && cikis - r.kalkis > 40;
    return { ilkBinis, cikis, gece, yolculuk: r.varis - (gece ? cikis : r.kalkis) };
  }

  /**
   * Seçenek etiketleri gerçek sonuçlardan türetilir: en kısa süre "En hızlı", en az aktarma
   * (en hızlıdan azsa) "En az aktarma", vapur bacağı olan en hızlı seçenek "Vapurla".
   * Tek seçenek varsa etiket yoktur.
   */
  function secenekEtiketleri(gecerliler) {
    const etiket = new Map();
    if (gecerliler.length < 2) return etiket;
    const ekle = (r, k) => etiket.set(r, [...(etiket.get(r) || []), k]);
    const enKisa = (liste, deger) => liste.reduce((a, b) => (deger(b) < deger(a) ? b : a));
    const hizli = enKisa(gecerliler, (r) => r.sure);
    ekle(hizli, "fastest");
    const azAktarma = enKisa(gecerliler, (r) => (r.aktarma || 0) * 1e4 + r.sure);
    if ((azAktarma.aktarma || 0) < (hizli.aktarma || 0)) ekle(azAktarma, "fewestTransfers");
    const vapurlu = gecerliler.filter((r) => r.bacaklar.some((b) => b.tur === "vapur"));
    if (vapurlu.length && vapurlu.length < gecerliler.length) ekle(enKisa(vapurlu, (r) => r.sure), "ferry");
    return etiket;
  }

  /** Seçeneğin üst satırı: ilk binişin saati, hattı ve kaynağı (canlı / tarife). */
  function ilkBinisMetaHTML(b) {
    if (!b || !Number.isFinite(b.kalkis)) return "";
    const ad = b.tur === "vapur" ? t("nav.vapur") : [b.hat, ...(b.ekHat || [])].filter(Boolean).join(" / ");
    const metin = `${saat(b.kalkis)}${ad ? ` ${ad}` : ""}`;
    return b.kaynak === "canlı"
      ? `<span class="f-durum canli-durum">${fIkon("canli", 14)}${esc(metin)}</span>`
      : `<span class="f-durum">${fIkon("saat", 14)}${esc(metin)}</span>`;
  }

  function rotaKart(r, i, etiketler = []) {
    if (r.gecersiz) {
      return `
        <div class="u-o-55 kart rota-secenek">
          <div class="bas"><span class="sure tarife">${esc(t("route.noService"))}</span>${zincirHTML(r)}</div>
          <div class="alt">${esc(r.gecersiz)}</div>
        </div>`;
    }
    const { ilkBinis, cikis, gece, yolculuk } = cikisBilgisi(r);
    const fare = routeFare(r);
    const minUnit = esc(t("unit.minShort"));
    const canli = r.canli
      ? `<div class="alt">${ilkBinis?.kaynak === "canlı" ? `<span class="canli">${esc(t("common.live"))}</span>` : iconSvg("clock", 13)} ${esc(r.canli)}</div>`
      : "";

    const secili = i === 0;
    const sureMetni = gece ? saat(cikis) : `${yolculukDk(r)} ${minUnit}`;
    const sureHTML = gece ? saat(cikis) : `${yolculukDk(r)} <small>${minUnit}</small>`;
    const etiketHTML = etiketler.length
      ? `<b class="rota-etiket">${etiketler.map((k) => esc(t(`route.label.${k}`))).join(" · ")}</b>`
      : "";
    const meta = ilkBinisMetaHTML(ilkBinis);
    // Yalnız yürüyüş: "aktarmasız" rozeti ve 0 ₺ ücret anlamsız.
    const yalnizYuru = !ilkBinis;
    const aktarmaHTML = yalnizYuru
      ? `<b class="u-text-ok">${esc(t("route.walkOnly"))}</b>`
      : r.aktarma
      ? esc(t(r.aktarma === 1 ? "route.transferOne" : "route.transfers", { n: r.aktarma }))
      : `<b class="u-text-ok">${esc(t("route.direct"))}</b>`;
    return `
      <div class="kart tik rota-secenek${secili ? " secili" : ""}" data-rota="${i}">
        ${etiketHTML || meta ? `<div class="rota-secenek-ust">${etiketHTML}${meta}</div>` : ""}
        <div class="rota-kart-bas">
          <button type="button" class="kart-dugme rota-kart-ac" data-kart-ac="${i}" aria-label="${esc(t("route.cardOpenAria", { chain: zincirMetni(r), dur: sureMetni }))}" aria-describedby="rotaOzet${i}">
            <span class="sure${secili && !gece ? " yakin" : ""}">${sureHTML}</span>
          </button>
          <span class="rota-kart-zincir">${zincirHTML(r, { kompakt: true })}</span>
          <time class="rota-kart-varis">${saat(r.varis)}</time>
        </div>
        <div class="alt" id="rotaOzet${i}">
          ${gece ? `<b class="u-ink">${saat(cikis)}</b> · ${Math.round(yolculuk)} ${minUnit} · ` : ""}${aktarmaHTML} · ${esc(t("route.walkM", { m: metre(r.yurumeM) }))}
        </div>
        ${yalnizYuru ? "" : renderFareCardLineHTML(fare, { gizli: S.ucretOzetiGizli })}
        ${accessibilityHTML(r, true)}
        ${canli}
      </div>`;
  }

  /** Çeviri metnindeki {time} yer tutucusunu iri saatle değiştirir; çevresindeki sözcükler küçük kalır. */
  function zamanliMetin(key, zaman, vars) {
    return t(key, vars)
      .split("{time}")
      .map((parca) => (parca.trim() ? `<span>${esc(parca)}</span>` : esc(parca)))
      .join(`<strong>${esc(zaman)}</strong>`);
  }

  /** Seçili seçeneğin büyük cevabı: "08:43'te çık · varış 09:28" ve ilk binişin durumu. */
  function cevapHTML(r) {
    const { ilkBinis, cikis } = cikisBilgisi(r);
    const cikisSaat = saat(cikis);
    const ek = getLang() === "tr" ? saatEki(cikisSaat) : "";
    const minUnit = t("unit.minShort");
    const ozet = [
      ilkBinisMetaHTML(ilkBinis),
      esc(`${yolculukDk(r)} ${minUnit}`),
      !ilkBinis
        ? esc(t("route.walkOnly"))
        : r.aktarma
        ? esc(t(r.aktarma === 1 ? "route.transferOne" : "route.transfers", { n: r.aktarma }))
        : esc(t("route.direct")),
      r.yurumeM ? esc(t("route.walkM", { m: metre(r.yurumeM) })) : "",
    ].filter(Boolean);
    return `
      <div class="rota-cevap">
        <p class="rota-cevap-satir">
          <span class="rota-cevap-cikis">${zamanliMetin("route.answerLeave", cikisSaat, { ek })}</span>
          <span class="rota-cevap-varis">${zamanliMetin("route.answerArrive", saat(r.varis))}</span>
        </p>
        <p class="rota-cevap-ozet">${ozet.join('<span aria-hidden="true"> · </span>')}</p>
      </div>`;
  }

  /** Liste üstündeki hızlı süzgeç çipleri; tam sıralama listesi seçeneklerin altında kalır. */
  function hizliCiplerHTML(filtre) {
    const hizli = ["onerilen", "fewest_transfers", "least_walking"];
    return `
      <div class="cip-satir rota-hizli" role="group" aria-label="${esc(t("route.quickFilterAria"))}">
        ${hizli
          .map((k) => `<button type="button" class="cip ${filtre === k ? "aktif" : ""}" data-rfiltre="${k}" aria-pressed="${filtre === k ? "true" : "false"}">${esc(t(`route.quick.${k}`))}</button>`)
          .join("")}
      </div>`;
  }

  /** Sıralama ve kart tipi çipleri, seçili rotanın cevabı, etiketli seçenekler ve Başla. */
  function resultsHTML() {
    const R = S.rota;
    let html = "";
    if (R.durum) html += `<div class="u-mb-8 alt" role="status">${esc(R.durum)}</div>`;
    // "Rota Bul" düğmesi kalktı: iki uç seçilince arama kendiliğinden başlar. Hiç sonuç
    // çıkmazsa (ağ hatası, gece) yeniden deneme düğmesi kalır.
    if (Array.isArray(R.sonuclar) && !R.sonuclar.some((x) => !x.gecersiz)) {
      html += `<button type="button" class="u-w-full u-mb-10 btn" data-rotabul>${iconSvg("refresh", 18)} ${esc(t("route.retry"))}</button>`;
    }
    if (R.sonuclar) {
      const filtre = R.filtre || "onerilen";
      const criteriaKeys = [
        "onerilen",
        "fastest",
        "earliest",
        "fewest_transfers",
        "least_walking",
        "least_waiting",
        "cheapest",
        "traffic_resilient",
      ];
      const { uygun, gizlenen } = tercihSuz(R.sonuclar, R.tumunuGoster ? null : S.rotaTercih);
      const sirali = filtreleSirala(uygun, filtre);
      R.gosterilenSonuclar = sirali;
      const gecerliler = sirali.filter((x) => !x.gecersiz);

      html += `<div class="rota-hizli-bar">${zamanHTML()}${hizliCiplerHTML(filtre)}</div>`;

      if (gecerliler.length && !sirali[0].gecersiz) html += cevapHTML(sirali[0]);

      if (gizlenen) {
        html += `<div class="rota-gizlenen alt" role="status">${esc(t("route.prefsHidden", { n: gizlenen }))}
          <button type="button" class="btn kucuk" data-tercih-tumu>${esc(t("route.prefsShowAll"))}</button></div>`;
      }

      if (!sirali.length) {
        html += `${emptyState({ message: t("route.noResults") })}`;
      } else {
        const etiketler = secenekEtiketleri(gecerliler);
        html += `<div class="liste rota-secenekler">${sirali.map((r, i) => rotaKart(r, i, etiketler.get(r))).join("")}</div>`;
        if (!sirali[0].gecersiz) {
          html += `<div class="rota-basla-alan"><button type="button" class="btn birincil rota-basla" data-rota-basla="0">${fIkon("basla", 18)} ${esc(t("route.startBtn"))}</button></div>`;
        }
      }
      // Tam sıralama ve kart tipi seçeneklerin altında: önce cevap ve seçenekler okunur.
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

      if (gecerliler.length > 1) {
        const minDk = Math.min(...gecerliler.map((x) => yolculukDk(x)));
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
    }
    return html;
  }

  return { resultsHTML };
}
