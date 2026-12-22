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
import { cikisAni, yerAdi, yolculukDk } from "./route/shared.js";
import { Zaman } from "../core/time.js";
import { RouteEngine } from "../engines/routeEngine.js";
import { closedLineCodes } from "../../shared/lineClosures.js";
import { sonAramalarHTML, tercihHTML } from "./route/entry.js";
import { sokakYolu } from "./route/walkPaths.js";
import { okAcisi, yolParcasi } from "../engines/walkGuide.js";
import { yonDinle } from "../core/heading.js";
import { bildirimKimligi, iptal, izinIste, zamanla } from "../core/systemNotify.js";
import { saat } from "../ui/format.js";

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
      // Sonraki/Önceki ile seçilen sefer kendi saatine göre hesaplandı; o an gelmeden bayatlamaz.
      if (page.kaydirZaman && new Date(page.kaydirZaman).getTime() > Date.now()) return false;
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
  /** Hizmet günü dakikası (04:00 öncesi 1440+): plan ve tarife saatleriyle aynı ölçek. */
  const gunDk = (ms) => Zaman.simdi(new Date(ms)) + new Date(ms).getSeconds() / 60;
  /** Hattın bu durağa sıradaki aracı (canlı ya da tarife); ilk istekte undefined döner, gelince panel yenilenir. */
  function siradakiArac(meta, enErkenMs = Date.now()) {
    if (meta?.saatli) return planli(meta, gunDk(enErkenMs));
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
  let pusulaAyarla = () => {};
  let yuruCizgi = null;
  function konumCiz(state) {
    const pos = state?.status === "active" ? state.position : null;
    // Eski ölçüm (GPS zayıf) mavi noktayı geri çekmesin: canlı konum zaten izleniyor.
    if (!pos || pos.ageMs > 5_000) return;
    // Nokta tek kaynaktan çizilir: canlı izleme açıksa takibin ölçümü karışmaz (iki yer arasında gidip gelmesin).
    if (!callbacks.liveLocation?.isWatching()) {
      S.ben = { lat: pos.lat, lon: pos.lon, acc: pos.accuracy || 20 };
      mc.benCiz?.();
    }
    yurunenCiz(state.progress);
  }
  /** Sokak çizgisinin yürünen kısmı boyanır; ham GPS izi çizilmez. */
  function yurunenCiz(p) {
    if (callbacks.sayfa().tur !== "rdetay" || !mc.katman) return;
    const w = p?.walk;
    const sokak = w?.exact && Number.isFinite(w.pathM) ? yuruBacagi(p.legIndex)?.sokak : null;
    const yol = sokak ? yolParcasi(sokak.path, w.pathM) : [];
    const duruyor = yuruCizgi && mc.katman.items?.has(yuruCizgi);
    if (yol.length < 2) {
      if (duruyor) mc.katman.removeLayer(yuruCizgi);
      yuruCizgi = null;
    } else if (duruyor) yuruCizgi.setLatLng(yol);
    else yuruCizgi = mapGraphics.polyline(yol, { color: "#1a73e8", weight: 6, opacity: 0.9, lineCap: "round", interactive: false }).addTo(mc.katman);
  }
  /** Süren yolculuğun `legIndex` yürüyüşünün rota bacağı (sokak çizgisi onda saklıdır). */
  function yuruBacagi(legIndex) {
    const kayit = aktifYolculuk();
    const hedef = kayit?.legs?.[legIndex]?.stops?.at(-1);
    return hedef && kayit.route?.bacaklar?.find((b) => b.tur === "yuru" && b.to && Core.mesafe(b.to, hedef) < 5);
  }
  let paneliKur = () => {};
  let araGecildi = false;
  // ── Sokak tarifi: bacakların çizgisi Android takibine verilir, yoldan sapınca buradan yenisi istenir ──
  let sapma = { ilk: 0, deneme: 0 };
  // Her yolculukta değişir: iptal edilen yolculuğun geç gelen tarifi yenisine yazılmaz.
  let oturum = 0;
  /** Yeni tarif Android'e gider, kayda yazılır ve açık rota haritasında çizilir. */
  async function tarifGonder(legIndex, sokak, no = oturum) {
    if (!sokak || no !== oturum) return;
    const kayit = aktifYolculuk();
    const hedef = kayit?.legs?.[legIndex]?.stops?.at(-1);
    const ayni = (b) => b.tur === "yuru" && hedef && b.to && Core.mesafe(b.to, hedef) < 5;
    const bacak = kayit?.route?.bacaklar?.find(ayni);
    if (bacak) bacak.sokak = sokak;
    const p = callbacks.sayfa();
    if (p.tur === "rdetay") {
      for (const [b, cizgi] of p.yuruCizgileri || []) {
        if (!ayni(b)) continue;
        b.sokak = sokak;
        cizgi.setLatLng(sokak.path);
      }
    }
    await Bridge.setJourneyWalk({ legIndex, path: sokak.path, turns: sokak.turns }).catch(() => {});
  }
  const sokakIste = (a, b) => sokakYolu(a, b, API.transitous.yuru);
  async function yuruyusleriHazirla({ route, legs }) {
    const no = oturum;
    await callbacks.sayfa().sokakHazir;
    const yurumeler = (route?.bacaklar || []).filter((b) => b.tur === "yuru" && b.sokak);
    await Promise.all(legs.map(async (leg, i) => {
      if (leg.kind !== "walk") return;
      const [a, b] = [leg.stops[0], leg.stops[leg.stops.length - 1]];
      const hazir = yurumeler.find((x) => Core.mesafe(x.from, a) < 5 && Core.mesafe(x.to, b) < 5)?.sokak;
      // İlk yürüyüş, başladığın yerden tarif edilir.
      const bas = i === 0 && S.ben && Core.mesafe(S.ben, a) > 30 && Core.mesafe(S.ben, a) < 3000 ? S.ben : a;
      const sokak = bas === a && hazir ? hazir : await sokakIste(bas, b).catch(() => null);
      await tarifGonder(i, sokak || hazir, no);
    }));
  }
  function sapmaIzle(state) {
    const p = state?.progress;
    // Yoldan sapıldı ya da tarif hiç gelmedi (başlarken internet yoktu).
    if (!(p?.walk?.offPath || p?.walk?.exact === false) || !state.position) {
      sapma.ilk = 0;
      return;
    }
    const now = Date.now();
    sapma.ilk ||= now;
    if (now - sapma.ilk < 8_000 || now - sapma.deneme < 30_000 || !p.destination) return;
    sapma.deneme = now;
    const no = oturum;
    void sokakIste(state.position, p.destination).then((s) => tarifGonder(p.legIndex, s, no)).catch(() => {});
  }

  /** Beklenen aracın varışı kilit ekranındaki bildirime yazılır (en çok 10 sn'de bir). */
  let sonCanli = null;
  let varisGonderildi = { at: 0, anahtar: "" };
  function varisBildir(state) {
    if (state.status !== "active" || !sonCanli) return;
    const b = sonCanli.bekleme;
    const a = sonCanli.aktarma;
    const bilgi = Number.isFinite(b?.at)
      ? { legIndex: sonCanli.legIndex, line: b.line || "", at: b.at, stops: b.durak || 0, live: b.kaynak === "canlı" }
      : sonCanli.burada?.tip === "walk" && Number.isFinite(a?.at) && a.legIndex === sonCanli.legIndex + 1
      ? { legIndex: a.legIndex, line: a.line || "", at: a.at, stops: 0, live: a.kaynak === "canlı" }
      : null;
    const anahtar = bilgi ? `${bilgi.legIndex}|${Math.round(bilgi.at / 30_000)}|${bilgi.stops}` : "";
    const now = Date.now();
    if (!bilgi || now - varisGonderildi.at < 10_000 || (anahtar === varisGonderildi.anahtar && now - varisGonderildi.at < 60_000)) return;
    varisGonderildi = { at: now, anahtar };
    const { at, ...kalan } = bilgi;
    void Bridge.setJourneyArrival({ ...kalan, inMs: Math.max(0, Math.round(at - now)) }).catch(() => {});
  }

  // Ok telefonun baktığı yöne göre döner; panel her saniye yeniden çizilse de son açı korunur.
  if (typeof document !== "undefined" && typeof window !== "undefined") {
    let birak = null;
    const ayarla = () => {
      const ok = document.querySelector("[data-yon-ok]");
      if (ok && !birak) {
        birak = yonDinle((bakis) => {
          const el = document.querySelector("[data-yon-ok]");
          if (!el) return ayarla();
          el.style.setProperty("--donus", `${okAcisi({ bearing: Number(el.dataset.yon) }, bakis)}deg`);
        });
      } else if (!ok && birak) {
        birak();
        birak = null;
      }
    };
    pusulaAyarla = ayarla;
  }

  /** "Çıkınca haber ver": çıkış anında sistem bildirimi (uygulama kapalıyken de gelir). */
  async function cikisHatirlat() {
    const p = callbacks.sayfa();
    const r = p.route;
    if (!r) return;
    const cikis = cikisAni(r);
    const kalan = cikis - (Zaman.simdi() + new Date().getSeconds() / 60);
    if ((await izinIste()) !== "granted") p.hatirlatma = t("route.leaveRemindDenied");
    else {
      const ilk = r.bacaklar.find((b) => b.tur !== "yuru");
      const metin = ilk
        ? t("route.leaveNowBody", { hat: ilk.hat || t("nav.vapur"), time: saat(ilk.kalkis), stop: ilk.from?.ad || "" })
        : t("route.leaveNowWalk", { to: yerAdi(S.rota.nereye) });
      zamanla(bildirimKimligi("cikis"), Date.now() + kalan * 60_000, t("route.leaveNowTitle"), metin);
      p.hatirlatma = t("route.leaveRemindOn", { time: saat(cikis) });
    }
    callbacks.ciz(false);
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
    paneliKur = () => {
      if (!journeyPanel) {
        loadRouteStyles(new URL("../styles/journeyPanel.css", import.meta.url));
        journeyPanel = createJourneyPanel({
          onStateChange(state, model) {
            if (journeyHost?.dataset.routeJourney === "planner") {
              journeyHost.hidden = state.status !== "active" && !model.isStarting && !model.isCancelling;
            }
            konumCiz(state);
            sapmaIzle(state);
            varisBildir(state);
            pusulaAyarla();
            yenilemeAyarla(state.status === "active");
          },
          liveInfo({ state, legMeta, legs }) {
            const araBacak = legMeta.findIndex((m) => m.araVaris);
            araGecildi = araBacak >= 0 && state.progress?.legIndex > araBacak;
            sonCanli = yolculukCanli({
              state,
              legMeta,
              legs,
              deps: {
                aracBul: binilenArac,
                gelis: siradakiArac,
                koridorKmSa: (a, b) => TrafficEngine.getCorridorSpeed(a, b)?.speedKmH ?? null,
              },
            });
            return sonCanli;
          },
          restoreActive: () => aktifYolculuk(),
          beforeStart: () => !bayatsaYenile(),
          onJourneyStart({ route, legMeta, legs }) {
            oturum++;
            iptal(bildirimKimligi("cikis"));
            varisGonderildi = { at: 0, anahtar: "" };
            sapma = { ilk: 0, deneme: 0 };
            aktifYolculukKaydet({ route, legMeta, legs });
            void yuruyusleriHazirla({ route, legs });
            // Takip başladı: harita seni izler, panel "şimdi" bloğuyla baştan açılır.
            callbacks.panelNormal?.();
            callbacks.liveLocation?.follow(true, { zoom: 17 });
            if (callbacks.sayfa().tur === "rdetay") {
              panel.scrollTop = 0;
              callbacks.ciz(false);
            }
          },
          onJourneyEnd({ status }) {
            if (sonCanli) oturum++;
            sonCanli = null;
            callbacks.liveLocation?.follow(false);
            aktifYolculukSil();
            // İptal: süren yolculuk düzeni (panel en üstte) yerine başlangıç düzeni çizilir, "Yolculuğu Başlat"
            // yeniden alta yapışır. Tamamlanan ve düşen yolculuğun sonucu yerinde okunur kalır.
            const p = callbacks.sayfa();
            const eskiDuzen = journeyHost && !journeyHost.classList.contains("rota-baslat");
            if (p.tur !== "rdetay" || !eskiDuzen || !["cancelled", "idle"].includes(status)) return;
            delete p.aktifYolculuk;
            panel.scrollTop = 0;
            callbacks.ciz(false);
          },
          async onReroute(pos) {
            S.ben = { lat: pos.lat, lon: pos.lon, acc: pos.accuracy || 20 };
            S.rota.nereden = { benim: true, ad: t("route.myLocation") };
            if (araGecildi) S.rota.ara = null;
            if (callbacks.sayfa().tur === "rdetay") callbacks.geri();
            await rotaBul();
          },
        });
      }
    };
    new MutationObserver(() => {
      mountParkRide(panel.querySelector("[data-route-park-ride]"));
      const host = panel.querySelector("[data-route-journey]");
      if (host === journeyHost) return;
      journeyHost = host;
      const page = callbacks.sayfa();
      const detail = host && page.tur === "rdetay";
      if (detail || (host && window.Capacitor?.getPlatform?.() === "android")) paneliKur();
      if (!journeyPanel) return;
      if (detail && page.route !== journeyRoute) {
        journeyRoute = page.route;
        journeyPanel.setRoute(journeyRoute);
      }
      if (host) {
        const basla = detail && page.basla;
        if (basla) page.basla = false;
        void journeyPanel.mount(host).then(() => basla && journeyPanel.start());
      } else journeyPanel.unmount();
    }).observe(panel, { childList: true });
  }

  // Sonuçlardaki tek birincil "Başla": seçili (ilk) seçeneğin detayını açar. Kart kancası
  // data-rota yalnız seçenek satırlarında kalsın diye düğme kendi kancasını taşır.
  panel?.addEventListener?.("click", (event) => {
    const start = event.target?.closest?.("[data-rota-basla]");
    // Android'de "Başla" doğrudan canlı yolculuğu başlatır; takip olmayan yerde ayrıntıyı açar.
    const basla = typeof window !== "undefined" && window.Capacitor?.getPlatform?.() === "android";
    if (start && !bayatsaYenile()) callbacks.git?.({ tur: "rdetay", i: Number(start.dataset.rotaBasla) || 0, ...(basla && { basla: true }) });
    if (event.target?.closest?.("[data-cikis-hatirlat]")) void cikisHatirlat();
    if (event.target?.closest?.("[data-cikis-vazgec]")) {
      iptal(bildirimKimligi("cikis"));
      callbacks.sayfa().hatirlatma = null;
      callbacks.ciz(false);
    }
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
  const { resultsHTML } = createRouteResults({
    S, mc, routeFare,
    zamanHTML: () => (S.rota.formAcik || S.rota.zaman ? "" : form.zamanHTML({ kompakt: true })),
  });
  const { renderDetail, shareRoute } = createRouteDetail({ S, mc, callbacks, routeFare, sonrakiKalkislar: network.sonrakiKalkislar });

  /**
   * İki nokta arasında şimdi çıkılırsa yolculuk süresi (Yakınımda'daki Ev/İş kartları). Yalnız kendi rota
   * ağımız ve tarife: dış istek yok, ekrandaki arama durumuna dokunmaz. Rota yoksa null.
   */
  async function yolSuresi(a, b) {
    await agHazirla();
    await AG.tam;
    const simdiMs = Date.now();
    const t0 = Zaman.simdi(new Date(simdiMs)) + new Date(simdiMs).getSeconds() / 60;
    const { sonuc } = await RouteEngine.compute(a, b, t0, { yasakHat: closedLineCodes(new Date(simdiMs)), seferler: {} }, 4);
    const en = (sonuc || []).filter((r) => !r.gecersiz && r.bacaklar?.length).sort((x, y) => x.varis - y.varis)[0];
    if (!en) return null;
    return { dk: yolculukDk(en), cikisMs: simdiMs + Math.round((cikisAni(en) - t0) * 60_000) };
  }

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
    // İki uç seçili ve alan düzenlenmiyorsa form tek satırlık özete iner ("Konumum → Halkalı");
    // geri düğmesi o satırdadır, ayrı sayfa başlığı yoktur.
    const ozet = Boolean(R.nereden && R.nereye && !R.aktif && !R.formAcik);
    let html = ozet ? "" : callbacks.baslikHTML(esc(t("route.title")), true);
    html += '<div data-route-journey="planner" hidden></div>';
    html += ozet ? ozetHTML() : formHTML();

    if (AG.indirme && AG.indirme.toplam) {
      const pct = Math.round((100 * AG.indirme.bitti) / AG.indirme.toplam);
      html += `<div class="u-mb-8 alt">${esc(t("route.busGraphProgress", { done: AG.indirme.bitti, total: AG.indirme.toplam, pct }))}</div>`;
    }

    // Sonuç varken önce seçenekler okunur; tercihler listenin altına iner.
    const sonucVar = Boolean(R.nereden && R.nereye && !R.aktif);
    const tercih = R.aktif ? "" : tercihHTML(S, { acik: R.tercihAcik, erisilebilirHTML: accessibilityPreferenceHTML() });
    if (sonucVar) {
      if (R.zaman && !R.formAcik) html += form.zamanHTML();
      html += resultsHTML() + tercih;
    } else html += tercih;
    if (!sonucVar && !R.aktif) {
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
    yolSuresi,
    /** Takip sürerken uygulama açıldı: panel ekrana konmadan dinlemeye başlar. */
    async yolculukSurdur() {
      paneliKur();
      if (journeyPanel && !journeyHost) await journeyPanel.mount(null);
    },
  };
}
