/**
 * Rota detayı (`rdetay`): haritada güzergâh çizimi, gecikme uyarısı, bacak zaman çizelgesi,
 * ücret dökümü kartı ve rota paylaşımı.
 */
import { mapGraphics } from "../../map/transitMap.js";
import { Plan } from "../../core/router.js";
import { iconSvg } from "../../ui/icons.js";
import { t } from "../../i18n/index.js";
import { RouteEngine } from "../../engines/routeEngine.js";
import { esc } from "../../ui/html.js";
import { statusPill } from "../../ui/components/index.js";
import { bas, metre, saat } from "../../ui/format.js";
import { safeColor } from "../a11y.js";
import { renderFareDetailCardHTML, renderFareHiddenHTML } from "./fare.js";
import { accessibilityHTML, bacakDuraklari, bacakRozet, durakAdiHTML, hatSayfasiVar, yerAdi, zincirHTML } from "./shared.js";

export function createRouteDetail({ S, mc, callbacks, routeFare }) {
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
      for (const b of r.bacaklar) {
        const yol = b.yol || [[b.from.lat, b.from.lon], [b.to.lat, b.to.lon]];
        pts.push(...yol);
        if (b.tur === "yuru") {
          mapGraphics.polyline(yol, { color: "#6b7280", weight: 4, dashArray: "2 8", lineCap: "round", interactive: false }).addTo(mc.katman);
        } else {
          mapGraphics.polyline(yol, { color: "#fff", weight: 7, opacity: 0.9, interactive: false }).addTo(mc.katman);
          mapGraphics.polyline(yol, { color: b.renk || "#0a56e0", weight: 4, interactive: false }).addTo(mc.katman);
        }
      }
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
        // Keep the route pins clear of the controls overlaid on the map.
        mc.sigdir(pts, 16, { top: 64, right: 72, bottom: 28, left: 28 });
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
    const minUnit = esc(t("unit.minShort"));
    let html = `
      <div class="route-sheet-tools">
        ${callbacks.baslikHTML(esc(t("appearance.routeResult")), true,
          `<button type="button" class="btn kucuk" data-rota-paylas="${p.i}">${iconSvg("share", 14)} ${esc(t("common.share"))}</button>`)}
      </div>
      <div class="route-result-summary">
        <div><strong>${Math.round(r.sure)} <small>${minUnit}</small></strong>${zincirHTML(r)}</div>
        <div><time>${saat(r.varis)}</time><span>${esc(t("route.arrival"))}</span></div>
      </div>`;
    html += delayBanner;
    html += accessibilityHTML(r);
    html += `<div class="kart route-legs">`;

    r.bacaklar.forEach((b, i) => {
      if (b.tur === "yuru") {
        const ayniDurak = (b.m || 0) < 40 && i > 0 && i < r.bacaklar.length - 1;
        html += `
          <div class="bacak yuruyus">
            <time>${saat(b.kalkis)}</time>
            <div class="bas">${iconSvg("walk", 17)} ${
          ayniDurak
            ? esc(t("route.sameStopTransfer"))
            : esc(t("route.walkDurationDist", { min: Math.max(1, Math.round(b.varis - b.kalkis)), m: metre(b.m) }))
        }</div>
            <div class="alt">→ ${i === r.bacaklar.length - 1 ? esc(t("route.destinationPoint")) : esc(b.to.ad)}</div>
          </div>`;
        return;
      }

      const canli = b.canli
        ? b.kaynak === "canlı"
          ? `<span class="canli">${esc(b.canli)}</span>`
          : `<span class="rozet soluk">${esc(b.canli)}</span>`
        : "";
      const tur = Plan.TUR_ADI[b.tur] || "";
      const ara = b.araDuraklar || [];
      const acik = p.acikBacak === i;

      html += `
        <div class="bacak u-border-l-var" style="--border-color:${esc(safeColor(b.renk))}">
          <time>${saat(b.kalkis)}</time>
          <div class="bas">${bacakRozet(b)} ${durakAdiHTML(b, i, "from", 0, b.from.ad)} ${canli} ${statusPill(b.kaynak === "canlı" ? { kind: "canli", text: t("common.live") } : { kind: "tarife", text: t("eta.sourceSchedule") })}</div>
          <div class="alt">${esc(tur)}${b.yonAd ? " · " + esc(bas(b.yonAd)) : ""}${b.headsign ? " · " + esc(bas(b.headsign)) : ""}${b.bekleme ? ` · ${esc(t("route.waitMin", { min: Math.round(b.bekleme) }))}` : ""}</div>
          <div class="alt">${b.durakSayisi ? `${esc(t("eta.stopsAway", { n: b.durakSayisi }))} · ` : ""}${Math.max(1, Math.round(b.varis - b.kalkis))} ${minUnit} → ${durakAdiHTML(b, i, "to", 0, b.to.ad, { strong: true })} (${saat(b.varis)})</div>
          ${ara.length ? `<button type="button" class="u-self-start u-mt-4 btn kucuk" data-bacak-durak="${i}" aria-expanded="${acik ? "true" : "false"}">${esc(acik ? t("route.hideStops") : t("route.intermediateStops", { n: ara.length }))}</button>` : ""}
          ${acik && ara.length ? `<div class="u-col u-items-start u-gap-2 u-mt-4 alt">${ara.map((ad, k) => `<span>· ${durakAdiHTML(b, i, "ara", k, ad)}</span>`).join("")}</div>` : ""}
        </div>`;
    });

    html += `
      <div class="u-border-l-danger bacak">
        <time>${saat(r.varis)}</time>
        <div class="bas">${esc(t("route.destination"))}</div>
        <div class="alt">${esc(yerAdi(S.rota.nereye))}</div>
      </div>
    </div>
    <div data-route-journey="detail"></div>
    ${S.ucretOzetiGizli ? renderFareHiddenHTML() : renderFareDetailCardHTML(fare)}`;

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
    const text = t("route.shareText", { min: Math.round(r.sure), arr: saat(r.varis), summary: ozet });
    try {
      if (navigator.share) await navigator.share({ title: t("route.shareTitle"), text });
      else if (navigator.clipboard) await navigator.clipboard.writeText(text);
    } catch {
      // user cancelled share
    }
  }

  return { renderDetail, shareRoute };
}
