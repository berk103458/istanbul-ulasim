/**
 * İstanbul Ulaşım v5.0 — Rota Planlayıcı (Web Worker A*, 6-Criteria Scoring, Fare & Delay Alerts)
 */
import { mapGraphics } from "../map/transitMap.js";
import { Zaman } from "../core/time.js";
import { Core, polylineCoz } from "../core/geo.js";
import { KV } from "../core/storage.js";
import { API } from "../core/api.js";
import { Bridge } from "../core/bridge.js";
import { Plan } from "../core/router.js";
import { iconSvg } from "../ui/icons.js";
import { getLang, t } from "../i18n/index.js";
import { routeAccessibilityPreferenceLabel, createRouteAccessibilitySummary } from "../ui/routeAccessibility.js";
import { createJourneyPanel } from "../ui/journeyPanel.js";
import { createParkRidePanel, tParkRide } from "../ui/parkRidePanel.js";
import { RouteEngine } from "../engines/routeEngine.js";
import { esc, bas, metre, saat, renkKod, hataMesaji } from "../map/mapController.js";
import { accessibleBadgeStyle, bindKeyboardActivators } from "./a11y.js";

const TUR_IKON = {
  metro: "metro",
  marmaray: "marmaray",
  tram: "tram",
  fun: "fun",
  tf: "tf",
  mb: "mb",
  vapur: "vapur",
  otobus: "otobus",
  yuru: "walk",
  durak: "busStop",
  benim: "konum",
  harita: "katman",
  son: "clock",
};

const ACCESSIBILITY_INPUT = "route-accessibility-preference";
const accessibilityRank = { verified: 0, unknown: 1, blocked: 2 };

export const FARE_CARD_TYPES = ["tam", "ogrenci", "ogrenci30", "sosyal"];

export function formatTL(value) {
  return Number.isFinite(value) ? Number(value).toFixed(2) : null;
}

export function summarizeRouteFare(route, options = {}) {
  const card = FARE_CARD_TYPES.includes(options.kartTipi) ? options.kartTipi : "tam";
  const raw =
    typeof Plan.ucretHesapla === "function"
      ? Plan.ucretHesapla(route, { ...options, kartTipi: card })
      : null;

  if (!raw || typeof raw !== "object") {
    return {
      card,
      isComplete: false,
      hasVerifiedLegs: false,
      verifiedSelectedTL: null,
      verifiedFullTL: null,
      verifiedStudentTL: null,
      rankingFloorTL: Number.POSITIVE_INFINITY,
      sortTL: Number.POSITIVE_INFINITY,
      ucretsizAktarma: false,
      transfers: 0,
      transferWindowExceeded: false,
      tariffDate: null,
      tariffDecision: null,
      tariffStale: false,
      legs: [],
      verifiedLegs: [],
      unverifiedLegs: [],
      refundItems: [],
      marmarayRefund: null,
      abonman: null,
      warnings: ["tariff_unavailable"],
    };
  }

  const legs = Array.isArray(raw.bacaklar) ? raw.bacaklar : [];
  const verifiedLegs = legs.filter((b) => b.dogrulandi);
  const unverifiedLegs = legs.filter((b) => !b.dogrulandi);
  const warnings = Array.isArray(raw.tarifeMeta?.uyarilar) ? raw.tarifeMeta.uyarilar : [];
  const hasUnverified =
    unverifiedLegs.length > 0 ||
    raw.tarifeMeta?.dogrulandi === false ||
    raw.tarifeMeta?.tahmini === true;
  const isComplete = !hasUnverified;
  const hasVerifiedLegs = verifiedLegs.length > 0 || (isComplete && Number.isFinite(raw.tamTL));

  const verifiedTotals = raw.dogrulanmisToplamlar || (isComplete
    ? {
        tam: raw.tamTL ?? 0,
        ogrenci: raw.ogrenciTL ?? 0,
        ogrenci30: raw.toplamlar?.ogrenci30 ?? raw.tamTL ?? 0,
        sosyal: raw.toplamlar?.sosyal ?? raw.tamTL ?? 0,
      }
    : { tam: 0, ogrenci: 0, ogrenci30: 0, sosyal: 0 });

  const verifiedSelectedTL = hasVerifiedLegs && Number.isFinite(verifiedTotals[card]) ? verifiedTotals[card] : null;
  const verifiedFullTL = hasVerifiedLegs && Number.isFinite(verifiedTotals.tam) ? verifiedTotals.tam : null;
  const verifiedStudentTL = hasVerifiedLegs && Number.isFinite(verifiedTotals.ogrenci) ? verifiedTotals.ogrenci : null;
  const rankingFloorTL = Number.isFinite(raw.seciliTL)
    ? raw.seciliTL
    : Number.isFinite(raw.tamTL)
    ? raw.tamTL
    : Number.POSITIVE_INFINITY;

  return {
    card,
    isComplete,
    hasVerifiedLegs,
    verifiedSelectedTL,
    verifiedFullTL,
    verifiedStudentTL,
    rankingFloorTL,
    sortTL: isComplete && Number.isFinite(verifiedSelectedTL) ? verifiedSelectedTL : Number.POSITIVE_INFINITY,
    ucretsizAktarma: Boolean(raw.ucretsizAktarma),
    transfers: raw.aktarmaSayisi || 0,
    transferWindowExceeded: Boolean(raw.aktarmaSuresiAsildi),
    tariffDate: raw.tarifeMeta?.yururlukTarihi || null,
    tariffDecision: raw.tarifeMeta?.kararNo || null,
    tariffStale: raw.tarifeMeta?.durum === "stale" || warnings.includes("stale_tariff"),
    legs,
    verifiedLegs,
    unverifiedLegs,
    refundItems: Array.isArray(raw.iade?.kalemler) ? raw.iade.kalemler : [],
    marmarayRefund: raw.marmarayIade || null,
    abonman: raw.abonman || null,
    warnings,
  };
}

