/**
 * Rota detayı (`rdetay`): haritada güzergâh çizimi, gecikme uyarısı, saat sütunlu adım listesi
 * ("X yönüne bin" · "N durak · İniş: Y" · canlı/tarife),
 * ücret dökümü kartı ve rota paylaşımı.
 */
import { mapGraphics } from "../../map/transitMap.js";
import { iconSvg } from "../../ui/icons.js";
import { t } from "../../i18n/index.js";
import { RouteEngine } from "../../engines/routeEngine.js";
import { esc } from "../../ui/html.js";
import { bas, metre, saat } from "../../ui/format.js";
import { safeColor } from "../a11y.js";
import { legLatLngs } from "../../core/routeShapes.js";
import { ayrilmaEki, girisVerisiYukle, rotaKapilari } from "../../core/stationEntrances.js";
import { renderFareDetailCardHTML, renderFareHiddenHTML } from "./fare.js";
import { aktifYolculuk } from "../../core/activeJourney.js";
import { API } from "../../core/api.js";
import { Core } from "../../core/geo.js";
import { Zaman } from "../../core/time.js";
import { yerelMi } from "../../core/systemNotify.js";
import { sokakYollari } from "./walkPaths.js";
import { accessibilityHTML, yolculukDk, bacakDuraklari, bacakRozet, cikisAni, durakAdiHTML, fIkon, hatSayfasiVar, kaynakHTML, yerAdi, zincirHTML } from "./shared.js";

/** Çeviri metnini kaçışlar; {ad} yer tutucusunun yerine hazır HTML (ör. durak düğmesi) koyar. */
function icindeHTML(key, ad, parcaHTML) {
  return t(key).split(`{${ad}}`).map(esc).join(parcaHTML);
}

/** Kapı önerisi metni: "Giriş 2'den gir" / "Giriş 3'ten çık" / "Gir: Üst Geçit Girişi". */
export function kapiMetni(kapi, yon) {
  const cik = yon === "cikis";
  if (kapi.ref) {
    const ek = ayrilmaEki(kapi.ref);
    if (ek) return t(cik ? "route.gateExit" : "route.gateEnter", { ref: kapi.ref, ek });
    return t(cik ? "route.gateExitPlain" : "route.gateEnterPlain", { ref: kapi.ref });
  }
  return t(cik ? "route.gateExitName" : "route.gateEnterName", { name: kapi.ad });
}

function kapiHTML(kapi, yon) {
  if (!kapi) return "";
  return `<span class="adim-kapi" data-kapi="${yon}" title="${esc(t("route.gateSource"))}">${iconSvg("walk", 13)} ${esc(kapiMetni(kapi, yon))}</span>`;
}

const suruyorMu = (p) => Boolean(p.aktifYolculuk || aktifYolculuk());

