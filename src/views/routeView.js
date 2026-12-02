/**
 * İstanbul Ulaşım v5.0 — Rota Planlayıcı (Web Worker A*, 6-Criteria Scoring, Fare & Delay Alerts)
 */
import { KV } from "../core/storage.js";
import { API } from "../core/api.js";
import { Bridge } from "../core/bridge.js";
import { Plan } from "../core/router.js";
import { placeLabel } from "../core/savedPlaces.js";
import { iconSvg } from "../ui/icons.js";
import { getLang, t } from "../i18n/index.js";
import { routeAccessibilityPreferenceLabel } from "../ui/routeAccessibility.js";
import { createJourneyPanel } from "../ui/journeyPanel.js";
import { createParkRidePanel, tParkRide } from "../ui/parkRidePanel.js";
import { RouteEngine } from "../engines/routeEngine.js";
import { esc } from "../ui/html.js";
import { bindKeyboardActivators } from "./a11y.js";
import { createRouteFare } from "./route/fare.js";
import { createRouteDetail } from "./route/detail.js";
import { createRouteNetwork } from "./route/network.js";
import { createRouteRefiner } from "./route/refine.js";
import { createRouteResults } from "./route/results.js";
import { createRouteSearch } from "./route/search.js";
import { TUR_IKON, yerAdi } from "./route/shared.js";

export {
  FARE_CARD_TYPES,
  formatTL,
  summarizeRouteFare,
  renderCardTypeSelectorHTML,
  renderFareSummaryInlineHTML,
  renderFareDetailCardHTML,
} from "./route/fare.js";
export { yerAdi } from "./route/shared.js";

const ACCESSIBILITY_INPUT = "route-accessibility-preference";

