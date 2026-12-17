/**
 * İstanbul Ulaşım v5.0 — Rota Planlayıcı (Web Worker A*, 6-Criteria Scoring, Fare & Delay Alerts)
 *
 * İnce giriş modülü: Park Et Devam Et ve Canlı Yolculuk panellerinin bağlanması, planlayıcı
 * sayfasının (`rota`) parçalardan birleştirilmesi ve route/ modüllerinin birbirine bağlanması.
 * Form, arama, sonuçlar, detay, ücret ve ağ hazırlığı src/views/route/ altındadır.
 */
import { API } from "../core/api.js";
import { Bridge } from "../core/bridge.js";
import { getLang, t } from "../i18n/index.js";
import { createJourneyPanel } from "../ui/journeyPanel.js";
import { aktifYolculuk, aktifYolculukKaydet, aktifYolculukSil } from "../core/activeJourney.js";
import { Core } from "../core/geo.js";
import { yolculukCanli } from "../engines/journeyLive.js";
import { TrafficEngine } from "../engines/trafficEngine.js";
import { mapGraphics } from "../map/transitMap.js";
import { createParkRidePanel, tParkRide } from "../ui/parkRidePanel.js";
import { esc } from "../ui/html.js";
import { bindKeyboardActivators } from "./a11y.js";
import { createRouteDetail } from "./route/detail.js";
import { createRouteFare } from "./route/fare.js";
import { createRouteForm } from "./route/form.js";
import { createRouteNetwork } from "./route/network.js";
import { createRouteRefiner } from "./route/refine.js";
import { createRouteResults } from "./route/results.js";
import { createRouteSearch } from "./route/search.js";
import { sonucBayatMi } from "./route/staleness.js";
import { sonAramalarHTML, tercihHTML } from "./route/entry.js";

export {
  FARE_CARD_TYPES,
  formatTL,
  summarizeRouteFare,
  renderCardTypeSelectorHTML,
  renderFareSummaryInlineHTML,
  renderFareDetailCardHTML,
} from "./route/fare.js";
export { yerAdi } from "./route/shared.js";