export function renderCardTypeSelectorHTML(activeCard) {
  const card = FARE_CARD_TYPES.includes(activeCard) ? activeCard : "tam";
  return `
    <div class="ucret-kart-bar" id="ucretKartSecici" role="group" aria-label="${esc(t("route.fareCardAria"))}">
      ${FARE_CARD_TYPES.map(
        (c) =>
          `<button type="button" class="cip ${card === c ? "aktif" : ""}" data-kart-tipi="${c}" aria-pressed="${card === c ? "true" : "false"}">${esc(t(`route.card.${c}`))}</button>`
      ).join("")}
    </div>`;
}

export function renderFareSummaryInlineHTML(summary) {
  const cardLabel = t(`route.card.${summary.card}`);
  const parts = [];

  if (summary.isComplete && summary.verifiedSelectedTL != null) {
    if (summary.card === "tam") {
      parts.push(`<span class="ucret-tutar">${esc(t("route.fareFull", { tl: formatTL(summary.verifiedFullTL) }))}</span>`);
      if (summary.verifiedStudentTL != null) {
        parts.push(`<span>· ${esc(t("route.fareStudent", { tl: formatTL(summary.verifiedStudentTL) }))}</span>`);
      }
    } else {
      parts.push(`<span class="ucret-tutar">${esc(t("route.fareSelected", { card: cardLabel, tl: formatTL(summary.verifiedSelectedTL) }))}</span>`);
      if (summary.verifiedFullTL != null) {
        parts.push(`<span>· ${esc(t("route.fareFull", { tl: formatTL(summary.verifiedFullTL) }))}</span>`);
      }
    }
  } else if (summary.hasVerifiedLegs && summary.verifiedSelectedTL != null) {
    parts.push(`<span class="ucret-tutar">${esc(t("route.fareVerifiedOnly", { card: cardLabel, tl: formatTL(summary.verifiedSelectedTL) }))}</span>`);
    parts.push(`<span class="durum-rozet uyari">${esc(t("route.fareIncompleteBadge"))}</span>`);
  } else {
    parts.push(`<span class="durum-rozet uyari">${esc(t("route.fareIncompleteBadge"))}</span>`);
    parts.push(`<span>${esc(t("route.fareUnverifiedOnly"))}</span>`);
  }

  if (summary.transfers > 0) {
    parts.push(`<span class="durum-rozet iyi">${esc(t("route.fareTransfersApplied", { n: summary.transfers }))}</span>`);
  }
  if (summary.ucretsizAktarma) {
    parts.push(`<span class="durum-rozet iyi">${esc(t("route.freeTransfer"))}</span>`);
  }
  if (summary.tariffDate) {
    parts.push(`<span class="ucret-tarih">${esc(t("route.fareTariffDate", { date: summary.tariffDate }))}</span>`);
  }

  return `<div class="ucret-ozet-satir">${parts.join("")}</div>`;
}