export function createRouteView(S, mc, callbacks) {
  bindKeyboardActivators();
  const routeFare = createRouteFare(S);
  let yerAramaNo = 0;
  let yerAramaZaman = null;
  let secimAlani = null;
  let accessibilityPreference = false;
  let journeyPanel;
  let journeyHost;
  let journeyRoute;
  let parkRidePanel;
  let parkRideHost;
  let parkRideOpen = false;
  let parkRideLoaded = false;
  let parkRideTimer;

  function loadRouteStyles(path) {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = path.href;
    document.head.append(stylesheet);
  }

  async function refreshParkRide() {
    if (parkRidePanel.getState().loading) return;
    parkRideLoaded = true;
    await parkRidePanel.loadFromFeed({
      fetchText: (url) => API.http(url, { strict: true }),
      async fetchList(url) {
        const response = await Bridge.http({ url });
        if (response.status >= 400 || response.proxyCache === "STALE-FAILOVER") {
          throw new Error("İSPARK Park response unavailable");
        }
        // A proxy hit can be up to two minutes old. Without cache metadata,
        // only a direct native response establishes the list acquisition time.
        const age = response.proxyCache === "HIT" ? 120_000 : 0;
        const timestampKnown = response.proxyCache === "MISS" || response.proxyCache === "HIT"
          || (Bridge.runtime === "capacitor" && response.proxyCache === undefined);
        return { payload: response.text, fetchedAtMs: timestampKnown ? Date.now() - age : undefined };
      },
    });
  }

  function mountParkRide(host) {
    if (host === parkRideHost) return;
    parkRideHost = host;
    clearInterval(parkRideTimer);
    parkRidePanel?.bind(null);
    if (!host) return;
    function updateDisclosure() {
      if (parkRideHost !== host) return;
      parkRideOpen = host.parentElement.open;
      clearInterval(parkRideTimer);
      if (!parkRideOpen) return;
      parkRidePanel.render({ lang: getLang(), origin: S.rota.nereden?.benim ? S.ben : S.rota.nereden });
      if (!parkRideLoaded) void refreshParkRide();
      parkRideTimer = setInterval(() => parkRidePanel.render(), 60_000);
    }
    host.parentElement.addEventListener("toggle", updateDisclosure);
    if (!parkRidePanel) {
      loadRouteStyles(new URL("../ui/parkRidePanel.css", import.meta.url));
      parkRidePanel = createParkRidePanel({
        onRefresh: refreshParkRide,
        async onSelectStation(place) {
          parkRideOpen = false;
          await setRoutePlace("nereden", { ...place, tur: "metro", durak: true });
          if (callbacks.sayfa().tur === "rota") document.querySelector("[data-route-park-ride-toggle]")?.focus();
        },
        onSelectPark(place) {
          mc.sigdir([[place.lat, place.lon]]);
        },
      });
    }
    parkRidePanel.bind(host);
    if (parkRideOpen) updateDisclosure();
  }

  // The app replaces #icerik's direct children on redraw. Keep the journey
  // controller and its native subscription when moving between route pages.
  const panel = document.querySelector("#icerik");
  if (panel && typeof MutationObserver !== "undefined") {
    new MutationObserver(() => {
      mountParkRide(panel.querySelector("[data-route-park-ride]"));
      const host = panel.querySelector("[data-route-journey]");
      if (host === journeyHost) return;
      journeyHost = host;
      const page = callbacks.sayfa();
      const detail = host && page.tur === "rdetay";
      if (!journeyPanel && (detail || (host && window.Capacitor?.getPlatform?.() === "android"))) {
        loadRouteStyles(new URL("../styles/journeyPanel.css", import.meta.url));
        journeyPanel = createJourneyPanel({
          onStateChange(state, model) {
            if (journeyHost?.dataset.routeJourney === "planner") {
              journeyHost.hidden = state.status !== "active" && !model.isStarting && !model.isCancelling;
            }
          },
        });
      }
      if (!journeyPanel) return;
      if (detail && page.route !== journeyRoute) {
        journeyRoute = page.route;
        journeyPanel.setRoute(journeyRoute);
      }
      if (host) void journeyPanel.mount(host);
      else journeyPanel.unmount();
    }).observe(panel, { childList: true });
  }

  document.addEventListener("change", ({ target }) => {
    if (target.id === ACCESSIBILITY_INPUT) accessibilityPreference = target.checked;
  });

  // rotaBul ↔ ağ hazırlığı döngüseldir; ağ modülü aramayı geç bağlanan okla çağırır.
  const network = createRouteNetwork({ S, callbacks, rotaBul: (sessiz) => rotaBul(sessiz) });
  const { AG, agHazirla } = network;
  const refiner = createRouteRefiner({ S, mc, network });
  const { rotaBul } = createRouteSearch({
    S, mc, callbacks, network, refiner,
    isAccessibilityPreferred: () => accessibilityPreference,
  });
  const { resultsHTML } = createRouteResults({ S, mc, routeFare });
  const { renderDetail, shareRoute } = createRouteDetail({ S, mc, callbacks, routeFare });

  function yerAramaYap() {
    const R = S.rota;
    const q = R.metin.trim();
    const no = ++yerAramaNo;
    clearTimeout(yerAramaZaman);
    if (q.length < 2) {
      R.oneriler = [];
      return callbacks.ciz();
    }
    yerAramaZaman = setTimeout(async () => {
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
      R.oneriler = yerel;
      callbacks.ciz();
      try {
        const uzak = await API.transitous.yerAra(q, S.ben);
        if (no !== yerAramaNo || !R.aktif || R.metin.trim() !== q) return;
        const gor = new Set(yerel.map((x) => Plan.norm(x.ad)));
        R.oneriler = yerel.concat(uzak.filter((x) => !gor.has(Plan.norm(x.ad))).slice(0, 8));
        callbacks.ciz();
      } catch {
        // ignore
      }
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
    document.activeElement?.blur?.();
    callbacks.ciz(true);
    if (R.nereden && R.nereye) rotaBul();
  }

  async function render(p, ilk) {
    const R = S.rota;
    if (ilk) {
      mc.aktifHatlarAyarla([]);
      if (!R.nereden) R.nereden = { benim: true, ad: t("route.myLocation") };
      agHazirla().catch(() => {});
    }
    if (ilk && R.nereden?.lat) mc.ucIsaret([R.nereden.lat, R.nereden.lon], "baslangic").addTo(mc.katman);
    if (ilk && R.nereye?.lat) mc.ucIsaret([R.nereye.lat, R.nereye.lon], "varis").addTo(mc.katman);

    let html = callbacks.baslikHTML(esc(t("route.title")), false);
    html += '<div data-route-journey="planner" hidden></div>';

    const places = S.placeList || [];
    html += `
      <div class="places-shortcuts">
        <button type="button" class="cip" data-yeri-yonet>${iconSvg("konum", 15)} ${esc(t("places.title"))}</button>
      </div>`;

    const giris = (alan, labelKey, phKey) => {
      const y = R[alan];
      const duzenle = R.aktif === alan;
      return `
        <div class="yer-giris ${alan === "nereye" ? "varis" : ""}">
          <span class="nokta" aria-hidden="true"></span>
          <input id="yer_${alan}" data-alan="${alan}" aria-label="${esc(t(labelKey))}" placeholder="${esc(t(phKey))}" value="${esc(duzenle ? R.metin : yerAdi(y))}" autocomplete="off">
          ${y && !duzenle ? `<button type="button" data-temizle="${alan}" aria-label="${esc(t("common.clear"))}">${iconSvg("close", 16)}</button>` : ""}
        </div>`;
    };

    html += `
      <div class="rota-ust">
        ${giris("nereden", "route.fromLabel", "route.fromPlaceholder")}
        ${giris("nereye", "route.toLabel", "route.toPlaceholder")}
        <button type="button" class="u-pin-right-center btn ikon" data-degistir title="${esc(t("route.swap"))}" aria-label="${esc(t("route.swap"))}">${iconSvg("swap", 17)}</button>
      </div>`;

    if (places.length) {
      const fields = R.aktif ? [R.aktif] : ["nereden", "nereye"];
      html += fields.map((field) => {
        const fieldLabel = t(field === "nereden" ? "route.fromLabel" : "route.toLabel");
        return `<div class="route-saved-group" role="group" aria-label="${esc(fieldLabel)}">
          <div class="alt">${esc(fieldLabel)}</div>
          <div class="hizli-yerler route-saved-choices">${places.map((place) => `<button type="button" class="cip"
              data-kayitli="${esc(place.id)}" data-kayitli-alan="${field}" title="${esc(place.address)}">${iconSvg(place.icon, 15)} ${esc(placeLabel(place.type, place.name))}</button>`).join("")}</div>
        </div>`;
      }).join("");
    }

    const zv = R.zaman || "";
    html += `
      <div class="segment" role="group">
        <button type="button" data-zaman="simdi" class="${R.zaman ? "" : "aktif"}" aria-pressed="${R.zaman ? "false" : "true"}">${esc(t("common.now"))}</button>
        <button type="button" data-zaman="sec" class="${R.zaman ? "aktif" : ""}" aria-pressed="${R.zaman ? "true" : "false"}">${iconSvg("clock", 15)} ${esc(t("route.pickDate"))}</button>
      </div>`;
    if (R.zaman) {
      html += `<input type="datetime-local" id="zamanSec" class="u-mb-10 giris" aria-label="${esc(t("route.pickDate"))}" value="${esc(zv)}">`;
    }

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
      if (R.aktif === "nereden") {
        ozel.push({ tur: "benim", ad: t("route.myLocation"), alt: t("route.yourCurrentPos"), benim: true });
      }
      ozel.push({ tur: "harita", ad: t("route.tapMap"), alt: t("route.tapMapHint"), harita: true });
      const liste =
        R.metin.trim().length >= 2
          ? ozel.filter((x) => x.harita).concat(R.oneriler)
          : ozel.concat(R.son.map((x) => ({ ...x, tur: "son", alt: x.alt || t("route.recentSearch") })));
      R.gosterilen = liste;
      html += `<div class="oneriler">${liste.map(satir).join("") || `<div class="u-p-12 alt">${esc(t("route.searching"))}</div>`}</div>`;
    }

    if (AG.indirme && AG.indirme.toplam) {
      const pct = Math.round((100 * AG.indirme.bitti) / AG.indirme.toplam);
      html += `<div class="u-mb-8 alt">${esc(t("route.busGraphProgress", { done: AG.indirme.bitti, total: AG.indirme.toplam, pct }))}</div>`;
    }

    if (!R.aktif) {
      html += `<div class="u-mb-10"><label class="route-accessibility-preference">
        <input type="checkbox" id="${ACCESSIBILITY_INPUT}"${accessibilityPreference ? " checked" : ""}>
        ${esc(routeAccessibilityPreferenceLabel(getLang()))}
      </label></div>`;
    }

    if (R.nereden && R.nereye && !R.aktif) {
      html += resultsHTML();
    } else if (!R.aktif) {
      html += `<div class="alt">${esc(t("route.emptyHint"))}</div>`;
    }

    if (!R.aktif) {
      html += `<details${parkRideOpen ? " open" : ""}>
        <summary class="btn" data-route-park-ride-toggle>${esc(tParkRide("pr.title", null, getLang()))}</summary>
        <div data-route-park-ride></div>
      </details>`;
    }

    return html;
  }

  async function setRoutePlace(alan, yer) {
    S.rota[alan] = yer;
    if (!S.rota.nereden) S.rota.nereden = { benim: true, ad: t("route.myLocation") };
    S.rota.aktif = null;
    S.sekme = "rota";
    S.yigin = [];
    callbacks.syncNav();
    const redraw = callbacks.ciz(true);
    if (S.rota.nereden && S.rota.nereye) rotaBul();
    return redraw;
  }

  return {
    render,
    renderDetail,
    rotaBul,
    yerAramaYap,
    yerSec,
    secimBaslat,
    secimBitir,
    shareRoute,
    setRoutePlace,
  };
}