export function createRouteView(S, mc, callbacks) {
  /**
   * Sonuçlar bayatsa (dünkü/saatler önceki arama) şimdiye göre yeniden hesaplanır; rota detayı
   * açıksa listeye dönülür. Süren yolculuk asla değiştirilmez. Yenileme başladıysa true.
   */
  function bayatsaYenile() {
    if (!sonucBayatMi(S.rota) || aktifYolculuk()) return false;
    const page = callbacks.sayfa();
    if (page.tur !== "rota" && page.tur !== "rdetay") return false;
    if (page.tur === "rdetay") {
      if (page.aktifYolculuk) return false;
      callbacks.geri();
    }
    S.rota.hesaplandi = null;
    void rotaBul();
    return true;
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) bayatsaYenile();
    });
  }

  bindKeyboardActivators();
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

  // ── Canlı Yolculuk: anlık bilgi (araç, süreler, aktarma), konum çizimi, kalıcılık ──
  const gelisOnbellek = new Map();
  const gunDk = (ms) => {
    const d = new Date(ms);
    return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  };
  /** Hattın bu durağa sıradaki aracı (canlı ya da tarife); ilk istekte undefined döner, gelince panel yenilenir. */
  function siradakiArac(meta, enErkenMs = Date.now()) {
    if (!meta?.iett || !meta.line || !meta.yon || !meta.durakKod) return null;
    const enErken = gunDk(enErkenMs);
    const key = `${meta.line}|${meta.yon}|${meta.durakKod}|${Math.floor(enErken / 2)}`;
    let e = gelisOnbellek.get(key);
    if (!e || (!e.pending && Date.now() - e.at > 30_000)) {
      e = { at: Date.now(), value: e?.value, pending: true };
      gelisOnbellek.set(key, e);
      if (gelisOnbellek.size > 40) gelisOnbellek.delete(gelisOnbellek.keys().next().value);
      const desen = S.ag?.desenler?.[meta.desen];
      const ofset = desen?.t?.[meta.desenI];
      const entry = e;
      refiner
        .otobusGelis(meta.line, meta.yon, meta.durakKod, enErken, Number.isFinite(ofset) ? ofset : 0, gunDk(Date.now()))
        .then((v) => {
          // Desen ofseti bilinmiyorsa tarife saati hattın ilk durağınındır: yalnız canlı sonuç alınır.
          entry.value = v && (Number.isFinite(ofset) || v.kaynak === "canlı") ? v : planli(meta, enErken);
        })
        .catch(() => {
          entry.value ??= planli(meta, enErken);
        })
        .finally(() => {
          entry.pending = false;
          entry.at = Date.now();
          journeyPanel?.render();
        });
    }
    return e.value;
  }
  /** Canlı araç yoksa rotanın bu durak için planladığı kalkış (hâlâ ilerideyse). */
  function planli(meta, enErken) {
    return Number.isFinite(meta.kalkisDk) && meta.kalkisDk >= enErken - 1 ? { dk: meta.kalkisDk, kaynak: "plan" } : null;
  }
  function binilenArac(hat, konum) {
    let best = null;
    let bestM = 120;
    for (const [key, a] of S.arac || []) {
      if (!key.startsWith(hat + "/") || !a?.gor) continue;
      const m = Core.mesafe(konum, a.gor);
      if (m < bestM) {
        best = { kapino: a.b?.kapino || key.slice(hat.length + 1), plaka: a.b?.plaka || a.b?.plate || "", hiz: a.hiz };
        bestM = m;
      }
    }
    return best;
  }
  let iz = [];
  let izCizgi = null;
  function konumCiz(state) {
    const pos = state?.status === "active" ? state.position : null;
    if (!pos) return;
    S.ben = { lat: pos.lat, lon: pos.lon, acc: pos.accuracy || 20 };
    mc.benCiz?.();
    const son = iz[iz.length - 1];
    if (!son || Core.mesafe({ lat: son[0], lon: son[1] }, pos) > 6) iz.push([pos.lat, pos.lon]);
    if (iz.length > 2000) iz = iz.slice(-2000);
    if (iz.length < 2 || callbacks.sayfa().tur !== "rdetay" || !mc.katman) return;
    if (!izCizgi || !mc.katman.items?.has(izCizgi)) {
      izCizgi = mapGraphics.polyline(iz, { color: "#1a73e8", weight: 5, opacity: 0.85, lineCap: "round", interactive: false }).addTo(mc.katman);
    } else {
      izCizgi.setLatLng(iz);
    }
  }
  // Yolculuk sürerken canlı bilgiler (araç, süreler, sıradaki otobüs) 15 sn'de bir tazelenir.
  let yenileTimer = null;
  function yenilemeAyarla(aktif) {
    if (aktif && !yenileTimer) yenileTimer = setInterval(() => journeyPanel?.render(), 15_000);
    else if (!aktif && yenileTimer) {
      clearInterval(yenileTimer);
      yenileTimer = null;
    }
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
            konumCiz(state);
            yenilemeAyarla(state.status === "active");
          },
          liveInfo: ({ state, legMeta, legs }) =>
            yolculukCanli({
              state,
              legMeta,
              legs,
              deps: {
                aracBul: binilenArac,
                gelis: siradakiArac,
                koridorKmSa: (a, b) => TrafficEngine.getCorridorSpeed(a, b)?.speedKmH ?? null,
              },
            }),
          restoreActive: () => aktifYolculuk(),
          beforeStart: () => !bayatsaYenile(),
          onJourneyStart({ route, legMeta, legs }) {
            iz = [];
            aktifYolculukKaydet({ route, legMeta, legs });
          },
          onJourneyEnd() {
            iz = [];
            aktifYolculukSil();
          },
          async onReroute(pos) {
            S.ben = { lat: pos.lat, lon: pos.lon, acc: pos.accuracy || 20 };
            S.rota.nereden = { benim: true, ad: t("route.myLocation") };
            if (callbacks.sayfa().tur === "rdetay") callbacks.geri();
            await rotaBul();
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

  // Sonuçlardaki tek birincil "Başla": seçili (ilk) seçeneğin detayını açar. Kart kancası
  // data-rota yalnız seçenek satırlarında kalsın diye düğme kendi kancasını taşır.
  panel?.addEventListener?.("click", (event) => {
    const start = event.target?.closest?.("[data-rota-basla]");
    if (start && !bayatsaYenile()) callbacks.git?.({ tur: "rdetay", i: Number(start.dataset.rotaBasla) || 0 });
  });

  // Modüller bağımlılıklarını açıkça alır. rotaBul ↔ form/ağ hazırlığı döngüseldir; bu yüzden
  // form ve ağ modülleri aramayı geç bağlanan okla çağırır (kurulum sırasında çağrılmaz).
  // Form modülü erişilebilirlik tercihinin "change" dinleyicisini burada, eski sırasıyla kaydeder.
  const lateRotaBul = (sessiz) => rotaBul(sessiz);
  const routeFare = createRouteFare(S);
  const lateAgHazirla = () => agHazirla();
  const form = createRouteForm({ S, mc, callbacks, rotaBul: lateRotaBul, agHazirla: lateAgHazirla });
  const { yerAramaYap, yerSec, secimBaslat, secimBitir, setRoutePlace, formHTML, ozetHTML, accessibilityPreferenceHTML } = form;
  const network = createRouteNetwork({ S, callbacks, rotaBul: lateRotaBul });
  const { AG, agHazirla } = network;
  const refiner = createRouteRefiner({ S, mc, network });
  const { rotaBul } = createRouteSearch({
    S, mc, callbacks, network, refiner,
    isAccessibilityPreferred: form.isAccessibilityPreferred,
  });
  // Form daraltılmışken zaman seçimi sonuç listesinin üstündeki hızlı çubukta durur.
  const { resultsHTML } = createRouteResults({ S, mc, routeFare, zamanHTML: () => (S.rota.formAcik ? "" : form.zamanHTML()) });
  const { renderDetail, shareRoute } = createRouteDetail({ S, mc, callbacks, routeFare });

  async function render(p, ilk) {
    const R = S.rota;
    if (ilk && sonucBayatMi(R)) setTimeout(bayatsaYenile, 0);
    if (ilk) {
      mc.aktifHatlarAyarla([]);
      if (!R.nereden) R.nereden = { benim: true, ad: t("route.myLocation") };
      agHazirla().catch(() => {});
    }
    if (ilk && R.nereden?.lat) mc.ucIsaret([R.nereden.lat, R.nereden.lon], "baslangic").addTo(mc.katman);
    if (ilk && R.nereye?.lat) mc.ucIsaret([R.nereye.lat, R.nereye.lon], "varis").addTo(mc.katman);

    if (typeof document !== "undefined") document.body?.classList?.toggle("rota-yaziyor", Boolean(R.aktif));
    let html = callbacks.baslikHTML(esc(t("route.title")), false);
    html += '<div data-route-journey="planner" hidden></div>';

    // İki uç seçili ve alan düzenlenmiyorsa form tek satırlık özete iner ("Konumum → Halkalı").
    const ozet = Boolean(R.nereden && R.nereye && !R.aktif && !R.formAcik);
    html += ozet ? ozetHTML() : formHTML();

    if (AG.indirme && AG.indirme.toplam) {
      const pct = Math.round((100 * AG.indirme.bitti) / AG.indirme.toplam);
      html += `<div class="u-mb-8 alt">${esc(t("route.busGraphProgress", { done: AG.indirme.bitti, total: AG.indirme.toplam, pct }))}</div>`;
    }

    if (!R.aktif) {
      html += tercihHTML(S, { acik: R.tercihAcik, erisilebilirHTML: accessibilityPreferenceHTML() });
    }

    if (R.nereden && R.nereye && !R.aktif) {
      html += resultsHTML();
    } else if (!R.aktif) {
      html += sonAramalarHTML(R);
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
