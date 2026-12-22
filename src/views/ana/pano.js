/**
 * Ana ekranın kalkış panosu. Üç görünüm aynı işaretlemeyi kullanır: İskele tablo satırı, Peron hat
 * renkli şerit, Harita Öncelikli yana kaydırılan durak kartı olarak CSS ile dizer.
 * Dakikalar yalnız önbellekten (core/arrivalCache.js) gelir; veri yoksa sayı yazılmaz.
 */
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { iconSvg } from "../../ui/icons.js";
import { renkKod } from "../../ui/format.js";
import { accessibleBadgeStyle, badgeColors } from "../a11y.js";

/** Bir durakta gösterilen en çok satır. */
export const SATIR_SINIRI = 3;

/**
 * Liste görünümleri: aynı hat ve yönün yalnız en yakın durağını bırakır. Durak başına `SATIR_SINIRI` satır;
 * elenen tekrarlardan boşalan yere en yakın durakların sınıra takılan satırları gelir (hat listeden düşmez).
 * @param {Array<Array<{hat:string, hedef:string}>>} duraklar yakından uzağa, durak başına satırlar
 */
export function yakinSatirlar(duraklar) {
  const gor = new Set();
  const tekil = duraklar.map((satirlar) => satirlar.filter((r) => {
    const key = `${r.hat}|${String(r.hedef || "").toLocaleLowerCase("tr")}`;
    return !gor.has(key) && gor.add(key);
  }));
  const toplam = (l) => l.reduce((n, s) => n + Math.min(s.length, SATIR_SINIRI), 0);
  let bos = toplam(duraklar) - toplam(tekil);
  return tekil.map((s) => {
    const ek = Math.min(bos, Math.max(0, s.length - SATIR_SINIRI));
    bos -= ek;
    return s.slice(0, SATIR_SINIRI + ek);
  });
}

const kaynakAdi = (k) => t(k.kaynak === "canli" ? "ana.canli" : "ana.tarife");
const dakika = (k) => `${k.tahmini ? "~" : ""}${k.dk}`;

function sureHTML([ilk, sonra]) {
  if (!ilk) return `<span class="pano-sure pano-yok">${esc(t("ana.kalkisYok"))}</span>`;
  const canli = ilk.kaynak === "canli";
  const simdi = ilk.dk <= 0;
  // İki kalkışın kaynağı farklıysa ikincisi kendi işaretini taşır: tarife canlı sanılmasın.
  const sonraKaynak = sonra && sonra.kaynak !== ilk.kaynak ? ` ${esc(kaynakAdi(sonra).toLocaleLowerCase("tr"))}` : "";
  return `<span class="pano-sure${canli ? " is-canli" : ""}">
      <span class="pano-dk">${simdi ? `<b class="pano-simdi">${esc(t("common.now"))}</b>` : `<b>${esc(dakika(ilk))}</b><small>${esc(t("unit.minShort"))}</small>`}</span>
      <span class="pano-alt"><span class="pano-kaynak">${canli ? '<i class="canli-nokta"></i>' : iconSvg("clock", 12)}${esc(ilk.son ? t("nearby.lastService") : kaynakAdi(ilk))}</span>${sonra ? `<span class="pano-sonra">· <span class="sr-only">${esc(t("ana.sonraSr"))} </span>${esc(dakika(sonra))}${sonraKaynak}</span>` : ""}</span>
    </span>`;
}

/**
 * @param {{hat:string, hedef:string, durak:string, uzak?:string, renk?:string, kalkis:Array, attrs:string, ikon?:string}} s
 */
export function panoSatiriHTML(s) {
  const renk = s.renk || renkKod(s.hat);
  return `<li><button type="button" class="pano-satir" ${s.attrs} style="--serit:${esc(badgeColors(renk).bg)}">
      <span class="pano-hat"><span class="rozet" style="${accessibleBadgeStyle(renk)}">${s.ikon ? iconSvg(s.ikon, 15) : ""}${esc(s.hat)}</span></span>
      <span class="pano-yer"><span class="pano-hedef">${s.hedef ? `<span class="sr-only">${esc(t("ana.yonSr"))} </span>` : ""}${esc(s.hedef || s.durak)}</span><span class="pano-durak">${s.hedef ? `<span>${esc(s.durak)}</span>` : ""}${s.uzak ? `<span>${esc(s.uzak)}</span>` : ""}</span></span>
      ${sureHTML(s.kalkis)}
    </button></li>`;
}

/**
 * @param {Array<{ad:string, uzak:string, ikon?:string, attrs?:string, satirlar:Array}>} duraklar
 */
export function panoHTML(duraklar) {
  const dolu = duraklar.filter((d) => d.satirlar.length);
  return `<div class="pano">${dolu.map((d, i) => `
    <section class="pano-durakta" aria-label="${esc(`${d.ad}, ${t("ana.sayac", { i: i + 1, n: dolu.length })}`)}">
      <header class="pano-durak-bas">
        ${d.attrs ? `<button type="button" class="pano-durak-ad" ${d.attrs}>${esc(d.ad)}</button>` : `<span class="pano-durak-ad">${esc(d.ad)}</span>`}
        <span class="pano-durak-uzak">${esc(d.uzak || "")}</span>
        <span class="pano-sayac" aria-hidden="true">${esc(t("ana.sayac", { i: i + 1, n: dolu.length }))}</span>
      </header>
      <ul class="pano-liste">${d.satirlar.map(panoSatiriHTML).join("")}</ul>
    </section>`).join("")}</div>`;
}

/** Pano başlığı: sütun adları ya da (konum yoksa / başka bölgeye bakılıyorsa) bölge ve dönüş düğmesi. */
export function panoBasHTML({ bolge = "", dugme = null } = {}) {
  return `<div class="pano-bas${dugme ? " pano-bas-bolge" : ""}">
      <h2>${esc(bolge || t("ana.sutunHat"))}</h2>
      ${dugme ? `<button type="button" class="btn kucuk" ${dugme.attr}>${esc(dugme.label)}</button>` : `<span aria-hidden="true">${esc(t("ana.sutunSira"))}</span>`}
    </div>`;
}