export function createRouteDetail({ S, mc, callbacks, routeFare, sonrakiKalkislar = () => [] }) {
  async function renderDetail(p, ilk) {
    const r = p.route ??= S.rota.gosterilenSonuclar?.[p.i] || S.rota.sonuclar?.[p.i];
    if (!r) {
      S.yigin.pop();
      return callbacks.ciz(true);
    }
    const otobusHatlari = [
      ...new Set(r.bacaklar.filter(hatSayfasiVar).map((b) => b.hat)),
    ];

    if (ilk) {
      mc.aktifHatlarAyarla(otobusHatlari);
      const pts = [];
      // Otobüs/metrobüs/raylı bacaklar durak-durak değil, gerçek güzergâh üzerinden çizilir.
      const yuruCizgileri = (p.yuruCizgileri = []);
      const yollar = await Promise.all(r.bacaklar.map((b) => legLatLngs(b)));
      for (const [k, b] of r.bacaklar.entries()) {
        const yol = yollar[k];
        pts.push(...yol);
        if (b.tur === "yuru") {
          yuruCizgileri.push([b, mapGraphics.polyline(b.sokak?.path || yol, { color: "#6b7280", weight: 4, dashArray: "2 8", lineCap: "round", interactive: false }).addTo(mc.katman)]);
        } else {
          mapGraphics.polyline(yol, { color: "#fff", weight: 7, opacity: 0.9, interactive: false }).addTo(mc.katman);
          mapGraphics.polyline(yol, { color: b.renk || "#0a56e0", weight: 4, interactive: false }).addTo(mc.katman);
        }
      }
      // Yürüme bacakları önce düz çizilir, sokak çizgisi gelince yerine oturur.
      p.sokakHazir = sokakYollari(r, { yuru: API.transitous.yuru, mesafe: Core.mesafe }).then(() => {
        for (const [b, cizgi] of yuruCizgileri) if (b.sokak) cizgi.setLatLng(b.sokak.path);
      }).catch(() => {});
      // Şehir durak kümeleri bu sayfada gizli (panelView → setLineView); yalnız rotanın
      // durakları çizilir. Biniş/iniş büyük, ara duraklar küçük nokta; adı dokununca görünür.
      for (const b of r.bacaklar) {
        const duraklar = bacakDuraklari(b);
        duraklar.forEach((d, k) => {
          const uc = k === 0 || k === duraklar.length - 1;
          mapGraphics.circleMarker([d.lat, d.lon], {
            radius: uc ? 6 : 4,
            color: b.renk || "#0a56e0",
            weight: uc ? 3 : 2,
            fillColor: "#fff",
            fillOpacity: 1,
          })
            .bindTooltip(esc(d.ad || ""))
            .addTo(mc.katman);
        });
      }
      if (pts.length) {
        mc.ucIsaret(pts[0], "baslangic").addTo(mc.katman);
        mc.ucIsaret(pts[pts.length - 1], "varis").addTo(mc.katman);
        // Kadraj alt paneli, üst başlığı ve sağdaki harita düğmelerini hesaba katar
        // (mapController.panelPadding). Başlık bu çizimden sonra DOM'a girer: bir kare sonra sığdırılır.
        const sigdir = () => mc.sigdir(pts, 16);
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(sigdir));
        else sigdir();
      }
      for (const h of otobusHatlari) {
        mc.hatHazirla(h).then(() => mc.aracCiz(h)).catch(() => {});
      }
      mc.canliTur();
    }

    let delayBanner = "";
    if (typeof RouteEngine?.checkRouteDelays === "function") {
      try {
        const delayRes = await RouteEngine.checkRouteDelays(r);
        if (delayRes && (delayRes.hasDisruption || delayRes.hasHeavyDelay || delayRes.warnings?.length)) {
          const msg = delayRes.message || delayRes.warnings?.[0] || t("route.disruptionTitle");
          delayBanner = `
            <div class="uyari-banner">
              <span>${iconSvg("alert", 15)} <span>${esc(msg)}</span></span>
              <button type="button" class="btn kucuk birincil" data-rotabul-alt>${iconSvg("refresh", 13)} ${esc(t("route.recalcAlt"))}</button>
            </div>`;
        }
      } catch {
        // ignore delay check failure
      }
    }

    const fare = routeFare(r);
    const kapilar = rotaKapilari(r.bacaklar, await girisVerisiYukle());
    const minUnit = esc(t("unit.minShort"));
    const zamanHTML = (dk) => (Number.isFinite(dk) ? `<time class="adim-saat">${saat(dk)}</time>` : `<span class="adim-saat"></span>`);
    // Yolculuk sürerken ilk görünen şey canlı paneldir; özet ve adımlar altında.
    const suruyor = suruyorMu(p);
    let html = `
      <div class="route-sheet-tools">
        ${callbacks.baslikHTML(esc(t("appearance.routeResult")), true,
          `<button type="button" class="btn kucuk" data-rota-paylas="${p.i}">${iconSvg("share", 14)} ${esc(t("common.share"))}</button>`)}
      </div>
      ${suruyor ? '<div data-route-journey="detail"></div>' : ""}
      <div class="route-result-summary">
        <div><strong>${yolculukDk(r)} <small>${minUnit}</small></strong>${zincirHTML(r)}</div>
        <div><time>${saat(r.varis)}</time><span>${esc(t("route.arrival"))}</span></div>
      </div>`;
    html += delayBanner;
    // Önce adımlar okunur; sefer kaydırma, hatırlatma, erişilebilirlik ve ücret altta. Sürmüyorsa
    // "Yolculuğu Başlat" panelin altına yapışık durur.
    html += `<ol class="route-legs rota-adimlar">`;

    const araHTML = (b) => (b.araVaris
      ? `
          <li class="rota-adim yuruyus rota-ara">
            ${zamanHTML(b.varis)}
            <span class="adim-rozet adim-yuru">${iconSvg("konum", 16)}</span>
            <div class="adim-govde"><div class="adim-bas">${esc(t("route.viaReached", { ad: b.araVaris }))}</div></div>
          </li>`
      : "");
    // Başlıktaki süre çıkış anından sayılır: ilk yürüyüş o saatte başlar, ilk binişte bekleme yazılmaz.
    const ilkBinisI = r.bacaklar.findIndex((b) => b.tur !== "yuru");
    r.bacaklar.forEach((b, i) => {
      if (b.tur === "yuru") {
        const ayniDurak = (b.m || 0) < 40 && i > 0 && i < r.bacaklar.length - 1;
        const hedef = i === r.bacaklar.length - 1 ? yerAdi(S.rota.nereye) || t("route.destinationPoint") : b.to?.ad;
        const sureDk = Math.max(1, Math.round(b.varis - b.kalkis));
        html += `
          <li class="rota-adim yuruyus">
            ${zamanHTML(i === 0 ? cikisAni(r) : b.kalkis)}
            <span class="adim-rozet adim-yuru">${iconSvg("walk", 16)}</span>
            <div class="adim-govde">
              <div class="adim-bas">${ayniDurak ? esc(t("route.sameStopTransfer")) : esc(t("route.walkTo", { to: hedef || "" }))}</div>
              <div class="adim-alt">${esc(`${sureDk} ${t("unit.minShort")}`)}${b.m ? ` · ${esc(metre(b.m))}` : ""}</div>
            </div>
          </li>${araHTML(b)}`;
        return;
      }

      const canliMi = b.kaynak === "canlı";
      const yon = b.headsign || b.yonAd;
      const ara = b.araDuraklar || [];
      const sonraki = sonrakiKalkislar(b).map((v) => saat(v));
      const acik = p.acikBacak === i;
      const durakSayisi = b.durakSayisi || (ara.length ? ara.length + 1 : 0);
      // Biniş ve iniş ayrı satırda: nerede binip nerede ineceği tek bakışta okunur.
      const altSatirlar = [
        [
          yon ? icindeHTML("route.boardAt", "stop", durakAdiHTML(b, i, "from", 0, b.from.ad)) : "",
          b.bekleme && i !== ilkBinisI ? esc(t("route.waitMin", { min: Math.round(b.bekleme) })) : "",
        ],
        [
          icindeHTML("route.alightAt", "stop", durakAdiHTML(b, i, "to", 0, b.to.ad, { strong: true })),
          durakSayisi ? esc(durakSayisi === 1 ? t("journey.remainingStopsOne") : t("journey.remainingStopsMany", { n: durakSayisi })) : "",
        ],
      ].map((s) => s.filter(Boolean).join(" · ")).filter(Boolean);
      const baslik = yon
        ? esc(t("route.boardToward", { dir: bas(yon) }))
        : icindeHTML("route.boardAt", "stop", durakAdiHTML(b, i, "from", 0, b.from.ad));

      html += `
        <li class="rota-adim" style="--adim-renk:${esc(safeColor(b.renk))}">
          ${zamanHTML(b.kalkis)}
          <span class="adim-rozet">${bacakRozet(b)}</span>
          <div class="adim-govde">
            <div class="adim-bas">${baslik}</div>
            ${kapiHTML(kapilar[i]?.giris, "giris")}
            ${altSatirlar.map((s) => `<div class="adim-alt">${s}</div>`).join("")}
            ${b.canli && canliMi ? "" : `<div class="adim-alt">${kaynakHTML(canliMi)}</div>`}
            ${sonraki.length ? `<div class="adim-alt">${esc(t("route.nextDepartures"))} ${esc(sonraki.join(", "))}</div>` : ""}
            ${kapiHTML(kapilar[i]?.cikis, "cikis")}
            ${b.canli ? `<div class="adim-alt${canliMi ? " canli-durum" : ""}">${esc(b.canli)}</div>` : ""}
            ${ara.length ? `<button type="button" class="u-self-start btn kucuk adim-ara" data-bacak-durak="${i}" aria-expanded="${acik ? "true" : "false"}">${esc(acik ? t("route.hideStops") : t("route.intermediateStops", { n: ara.length }))}</button>` : ""}
            ${acik && ara.length ? `<div class="u-col u-items-start u-gap-2 adim-alt adim-ara-liste">${ara.map((ad, k) => `<span>· ${durakAdiHTML(b, i, "ara", k, ad)}</span>`).join("")}</div>` : ""}
          </div>
        </li>${araHTML(b)}`;
    });

    let sonrasi = "";
    // Aynı güzergâhın önceki/sonraki seferi (tarifeyle yeniden arama; bulunamazsa söylenir).
    if (!suruyorMu(p) && yerelMi() && cikisAni(r) - Zaman.simdi() >= 4) {
      sonrasi += p.hatirlatma
        ? `<div class="u-mb-8 alt" role="status">${iconSvg("check", 14)} ${esc(p.hatirlatma)} <button type="button" class="btn kucuk" data-cikis-vazgec>${esc(t("common.cancel"))}</button></div>`
        : `<button type="button" class="btn u-w-full u-mb-8" data-cikis-hatirlat>${fIkon("saat", 16)} ${esc(t("route.leaveRemind"))}</button>`;
    }
    if (!suruyorMu(p) && !r.bacaklar.some((b) => b.araVaris) && r.bacaklar.some((b) => b.tur !== "yuru")) {
      sonrasi += `<div class="rota-kaydir" role="group" aria-label="${esc(t("route.shiftAria"))}">
        <button type="button" class="btn" data-sefer-kaydir="onceki">${iconSvg("chevronLeft", 16)} ${esc(t("route.shiftPrev"))}</button>
        <button type="button" class="btn" data-sefer-kaydir="sonraki">${esc(t("route.shiftNext"))} ${iconSvg("chevronRight", 16)}</button>
      </div>`;
      if (p.kaydirMesaj) sonrasi += `<div class="u-mb-8 alt" role="status">${esc(p.kaydirMesaj)}</div>`;
    }
    sonrasi += accessibilityHTML(r);
    html += `
      <li class="rota-adim varis">
        ${zamanHTML(r.varis)}
        <span class="adim-rozet adim-yuru">${fIkon("bayrak", 16)}</span>
        <div class="adim-govde">
          <div class="adim-bas">${esc(t("route.destination"))}</div>
          <div class="adim-alt">${esc(yerAdi(S.rota.nereye))}</div>
        </div>
      </li>
    </ol>
    ${sonrasi}
    ${S.ucretOzetiGizli ? renderFareHiddenHTML() : renderFareDetailCardHTML(fare)}
    ${suruyor ? "" : '<div class="rota-baslat" data-route-journey="detail"></div>'}`;

    return html;
  }

  async function shareRoute(idx) {
    const r = callbacks.sayfa().route ?? S.rota.gosterilenSonuclar?.[idx] ?? S.rota.sonuclar?.[idx];
    if (!r) return;
    const ozet = r.bacaklar
      .map((b) =>
        b.tur === "yuru"
          ? t("route.shareWalk", { m: metre(b.m) })
          : `${b.hat || t("nav.vapur")} (${b.from.ad} → ${b.to.ad})`
      )
      .join(" > ");
    const text = t("route.shareText", { min: yolculukDk(r), arr: saat(r.varis), summary: ozet });
    try {
      if (navigator.share) await navigator.share({ title: t("route.shareTitle"), text });
      else if (navigator.clipboard) await navigator.clipboard.writeText(text);
    } catch {
      // user cancelled share
    }
  }

  return { renderDetail, shareRoute };
}
