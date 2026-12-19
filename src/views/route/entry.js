/**
 * Rota girişinin boş hali ve tercihler: "Son aramalar" (son rota + son varışlar, tek dokunuş),
 * kalıcı rota tercihleri paneli ve yeni rota girişine dönüş (sekmeye dokununca eski sonuç açılmaz).
 */
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { iconSvg } from "../../ui/icons.js";
import { ARAC_GRUPLARI, SIRALAMA, TERCIH, YURUME_SINIRLARI, degisenTercihSayisi, tercihNormalize } from "../../core/routePrefs.js";
import { yerAdi } from "./shared.js";

/**
 * Rota sekmesine dokunulunca yeni giriş açılır: tamamlanmış rota "son rota" olarak saklanır,
 * varış ve sonuçlar temizlenir. Döndürülen değer saklanacak son rotadır (yoksa null).
 */
export function yeniRotaGirisi(R) {
  const son = R.nereye && R.nereden ? { nereden: R.nereden, nereye: R.nereye } : null;
  if (son) R.sonRota = son;
  R.nereden = null;
  R.ara = null;
  R.nereye = null;
  R.sonuclar = null;
  R.gosterilenSonuclar = null;
  R.durum = "";
  R.aktif = null;
  R.metin = "";
  R.oneriler = [];
  R.formAcik = false;
  R.tumunuGoster = false;
  return son;
}

/** Boş "Nereye?" durumunda son rota ve son 3 varış, tek dokunuşla. */
export function sonAramalarHTML(R) {
  const satirlar = [];
  const sr = R.sonRota;
  if (sr?.nereye) {
    const a = yerAdi(sr.nereden);
    const b = yerAdi(sr.nereye);
    satirlar.push(`
      <button type="button" class="oneri-satir" data-son-rota aria-label="${esc(t("route.recentRouteAria", { from: a, to: b }))}">
        <span class="u-flex u-items-center u-gap-10 u-min-w-0">
          ${iconSvg("rota", 18)}
          <span class="u-min-w-0">
            <div class="u-semibold u-nowrap u-overflow-hidden u-ellipsis">${esc(b)}</div>
            <div class="alt">${esc(a)} → ${esc(b)}</div>
          </span>
        </span>
        ${iconSvg("chevronRight", 16)}
      </button>`);
  }
  (R.son || [])
    .filter((y) => !(sr?.nereye && y.ad === sr.nereye.ad && y.kod === sr.nereye.kod))
    .slice(0, 3)
    .forEach((y) => {
      const i = R.son.indexOf(y);
      satirlar.push(`
      <button type="button" class="oneri-satir" data-son-yer="${i}">
        <span class="u-flex u-items-center u-gap-10 u-min-w-0">
          ${iconSvg("clock", 18)}
          <span class="u-min-w-0">
            <div class="u-semibold u-nowrap u-overflow-hidden u-ellipsis">${esc(y.ad)}</div>
            <div class="alt">${esc(y.alt || t("route.recentSearch"))}</div>
          </span>
        </span>
        ${iconSvg("chevronRight", 16)}
      </button>`);
    });
  if (!satirlar.length) return "";
  return `
    <section class="son-aramalar" aria-labelledby="sonAramalarBaslik">
      <h2 class="bolum-baslik" id="sonAramalarBaslik">${esc(t("route.recentTitle"))}</h2>
      <div class="oneriler">${satirlar.join("")}</div>
    </section>`;
}

/** Kalıcı rota tercihleri (yalnız cihazda). Erişilebilir rota onay kutusu da burada. */
export function tercihHTML(S, { acik = false, erisilebilirHTML = "" } = {}) {
  const p = tercihNormalize(S.rotaTercih);
  const n = degisenTercihSayisi(p);
  const secim = (grup, deger, aktif, etiket) =>
    `<button type="button" class="cip ${aktif ? "aktif" : ""}" data-tercih="${grup}:${deger}" aria-pressed="${aktif ? "true" : "false"}">${esc(etiket)}</button>`;
  return `
    <details class="rota-tercih"${acik ? " open" : ""}>
      <summary class="btn" data-tercih-ac>${iconSvg("settings", 15)} ${esc(n ? t("route.prefs.titleCount", { n }) : t("route.prefs.title"))}</summary>
      <div class="rota-tercih-govde">
        ${erisilebilirHTML}
        <div class="rota-tercih-grup" role="group" aria-labelledby="tercihSiraBaslik">
          <div class="alt" id="tercihSiraBaslik">${esc(t("route.prefs.sort"))}</div>
          <div class="cip-satir">${SIRALAMA.map((k) => secim("sirala", k, p.sirala === k, t(`route.prefs.sort.${k}`))).join("")}</div>
        </div>
        <div class="rota-tercih-grup" role="group" aria-labelledby="tercihOncelikBaslik">
          <div class="alt" id="tercihOncelikBaslik">${esc(t("route.prefs.priority"))}</div>
          <div class="cip-satir">${TERCIH.map((k) => secim("tercih", k, p.tercih === k, t(`route.prefs.priority.${k}`))).join("")}</div>
        </div>
        <fieldset class="rota-tercih-grup">
          <legend class="alt">${esc(t("route.prefs.modes"))}</legend>
          ${Object.keys(ARAC_GRUPLARI)
            .map(
              (k) => `<label class="rota-tercih-arac"><input type="checkbox" data-tercih-arac="${k}"${p.araclar[k] ? " checked" : ""}> ${esc(t(`route.prefs.mode.${k}`))}</label>`
            )
            .join("")}
        </fieldset>
        <label class="rota-tercih-grup rota-tercih-yuru">
          <span class="alt">${esc(t("route.prefs.walk"))}</span>
          <select class="giris" data-tercih-yuru>
            ${YURUME_SINIRLARI.map(
              (m) => `<option value="${m ?? ""}"${p.yurumeSiniri === m ? " selected" : ""}>${esc(m == null ? t("route.prefs.walkNone") : t("route.prefs.walkM", { m }))}</option>`
            ).join("")}
          </select>
        </label>
        <div class="rota-tercih-alt">
          <span class="alt">${esc(t("route.prefs.local"))}</span>
          ${n ? `<button type="button" class="btn kucuk" data-tercih-sifirla>${esc(t("route.prefs.reset"))}</button>` : ""}
        </div>
      </div>
    </details>`;
}
