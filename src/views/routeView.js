/**
 * İstanbul Ulaşım v5.0 — Rota Planlayıcı (Web Worker A*, 6-Criteria Scoring, Fare & Delay Alerts)
 */
import { mapGraphics } from "../map/transitMap.js";
import { Zaman } from "../core/time.js";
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
import { emptyState, statusPill } from "../ui/components/index.js";
import { bas, metre, saat, hataMesaji } from "../ui/format.js";
import { bindKeyboardActivators, safeColor } from "./a11y.js";
import {
  createRouteFare,
  renderCardTypeSelectorHTML,
  renderFareDetailCardHTML,
  renderFareSummaryInlineHTML,
} from "./route/fare.js";
import { createRouteNetwork } from "./route/network.js";
import { createRouteRefiner } from "./route/refine.js";
import { TUR_IKON, accessibilityHTML, bacakRozet, yerAdi, zincirHTML } from "./route/shared.js";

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
const accessibilityRank = { verified: 0, unknown: 1, blocked: 2 };

export function createRouteView(S, mc, callbacks) {
  bindKeyboardActivators();
  const routeFare = createRouteFare(S);
  let rotaNo = 0;
  let yerAramaNo = 0;
  let yerAramaZaman = null;
  let secimAlani = null;
  let accessibilityPreference = false;
  let searchOptions = {};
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
  const { AG, SEFER, PLAN_ZAMAN, gunTipiPlan, agKur, agHazirla, seferHazirla, seferBekleme } = network;
  const { rotaInceltme, trDonustur } = createRouteRefiner({ S, mc, network });

  async function rotaBul(sessiz = false) {
    const R = S.rota;
    const no = ++rotaNo;
    const options = sessiz ? searchOptions : (accessibilityPreference ? { accessible: true } : {});
    searchOptions = options;
    const compareAccess = (x, y) => options.accessible
      ? (accessibilityRank[x.accessibility?.status] ?? 1) - (accessibilityRank[y.accessibility?.status] ?? 1)
      : 0;
    if (!sessiz) {
      R.sonuclar = null;
      R.durum = t("route.calculating");
      callbacks.ciz();
    }
    try {
      let a = R.nereden;
      let b = R.nereye;
      if (a.benim) {
        const k = S.ben || (await mc.benimKonum(false));
        if (!k) throw new Error(t("route.locationError"));
        a = { ...k, ad: t("route.myLocation") };
      }
      if (b.benim) {
        const k = S.ben || (await mc.benimKonum(false));
        if (!k) throw new Error(t("route.locationError"));
        b = { ...k, ad: t("route.myLocation") };
      }

      const taban = R.zaman ? new Date(R.zaman) : new Date();
      const ileri = Boolean(R.zaman) && Math.abs(taban - Date.now()) > 20 * 60e3;
      const tabanDk = taban.getHours() * 60 + taban.getMinutes() + (taban.getHours() < 4 ? 1440 : 0);
      PLAN_ZAMAN.gunTipi = Zaman.gunTipi(taban);
      PLAN_ZAMAN.canli = !ileri;
      PLAN_ZAMAN.tabanMs = ileri ? taban.getTime() : Date.now();
      PLAN_ZAMAN.tabanDk = ileri ? tabanDk : Zaman.simdi() + new Date().getSeconds() / 60;

      let ag = await agHazirla();
      if (ileri) {
        ag = await agKur({ saat: tabanDk, gun: taban.getDay() });
        AG.saatDilimi = null;
      }

      const simdi = () => (ileri ? tabanDk : Zaman.simdi() + new Date().getSeconds() / 60);
      const t0 = simdi();
      const nowISO = taban.toISOString();

      const trDirekt = API.transitous.plan(a, b, nowISO).then((l) => l.map(trDonustur)).catch(() => []);

      let sonuc = [];
      let etiketler = null;
      if (typeof RouteEngine?.compute === "function") {
        try {
          const workerRes = await RouteEngine.compute(a, b, t0, options, 7);
          if (workerRes && Array.isArray(workerRes.sonuc)) {
            sonuc = workerRes.sonuc;
            etiketler = workerRes.etiketler || null;
          }
        } catch {
          sonuc = [];
        }
      }

      if (!sonuc.length && ag?.duraklar) {
        for (let tur = 0; tur < 4; tur++) {
          const localOptions = { ...options, bekleme: seferBekleme };
          ({ sonuc, etiketler } = Plan.alternatifler(ag, a, b, t0, localOptions, 7));
          sonuc = Plan.direkler(ag, a, b, t0, localOptions).concat(sonuc);
          const yeni = [...new Set(sonuc.flatMap((r) => r.bacaklar.filter((x) => x.iett).map((x) => x.hat)))].filter(
            (h) => !SEFER.has(gunTipiPlan() + "|" + h)
          );
          if (!yeni.length) break;
          R.durum = t("route.checkingTimetables", { lines: yeni.join(", ") });
          if (!sessiz) callbacks.ciz();
          await Promise.all(yeni.map(seferHazirla));
          if (no !== rotaNo) return;
        }
      }

      let adaylar = sonuc.slice();
      if (!AG.otobus && ag?.duraklar) {
        const yakinDurak = (pt) => Plan.yakinDuraklar(ag, pt, 8000, 60);
        const uzak = (pt) => Plan.yurume(yakinDurak(pt)[0]?.[1] ?? 1e9) > 10;
        const adaylar3 = (pt, f = () => true) => {
          const g = new Set();
          const o = [];
          for (const [i, m] of yakinDurak(pt)) {
            if (!f(i)) continue;
            const k = Plan.norm(ag.duraklar[i].ad);
            if (g.has(k)) continue;
            g.add(k);
            o.push([i, m]);
            if (o.length >= 3) break;
          }
          return o;
        };
        if (uzak(a)) {
          const tohumlar = (
            await Promise.all(
              adaylar3(a).map(async ([i]) => {
                try {
                  const en = (await API.transitous.plan(a, ag.duraklar[i], nowISO)).map(trDonustur).sort((x, y) => x.varis - y.varis)[0];
                  return en ? { durak: i, t: en.varis + 1, bacaklar: en.bacaklar } : null;
                } catch {
                  return null;
                }
              })
            )
          ).filter(Boolean);
          if (tohumlar.length) adaylar.push(...Plan.alternatifler(ag, a, b, t0, { ...options, tohumlar }, 3).sonuc);
        }
        if (uzak(b) && etiketler) {
          const ekler = await Promise.all(
            adaylar3(b, (i) => etiketler.en[i] < Infinity).map(async ([i]) => {
              try {
                const zISO = new Date(Date.now() + (etiketler.zaman[i] - t0) * 60000).toISOString();
                const en = (await API.transitous.plan(ag.duraklar[i], b, zISO)).map(trDonustur).sort((x, y) => x.varis - y.varis)[0];
                return en ? Plan.duzenle({ bacaklar: etiketler.zincir(i).concat(en.bacaklar) }, t0, ag) : null;
              } catch {
                return null;
              }
            })
          );
          adaylar.push(...ekler.filter(Boolean));
        }
      }

      adaylar.push(...(await trDirekt));
      if (no !== rotaNo) return;

      adaylar = adaylar.filter((r) => r?.bacaklar.length && (!options.accessible || r.accessibility?.status !== "blocked"));
      const tekil0 = [];
      const im0 = new Set();
      for (const r of adaylar.sort((x, y) => compareAccess(x, y) || (x.aktarma - y.aktarma) * 15 + x.varis - y.varis)) {
        if (im0.has(r.imza)) continue;
        im0.add(r.imza);
        tekil0.push(r);
        if (tekil0.length >= 12) break;
      }

      R.durum = t("route.checkingLive");
      if (!sessiz) callbacks.ciz();
      await Promise.all(tekil0.map((r) => rotaInceltme(r, simdi()).catch(() => {})));
      if (no !== rotaNo) return;

      for (const route of tekil0) {
        for (const leg of route.bacaklar) {
          // These parallel arrays come from the graph's ordered stop sequence.
          if (leg.durakAdlari?.length && leg.durakAdlari.length === leg.yol?.length) {
            leg.stops = leg.yol.map(([lat, lon], i) => ({
              lat, lon, name: leg.durakAdlari[i], id: leg.durakKodlari?.[i],
            }));
          }
        }
      }

      const yuruDk = (r) => Plan.yurume(r.yurumeM);
      const cikis = (r) => {
        const iA = r.bacaklar.findIndex((x) => x.tur !== "yuru");
        return iA >= 0 ? r.bacaklar[0].kalkis : r.kalkis;
      };
      const puan = (r) => r.varis + r.aktarma * 12 + (Plan.yurumeMaliyet(yuruDk(r)) - yuruDk(r)) + (r.varis - cikis(r)) * 0.05;
      let gecerli = tekil0.filter((r) => !r.gecersiz).sort((x, y) => compareAccess(x, y) || puan(x) - puan(y));

      const birlesik = new Map();
      for (const r of gecerli) {
        const k = options.accessible ? r.imza : r.bacaklar.filter((x) => x.tur !== "yuru")
          .map((x) => `${x.tur}:${x.from?.ad}>${x.to?.ad}`).join("|");
        const e = birlesik.get(k);
        if (!e) {
          birlesik.set(k, r);
          continue;
        }
        r.bacaklar
          .filter((x) => x.tur !== "yuru")
          .forEach((x, i) => {
            const eb = e.bacaklar.filter((z) => z.tur !== "yuru")[i];
            if (eb && eb.hat !== x.hat) {
              eb.ekHat = eb.ekHat || [];
              if (!eb.ekHat.includes(x.hat)) eb.ekHat.push(x.hat);
            }
          });
      }
      gecerli = [...birlesik.values()];
      const enAzAktarma = gecerli.length ? Math.min(...gecerli.map((r) => r.aktarma)) : 0;
      gecerli = gecerli.filter((r) => r.aktarma <= enAzAktarma + 2);
      const tekil = [];
      for (const r of gecerli) {
        if (tekil.length && puan(r) > puan(tekil[0]) + 90) continue;
        tekil.push(r);
        if (tekil.length >= 8) break;
      }

      const gecersizler = tekil0.filter((r) => r.gecersiz).slice(0, 5);
      R.sonuclar = tekil.concat(gecersizler).map((r) => ({ ...r, accessibleSearch: options.accessible === true }));
      const geceMi =
        !ileri &&
        tekil.length &&
        tekil.every((r) => {
          const ib = r.bacaklar.find((x) => x.tur !== "yuru");
          return ib && ib.kalkis - r.kalkis > 45;
        });
      R.durum = [
        geceMi ? t("route.nightNotice") : "",
        ileri ? t("route.futureNotice") : "",
        !AG.otobus ? t("route.busGraphDownloading") : "",
        !S.agVapur ? t("route.ferryLoading") : "",
      ]
        .filter(Boolean)
        .join(" ");

      if (["rota", "rdetay"].includes(callbacks.sayfa().tur)) callbacks.ciz();
    } catch (e) {
      if (no !== rotaNo) return;
      R.durum = t("route.computeError", { msg: hataMesaji(e) });
      R.sonuclar = [];
      callbacks.ciz();
    }
  }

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
    return `
      <div class="kart tik${enIyi ? " rota-kart-oneri" : ""}" role="button" tabindex="0" data-rota="${i}">
        ${enIyi ? `<div class="rota-oneri-etiket">${statusPill({ kind: "bilgi", text: t("route.recommended") })}</div>` : ""}
        <div class="u-justify-between bas">
          <div class="u-grow u-min-w-0">${zincirHTML(r)}</div>
          <span class="sure ${i === 0 && !gece ? "yakin" : ""}">${gece ? saat(cikis) : `${Math.round(r.sure)} ${minUnit}`}</span>
        </div>
        <div class="alt">
          ${gece ? `<b class="u-ink">${saat(cikis)}</b> · ${Math.round(yolculuk)} ${minUnit} · ` : `${saat(r.kalkis)} → `}
          <b class="u-ink">${saat(r.varis)}</b> ${esc(t("route.arrival"))} · ${esc(t("route.walkM", { m: metre(r.yurumeM) }))} · ${r.aktarma ? esc(t(r.aktarma === 1 ? "route.transferOne" : "route.transfers", { n: r.aktarma })) : `<b class="u-text-ok">${esc(t("route.direct"))}</b>`}
        </div>
        ${bacakSeridiHTML(r)}
        ${renderFareSummaryInlineHTML(fare)}
        ${accessibilityHTML(r, true)}
        ${canli}
      </div>`;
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
      html += `<button type="button" class="u-w-full u-mb-10 btn birincil" data-rotabul>${iconSvg("rota", 18)} ${esc(t("route.findBtn"))}</button>`;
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

        html += renderCardTypeSelectorHTML(S.kartTipi || "tam");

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

  async function renderDetail(p, ilk) {
    const r = p.route ??= S.rota.gosterilenSonuclar?.[p.i] || S.rota.sonuclar?.[p.i];
    if (!r) {
      S.yigin.pop();
      return callbacks.ciz(true);
    }
    const otobusHatlari = [
      ...new Set(r.bacaklar.filter((b) => (b.tur === "otobus" || b.iett) && b.hat && b.hat !== "Metrobüs").map((b) => b.hat)),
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
          mapGraphics.circleMarker(yol[0], { radius: 5, color: b.renk || "#0a56e0", weight: 3, fillColor: "#fff", fillOpacity: 1 })
            .bindTooltip(esc(b.from.ad))
            .addTo(mc.katman);
        }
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
          <div class="bas">${bacakRozet(b)} <span>${esc(b.from.ad)}</span> ${canli} ${statusPill(b.kaynak === "canlı" ? { kind: "canli", text: t("common.live") } : { kind: "tarife", text: t("eta.sourceSchedule") })}</div>
          <div class="alt">${esc(tur)}${b.yonAd ? " · " + esc(bas(b.yonAd)) : ""}${b.headsign ? " · " + esc(bas(b.headsign)) : ""}${b.bekleme ? ` · ${esc(t("route.waitMin", { min: Math.round(b.bekleme) }))}` : ""}</div>
          <div class="alt">${b.durakSayisi ? `${esc(t("eta.stopsAway", { n: b.durakSayisi }))} · ` : ""}${Math.max(1, Math.round(b.varis - b.kalkis))} ${minUnit} → <b class="u-ink">${esc(b.to.ad)}</b> (${saat(b.varis)})</div>
          ${ara.length ? `<button type="button" class="u-self-start u-mt-4 btn kucuk" data-bacak-durak="${i}" aria-expanded="${acik ? "true" : "false"}">${esc(acik ? t("route.hideStops") : t("route.intermediateStops", { n: ara.length }))}</button>` : ""}
          ${acik && ara.length ? `<div class="u-col u-items-start u-gap-2 u-mt-4 alt">${ara.map((ad) => `<span>· ${esc(ad)}</span>`).join("")}</div>` : ""}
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
    ${renderFareDetailCardHTML(fare)}`;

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
