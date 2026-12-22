/**
 * Rota planlayıcı formu: nereden/nereye girişleri, yer değiştirme, kayıtlı yerler, zaman seçimi,
 * yer önerileri (arama + haritadan seçim) ve erişilebilir rota tercihi.
 * Yer arama sırası, haritadan seçim alanı ve erişilebilirlik tercihi bu modülün durumudur;
 * `rotaBul` döngüsel bağımlılık olduğu için kabuktan geç bağlanan fonksiyon olarak verilir.
 */
import { KV } from "../../core/storage.js";
import { Plan } from "../../core/router.js";
import { API } from "../../core/api.js";
import { placeLabel } from "../../core/savedPlaces.js";
import { iconSvg } from "../../ui/icons.js";
import { getLang, t } from "../../i18n/index.js";
import { routeAccessibilityPreferenceLabel } from "../../ui/routeAccessibility.js";
import { RouteEngine } from "../../engines/routeEngine.js";
import { esc } from "../../ui/html.js";
import { TUR_IKON, yerAdi } from "./shared.js";
import { yerSirala } from "../../core/placeRank.js";

const ACCESSIBILITY_INPUT = "route-accessibility-preference";

export function createRouteForm({ S, mc, callbacks, rotaBul, agHazirla = null }) {
  let yerAramaNo = 0;
  let yerAramaZaman = null;
  let secimAlani = null;
  let accessibilityPreference = false;

  document.addEventListener("change", ({ target }) => {
    if (target.id === ACCESSIBILITY_INPUT) accessibilityPreference = target.checked;
  });

  function yerAramaYap() {
    const R = S.rota;
    const q = R.metin.trim();
    const no = ++yerAramaNo;
    clearTimeout(yerAramaZaman);
    if (q.length < 2) {
      R.oneriler = [];
      R.oneriDurum = null;
      return callbacks.ciz();
    }
    R.oneriDurum = "araniyor";
    // Yazarken eski liste (Konumum, son aramalar, önceki sorgunun sonuçları) tıklanabilir kalmasın:
    // hızlı bir dokunuş yanlış yeri seçiyordu. Tam yeniden çizim yerine yalnız liste değişir (odak korunur).
    const kutu = typeof document !== "undefined" ? document.querySelector(".oneriler") : null;
    if (kutu && !(R.oneriler || []).length) {
      R.gosterilen = [];
      kutu.innerHTML = `<div class="u-p-12 alt" role="status">${esc(t("route.searching"))}</div>`;
    }
    yerAramaZaman = setTimeout(async () => {
      // Yerel öneriler rota ağından gelir: ağ henüz kuruluyorsa (ilk açılış, yavaş ağ) önce o
      // beklenir; aksi halde arama boş döner ve ağ hazır olunca da yenilenmezdi.
      if (agHazirla && !S.ag && !S.agReady) {
        await Promise.resolve().then(agHazirla).catch(() => {});
        if (no !== yerAramaNo) return;
      }
      let yerel = S.ag ? Plan.yerAra(S.ag, q, 8) : [];
      if (typeof RouteEngine?.searchPlaces === "function") {
        try {
          const list = await RouteEngine.searchPlaces(q);
          if (list?.length) yerel = list;
        } catch {
          // Keep local graph suggestions when the worker is unavailable.
        }
      }
      if (no !== yerAramaNo || !R.aktif || R.metin.trim() !== q) return;
      yerel = yerSirala(q, yerel);
      R.oneriler = yerel;
      callbacks.ciz();
      try {
        const uzak = await API.transitous.yerAra(q, S.ben);
        if (no !== yerAramaNo || !R.aktif || R.metin.trim() !== q) return;
        const gor = new Set(yerel.map((x) => Plan.norm(x.ad)));
        R.oneriler = oneriSirala(q, yerel.concat(uzak.filter((x) => !gor.has(Plan.norm(x.ad))).slice(0, 8)));
      } catch {
        // Uzak arama düştü: yerel öneriler kalır.
      }
      if (no !== yerAramaNo || !R.aktif || R.metin.trim() !== q) return;
      R.oneriDurum = "bitti";
      callbacks.ciz();
    }, 300);
  }

  function haritaSecimTik(e) {
    const alan = secimAlani;
    secimBitir();
    const yer = {
      ad: t("route.pickedPoint", { lat: e.latlng.lat.toFixed(4), lon: e.latlng.lng.toFixed(4) }),
      alt: t("route.fromMap"),
      lat: e.latlng.lat,
      lon: e.latlng.lng,
      tur: "harita",
    };
    S.rota.aktif = alan;
    yerSec(yer);
  }

  function secimBaslat(alan) {
    secimAlani = alan;
    document.body.classList.add("harita-buyuk");
    setTimeout(() => mc.map.invalidateSize(), 300);
    document.querySelector("#secimBandi")?.classList.add("acik");
    setTimeout(() => mc.map.once("click", haritaSecimTik), 50);
  }

  function secimBitir() {
    const band = document.querySelector("#secimBandi");
    if (!secimAlani && !band?.classList.contains("acik")) return;
    secimAlani = null;
    band?.classList.remove("acik");
    document.body.classList.remove("harita-buyuk");
    setTimeout(() => mc.map.invalidateSize(), 300);
  }

  function yerSec(y) {
    const R = S.rota;
    if (y.harita) {
      secimBaslat(R.aktif);
      return;
    }
    const durak = ["durak", "metro", "marmaray", "tram", "fun", "tf", "mb", "vapur"].includes(y.tur) || Boolean(y.durak);
    const secilen = y.benim
      ? { benim: true, ad: t("route.myLocation") }
      : { ad: y.ad, alt: y.alt, lat: y.lat, lon: y.lon, tur: y.tur, durak, kod: y.kod };

    const alan = R.aktif || "nereye";
    R[alan] = secilen;
    if (!y.benim && alan === "nereye") {
      R.son = [secilen].concat(R.son.filter((x) => !(x.ad === y.ad && x.kod === y.kod))).slice(0, 6);
      KV.set("sonYerler", R.son);
    }
    R.metin = "";
    R.oneriler = [];
    R.aktif = !R.nereden ? "nereden" : !R.nereye ? "nereye" : null;
    if (!R.aktif) {
      R.formAcik = false;
      document.body?.classList?.remove("rota-yaziyor");
    }
    document.activeElement?.blur?.();
    callbacks.ciz(true);
    if (R.nereden && R.nereye) rotaBul();
  }

  async function setRoutePlace(alan, yer) {
    S.rota[alan] = yer;
    if (alan === "nereye") S.rota.ara = null;
    if (!S.rota.nereden) S.rota.nereden = { benim: true, ad: t("route.myLocation") };
    S.rota.aktif = null;
    S.rota.formAcik = false;
    S.sekme = "rota";
    S.yigin = [];
    callbacks.syncNav();
    const redraw = callbacks.ciz(true);
    if (S.rota.nereden && S.rota.nereye) rotaBul();
    return redraw;
  }

  /** Kayıtlı yer çipleri (Ev/İş/özel) tek alan için: aynı çiplerin Başlangıç ve Varış için iki kez yazılması kalktı. */
  function kayitliCiplerHTML(field) {
    const places = S.placeList || [];
    if (!places.length || !field) return "";
    const fieldLabel = t(field === "nereden" ? "route.fromLabel" : field === "ara" ? "route.viaLabel" : "route.toLabel");
    return `<div class="route-saved-group" role="group" aria-label="${esc(fieldLabel)}">
          <div class="alt">${esc(fieldLabel)}</div>
          <div class="hizli-yerler route-saved-choices">${places.map((place) => `<button type="button" class="cip"
              data-kayitli="${esc(place.id)}" data-kayitli-alan="${field}" title="${esc(place.address)}">${iconSvg(place.icon, 15)} ${esc(placeLabel(place.type, place.name))}</button>`).join("")}</div>
        </div>`;
  }

  /** "Şimdi / Tarih seç" anahtarı ve seçiliyse tarih-saat girişi (form ve daraltılmış özet ortak). */
  function zamanHTML({ kompakt = false } = {}) {
    const R = S.rota;
    const zv = R.zaman || "";
    // Sonuçların üstünde tek çip: "Şimdi"; dokununca tarih-saat seçimi açılır.
    if (kompakt && !R.zaman) {
      return `<button type="button" class="cip" data-zaman="sec" aria-label="${esc(`${t("route.departTime")}: ${t("common.now")}. ${t("route.pickDate")}`)}">${iconSvg("clock", 15)} ${esc(t("common.now"))}</button>`;
    }
    let html = `
      <div class="segment" role="group" aria-label="${esc(t("route.departTime"))}">
        <button type="button" data-zaman="simdi" class="${R.zaman ? "" : "aktif"}" aria-pressed="${R.zaman ? "false" : "true"}">${esc(t("common.now"))}</button>
        <button type="button" data-zaman="sec" class="${R.zaman ? "aktif" : ""}" aria-pressed="${R.zaman ? "true" : "false"}">${iconSvg("clock", 15)} ${esc(t("route.pickDate"))}</button>
      </div>`;
    if (R.zaman) {
      const n = new Date();
      const p2 = (x) => String(x).padStart(2, "0");
      const enAz = `${n.getFullYear()}-${p2(n.getMonth() + 1)}-${p2(n.getDate())}T${p2(n.getHours())}:${p2(n.getMinutes())}`;
      html += `<input type="datetime-local" id="zamanSec" class="u-mb-10 giris" aria-label="${esc(t("route.pickDate"))}" min="${enAz}" value="${esc(zv)}">`;
    }
    return html;
  }

  const araEkleHTML = () => (S.rota.ara || !S.rota.nereden || !S.rota.nereye ? ""
    : `<button type="button" class="btn kucuk u-mb-10" data-ara-ekle>${iconSvg("konum", 14)} ${esc(t("route.viaAdd"))}</button>`);

  /**
   * Sonuç gelince form tek satıra iner: "Konumum → Halkalı" ve Düzenle. Geri ve
   * yön değiştirme düğmeleri aynı satırdadır.
   */
  function ozetHTML() {
    const R = S.rota;
    const a = yerAdi(R.nereden);
    const b = [R.ara && yerAdi(R.ara), yerAdi(R.nereye)].filter(Boolean).join(" → ");
    return `
      <div class="rota-ozet">
        <button type="button" class="btn ikon" data-geri aria-label="${esc(t("common.back"))}">${iconSvg("chevronLeft", 20)}</button>
        <button type="button" class="rota-ozet-dugme" data-rota-duzenle aria-label="${esc(t("route.editRouteAria", { from: a, to: b }))}">
          <span class="rota-ozet-uclar">
            <span class="rota-ozet-uc">${esc(a)}</span>
            <span class="rota-ozet-ok" aria-hidden="true">→</span>
            <span class="rota-ozet-uc rota-ozet-varis">${esc(b)}</span>
          </span>
          <span class="rota-ozet-duzenle">${iconSvg("edit", 16)}<span class="sr-only">${esc(t("common.edit"))}</span></span>
        </button>
        <button type="button" class="btn ikon" data-degistir title="${esc(t("route.swap"))}" aria-label="${esc(t("route.swap"))}">${iconSvg("swap", 18)}</button>
      </div>${araEkleHTML()}`;
  }

  /** Nereden/nereye girişleri; alan düzenlenirken öneriler girişlerin hemen altında (klavyenin üstünde kalsın). */
  function formHTML() {
    const R = S.rota;
    let html = "";
    if (!R.aktif) {
      html += `
      <div class="places-shortcuts">
        <button type="button" class="cip" data-yeri-yonet>${iconSvg("konum", 15)} ${esc(t("places.title"))}</button>
      </div>`;
    }

    const giris = (alan, labelKey, phKey) => {
      const y = R[alan];
      const duzenle = R.aktif === alan;
      return `
        <div class="yer-giris ${alan === "nereye" ? "varis" : ""}">
          <span class="nokta" aria-hidden="true"></span>
          <input id="yer_${alan}" data-alan="${alan}" aria-label="${esc(t(labelKey))}" placeholder="${esc(t(phKey))}" value="${esc(duzenle ? R.metin : yerAdi(y))}" autocomplete="off"${duzenle ? ' aria-controls="rotaOneriler" aria-autocomplete="list"' : ""}>
          ${y && !duzenle ? `<button type="button" data-temizle="${alan}" aria-label="${esc(t("common.clear"))}">${iconSvg("close", 16)}</button>` : ""}
        </div>`;
    };

    html += `
      <div class="rota-ust">
        ${giris("nereden", "route.fromLabel", "route.fromPlaceholder")}
        ${R.ara || R.aktif === "ara" ? giris("ara", "route.viaLabel", "route.viaPlaceholder") : ""}
        ${giris("nereye", "route.toLabel", "route.toPlaceholder")}
        <button type="button" class="u-pin-right-center btn ikon" data-degistir title="${esc(t("route.swap"))}" aria-label="${esc(t("route.swap"))}">${iconSvg("swap", 17)}</button>
      </div>`;

    if (!R.aktif) html += araEkleHTML();

    if (R.aktif) {
      const satir = (o, i) => `
        <button type="button" class="oneri-satir" data-oneri="${i}">
          <span class="u-flex u-items-center u-gap-10 u-min-w-0">
            ${iconSvg(TUR_IKON[o.tur] || "konum", 18)}
            <span class="u-min-w-0">
              <div class="u-semibold u-nowrap u-overflow-hidden u-ellipsis">${esc(o.ad)}</div>
              <div class="alt">${esc(o.alt || "")}</div>
            </span>
          </span>
          ${iconSvg("chevronRight", 16)}
        </button>`;
      const ozel = [];
      // Konum alınamadıysa "Konumum" yeniden önerilmez (aynı hataya döner); neden boş olduğu yazılır.
      const konumYok = Boolean(R.konumYok && !S.ben);
      if (konumYok) html += `<div class="u-mb-8 alt" role="status">${esc(t("route.needLocationOrPlace"))}</div>`;
      if (R.aktif === "nereden" && !konumYok) {
        ozel.push({ tur: "benim", ad: t("route.myLocation"), alt: t("route.yourCurrentPos"), benim: true });
      }
      ozel.push({ tur: "harita", ad: t("route.tapMap"), alt: t("route.tapMapHint"), harita: true });
      const yaziyor = R.metin.trim().length >= 2;
      // Yazarken önce sonuçlar gelir, "Haritadan seç" sona iner: klavye açıkken ilk görünen sonuç olsun.
      const liste = yaziyor
        ? R.oneriler.concat(ozel.filter((x) => x.harita))
        : ozel.concat((R.son || []).map((x) => ({ ...x, tur: "son", alt: x.alt || t("route.recentSearch") })));
      R.gosterilen = liste;
      // Uzun sorguda sonuçlar gelene kadar "aranıyor", hiç sonuç yoksa "bulunamadı" satırı:
      // eskiden yalnız "Haritadan seç" görünüyordu.
      let durumSatiri = "";
      if (yaziyor && !R.oneriler.length) {
        durumSatiri = `<div class="u-p-12 alt" role="status">${esc(t(R.oneriDurum === "bitti" ? "route.noSuggestions" : "route.searching"))}</div>`;
      }
      html += `<div class="oneriler" id="rotaOneriler" aria-label="${esc(t("route.suggestionsAria"))}">${durumSatiri}${liste.map(satir).join("") || (durumSatiri ? "" : `<div class="u-p-12 alt">${esc(t("route.searching"))}</div>`)}</div>`;
      if (!yaziyor) html += kayitliCiplerHTML(R.aktif);
      return html;
    }

    // Alan düzenlenmiyorken kayıtlı yer çipleri yalnız boş uç için gösterilir.
    html += kayitliCiplerHTML(!R.nereye ? "nereye" : !R.nereden ? "nereden" : null);
    html += zamanHTML();
    return html;
  }

  function accessibilityPreferenceHTML() {
    return `<div class="u-mb-10"><label class="route-accessibility-preference">
        <input type="checkbox" id="${ACCESSIBILITY_INPUT}"${accessibilityPreference ? " checked" : ""}>
        ${esc(routeAccessibilityPreferenceLabel(getLang()))}
      </label></div>`;
  }

  return {
    yerAramaYap,
    yerSec,
    secimBaslat,
    secimBitir,
    setRoutePlace,
    formHTML,
    ozetHTML,
    zamanHTML,
    accessibilityPreferenceHTML,
    isAccessibilityPreferred: () => accessibilityPreference,
  };
}

/**
 * Rota önerileri Yakınımda aramasıyla aynı kuralla sıralanır (core/placeRank.js): bölge/yer, sonra
 * raylı istasyon, sonra otobüs durağı; aynı sınıfta birebir ad önce. Eskiden Hadımköy'deki
 * "Ayasofya Caddesi" otobüs durağı Ayasofya'nın önüne geçiyor, "Halkalı"da Marmaray 8. sıraya düşüyordu.
 */
export function oneriSirala(q, list, norm) {
  return norm ? yerSirala(q, list, norm) : yerSirala(q, list);
}