export function renderFareDetailCardHTML(summary) {
  const tariffBadge = summary.tariffDate
    ? `<span class="durum-rozet ${summary.tariffStale ? "uyari" : "soluk"}">${esc(t("route.fareTariffDate", { date: summary.tariffDate }))}</span>`
    : `<span class="durum-rozet soluk">${esc(t("route.fareTariffDateUnknown"))}</span>`;

  const notes = [];
  if (!summary.isComplete) {
    notes.push(`<div class="ucret-not uyari" role="status">${esc(t("route.fareIncompleteNote"))}</div>`);
  }
  if (summary.tariffStale) {
    notes.push(`<div class="ucret-not uyari">${esc(t("route.fareTariffStale"))}</div>`);
  }
  if (summary.transferWindowExceeded) {
    notes.push(`<div class="ucret-not">${esc(t("route.fareTransferWindowExceeded"))}</div>`);
  }

  for (const item of summary.refundItems) {
    const hatLabel = item.hat || (item.tur === "marmaray" ? "Marmaray" : "Metrobüs");
    if (item.tur === "marmaray" && !item.dogrulandi) {
      notes.push(`<div class="ucret-not uyari" role="status">${esc(t("route.fareMarmarayUnverified", { tier: item.kademe || "?" }))}</div>`);
    } else if (item.dogrulandi && item.iadeGerekli && item.girisBlokeTL != null && item.netUcretTL != null && item.iadeTL != null) {
      notes.push(
        `<div class="ucret-not">${esc(t("route.fareRefundVerified", {
          hat: hatLabel,
          entry: formatTL(item.girisBlokeTL),
          net: formatTL(item.netUcretTL),
          refund: formatTL(item.iadeTL),
        }))}</div>`
      );
    } else if (item.dogrulandi && item.durum === "no_refund_night_flat" && item.netUcretTL != null) {
      notes.push(`<div class="ucret-not">${esc(t("route.fareRefundNightFlat", { hat: hatLabel, net: formatTL(item.netUcretTL) }))}</div>`);
    } else if (item.dogrulandi && item.durum === "no_refund_max_tier" && item.netUcretTL != null) {
      notes.push(`<div class="ucret-not">${esc(t("route.fareRefundMaxTier", { hat: hatLabel, net: formatTL(item.netUcretTL) }))}</div>`);
    }
  }

  const abonman = summary.abonman;
  let maviKartHTML = "";
  if (abonman && summary.legs.length) {
    if (abonman.uygulanabilir && abonman.toplamGecis != null) {
      maviKartHTML = `<div class="alt">${esc(t("route.fareMaviKart", { n: abonman.toplamGecis }))}</div>`;
    } else if (abonman.dogrulanmisGecis > 0) {
      maviKartHTML = `<div class="alt">${esc(t("route.fareMaviKartIncomplete", { n: abonman.dogrulanmisGecis }))}</div>`;
    } else {
      maviKartHTML = `<div class="alt">${esc(t("route.fareMaviKartUnverified"))}</div>`;
    }
  }

  const legRows = summary.legs.length
    ? `<div class="ucret-bacak-liste">
        ${summary.legs
          .map((leg) => {
            const label = leg.hat || Plan.TUR_ADI?.[leg.tur] || leg.tur;
            const tags = [];
            if (leg.aktarmaIndirimi) tags.push(t("route.fareLegTransferTag"));
            if (leg.geceTarifesi || leg.geceDuzTarife) tags.push(t("route.fareLegNightTag"));
            const tagText = tags.length ? ` · ${tags.join(", ")}` : "";
            const right =
              leg.dogrulandi && leg.seciliTL != null
                ? `<span class="ucret-tutar">${esc(t("route.fareLegVerified", { tl: formatTL(leg.seciliTL) }))}</span>`
                : `<span class="durum-rozet uyari">${esc(t("route.fareMarmarayLegUnverified"))}</span>`;
            return `<div class="ucret-bacak-satir"><span>${esc(label)}${esc(tagText)}</span>${right}</div>`;
          })
          .join("")}
      </div>`
    : "";

  return `
    <div class="kart ucret-detay-kart" id="rotaUcretKart">
      <div class="ucret-detay-baslik">
        <div class="bas">${iconSvg("card", 16)} <span>${esc(t("route.fareBreakdownTitle"))}</span></div>
        ${tariffBadge}
      </div>
      ${renderCardTypeSelectorHTML(summary.card)}
      ${renderFareSummaryInlineHTML(summary)}
      ${maviKartHTML}
      ${legRows}
      ${notes.join("")}
    </div>`;
}

export function yerAdi(y) {
  return !y ? "" : y.benim ? t("route.myLocation") : y.ad;
}

export function createRouteView(S, mc, callbacks) {
  bindKeyboardActivators();
  const AG = { temel: null, otobus: null, vapur: null, kurulma: 0, saatDilimi: null, indirme: null };
  const SEFER = new Map();
  const PLAN_ZAMAN = { gunTipi: null, canli: true, tabanMs: 0, tabanDk: 0 };

  let agYukleniyor = null;
  let rotaNo = 0;
  let yerAramaNo = 0;
  let yerAramaZaman = null;
  let secimAlani = null;
  let kaydedilenAlan = null; // "ev" | "is" when user is setting a saved place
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

  function accessibilityHTML(route, compact = false) {
    return createRouteAccessibilitySummary(route, {
      enabled: route.accessibleSearch, compact, lang: getLang(),
    })?.outerHTML || "";
  }

  const gunTipiPlan = () => PLAN_ZAMAN.gunTipi || Zaman.gunTipi();
  const seferAl = (hat) => SEFER.get(gunTipiPlan() + "|" + hat);

  const isoDk = (iso) => {
    const d = new Date(iso);
    const z = PLAN_ZAMAN.tabanMs ? PLAN_ZAMAN : { tabanMs: Date.now(), tabanDk: Zaman.simdi() + new Date().getSeconds() / 60 };
    return z.tabanDk + (d - z.tabanMs) / 60000;
  };

  async function agKur(opts = {}) {
    const s = new Date();
    const dilim = Math.floor((s.getHours() * 60 + s.getMinutes()) / 30);
    const payload = { ...(AG.temel || {}), otobus: AG.otobus, vapur: AG.vapur || [], ...opts };
    if (typeof RouteEngine?.initGraph === "function") {
      try {
        const res = await RouteEngine.initGraph(payload);
        if (res?.stopLinesIndex) S.stopLinesIndex = res.stopLinesIndex;
        S.agReady = true;
      } catch {
        S.ag = Plan.kur(payload);
      }
    } else {
      S.ag = Plan.kur(payload);
    }
    if (S.ag?.duraklar && !S.stopLinesIndex && typeof Plan.buildStopLinesIndex === "function") {
      S.stopLinesIndex = Plan.buildStopLinesIndex(S.ag);
    }
    AG.kurulma = Date.now();
    AG.saatDilimi = dilim;
    return S.ag || { workerReady: true };
  }

  function agHazirla() {
    if (agYukleniyor) {
      return agYukleniyor.then(async () => {
        const s = new Date();
        if (Math.floor((s.getHours() * 60 + s.getMinutes()) / 30) !== AG.saatDilimi) await agKur();
        return S.ag;
      });
    }
    agYukleniyor = (async () => {
      AG.temel = await API.ag.temel();
      await agKur();
      API.vapur
        .tumu()
        .then(async (v) => {
          AG.vapur = v;
          S.agVapur = true;
          await agKur();
          if (S.rota.sonuclar && callbacks.sayfa().tur === "rota") rotaBul(true);
        })
        .catch(() => {});
      AG.indirme = { bitti: 0, toplam: 0 };
      API.ag
        .otobus((bitti, toplam) => {
          AG.indirme = { bitti, toplam };
          if (callbacks.sayfa().tur === "rota") callbacks.panelYenile();
        })
        .then(async (ob) => {
          AG.otobus = ob;
          AG.indirme = null;
          await agKur();
          if (callbacks.sayfa().tur === "rota") {
            if (S.rota.sonuclar) rotaBul(true);
            else callbacks.panelYenile();
          }
        })
        .catch(() => {
          AG.indirme = { hata: true };
        });
      return S.ag;
    })().catch((e) => {
      agYukleniyor = null;
      throw e;
    });
    return agYukleniyor;
  }

  async function seferHazirla(hat) {
    const g = gunTipiPlan();
    const key = g + "|" + hat;
    if (SEFER.has(key)) return;
    try {
      const s = await API.iett.seferler(hat);
      const o = {};
      for (const y of Object.keys(s || {})) {
        o[y] = (s[y][g] || []).map(Zaman.dk).filter((x) => x != null).sort((x, z) => x - z);
      }
      SEFER.set(key, o);
    } catch {
      SEFER.set(key, undefined);
    }
  }

  function seferBekleme(p, i, timeMin) {
    if (!p.iett) return undefined;
    const key = gunTipiPlan() + "|" + p.hat;
    if (!SEFER.has(key)) return undefined;
    const o = SEFER.get(key);
    if (!o) return undefined;
    const l = o[p.yon];
    if (!l || !l.length) return null;
    let en = null;
    for (const k of l) {
      let v = k + p.t[i];
      if (v < timeMin - 720) v += 1440;
      if (v >= timeMin && (en == null || v < en)) en = v;
    }
    return en == null ? null : en - timeMin;
  }

  async function otobusGelis(hat, yon, durakKod, timeMin, desenOfset, now) {
    const adaylar = [];
    let tarifeVar = false;
    if (PLAN_ZAMAN.canli) {
      try {
        const v = await mc.hatHazirla(hat);
        if (!v.zaman || Date.now() - v.zaman > 25e3) mc.konumIsle(hat, await API.iett.konum(hat));
        const liste = v.duraklar?.[yon] || [];
        const i = liste.findIndex((d) => d.kod === durakKod);
        if (i >= 0) {
          for (const b of v.otobusler || []) {
            if (b.yon !== yon) continue;
            const a = S.arac.get(hat + "/" + b.kapino);
            const p = a ? { ...b, lat: a.gor.lat, lon: a.gor.lon } : b;
            const e = Core.varisTahmini(liste, p, i, mc.aracHizi(hat, b.kapino));
            if (e) adaylar.push({ dk: now + e.dakika, kaynak: "canlı", kapino: b.kapino, durak: e.durakSayisi });
          }
        }
      } catch {
        // ignore live fallback
      }
    }
    try {
      const sf = await API.iett.seferler(hat);
      const l = sf?.[yon]?.[gunTipiPlan()] || [];
      if (l.length) tarifeVar = true;
      for (const s of l) {
        const k = Zaman.dk(s);
        if (k == null) continue;
        let kk = k;
        if (kk + desenOfset < now - 720) kk += 1440;
        if (kk < now - 1 && adaylar.some((x) => x.kaynak === "canlı")) continue;
        adaylar.push({ dk: kk + desenOfset, kaynak: "tarife", ilk: s });
      }
    } catch {
      // ignore
    }
    const uygun = adaylar.filter((x) => x.dk >= timeMin - 0.5).sort((x, y) => x.dk - y.dk);
    if (uygun.length) return uygun[0];
    if (tarifeVar || adaylar.length) return null;
    return { dk: timeMin + Plan.otobusAralik(timeMin) / 2, kaynak: "tahmini" };
  }

  function geriKaydir(r) {
    const l = r.bacaklar;
    const iA = l.findIndex((x) => x.tur !== "yuru");
    if (iA < 0) return;
    const b0 = l[iA];
    const iB = l.findIndex((x, k) => k > iA && x.tur !== "yuru");
    if (iB < 0) return;
    const b1 = l[iB];
    const aradaYuru = l.slice(iA + 1, iB).reduce((acc, x) => acc + (x.varis - x.kalkis), 0);
    const bosluk = b1.kalkis - (b0.varis + aradaYuru);
    if (bosluk < 8 || !b0.iett) return;
    const o = seferAl(b0.hat);
    const p = S.ag?.desenler?.[b0.desen];
    if (!o || !p) return;
    const sure = b0.varis - b0.kalkis;
    let en = null;
    for (const k of o[b0.yon] || []) {
      let v = k + p.t[b0.i];
      if (v < b0.kalkis - 720) v += 1440;
      if (v >= b0.kalkis && v + sure + aradaYuru <= b1.kalkis - 1 && (en == null || v > en)) en = v;
    }
    if (en == null || en - b0.kalkis < 3) return;
    const fark = en - b0.kalkis;
    b0.kalkis = en;
    b0.varis += fark;
    b0.kaynak = "tarife";
    b0.canli = `${t("common.schedule")} ${saat(en)}`;
    for (let k = 0; k < iA; k++) {
      l[k].kalkis += fark;
      l[k].varis += fark;
    }
    for (let k = iA + 1; k < iB; k++) {
      l[k].kalkis += fark;
      l[k].varis += fark;
    }
    b1.bekleme = Math.max(0, b1.kalkis - (b0.varis + aradaYuru));
    b0.bekleme = 0;
    const ilk = l.find((x) => x.tur !== "yuru");
    r.canli = `${ilk.hat} · ${ilk.canli}`;
  }

  async function rotaInceltme(r, now) {
    r.bacaklar = r.bacaklar.filter(
      (b, i, l) => !(b.tur === "yuru" && (b.m || 0) < 40 && (i === 0 || i === l.length - 1) && l.length > 1)
    );
    let curT = now;
    for (const b of r.bacaklar) {
      if ((b.tur === "otobus" || b.tur === "mb") && !b.renk) {
        b.renk = b.tur === "mb" ? "#c83219" : renkKod(b.hat);
      }
      // Collect intermediate stop names if available in S.ag
      if (b.desen != null && S.ag?.desenler?.[b.desen] && !b.araDuraklar) {
        const p = S.ag.desenler[b.desen];
        b.araDuraklar = p.d.slice(b.i + 1, b.j).map((idx) => S.ag.duraklar[idx]?.ad).filter(Boolean);
      }
    }
    r.kalkis = now;
    for (const b of r.bacaklar) {
      const sure = b.varis - b.kalkis;
      if (b.tur === "yuru") {
        b.kalkis = curT;
        curT += sure;
        b.varis = curT;
        continue;
      }
      if (b.iett && b.durakKodlari) {
        const p = S.ag.desenler[b.desen];
        const g = await otobusGelis(b.hat, b.yon, b.durakKodlari[0], curT, p.t[b.i], now);
        if (!g) {
          r.gecersiz = t("route.noMoreService", { hat: b.hat });
          return r;
        }
        b.bekleme = Math.max(0, g.dk - curT);
        b.kalkis = g.dk;
        b.varis = g.dk + sure;
        curT = b.varis;
        b.kaynak = g.kaynak;
        b.canli =
          g.kaynak === "canlı"
            ? `${g.kapino} ${t("eta.min", { n: Math.max(0, Math.round(g.dk - now)) })}`
            : g.kaynak === "tarife"
            ? `${t("common.schedule")} ${saat(g.dk)}`
            : t("common.schedule");
        continue;
      }
      if (b.kaynak === "transitous") {
        if (b.kalkis < curT - 1) {
          r.gecersiz = t("route.missedTransfer");
          return r;
        }
        b.bekleme = b.kalkis - curT;
        curT = b.varis;
        continue;
      }
      if (b.tur === "vapur") {
        if (b.kalkis < curT - 0.5) {
          r.gecersiz = t("route.missedFerry");
          return r;
        }
        b.bekleme = b.kalkis - curT;
        curT = b.varis;
        continue;
      }
      let bekle = b.bekleme ?? 3;
      if (b.from?.istId && !r._rayliBakildi && PLAN_ZAMAN.canli) {
        r._rayliBakildi = true;
        try {
          const yonler = await API.metro.yonler(b.from.hatId);
          const hedef = Plan.norm(b.yonAd || "");
          const y = yonler.find((x) => {
            const s = Plan.norm(x.ad.split("->").pop());
            return s.startsWith(hedef.slice(0, 5)) || hedef.startsWith(s.slice(0, 5));
          });
          if (y) {
            const tt = await API.metro.saatler(b.from.istId, b.from.hatId, y.id);
            const u = tt.saatler.map(Zaman.dk).find((x) => x != null && x >= curT);
            if (u != null) {
              bekle = u - curT;
              b.canli = `${t("common.schedule")} ${saat(u)}`;
              b.kaynak = "tarife";
            }
          }
        } catch {
          // ignore
        }
      }
      b.bekleme = bekle;
      b.kalkis = curT + bekle;
      b.varis = b.kalkis + sure;
      curT = b.varis;
    }
    r.varis = curT;
    r.sure = curT - now;
    geriKaydir(r);
    const ilk = r.bacaklar.find((x) => x.tur !== "yuru");
    r.canli = ilk?.canli
      ? ilk.kaynak === "canlı"
        ? t("route.liveBusEta", {
            hat: ilk.hat,
            id: ilk.canli.split(" ")[0],
            eta: ilk.canli.split(" ").slice(1).join(" "),
          })
        : `${ilk.hat} · ${ilk.canli}`
      : "";
    return r;
  }

  function trDonustur(it) {
    const tur = { BUS: "otobus", TRAM: "tram", SUBWAY: "metro", METRO: "metro", FERRY: "vapur", WALK: "yuru", COACH: "otobus" };
    const bacaklar = (it.legs || []).map((l) => {
      const mode = tur[l.mode] || "otobus";
      let yol = null;
      try {
        yol = l.legGeometry ? polylineCoz(l.legGeometry.points, l.legGeometry.precision || 7) : null;
      } catch {
        yol = null;
      }
      if (!yol || yol.length < 2) yol = [[l.from.lat, l.from.lon], [l.to.lat, l.to.lon]];
      const m =
        l.distance ||
        yol.reduce((a, p, i) => (i ? a + Core.mesafe({ lat: yol[i - 1][0], lon: yol[i - 1][1] }, { lat: p[0], lon: p[1] }) : 0), 0);
      const mb = mode === "otobus" && /^34[A-Z]{0,2}$/.test(l.routeShortName || "");
      const transitStops = [l.from, ...(l.intermediateStops || []), l.to]
        .map((stop) => ({ lat: stop.lat, lon: stop.lon, name: bas(stop.name), id: stop.stopId }));
      return {
        tur: mb ? "mb" : mode,
        hat: l.routeShortName || "",
        renk: mb ? "#c83219" : mode === "otobus" ? renkKod(l.routeShortName || "") : "#0a56e0",
        headsign: l.headsign,
        from: { ad: bas(l.from.name), lat: l.from.lat, lon: l.from.lon },
        to: { ad: bas(l.to.name), lat: l.to.lat, lon: l.to.lon },
        kalkis: isoDk(l.startTime),
        varis: isoDk(l.endTime),
        durakSayisi: mode === "yuru" ? 0 : (l.intermediateStops || []).length + 1,
        araDuraklar: (l.intermediateStops || []).map((st) => bas(st.name)).filter(Boolean),
        stops: mode === "yuru" ? undefined : transitStops,
        yol,
        m,
        kaynak: "transitous",
      };
    });
    bacaklar.forEach((b) => {
      if (b.from.ad === "Start" || b.from.ad === "START") b.from.ad = t("route.start");
      if (/^end$/i.test(b.to.ad)) b.to.ad = t("route.destination");
    });
    const r = Plan.duzenle({ bacaklar }, bacaklar[0]?.kalkis ?? Zaman.simdi(), null);
    r.kalkis = Math.min(r.kalkis, bacaklar[0]?.kalkis ?? r.kalkis);
    r.sure = r.varis - Zaman.simdi();
    return r;
  }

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
    if (kaydedilenAlan) {
      S.savedPlaces[kaydedilenAlan] = yer;
      KV.set("savedPlaces", S.savedPlaces);
      kaydedilenAlan = null;
      callbacks.ciz(true);
      return;
    }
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

    if (kaydedilenAlan) {
      if (!secilen.benim) {
        S.savedPlaces[kaydedilenAlan] = secilen;
        KV.set("savedPlaces", S.savedPlaces);
      }
      kaydedilenAlan = null;
      R.aktif = null;
      R.metin = "";
      R.oneriler = [];
      callbacks.ciz(true);
      return;
    }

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

  function routeFare(r) {
    const kartTipi = FARE_CARD_TYPES.includes(S.kartTipi) ? S.kartTipi : "tam";
    const summary = summarizeRouteFare(r, { kartTipi });
    return summary;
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

  function bacakRozet(b) {
    const ikon = TUR_IKON[b.tur] || "otobus";
    const etiket = b.tur === "vapur" ? t("nav.vapur") : [b.hat, ...(b.ekHat || [])].join(" / ");
    return `<span class="rozet" style="${accessibleBadgeStyle(b.renk || "#0a56e0")}">${iconSvg(ikon, 13)} ${esc(etiket)}</span>`;
  }

  function zincirHTML(r) {
    const p = [];
    r.bacaklar.forEach((b, i) => {
      if (i) p.push('<span class="ok" aria-hidden="true">›</span>');
      p.push(
        b.tur === "yuru"
          ? `<span class="alt">${iconSvg("walk", 13)} ${Math.max(1, Math.round(b.varis - b.kalkis))}</span>`
          : bacakRozet(b)
      );
    });
    return `<div class="zincir">${p.join("")}</div>`;
  }

  function rotaKart(r, i) {
    if (r.gecersiz) {
      return `
        <div class="kart" style="opacity:.55">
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

    return `
      <div class="kart tik" role="button" tabindex="0" data-rota="${i}">
        <div class="bas" style="justify-content:space-between">
          <div style="flex:1;min-width:0">${zincirHTML(r)}</div>
          <span class="sure ${i === 0 && !gece ? "yakin" : ""}">${gece ? saat(cikis) : `${Math.round(r.sure)} ${minUnit}`}</span>
        </div>
        <div class="alt">
          ${gece ? `<b style="color:var(--yazi)">${saat(cikis)}</b> · ${Math.round(yolculuk)} ${minUnit} · ` : `${saat(r.kalkis)} → `}
          <b style="color:var(--yazi)">${saat(r.varis)}</b> ${esc(t("route.arrival"))} · ${esc(t("route.walkM", { m: metre(r.yurumeM) }))} · ${r.aktarma ? esc(t("route.transfers", { n: r.aktarma })) : `<b style="color:var(--iyi)">${esc(t("route.direct"))}</b>`}
        </div>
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

    // Quick Ev & İş Saved Places
    const ev = S.savedPlaces?.ev;
    const is = S.savedPlaces?.is;
    html += `
      <div class="hizli-yerler" role="group" aria-label="${esc(t("route.savedPlacesAria"))}">
        <button type="button" class="cip" data-kayitli="ev">${iconSvg("home", 15)} ${esc(t("route.home"))}${ev ? ` · ${esc(ev.ad.slice(0, 14))}` : ` ${esc(t("route.add"))}`}</button>
        ${ev ? `<button type="button" class="cip" data-kayitli-duzenle="ev" title="${esc(t("route.editHome"))}" aria-label="${esc(t("route.editHome"))}">${esc(t("common.edit"))}</button>` : ""}
        <button type="button" class="cip" data-kayitli="is">${iconSvg("work", 15)} ${esc(t("route.work"))}${is ? ` · ${esc(is.ad.slice(0, 14))}` : ` ${esc(t("route.add"))}`}</button>
        ${is ? `<button type="button" class="cip" data-kayitli-duzenle="is" title="${esc(t("route.editWork"))}" aria-label="${esc(t("route.editWork"))}">${esc(t("common.edit"))}</button>` : ""}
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
        <button type="button" class="btn ikon" data-degistir title="${esc(t("route.swap"))}" aria-label="${esc(t("route.swap"))}" style="position:absolute;right:12px;top:50%;transform:translateY(-50%);background:var(--kart)">${iconSvg("swap", 17)}</button>
      </div>`;

    const zv = R.zaman || "";
    html += `
      <div class="segment" role="group">
        <button type="button" data-zaman="simdi" class="${R.zaman ? "" : "aktif"}" aria-pressed="${R.zaman ? "false" : "true"}">${esc(t("common.now"))}</button>
        <button type="button" data-zaman="sec" class="${R.zaman ? "aktif" : ""}" aria-pressed="${R.zaman ? "true" : "false"}">${iconSvg("clock", 15)} ${esc(t("route.pickDate"))}</button>
      </div>`;
    if (R.zaman) {
      html += `<input type="datetime-local" id="zamanSec" class="giris" aria-label="${esc(t("route.pickDate"))}" value="${esc(zv)}" style="margin-bottom:10px">`;
    }

    if (R.aktif) {
      const satir = (o, i) => `
        <button type="button" class="oneri-satir" data-oneri="${i}">
          <span style="display:flex;align-items:center;gap:10px;min-width:0">
            ${iconSvg(TUR_IKON[o.tur] || "konum", 18)}
            <span style="min-width:0">
              <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(o.ad)}</div>
              <div class="alt">${esc(o.alt || "")}</div>
            </span>
          </span>
          ${iconSvg("chevronRight", 16)}
        </button>`;
      const ozel = [];
      if (R.aktif === "nereden" && !kaydedilenAlan) {
        ozel.push({ tur: "benim", ad: t("route.myLocation"), alt: t("route.yourCurrentPos"), benim: true });
      }
      ozel.push({ tur: "harita", ad: t("route.tapMap"), alt: t("route.tapMapHint"), harita: true });
      const liste =
        R.metin.trim().length >= 2
          ? ozel.filter((x) => x.harita).concat(R.oneriler)
          : ozel.concat(R.son.map((x) => ({ ...x, tur: "son", alt: x.alt || t("route.recentSearch") })));
      R.gosterilen = liste;
      html += `<div class="oneriler">${liste.map(satir).join("") || `<div class="alt" style="padding:12px">${esc(t("route.searching"))}</div>`}</div>`;
    }

    if (AG.indirme && AG.indirme.toplam) {
      const pct = Math.round((100 * AG.indirme.bitti) / AG.indirme.toplam);
      html += `<div class="alt" style="margin-bottom:8px">${esc(t("route.busGraphProgress", { done: AG.indirme.bitti, total: AG.indirme.toplam, pct }))}</div>`;
    }

    if (!R.aktif) {
      html += `<div style="margin-bottom:10px"><label class="route-accessibility-preference">
        <input type="checkbox" id="${ACCESSIBILITY_INPUT}"${accessibilityPreference ? " checked" : ""}>
        ${esc(routeAccessibilityPreferenceLabel(getLang()))}
      </label></div>`;
    }

    if (R.nereden && R.nereye && !R.aktif) {
      html += `<button type="button" class="btn birincil" style="width:100%;margin-bottom:10px" data-rotabul>${iconSvg("rota", 18)} ${esc(t("route.findBtn"))}</button>`;
      if (R.durum) html += `<div class="alt" style="margin-bottom:8px">${esc(R.durum)}</div>`;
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
          html += `<div class="bos">${esc(t("route.noResults"))}</div>`;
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
        <div class="bacak" style="border-left-color:${esc(b.renk || "var(--vurgu)")}">
          <time>${saat(b.kalkis)}</time>
          <div class="bas">${bacakRozet(b)} <span>${esc(b.from.ad)}</span> ${canli}</div>
          <div class="alt">${esc(tur)}${b.yonAd ? " · " + esc(bas(b.yonAd)) : ""}${b.headsign ? " · " + esc(bas(b.headsign)) : ""}${b.bekleme ? ` · ${esc(t("route.waitMin", { min: Math.round(b.bekleme) }))}` : ""}</div>
          <div class="alt">${b.durakSayisi ? `${esc(t("eta.stopsAway", { n: b.durakSayisi }))} · ` : ""}${Math.max(1, Math.round(b.varis - b.kalkis))} ${minUnit} → <b style="color:var(--yazi)">${esc(b.to.ad)}</b> (${saat(b.varis)})</div>
          ${ara.length ? `<button type="button" class="btn kucuk" style="align-self:flex-start;margin-top:4px" data-bacak-durak="${i}" aria-expanded="${acik ? "true" : "false"}">${esc(acik ? t("route.hideStops") : t("route.intermediateStops", { n: ara.length }))}</button>` : ""}
          ${acik && ara.length ? `<div class="alt" style="flex-direction:column;align-items:flex-start;gap:2px;margin-top:4px">${ara.map((ad) => `<span>· ${esc(ad)}</span>`).join("")}</div>` : ""}
        </div>`;
    });

    html += `
      <div class="bacak" style="border-left-color:var(--hata)">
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

  function handleSavedPlace(alan, editMode = false) {
    const saved = S.savedPlaces?.[alan];
    if (saved && !editMode) {
      const target = S.rota.aktif === "nereden" ? "nereden" : "nereye";
      S.rota[target] = saved;
      S.rota.aktif = null;
      if (!S.rota.nereden) S.rota.nereden = { benim: true, ad: t("route.myLocation") };
      callbacks.ciz(true);
      if (S.rota.nereden && S.rota.nereye) rotaBul();
      return;
    }
    kaydedilenAlan = alan;
    S.rota.aktif = "nereye";
    S.rota.metin = "";
    S.rota.oneriler = [];
    callbacks.ciz();
    setTimeout(() => document.querySelector("#yer_nereye")?.focus(), 40);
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
    handleSavedPlace,
    setRoutePlace,
  };
}
