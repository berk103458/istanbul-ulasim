/**
 * Ana (sayfa.tur "yakin": kalkış panosu) ve Duraklar ("duraklar": çevredeki durakların tam listesi).
 * İkisi aynı veriyi, konum ve önbellek akışını paylaşır; yalnız gövdeleri farklıdır.
 */
import { mapGraphics } from "../map/transitMap.js";
import { API, tarifesizIstasyon } from "../core/api.js";
import { Zaman } from "../core/time.js";
import { Plan } from "../core/router.js";
import { Core } from "../core/geo.js";
import { FIRST_PAINT_BUDGET_MS, withinBudget } from "../core/budget.js";
import { createCurrentStopTracker } from "../core/currentStop.js";
import { collectAreaStops, getDirectionForStop } from "../core/stopDiscovery.js";
import { formatStopDirection } from "../core/stopDirection.js";
import { favoriteFoldersFor, favoriteStopId } from "../core/favorites.js";
import { KV } from "../core/storage.js";
import { renderHomeHeader } from "../ui/appearance.js";
import { iconSvg } from "../ui/icons.js";
import { getLang, t } from "../i18n/index.js";
import { TrafficEngine } from "../engines/trafficEngine.js";
import { esc } from "../ui/html.js";
import { emptyState, button, statusPill } from "../ui/components/index.js";
import { closedLinesForStop, lineClosure } from "../../shared/lineClosures.js";
import { liveErrorPill } from "../ui/liveStatus.js";
import { groupNearbyStops } from "../core/stopGrouping.js";
import { bas, metre, renkKod, saatEki, hataMesaji } from "../ui/format.js";
import {
  describeEtaTrust,
  parseGpsAgeSec,
  parseGpsTimestampMs,
  renderTrustBadgesHTML,
  renderGpsAgeHTML,
} from "../ui/etaIndicators.js";
import { accessibleBadgeStyle, bindKeyboardActivators } from "./a11y.js";
import { varisDinle, varisHatlari, varisKaydet, varisOku, varisSatirlari } from "../core/arrivalCache.js";
import { yonHedefTemizle } from "../core/stopDirection.js";
import { ilgiliKesintiler, kesintiRozetiCiz, kesintiSeridiCiz } from "../app/ilgiliKesinti.js";
import { anaSecimCiz, evIsCiz } from "../app/kisayollar.js";
import { SATIR_SINIRI, yakinSatirlar, panoBasHTML, panoHTML } from "./ana/pano.js";
import { tarifeVarislari } from "../core/scheduledArrivals.js";
import { veriEtiketiHTML, veriEtiketiMetni } from "../ui/dataLabel.js";
import { locationParams } from "../app/deepLink.js";
import { Bridge } from "../core/bridge.js";

export const DEFAULT_HUB = { ad: "Kadıköy", lat: 40.9904, lon: 29.0235, varsayilan: true };

export const HIZLI_SEMTLER = [
  { ad: "Kadıköy", lat: 40.9904, lon: 29.0235 },
  { ad: "Beşiktaş", lat: 41.0422, lon: 29.0067 },
  { ad: "Eminönü", lat: 41.0175, lon: 28.9708 },
  { ad: "Taksim", lat: 41.037, lon: 28.9851 },
  { ad: "Üsküdar", lat: 41.0258, lon: 29.0152 },
  { ad: "Bakırköy", lat: 40.9803, lon: 28.8723 },
  { ad: "Mecidiyeköy", lat: 41.0669, lon: 28.9958 },
];

const TAKSIM = HIZLI_SEMTLER.find(({ ad }) => ad === "Taksim");

export function otobusSatiriHTML(hat, x) {
  const bus = x?.bus || {};
  const eta = x?.t || null;
  const kapino = bus.kapino || "";
  const key = `${hat}/${kapino}`;
  const isScheduled = Boolean(x?.scheduled || x?.tarife || x?.kaynak === "tarife" || eta?.kaynak === "tarife");
  const fallbackAgeSec = eta?.sonGuncellemeSn != null ? eta.sonGuncellemeSn : parseGpsAgeSec(bus.zaman);
  const validMs = isScheduled ? null : parseGpsTimestampMs(bus.zaman);
  const info = describeEtaTrust(eta, {
    scheduled: isScheduled,
    fallbackAgeSec,
    saatStr: x?.saatStr || "",
  });

  const stopLabel =
    eta && Number.isFinite(eta.durakSayisi)
      ? eta.durakSayisi === 0
        ? t("eta.stopNext")
        : t("eta.stopsAway", { n: eta.durakSayisi })
      : info.isScheduled
      ? t("eta.sourceSchedule")
      : t("eta.dataMissing");

  // Canlı bilgisi durum sütununda ("canlı" + yayın ikonu) durur; rozet satırı onu tekrarlamaz.
  const badgesHTML = renderTrustBadgesHTML(info, { compact: true, showLive: false });
  const gpsAgeHTML = renderGpsAgeHTML(info, { prefix: true, liveMs: validMs });
  const hasTrafficImpact = Boolean(
    !info.isScheduled &&
      !info.isStale &&
      !info.isOffRoute &&
      !info.isMissing &&
      ((Number.isFinite(eta?.trafikEtkisiDk) && eta.trafikEtkisiDk > 0) ||
        (Number.isFinite(eta?.kazaEtkisiDk) && eta.kazaEtkisiDk > 0) ||
        eta?.trafficFactored)
  );

  const metaParts = [];
  if (eta && Number.isFinite(eta.metre)) {
    metaParts.push(`<span>${esc(t("eta.distanceAway", { m: metre(eta.metre) }))}</span>`);
  }
  if (kapino) metaParts.push(`<span>${esc(kapino)}</span>`);
  if (gpsAgeHTML) metaParts.push(gpsAgeHTML);
  if (hasTrafficImpact) metaParts.push(`<span>${esc(t("eta.trafficFactored"))}</span>`);
  const metaHTML = metaParts.join('<span aria-hidden="true">·</span>');

  const liveAttrs =
    info.canSurgicalUpdate && kapino && info.dakika != null
      ? ` data-live-eta="${esc(key)}" data-live-dk="${info.dakika}"`
      : "";
  const rowCls = info.rowClass ? ` ${info.rowClass}` : "";
  // Araç bilinirken satır haritada aracı odaklar: gerçek <button>; değilse düz satır.
  const tag = kapino ? "button" : "div";
  const dataOdakla = kapino ? ` type="button" data-odakla="${esc(key)}"` : "";

  return `
    <${tag} class="kart satir tik eta-satir nearby-dep${rowCls}"${dataOdakla}>
      <span class="kart-sol">
        <span class="bas">
          <span>${esc(stopLabel)}</span>
          ${badgesHTML}
        </span>
        ${metaHTML ? `<span class="alt">${metaHTML}</span>` : ""}
      </span>
      ${etaStatusHTML(info, x?.saatStr || "")}
      <span class="kart-sag nearby-mn${info.isLive ? " is-live" : ""}"${liveAttrs}>${etaMinuteHTML(info)}</span>
    </${tag}>`;
}

/** Yayın ikonu (canlı veri); ikon setinde karşılığı yok, FINAL.md'deki çizimle aynı. */
const LIVE_ICON =
  '<svg class="ikon nearby-ic" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M8.3 8.3a5.2 5.2 0 0 0 0 7.4M15.7 8.3a5.2 5.2 0 0 1 0 7.4M5.4 5.4a9.3 9.3 0 0 0 0 13.2M18.6 5.4a9.3 9.3 0 0 1 0 13.2"/></svg>';

/** Durum sütunu: canlı → yayın ikonu + "canlı"; tarife → saat ikonu + kalkış saati. */
function etaStatusHTML(info, saatStr) {
  if (info.isLive) {
    return `<span class="nearby-st is-live">${LIVE_ICON}<span class="canli">${esc(t("common.live"))}</span></span>`;
  }
  if (info.isScheduled && saatStr) {
    return `<span class="nearby-st is-sched">${iconSvg("clock", 16)}<span>${esc(saatStr)}</span></span>`;
  }
  if (info.isSimulated) {
    // Rozet ("Tahmini") metni taşır; aralık ("~44–57 dk") geniş olduğundan sütun boş kalır.
    return `<span class="nearby-st is-sim" title="${esc(info.notice)}"><span class="sr-only">${esc(t("eta.simShort"))}</span></span>`;
  }
  return `<span class="nearby-st" aria-hidden="true"></span>`;
}

/** Sağdaki sabit dakika sütunu: "4 dk" → iri rakam + küçük birim; diğer metinler olduğu gibi. */
function etaMinuteHTML(info) {
  const text = String(info.pillText ?? "–");
  const titleAttr = info.notice ? ` title="${esc(info.notice)}"` : "";
  // Tahmin aralığı "~6–10 dk": aralık iri, birim küçük.
  const r = /^(~?)(\d+[–-]\d+)\s*(\D+)$/.exec(text);
  if (r) return `<span class="${esc(info.pillClass)}"${titleAttr}>${esc(r[1])}<b>${esc(r[2])}</b> <small>${esc(r[3])}</small></span>`;
  const m = /^(\D*?)(\d+)\s*(\D*)$/.exec(text);
  const inner = m && m[3]
    ? `${esc(m[1])}<b>${esc(m[2])}</b> <small>${esc(m[3])}</small>`
    : `<span class="nearby-mn-text">${esc(text)}</span>`;
  return `<span class="${esc(info.pillClass)}"${titleAttr}>${inner}</span>`;
}

// Kaynak son durağı BÜYÜK HARFLE verirse okunur yazılır; karışık yazılmış ada dokunulmaz.
const hedefAdi = (ad) => (ad && ad === ad.toLocaleUpperCase("tr") ? bas(ad) : ad || "");

/** Kuş uçuşu mesafeden yürüme süresi: rota motoruyla aynı varsayım (80 m/dk, 1,25 sapma). */
const WALK_M_PER_MIN = 80;
const WALK_DETOUR = 1.25;
/** Bundan uzağa yürünmez: yalnız uzaklık yazılır. */
const WALK_MAX_M = 3000;
export function walkMinutes(m) {
  return Number.isFinite(m) && m >= 0 ? Math.max(1, Math.round((m * WALK_DETOUR) / WALK_M_PER_MIN)) : null;
}

// Semt/alan aramasında mesafeler kullanıcıdan değil alan merkezinden ölçülür: "0 m · 1 dk yürüme"
// yerine "Merkeze 120 m" yazılır. Konum modunda birkaç metre "Hemen burada" olur.
let mesafeMerkezden = false;
export function distanceWalkText(m) {
  if (!Number.isFinite(m)) return "";
  if (mesafeMerkezden) return t("nearby.distFromCenter", { m: metre(m) });
  if (m < 15) return t("nearby.rightHere");
  if (m > WALK_MAX_M) return metre(m);
  return t("nearby.distWalk", { m: metre(m), min: walkMinutes(m) });
}

/** Konum izni reddi (GeolocationPositionError.PERMISSION_DENIED ya da Capacitor mesajı). */
export function isPermissionDenied(err) {
  return err?.code === 1 || /denied|permission|izin/i.test(String(err?.message || ""));
}

/** Aynı adlı durakların tek satırda birleştiği yarıçap (m). */
const STOP_GROUP_RADIUS_M = 60;

function nearbyModeIcon(tur) {
  return tur === "vapur"
    ? "vapur"
    : tur === "marmaray"
    ? "marmaray"
    : tur === "tram"
    ? "tram"
    : tur === "rayli"
    ? "metro"
    : tur === "minibus"
    ? "otobus"
    : "busStop";
}

/** Duraktan geçen kapalı hatlar için "T3 kapalı" hapları (shared/lineClosures.js). */
function closedPillsHTML(stops) {
  const codes = [...new Set(stops.flatMap((st) => closedLinesForStop(st).map((c) => c.hat)))];
  return codes.map((line) => String(statusPill({ kind: "hata", text: t("line.closedPill", { line }) }))).join(" ");
}

/**
 * Durak satırındaki en yakın varışlar ve geçen diğer hatların sayısı: yalnız önbellekten (açılmış durak panosu ya da haritada
 * zaten çekilmiş konumlar). Veri yoksa boş döner; kaynak her zaman etiketlenir.
 */
export function nearbyEtaHTML(rows, hatSayisi = 0) {
  if (!rows?.length) return "";
  const karisik = new Set(rows.flatMap((r) => (r.sonra ? [r.kaynak, r.sonra.kaynak] : [r.kaynak]))).size > 1;
  const parca = rows.map((r) => {
    const aria = t("nearby.etaAria", { hat: r.hat, dk: r.dk, kaynak: veriEtiketiMetni(r) }) + (r.son ? `, ${t("nearby.lastService")}` : "")
      + (r.sonra ? `; ${t("nearby.etaAria", { hat: r.hat, dk: r.sonra.dk, kaynak: veriEtiketiMetni(r.sonra) })}` : "");
    return `<span class="nearby-eta" aria-label="${esc(aria)}"><span class="rozet" style="${accessibleBadgeStyle(renkKod(r.hat))}" aria-hidden="true">${esc(r.hat)}</span><span aria-hidden="true">${r.dk > 0 ? `<b>${r.tahmini ? "~" : ""}${esc(String(r.dk))}</b> ${esc(t("unit.minShort"))}` : `<b>${esc(t("common.now"))}</b>`}</span>${r.son ? `<b class="nearby-eta-son">${esc(t("nearby.lastService"))}</b>` : ""}${karisik ? `<span aria-hidden="true">${veriEtiketiHTML(r)}</span>` : ""}${r.sonra ? `<span aria-hidden="true">· ${esc(String(r.sonra.dk))} ${esc(t("unit.minShort"))} ${veriEtiketiHTML(r.sonra)}</span>` : ""}</span>`;
  });
  const enYeni = rows.filter((r) => r.kaynak === "canli").sort((a, b) => a.yasSn - b.yasSn)[0] || rows[0];
  return `<span class="nearby-stop-eta">${parca.join("")}${hatSayisi > rows.length ? `<span class="nearby-eta-fazla">${esc(t("nearby.moreLines", { n: hatSayisi - rows.length }))}</span>` : ""}${karisik ? "" : `<span aria-hidden="true">${veriEtiketiHTML(enYeni)}</span>`}</span>`;
}

/** Tek durak satırı (durak başlığı düzeni): mod dairesi + ad + "180 m · 3 dk yürüme". */
function nearbyStopRowHTML(d, idx, extraClass = "") {
  const dirLabel = formatStopDirection(d);
  const dist = distanceWalkText(d.m);
  const closed = closedPillsHTML([d]);
  const eta = nearbyEtaHTML(varisOku(d, Date.now(), 3), new Set(d.hatlar || []).size);
  return `
            <button type="button" class="kart satir tik nearby-stop${extraClass}" data-yakin-durak="${idx}" data-mode="${esc(d.tur)}">
              <span class="nearby-mode" aria-hidden="true">${iconSvg(nearbyModeIcon(d.tur), 17)}</span>
              <span class="kart-sol">
                <span class="bas"><span class="nearby-stop-ad">${esc(d.ad)}</span>${dist ? `<span class="nearby-stop-dist">${esc(dist)}</span>` : ""}</span>
                ${dirLabel ? `<span class="stop-dir"><span class="stop-dir-arrow" aria-hidden="true">→</span><span>${esc(dirLabel)}</span></span>` : ""}
                ${d.hat && !eta && ["rayli", "tram"].includes(d.tur)
                  ? `<span class="nearby-stop-hat"><span class="rozet" style="${accessibleBadgeStyle(d.renk)}">${esc(d.hat)}</span></span>`
                  : d.alt && !eta ? `<span class="alt">${esc(d.alt)}</span>` : ""}
                ${eta}
                ${closed ? `<span class="nearby-stop-closed">${closed}</span>` : ""}
              </span>
              <span class="kart-sag">${iconSvg("chevronRight", 16)}</span>
            </button>`;
}

// Açık durak grupları yeniden çizimde açık kalır (varış satırı gelince grup kapanmasın).
const acikGruplar = new Set();
if (typeof document !== "undefined" && typeof Element !== "undefined") {
  document.addEventListener("toggle", (e) => {
    const el = e.target;
    if (!(el instanceof Element) || !el.matches("details.durak-grup")) return;
    const key = el.getAttribute("data-durak-grup");
    if (!key) return;
    if (el.open) acikGruplar.add(key);
    else acikGruplar.delete(key);
  }, true);
}

/** "toggle" olayı gecikmeli gelir: çizimden hemen önce ekrandaki gerçek açık/kapalı durum okunur. */
function acikGruplariOku() {
  if (typeof document === "undefined" || !document.querySelectorAll) return;
  for (const el of document.querySelectorAll("details.durak-grup[data-durak-grup]")) {
    if (el.open) acikGruplar.add(el.getAttribute("data-durak-grup"));
    else acikGruplar.delete(el.getAttribute("data-durak-grup"));
  }
}

/**
 * Aynı adlı yakın duraklar: tek özet satırı, dokununca yön/tür seçenekleri açılır.
 * Doğal <details>/<summary> klavye ve ekran okuyucuyla açılıp kapanır.
 */
function nearbyStopGroupHTML(g) {
  const modes = [...new Set(g.modes)];
  const dirs = [...new Set(g.members.map(({ stop }) => formatStopDirection(stop)).filter(Boolean))];
  const alts = [...new Set(g.members.map(({ stop }) => stop.alt).filter(Boolean))];
  const dist = distanceWalkText(g.minM);
  const closed = closedPillsHTML(g.members.map(({ stop }) => stop));
  const now = Date.now();
  const etaRows = g.members
    .flatMap(({ stop }) => varisOku(stop, now, 3))
    .sort((a, b) => a.dk - b.dk)
    .filter((r, i, l) => l.findIndex((x) => x.hat === r.hat) === i)
    .slice(0, 3);
  const eta = nearbyEtaHTML(etaRows, new Set(g.members.flatMap(({ stop }) => stop.hatlar || [])).size);
  return `
            <details class="durak-grup" data-durak-grup="${esc(g.key)}"${acikGruplar.has(g.key) ? " open" : ""}>
              <summary class="kart satir tik nearby-stop" data-mode="${esc(modes[0] || "")}">
                <span class="nearby-mode" aria-hidden="true">${iconSvg(nearbyModeIcon(modes[0]), 17)}</span>
                <span class="kart-sol">
                  <span class="bas"><span class="nearby-stop-ad">${esc(g.ad)}</span>${dist ? `<span class="nearby-stop-dist">${esc(dist)}</span>` : ""}</span>
                  ${dirs.length ? `<span class="stop-dir"><span class="stop-dir-arrow" aria-hidden="true">→</span><span>${esc(dirs.slice(0, 2).join(" · "))}${dirs.length > 2 ? " …" : ""}</span></span>` : ""}
                  ${eta ? "" : `<span class="alt">${esc(t("nearby.groupStops", { n: g.members.length }))}${alts.length ? ` · ${esc(alts.slice(0, 2).join(" · "))}` : ""}</span>`}
                  ${eta}
                  ${closed ? `<span class="nearby-stop-closed">${closed}</span>` : ""}
                </span>
                <span class="kart-sag"><span class="durak-grup-ok" aria-hidden="true">${iconSvg("chevronRight", 16)}</span></span>
              </summary>
              <div class="liste durak-grup-secenekler">${g.members.map(({ stop, index }) => nearbyStopRowHTML(stop, index, " durak-grup-uye")).join("")}</div>
            </details>`;
}

export function createNearbyView(S, mc, callbacks) {
  bindKeyboardActivators();
  const evde = () => ["yakin", "duraklar"].includes(callbacks.sayfa()?.tur);
  let gpsPending = false;
  let shortcutHandled = false;
  let corridorCache = { data: null, incidents: [], ts: 0 };
  const currentStopTracker = createCurrentStopTracker();

  function handleManifestShortcut() {
    if (shortcutHandled || typeof window === "undefined") return false;
    shortcutHandled = true;
    try {
      const tab = new URLSearchParams(window.location.search).get("tab") || new URLSearchParams(locationParams(window.location)).get("tab");
      if (tab && ["duraklar", "rota", "hatlar", "otobus", "rayli", "vapur", "kesinti"].includes(tab) && callbacks.sekmeAc) {
        queueMicrotask(() => callbacks.sekmeAc(tab));
        return true;
      }
    } catch {
      // ignore URL parsing errors
    }
    return false;
  }

  // Web'de konum izni sayfa açılırken sorulmaz: izin daha önce verilmişse konum arka planda alınır,
  // verilmemişse ilk istem kullanıcı Yakınımda'ya (ya da konum düğmesine) bastığında çıkar. Yerel
  // uygulamada davranış değişmedi.
  let konumIstendi = false;
  if (typeof document !== "undefined") {
    document.addEventListener("click", (e) => {
      if (!e.target?.closest?.('#sekmeler button:is([data-sekme="yakin"], [data-sekme="duraklar"])')) return;
      konumIstendi = true;
      triggerBackgroundGps();
    });
  }
  async function konumSorulabilir() {
    if (konumIstendi || Bridge.runtime === "capacitor") return true;
    try {
      return (await navigator.permissions?.query?.({ name: "geolocation" }))?.state === "granted";
    } catch {
      return false;
    }
  }

  async function triggerBackgroundGps() {
    if (gpsPending || S.ben || S.semt || S.kesifBolge || S.konumReddedildi) return;
    gpsPending = true;
    if (!(await konumSorulabilir())) {
      gpsPending = false;
      return;
    }
    mc.benimKonum(false)
      .then((pos) => {
        if (pos && !S.semt && !S.kesifBolge && evde()) {
          callbacks.ciz(true);
        }
      })
      .catch((err) => {
        // İzin reddi: bir kez uyarı göster, kullanıcı istemeden yeniden sorma.
        if (isPermissionDenied(err)) {
          S.konumReddedildi = true;
          if (evde()) callbacks.ciz(false);
        }
      })
      .finally(() => {
        gpsPending = false;
      });
  }

  // Ev/İş yolculuk süresi: rota motoru arka planda (çalışanda) hesaplar, tarifeye göredir.
  const YOL_SURE_MS = 5 * 60_000;
  const YOL_SURE_M = 300;
  const YOL_EN_AZ_M = 600;
  const yolSureleri = new Map();
  let yolSureSirasi = null;

  /** Kayıt hâlâ geçerliyse (5 dk, 300 m, çıkış saati geçmemiş) { dk, cikisMs }, değilse null. */
  function yolSuresiOku(type, now = Date.now()) {
    const place = S.savedPlaces?.[type];
    const e = yolSureleri.get(type);
    if (!e || !place || !S.ben || e.hedef !== `${place.lat},${place.lon}`) return null;
    if (now - e.at > YOL_SURE_MS || Core.mesafe(e.ben, S.ben) > YOL_SURE_M) return null;
    return e;
  }

  const yolSuresiMetni = (e) => {
    const cikis = Zaman.saatDakika(new Date(e.cikisMs));
    return e.cikisMs <= Date.now() + 60_000
      ? t("places.tripNow", { dk: e.dk })
      : t("places.tripLeave", { dk: e.dk, saat: cikis, ek: getLang() === "tr" ? saatEki(cikis) : "" });
  };

  /** Eksik süreleri sırayla hesaplar ve yalnız ilgili kartın ikinci satırını günceller (liste çizilmez). */
  function yolSureleriniHesapla() {
    if (yolSureSirasi || typeof document === "undefined" || document.hidden || !callbacks.yolSuresi || !S.ben) return;
    const eksik = ["ev", "is"].filter((type) => {
      const p = S.savedPlaces?.[type];
      return Core.gecerliKonum(p) && Core.mesafe(p, S.ben) > YOL_EN_AZ_M && !yolSuresiOku(type);
    });
    if (!eksik.length) return;
    yolSureSirasi = (async () => {
      for (const type of eksik) {
        const p = S.savedPlaces[type];
        const ben = { lat: S.ben.lat, lon: S.ben.lon };
        const r = await callbacks.yolSuresi(ben, { lat: p.lat, lon: p.lon, ad: p.ad }).catch(() => null);
        if (!r) continue;
        const e = { ...r, ben, hedef: `${p.lat},${p.lon}`, at: Date.now() };
        yolSureleri.set(type, e);
        evIsYaz();
      }
    })().finally(() => { yolSureSirasi = null; });
  }

  /** Ev/İş düğmeleri (#evIs): hesaplanan yol süresi varsa dakika ve çıkış saati, yoksa yer adı. */
  function evIsYaz() {
    evIsCiz(["ev", "is"].map((type) => {
      const place = S.savedPlaces?.[type];
      const sure = yolSuresiOku(type);
      return { type, var: Boolean(place), ad: place?.ad || "", dk: sure?.dk ?? null, metin: sure ? yolSuresiMetni(sure) : "" };
    }));
  }

  function buildSmartSuggestionHTML(ti) {
    const hour = new Date().getHours();
    const ev = S.savedPlaces?.ev;
    const is = S.savedPlaces?.is;
    const items = [];

    if (hour >= 6 && hour < 12 && is) {
      items.push(`
        <button type="button" class="u-bg-accent-soft kart satir tik" data-akilli-rota="is">
          <span class="kart-sol">
            <span class="bas">${iconSvg("work", 15)} <span>${esc(t("nearby.goToWork"))} · ${esc(is.ad)}</span></span>
            <span class="alt">${esc(t("nearby.smartMorning", { ad: is.ad }))}</span>
          </span>
          <span class="kart-sag">${iconSvg("chevronRight", 16)}</span>
        </button>`);
    } else if (hour >= 16 && hour < 23 && ev) {
      items.push(`
        <button type="button" class="u-bg-accent-soft kart satir tik" data-akilli-rota="ev">
          <span class="kart-sol">
            <span class="bas">${iconSvg("home", 15)} <span>${esc(t("nearby.goToHome"))} · ${esc(ev.ad)}</span></span>
            <span class="alt">${esc(t("nearby.smartEvening", { ad: ev.ad }))}</span>
          </span>
          <span class="kart-sag">${iconSvg("chevronRight", 16)}</span>
        </button>`);
    }

    if (ti != null && ti >= 65) {
      items.push(`
        <div class="uyari-banner">
          <span>${iconSvg("alert", 15)} ${esc(t("nearby.heavyTrafficTip", { ti: Math.round(ti) }))}</span>
          <span class="u-flex u-gap-6">
            <button type="button" class="btn kucuk" data-sekme="rayli">${iconSvg("metro", 13)} ${esc(t("nav.rayli"))}</button>
            <button type="button" class="btn kucuk" data-sekme="vapur">${iconSvg("vapur", 13)} ${esc(t("nav.vapur"))}</button>
          </span>
        </div>`);
    }

    if (!items.length) return "";
    return `<div class="baslik-satir"><h2>${esc(t("nearby.smartTitle"))}</h2></div>${items.join("")}`;
  }

  function buildFolderTagsHTML(matchedFolders) {
    if (!matchedFolders.length) return "";
    return `<span class="klasor-etiketler">${matchedFolders
      .map((folder) => `<span class="klasor-etiket">${iconSvg("folder", 11)} ${esc(folder.name)}</span>`)
      .join("")}</span>`;
  }

  function buildFolderFilterHTML(folders, activeFolder) {
    if (!folders.length) return "";
    return `
      <div class="cip-satir" role="group" aria-label="${esc(t("favorites.folderFilterAria"))}">
        <button type="button" class="cip ${!activeFolder ? "aktif" : ""}" data-fav-klasor="" aria-pressed="${!activeFolder ? "true" : "false"}">${esc(t("common.all"))}</button>
        ${folders
          .map((folder) => {
            const active = activeFolder?.id === folder.id;
            const total = folder.lines.length + folder.stops.length;
            return `<button type="button" class="cip ${active ? "aktif" : ""}" data-fav-klasor="${esc(folder.id)}" aria-pressed="${active ? "true" : "false"}">${iconSvg("folder", 13)} ${esc(folder.name)} (${total})</button>`;
          })
          .join("")}
        <button type="button" class="cip" data-klasor-yonet="">${iconSvg("plus", 13)} ${esc(t("favorites.folders"))}</button>
      </div>`;
  }

  function buildFavoriteStopsHTML(folders, activeFolder) {
    const favStops = S.favoriDuraklar || [];
    if (!favStops.length) return { html: "", count: 0 };
    const visibleStops = favStops
      .map((st, idx) => ({ st, idx, id: favoriteStopId(st) }))
      .filter(({ id }) => !activeFolder || (id && activeFolder.stops.includes(id)));

    const filterHTML = buildFolderFilterHTML(folders, activeFolder);
    if (!visibleStops.length && activeFolder) {
      return {
        html: filterHTML,
        count: 0,
      };
    }

    return {
      count: visibleStops.length,
      html: `
      <div class="baslik-satir">
        <h2>${esc(t("nearby.favStops"))}</h2>
        <span class="u-flex u-items-center u-gap-8">
          <span class="soluk">${visibleStops.length}</span>
          ${!folders.length ? `<button type="button" class="btn kucuk" data-klasor-yonet="">${iconSvg("folder", 13)} ${esc(t("favorites.folders"))}</button>` : ""}
        </span>
      </div>
      ${filterHTML}
      <div class="liste">
        ${visibleStops
          .map(({ st, idx, id }) => {
            const tags = !activeFolder && id ? buildFolderTagsHTML(folders.filter((f) => f.stops.includes(id))) : "";
            const dirLabel = formatStopDirection(getDirectionForStop(st, S) || st);
            return `
          <button type="button" class="kart satir tik" data-fav-durak="${idx}">
            <span class="kart-sol">
              <span class="bas">${iconSvg("starFill", 14)} <span>${esc(bas(st.ad || t("common.stop")))}</span></span>
              ${dirLabel ? `<span class="stop-dir"><span class="stop-dir-arrow" aria-hidden="true">→</span><span>${esc(dirLabel)}</span></span>` : ""}
              <span class="alt">${st.kod ? esc(t("common.stopCode", { kod: st.kod })) : esc(t("modal.stopBoard"))}</span>
              ${tags}
            </span>
            <span class="kart-sag">${iconSvg("chevronRight", 16)}</span>
          </button>`;
          })
          .join("")}
      </div>`,
    };
  }

  function buildCorridorsHTML(corridors, incidents) {
    const list = Array.isArray(corridors) ? corridors : [];
    const incList = Array.isArray(incidents)
      ? incidents.filter((inc) => String(inc?.title || inc?.road || inc?.description || "").trim()).slice(0, 3)
      : [];
    if (!list.length && !incList.length) return "";
    // Her şey akıcıyken bölüm gösterilmez; yalnız yoğunluk (seviye 3+) ya da olay varsa çıkar.
    if (!incList.length && !list.some((c) => (c.level ?? 1) >= 3)) return "";

    const badgeCls = (level) => (level >= 4 ? "hata" : level === 3 ? "uyari" : "iyi");
    const levelLabel = (level) =>
      level >= 4 ? t("traffic.severe") : level === 3 ? t("traffic.heavy") : level === 2 ? t("traffic.moderate") : t("traffic.smooth");

    return `
      <div class="baslik-satir"><h2>${esc(t("traffic.corridorsTitle"))}</h2></div>
      <div class="kart">
        ${list
          .slice(0, 5)
          .map(
            (c) => `
          <div class="saglik-satir">
            <span class="u-semibold">${esc(c.name || c.ad || "")}</span>
            <span class="u-flex u-items-center u-gap-6">
              ${c.speedKmh != null ? `<span class="alt">${Math.round(c.speedKmh)} ${esc(t("unit.kmh"))}</span>` : ""}
              <span class="durum-rozet ${badgeCls(c.level ?? 1)}">${esc(levelLabel(c.level ?? 1))}</span>
            </span>
          </div>`
          )
          .join("")}
        ${
          incList.length
            ? `<div class="u-mt-8 u-bold alt">${esc(t("traffic.incidentsTitle"))}</div>` +
              incList
                .map(
                  (inc) => `
                <div class="u-mt-4 alt">
                  ${iconSvg("alert", 13)} <span>${esc(inc.title || inc.road || inc.description || "")}</span>
                </div>`
                )
                .join("")
            : ""
        }
      </div>`;
  }

  // Kamera, tamamlanan ilk çizimde ve referans noktası değişince (varsayılan → GPS) oturtulur.
  // Konum hatası ilk çizimi yarıda kesip yeni çizim başlattığında kamera hiç ayarlanmıyordu.
  let kameraRef = null;

  // Durak panosu yeni varış yazınca liste, pano kapandıktan sonra bir kez yeniden çizilir
  // (yalnız bellekteki veriyle; yeni istek yok).
  let varisZaman = null;
  // Liste kendi türettiği kaydı yazarken yeniden çizim istemez (açık grup kapanmasın, döngü olmasın).
  let kendiYazim = false;
  const panoAcik = () => {
    const m = typeof document !== "undefined" ? document.querySelector("#altModal") : null;
    return Boolean(m && !m.hidden);
  };
  varisDinle(() => {
    if (kendiYazim) return;
    clearTimeout(varisZaman);
    let deneme = 0;
    const dene = () => {
      if (!evde()) return;
      if (panoAcik() && deneme++ < 300) {
        varisZaman = setTimeout(dene, 1000);
        return;
      }
      callbacks.ciz(false);
    };
    varisZaman = setTimeout(dene, 800);
  });

  /**
   * Haritada zaten çekilmiş hat konumlarından (S.hatVeri, en çok 90 sn) durak varışı türetir ve
   * önbelleğe yazar. Hiç istek atmaz; simülasyon tahminleri canlı sayılmadığı için alınmaz.
   */
  function haritadanVarisTuret(stops) {
    const now = Date.now();
    for (const d of stops || []) {
      if (!d?.kod || !d.hatlar?.length || varisHatlari(d, "canli", now).size) continue;
      const rows = [];
      for (const hat of d.hatlar) {
        const v = S.hatVeri?.[hat];
        if (!v?.duraklar || !Array.isArray(v.otobusler) || !v.zaman || now - v.zaman > 90_000) continue;
        for (const [yon, liste] of Object.entries(v.duraklar)) {
          const i = (liste || []).findIndex((x) => String(x.kod) === String(d.kod));
          if (i < 0) continue;
          const hedef = bas(liste.at(-1)?.ad || "");
          for (const g of (mc.yaklasanOtobusler?.(hat, yon, i, v.otobusler) || []).slice(0, 2)) {
            const dk = g?.t?.dakika;
            if (!Number.isFinite(dk) || ["SIMULATED", "STALE", "OFF_ROUTE"].includes(g.t.durumKod) || g.t.dakikaGuvenilmez) continue;
            const yas = Number.isFinite(g.t.sonGuncellemeSn) ? g.t.sonGuncellemeSn : Math.round((now - v.zaman) / 1000);
            rows.push({ hat, hedef, dk: Math.round(dk), kaynak: "canli", veriMs: now - yas * 1000 });
          }
        }
      }
      if (rows.length) {
        kendiYazim = true;
        try {
          varisKaydet(d, rows, now, { koru: "tarife" });
        } finally {
          kendiYazim = false;
        }
      }
    }
  }

  /**
   * En yakın otobüs duraklarının yayınlanmış kalkışları (Transitous): durak panosuyla aynı kaynak, iki ekran
   * farklı saat göstermez. En çok 4 durak, durak başına 5 dakikada bir; İETT bütçesini kullanmaz.
   */
  const YAYIN_DURAK = 4;
  const YAYIN_MS = 5 * 60_000;
  const yayinZamani = new Map();
  let yayinSuruyor = false;
  async function yayindanVarisAl(stops, ref) {
    if (yayinSuruyor || !ref || typeof document === "undefined" || document.hidden) return;
    if (typeof API.transitous?.durakSaatleri !== "function" || typeof API.transitous.yakinDuraklar !== "function") return;
    const now = Date.now();
    const hedef = (stops || []).filter((d) => d?.kod && d.hatlar?.length).slice(0, YAYIN_DURAK)
      .filter((d) => now - (yayinZamani.get(String(d.kod)) ?? 0) > YAYIN_MS);
    if (!hedef.length) return;
    yayinSuruyor = true;
    for (const d of hedef) yayinZamani.set(String(d.kod), now);
    let yazildi = false;
    try {
      const uzak = Math.max(...hedef.map((d) => Core.mesafe(ref, d)));
      const yakin = await API.transitous.yakinDuraklar(ref.lat, ref.lon, Math.min(900, uzak + 60));
      await Promise.all(hedef.map(async (d) => {
        const es = yakin.find((x) => String(x.kod) === String(d.kod));
        if (!es?.stopId) return;
        const saatler = await API.transitous.durakSaatleri(es.stopId).catch(() => []);
        const at = Date.now();
        const rows = saatler
          .filter((x) => x.hat && x.mod !== "FERRY" && !lineClosure(x.hat))
          .map((x) => ({ hat: x.hat, hedef: hedefAdi(x.yon), dk: Math.round((Date.parse(x.kalkisISO) - at) / 60_000), kaynak: "tarife" }))
          .filter((x) => x.dk >= 0 && x.dk <= 90);
        if (!rows.length) return;
        kendiYazim = true;
        try {
          varisKaydet(d, rows, at, { koru: "canli" });
          yazildi = true;
        } finally {
          kendiYazim = false;
        }
      }));
    } catch {
      // Kaynak yoksa gömülü tarifeden gelen tahmin kalır.
    } finally {
      yayinSuruyor = false;
    }
    if (yazildi && evde() && !panoAcik()) callbacks.ciz(false);
  }

  /**
   * En yakın iki metro/tramvay istasyonunun Metro İstanbul sefer saatleri; istasyon başına 10 dakikada bir.
   * Kapalı hat ve saati henüz yayımlanmayan istasyon (M12) atlanır.
   */
  const RAYLI_ISTASYON = 2;
  const RAYLI_MS = 10 * 60_000;
  let rayliSuruyor = false;
  async function rayliVarisAl(stops) {
    if (rayliSuruyor || typeof document === "undefined" || document.hidden || typeof API.metro?.saatler !== "function") return;
    const now = Date.now();
    const hedef = (stops || [])
      .filter((d) => d.hatId != null && d.id != null && !lineClosure(d.hat) && !tarifesizIstasyon(d.id))
      .slice(0, RAYLI_ISTASYON)
      .filter((d) => now - (yayinZamani.get(d.stopId) ?? 0) > RAYLI_MS);
    if (!hedef.length) return;
    rayliSuruyor = true;
    for (const d of hedef) yayinZamani.set(d.stopId, now);
    let yazildi = false;
    await Promise.all(hedef.map(async (d) => {
      try {
        const yonler = await API.metro.yonler(d.hatId);
        const tablolar = await Promise.all(yonler.map((y) => API.metro.saatler(d.id, d.hatId, y.id).catch(() => null)));
        const simdi = Zaman.simdi();
        const rows = tablolar.flatMap((x) => (x?.saatler || []).map(Zaman.dk)
          .filter((dk) => dk != null && dk >= simdi && dk - simdi <= 90)
          .map((dk) => ({ hat: d.hat, hedef: hedefAdi(yonHedefTemizle(x.hedef)), dk: dk - simdi, kaynak: "tarife" })));
        if (!tablolar.some(Boolean)) throw new Error("metro saatleri alınamadı");
        if (!rows.length) return;
        kendiYazim = true;
        try {
          varisKaydet(d, rows);
          yazildi = true;
        } finally {
          kendiYazim = false;
        }
      } catch {
        // Saat gelmezse satır yalnız hat rozetiyle kalır; bir dakika sonra yeniden denenir.
        yayinZamani.set(d.stopId, now - RAYLI_MS + 60_000);
      }
    }));
    rayliSuruyor = false;
    if (yazildi && evde() && !panoAcik()) callbacks.ciz(false);
  }

  /**
   * Varışı bilinmeyen duraklara ve yalnız canlı aracı bilinen hatlara gömülü İETT tarifesinden dakika yazar
   * ("tarifeye göre" etiketli): uzaktaki canlı araç daha erken tarife kalkışını gizlemesin.
   * İstek atmaz: dosyalar uygulamayla gelir ve ilk çizimin bütçesi içinde okunur (render).
   */
  let tarifeVeri = null;
  async function tarifeYukle() {
    if (tarifeVeri) return;
    const [ag, sefer] = await Promise.all([API.loadIettAg?.(), API.ag?.sefer?.()]).catch(() => []);
    if (ag?.hatlar && sefer?.hatlar) tarifeVeri = { ag, sefer };
  }
  function tarifedenVarisTuret(stops) {
    if (!tarifeVeri) return;
    const now = Date.now();
    kendiYazim = true;
    try {
      for (const d of stops || []) {
        if (!d?.kod) continue;
        const canli = varisHatlari(d, "canli", now);
        const tarife = varisHatlari(d, "tarife", now);
        const hatlar = canli.size || tarife.size ? [...canli].filter((h) => !tarife.has(h)) : d.hatlar;
        const rows = tarifeVarislari({ ...tarifeVeri, kod: d.kod, hatlar, simdi: Zaman.simdi(), gunTipi: Zaman.gunTipi(), yonBasina: 2 });
        if (rows.length) varisKaydet(d, rows.map((r) => ({ ...r, hedef: bas(r.hedef) })), now, { koru: "hepsi" });
      }
    } finally {
      kendiYazim = false;
    }
  }

  /** Marmaray istasyonunun sıradaki kalkışları uygulamanın kendi tarife hesabından; istek atmaz. */
  function marmarayVarisTuret(stops) {
    const now = Date.now();
    for (const d of stops || []) {
      if (d?.tur !== "marmaray" || !Number.isInteger(d.idx) || varisOku(d, now).length || typeof API.marmaray?.saatler !== "function") continue;
      const simdi = Zaman.simdi();
      const rows = API.marmaray.saatler(d.idx, simdi).flatMap((y) => y.saatler.map(Zaman.dk)
        .filter((dk) => dk != null && dk >= simdi)
        .slice(0, 2)
        .map((dk) => ({ hat: "MR", hedef: yonHedefTemizle(y.hedef).replace(/\s*\(.*\)$/u, ""), dk: dk - simdi, kaynak: "tarife" })));
      kendiYazim = true;
      try {
        if (rows.length) varisKaydet(d, rows, now);
      } finally {
        kendiYazim = false;
      }
    }
  }

  const PANO_DURAK = 6;
  const satirRengi = (stop, hat) => (hat === "MR" ? "var(--mod-marmaray)" : ["rayli", "tram"].includes(stop.tur) && stop.renk ? stop.renk : renkKod(hat));

  /** Yakındaki duraklardan pano: durak (ya da aynı adlı durak grubu) başına en yakın kalkışlar. */
  function panoDuraklari(groups) {
    const now = Date.now();
    const sirali = [...groups].sort((a, b) => a.minM - b.minM);
    const hepsi = sirali.map((g) => g.members
      .flatMap(({ stop, index }) => varisSatirlari(stop, now).map((r) => ({ ...r, stop, index })))
      .sort((a, b) => a.kalkis[0].dk - b.kalkis[0].dk)
      .filter((r, i, l) => l.findIndex((x) => x.hat === r.hat && x.hedef === r.hedef) === i));
    // Durak kartlarında (Harita Öncelikli) her durak kendi satırlarını korur.
    const secilen = document.documentElement?.dataset?.theme === "harita" ? hepsi.map((l) => l.slice(0, SATIR_SINIRI)) : yakinSatirlar(hepsi);
    return sirali.map((g, i) => {
      const uzak = distanceWalkText(g.minM);
      const satirlar = secilen[i]
        .map((r) => ({
          hat: r.hat, hedef: r.hedef, kalkis: r.kalkis, renk: satirRengi(r.stop, r.hat),
          durak: g.ad, uzak, attrs: `data-yakin-durak="${r.index}"`,
        }));
      // Saati bilinmeyen durak uydurma dakika almaz: tek satırda durur, dokununca panosu açılır.
      if (!hepsi[i].length) {
        const { stop, index } = g.members[0];
        const hat = stop.hat || (stop.tur === "vapur" ? t("nav.vapur") : stop.hatlar?.[0]);
        if (hat && !lineClosure(hat)) satirlar.push({ hat, hedef: "", kalkis: [], renk: stop.tur === "vapur" ? "var(--mod-vapur)" : satirRengi(stop, hat), durak: g.ad, uzak, attrs: `data-yakin-durak="${index}"` });
      }
      return { ad: g.ad, uzak, attrs: `data-yakin-durak="${g.members[0].index}"`, satirlar };
    }).filter((d) => d.satirlar.length)
      .sort((a, b) => Number(!a.satirlar[0].kalkis.length) - Number(!b.satirlar[0].kalkis.length))
      .slice(0, PANO_DURAK);
  }

  let bogazOnbellek = null;
  async function bogazHTML(ref) {
    const key = `${ref.lat.toFixed(3)},${ref.lon.toFixed(3)}|${Zaman.simdi()}|${getLang()}`;
    if (bogazOnbellek?.key !== key) {
      const { bogazDuraklari } = await import("./ana/bogaz.js");
      bogazOnbellek = { key, duraklar: await bogazDuraklari(ref, distanceWalkText) };
    }
    const { duraklar } = bogazOnbellek;
    return panoBasHTML() + (duraklar.length ? panoHTML(duraklar) : String(emptyState({ message: t("ana.bogazYok") }))) + `<p class="pano-not alt">${esc(t("ana.bogazNot"))}</p>`;
  }

  // Son açılan hatlar kesinti rozetinde de sayılır; liste cihazda durur (busView yazar).
  async function sonHatlariYukle() {
    if (Array.isArray(S.sonHatlar)) return;
    const kayit = await Promise.resolve(KV.get("sonHatlar")).catch(() => null);
    if (!Array.isArray(S.sonHatlar)) S.sonHatlar = Array.isArray(kayit) ? kayit.filter((k) => typeof k === "string") : [];
  }

  async function render(p, ilk, no) {
    if (handleManifestShortcut()) return null;

    if (ilk) {
      kameraRef = null;
      callbacks.onYukle(t("nearby.title"), false);
      mc.aktifHatlarAyarla(S.favoriler);
    }

    // Non-blocking GPS: fire in background, render immediately with fallback hub
    triggerBackgroundGps();

    const ana = p.tur !== "duraklar";
    void sonHatlariYukle();
    evIsYaz();
    anaSecimCiz(S);
    const remoteArea = S.kesifBolge || S.semt || null;
    const isRemote = Boolean(remoteArea);
    const refPoint = remoteArea || S.ben || DEFAULT_HUB;
    const allFavs = S.favoriler.slice();
    const folders = favoriteFoldersFor(S);
    const activeFolder = S.favKlasor ? folders.find((f) => f.id === S.favKlasor) || null : null;
    const favs = activeFolder ? allFavs.filter((h) => activeFolder.lines.includes(h)) : allFavs;

    // Fetch announcements, corridors/incidents (cached 90s), and favorite lines in parallel
    const duyuruPromise = API.iett.duyurular ? API.iett.duyurular().catch(() => []) : Promise.resolve([]);
    const corridorPromise =
      Date.now() - corridorCache.ts < 90e3 && corridorCache.data
        ? Promise.resolve(corridorCache)
        : Promise.all([
            typeof TrafficEngine?.analyzeCorridors === "function"
              ? Promise.resolve().then(() => TrafficEngine.analyzeCorridors()).catch(() => [])
              : Promise.resolve([]),
            typeof TrafficEngine?.fetchIncidents === "function" ? TrafficEngine.fetchIncidents().catch(() => []) : Promise.resolve([]),
          ]).then(([data, incidents]) => {
            corridorCache = { data, incidents, ts: Date.now() };
            return corridorCache;
          });

    // İlk çizim yavaş ağ verisini (İBB/TKM 20 sn'ye kadar sürebilir) en fazla bütçe kadar bekler;
    // geç gelen veri paneli bir kez yeniden çizer.
    const geciken = () => {
      if (no === callbacks.getCizimNo() && evde()) callbacks.ciz(false);
    };
    const [duyurular, corridorRes, hatalarRaw] = await Promise.all([
      withinBudget(duyuruPromise, FIRST_PAINT_BUDGET_MS, [], geciken),
      withinBudget(corridorPromise, FIRST_PAINT_BUDGET_MS, corridorCache.data ? corridorCache : { data: [], incidents: [] }, geciken),
      withinBudget(isRemote
        ? Promise.resolve([])
        : Promise.all(
            favs.map(async (h) => {
              try {
                await mc.hatHazirla(h);
                // Hatası kayıtlı hat burada yeniden istenmez: canlı yoklama (canliTur) onu Retry-After ve
                // geri çekilmeyle zaten dener. Kullanıcı yenilerse (ilk) bir kez daha denenir.
                if (!S.hatVeri[h].otobusler && (ilk || !S.canliHata?.[h])) {
                  try {
                    const l = await API.iett.konum(h);
                    mc.temizleCanliHata?.(h);
                    mc.konumIsle(h, l);
                  } catch (err) {
                    // Konum listesi boş diziyle doldurulmaz: hata "araç yok" demek değildir ve
                    // S.arac içindeki son başarılı konumlar haritada kalır.
                    mc.kaydetCanliHata?.(h, err);
                  }
                }
                if (no === callbacks.getCizimNo()) mc.aracCiz(h);
                return null;
              } catch (e) {
                return `${h}: ${hataMesaji(e)}`;
              }
            })
          ), FIRST_PAINT_BUDGET_MS, [], geciken),
      tarifeVeri ? null : withinBudget(tarifeYukle(), FIRST_PAINT_BUDGET_MS, null, geciken),
    ]);

    if (no !== callbacks.getCizimNo()) return null;
    const hatalar = hatalarRaw.filter(Boolean);
    const ilgili = ilgiliKesintiler(S, duyurular);
    kesintiRozetiCiz(ilgili.length);
    kesintiSeridiCiz(ilgili);
    const duyuruSet = new Set((duyurular || []).map((d) => String(d.hat || d.HATKODU || "").trim()).filter(Boolean));

    if (ilk) {
      mc.katman.clearLayers();
      mc.durakKatmani.clearLayers();
      const gor = new Set();
      for (const h of favs) {
        for (const l of Object.values(S.hatVeri[h]?.duraklar || {})) {
          for (const d of l) {
            if (gor.has(d.kod)) continue;
            gor.add(d.kod);
            mapGraphics.circleMarker([d.lat, d.lon], {
              radius: 4.5,
              color: S.hatVeri[h].renk,
              weight: 2,
              fillColor: "#fff",
              fillOpacity: 1,
            })
              .bindPopup(() => mc.durakPopup(h, d))
              .addTo(mc.durakKatmani);
          }
        }
      }
      mc.zoomAyarla();
    }

    mc.hedefKatmani.clearLayers();
    const noktalar = [[refPoint.lat, refPoint.lon]];

    // Sade ekran: semt çipleri ve konum satırı yok (arama ve "Konumum" bu işi yapar).
    // Filo radarı (şehirdeki tüm otobüsler) en altta sessiz bir düğmedir.
    const fleetBtn = `<button type="button" class="btn kucuk nearby-fleet ${S.filoRadar ? "birincil" : ""}" data-filo-toggle aria-pressed="${S.filoRadar ? "true" : "false"}">${iconSvg("otobus", 14)} ${esc(S.filoRadar ? t("nearby.fleetOn") : t("nearby.fleetOff"))}${S.filoRadar && mc.getFiloCount() ? ` (${mc.getFiloCount()})` : ""}</button>`;
    let html = "";


    // Konum izni reddedildiyse Yakınımda başlığının hemen altında gösterilir.
    const locationNoticeHTML = !S.ben && !isRemote && S.konumReddedildi && !S.konumHata
      ? String(emptyState({
        message: t("nearby.locationDenied"),
        actions: [button({ label: t("nearby.locationRetry"), size: "kucuk", variant: "birincil", attrs: { "data-konum-iste": "" } })],
      }))
      : "";
    if (S.konumHata) {
      html += `<div class="duyuru hata"><span class="duyuru-ikon">${iconSvg("alert", 18)}</span><span>${esc(S.konumHata)}</span></div>`;
    }
    if (hatalar.length) {
      html += `<div class="duyuru"><span class="duyuru-ikon">${iconSvg("alert", 18)}</span><span>${hatalar.map(esc).join("<br>")}</span></div>`;
    }


    // Smart Commute Suggestion
    const ti = mc.getTrafikIndeks()?.TI ?? null;
    if (ana) html += buildSmartSuggestionHTML(ti);

    // Favorite Stops
    const hasAnyFavStops = Boolean(S.favoriDuraklar?.length);
    const favStopsResult = buildFavoriteStopsHTML(folders, activeFolder);
    if (!ana) html += favStopsResult.html;

    // Nearby or Remote Area Stops & Stations around refPoint (all modes across Istanbul)
    const yakinDuraklar = await collectAreaStops(refPoint, {
      bounds: remoteArea?.kaynak === "harita" ? remoteArea.bounds || null : null,
      radiusM: 1200,
      railRadiusM: 1800,
      limit: 12,
      state: S,
    });

    if (no !== callbacks.getCizimNo()) return null;

    // Evaluate current stop with hysteresis when GPS is active (and not exploring a remote area)
    let currentState;
    if (!S.ben) {
      currentState = currentStopTracker.reset();
    } else if (!isRemote) {
      currentState = currentStopTracker.update(S.ben, yakinDuraklar);
    } else {
      currentState = currentStopTracker.getState();
    }
    S.bulundugumDurak = !isRemote && currentState.status === "at-stop" ? currentState.currentStop : null;
    S.enYakinDurak = !isRemote ? currentState.nearestStop || null : null;
    S.enYakinMesafeM = !isRemote ? currentState.nearestDistanceM ?? null : null;
    renderHomeHeader(S, p.tur, DEFAULT_HUB);

    const gosterilen = yakinDuraklar.slice(0, isRemote ? 12 : 8);
    callbacks.setNearbyCache(gosterilen);
    mesafeMerkezden = Boolean(isRemote);
    // Başlıktaki sayı listedeki satır sayısıdır (aynı adlı yakın duraklar tek satırda toplanır).
    const groups = gosterilen.length ? groupNearbyStops(gosterilen, { maxDistanceM: STOP_GROUP_RADIUS_M }) : [];

    for (const d of gosterilen) {
      noktalar.push([d.lat, d.lon]);
    }

    let yakinHeaderHTML;
    if (isRemote) {
      const areaLabel = remoteArea.ad || t("nearby.thisArea");
      yakinHeaderHTML = `
        <div class="baslik-satir nearby-stops-head">
          <div class="nearby-head-stack">
            <h2>${esc(t("discovery.areaStopsTitle"))}</h2>
            <div class="alt nearby-area-meta">${iconSvg("konum", 13)} <b>${esc(areaLabel)}</b> · ${esc(t("nearby.pointsCount", { n: groups.length }))}</div>
          </div>
          <button type="button" class="btn kucuk" data-semt-temizle>${esc(S.ben ? t("nearby.backToLocation") : t("common.clear"))}</button>
        </div>`;
    } else if (currentState.status === "at-stop" && currentState.currentStop) {
      const cs = currentState.currentStop;
      const csDir = formatStopDirection(getDirectionForStop(cs, S) || cs);
      const headingText = csDir
        ? t("nearby.atStopHeadingDir", { ad: cs.ad, dir: csDir })
        : t("nearby.atStopHeading", { ad: cs.ad });
      // Erişilebilir ad görünür metindir (rozet + başlık + "Durak detayını aç"); ayrı bir
      // aria-label görünür metni içermediği için sesli komutla eşleşmiyordu.
      yakinHeaderHTML = `
        <div class="baslik-satir nearby-stops-head is-current-stop">
          <h2 class="current-stop-h2">
            <button type="button" class="current-stop-heading tik" data-bulundugum-durak>
              <span class="current-stop-eyebrow"><span class="canli-nokta" aria-hidden="true"></span> ${esc(t("nearby.atStopBadge", { m: metre(currentState.distanceM) }))}</span>
              <span class="current-stop-title">${esc(headingText)}</span>
              <span class="current-stop-hint">${esc(t("nearby.tapStopDetail"))} ${iconSvg("chevronRight", 15)}</span>
            </button>
          </h2>
        </div>`;
    } else {
      yakinHeaderHTML = `
        <div class="baslik-satir nearby-stops-head">
          <h2>${esc(t("nearby.title"))}</h2>
          <span class="soluk">${esc(t("nearby.pointsCount", { n: groups.length }))}</span>
        </div>`;
      // En yakın durak listenin ilk satırıysa ayrıca yazılmaz.
      if (currentState.status === "nearby" && currentState.nearestStop && Plan.norm(groups[0]?.ad) !== Plan.norm(currentState.nearestStop.ad)) {
        const ns = currentState.nearestStop;
        const nsDir = formatStopDirection(getDirectionForStop(ns, S) || ns);
        const nsSummary = nsDir
          ? t("nearby.nearestStopSummaryDir", { ad: ns.ad, dir: nsDir, m: metre(currentState.nearestDistanceM) })
          : t("nearby.nearestStopSummary", { ad: ns.ad, m: metre(currentState.nearestDistanceM) });
        yakinHeaderHTML += `
          <button type="button" class="nearest-stop-bar tik" data-en-yakin-durak>
            <span class="nearest-stop-label">${iconSvg("konum", 14)} <span>${esc(nsSummary)}</span></span>
            ${iconSvg("chevronRight", 15)}
          </button>`;
      }
    }

    const yakinTopHTML = `<section class="nearby-stops">${yakinHeaderHTML}${locationNoticeHTML}`;
    let yakinHTML = "";
    setTimeout(yolSureleriniHesapla, 0);
    acikGruplariOku();
    haritadanVarisTuret(gosterilen);
    tarifedenVarisTuret(gosterilen);
    marmarayVarisTuret(gosterilen);
    // Harita pinleri: Harita Öncelikli'de durak adının yanında sıradaki kalkışın dakikası durur.
    const pinDakika = typeof document !== "undefined" && document.documentElement?.dataset?.theme === "harita";
    mc.kesifDuraklariCiz?.(pinDakika
      ? gosterilen.map((d) => {
        const ilkVaris = varisOku(d, Date.now(), 1)[0];
        return ilkVaris ? { ...d, etiket: `${d.ad} · ${ilkVaris.tahmini ? "~" : ""}${ilkVaris.dk} ${t("unit.minShort")}` } : d;
      })
      : gosterilen, (st) => {
      void callbacks.openStopBoard?.(st);
    });
    void yayindanVarisAl(gosterilen, refPoint);
    void rayliVarisAl(gosterilen);
    if (gosterilen.length) {
      yakinHTML += `<div class="liste">${groups
        .map((g) => (g.members.length === 1 ? nearbyStopRowHTML(g.members[0].stop, g.members[0].index) : nearbyStopGroupHTML(g)))
        .join("")}</div>`;
    } else {
      // Kullanıcının çevresinde de durak yoksa (deniz, kırsal) boş liste yerine yol gösterilir.
      yakinHTML += `${emptyState({ message: t(isRemote ? "discovery.areaEmpty" : "nearby.noStopsAround") })}`;
    }
    yakinHTML += `</section>`;

    // Favorite Lines
    let favHTML = `
      <div class="baslik-satir">
        <h2>${esc(t("nearby.favLines"))}</h2>
        <span class="u-flex u-items-center u-gap-8 u-wrap">
          <span class="soluk">${esc(t("nearby.linesCount", { n: favs.length }))}</span>
          <button type="button" class="btn kucuk" data-klasor-yonet="">${iconSvg("folder", 13)} ${esc(t("favorites.folders"))}</button>
        </span>
      </div>
      ${buildFolderFilterHTML(folders, activeFolder)}`;
    if (!favs.length) {
      if (activeFolder) {
        const emptyText =
          favStopsResult.count === 0
            ? t("favorites.emptyFolder", { name: activeFolder.name })
            : t("favorites.emptyFolderLines", { name: activeFolder.name });
        favHTML += `
          ${emptyState({
            message: emptyText,
            actions: [
              button({ label: t("favorites.editMembers"), size: "kucuk", variant: "birincil", attrs: { "data-klasor-yonet": activeFolder.id } }),
              button({ label: t("favorites.clearFilter"), size: "kucuk", attrs: { "data-fav-klasor": "" } }),
            ],
          })}`;
      } else if (folders.length && !hasAnyFavStops) {
        // Klasör oluşturulmuş ama içi boşsa bölüm kaybolmaz (yeniden yüklemede klasör yok sanılıyordu).
        favHTML += `${emptyState({ message: t("favorites.noFavYet") })}`;
      } else {
        // Favori hat yoksa bölüm hiç gösterilmez; açılışta boş kutu ve öneri kalabalığı olmaz.
        favHTML = "";
      }
    } else {
      // Favori hat yönleri en yakın duraklarına göre gruplanır: durak başlığı (mod dairesi + ad +
      // mesafe · yürüme), altında hat satırı ve yaklaşan araçların kalkış satırları.
      const groups = new Map();
      const addBlock = (stopKey, head, block) => {
        if (!groups.has(stopKey)) groups.set(stopKey, { head, blocks: [] });
        groups.get(stopKey).blocks.push(block);
      };
      for (const hat of favs) {
        const v = S.hatVeri[hat];
        const duyuruVar = duyuruSet.has(hat);
        const duyuruBadge = duyuruVar
          ? `<span class="rozet" style="${accessibleBadgeStyle("var(--uyari)")}" role="img" title="${esc(t("bus.hasAlert"))}" aria-label="${esc(t("bus.hasAlert"))}">${iconSvg("alert", 12)}</span>`
          : "";
        const lineFolderTags = !activeFolder ? buildFolderTagsHTML(folders.filter((f) => f.lines.includes(hat))) : "";
        // Canlı konum hatası: elde son başarılı konumlar varsa "eski veri" + saat, hiç veri yoksa hata rozeti.
        const liveStatusHTML = `${liveErrorPill(S.canliHata?.[hat], {
          hasData: [...S.arac.values()].some((a) => a.hat === hat),
          lastOkMs: v?.zaman ?? null,
        })}`;

        // Kapalı favori hat: kalkış satırı yerine "T3 kapalı"; dokununca hat sayfası açılır.
        if (lineClosure(hat)) {
          addBlock("", "", `
            <button type="button" class="kart satir tik nearby-line-closed" data-hat="${esc(hat)}">
              <span class="kart-sol">
                <span class="bas"><span class="rozet" style="${accessibleBadgeStyle(renkKod(hat))}">${esc(hat)}</span> ${statusPill({ kind: "hata", text: t("line.closedPill", { line: hat }) })}</span>
                ${lineFolderTags}
              </span>
              <span class="kart-sag">${iconSvg("chevronRight", 16)}</span>
            </button>`);
          continue;
        }

        if (!v?.duraklar || !Object.keys(v.duraklar).length) {
          addBlock("", "", `
            <button type="button" class="kart satir tik nearby-line-err" data-hat="${esc(hat)}">
              <span class="kart-sol">
                <span class="bas"><span class="rozet" style="${accessibleBadgeStyle(renkKod(hat))}">${esc(hat)}</span>${duyuruBadge}</span>
                ${lineFolderTags}
              </span>
              <span class="kart-sag">${iconSvg("chevronRight", 16)}</span>
            </button>`);
          continue;
        }

        for (const yon of Object.keys(v.duraklar).sort()) {
          const liste = v.duraklar[yon];
          const origBen = S.ben;
          if (S.semt || !S.ben) S.ben = refPoint;
          const h = mc.hedefDurak(hat, yon);
          S.ben = origBen;

          let govde;
          let stopKey = "";
          let head = "";
          if (!h) {
            govde = `<div class="alt nearby-dep-empty">${esc(t("nearby.noLocOrStop"))}</div>`;
          } else {
            noktalar.push([h.d.lat, h.d.lon]);
            mc.durakIsaretle(hat, h.d, v.renk);
            const gel = mc.yaklasanOtobusler(hat, yon, h.i).slice(0, 3);
            if (gel[0]) {
              const a = S.arac.get(hat + "/" + gel[0].bus.kapino);
              if (a) noktalar.push([a.gor.lat, a.gor.lon]);
            }
            stopKey = `${bas(h.d.ad)}|${h.secili ? 1 : 0}`;
            const dist = distanceWalkText(h.metre);
            const meta = [h.secili ? t("nearby.myStop") : "", dist].filter(Boolean).join(" · ");
            head = `
              <h3 class="nearby-stop-head" data-mode="otobus">
                <span class="nearby-mode" aria-hidden="true">${iconSvg("busStop", 17)}</span>
                <span class="nearby-stop-ad">${esc(bas(h.d.ad))}</span>
                <span class="nearby-stop-dist">${esc(meta)}</span>
              </h3>`;
            govde =
              `<div class="liste nearby-deps">` +
              (gel.length ? gel.map((x) => otobusSatiriHTML(hat, x)).join("") : `<div class="alt nearby-dep-empty">${esc(t("nearby.noApproaching"))}</div>`) +
              `</div>`;
          }

          addBlock(stopKey, head, `
            <div class="kart nearby-line">
              <button type="button" class="u-justify-between bas tik kart-dugme" data-hat="${esc(hat)}">
                <span class="u-flex u-items-center u-gap-8 u-min-w-0">
                  <span class="rozet" style="${accessibleBadgeStyle(v.renk)}">${esc(hat)}</span>
                  <span class="u-overflow-hidden u-ellipsis u-nowrap nearby-line-hedef">${esc(bas(liste[liste.length - 1].ad))}</span>
                  ${duyuruBadge}
                </span>
                ${iconSvg("chevronRight", 16)}
              </button>
              ${lineFolderTags}
              ${liveStatusHTML ? `<div class="u-mt-4" data-live-status="${esc(hat)}">${liveStatusHTML}</div>` : ""}
              ${govde}
            </div>`);
        }
      }
      favHTML += [...groups.values()]
        .map(({ head, blocks }) => `<section class="nearby-group">${head}<div class="liste">${blocks.join("")}</div></section>`)
        .join("");
    }

    // Bridges, Tunnels & Traffic Incidents summary
    const corridorsHTML = buildCorridorsHTML(corridorRes.data, corridorRes.incidents);

    if (no !== callbacks.getCizimNo()) return null;

    // ~100 m kademesi: yürürken GPS titremesi kamerayı her çizimde yeniden oturtmaz.
    const refKey = `${refPoint.lat.toFixed(3)},${refPoint.lon.toFixed(3)}`;
    // Harita seni takip ederken durakları çerçevelemek için uzaklaşılmaz: yürüyüş ekranda görünmez oluyordu.
    if (callbacks.liveLocation?.isFollowing()) kameraRef = refKey;
    else if (kameraRef !== refKey) {
      kameraRef = refKey;
      // Kamera kullanıcının (ya da referans noktasının) çevresindeki odak duraklarına oturur;
      // favori duraklar ve araçlar sınırlara katılmaz. Eski denetleyicide noktalar çerçevelenir.
      if (typeof mc.odakaSigdir === "function") mc.odakaSigdir(refPoint);
      else if (noktalar.length) {
        // When GPS is unavailable, frame the default hub and the opposite bank.
        if (refPoint.varsayilan) noktalar.push([TAKSIM.lat, TAKSIM.lon]);
        mc.sigdir(noktalar, 15);
      }
    }

    const foot = `<div class="nearby-foot">${fleetBtn}</div>`;
    if (!ana) return yakinTopHTML + yakinHTML + html + foot;

    const secim = S.anaSecim || "yakin";
    let govde;
    if (secim === "sik") {
      govde = favHTML || `<div class="baslik-satir"><h2>${esc(t("nearby.favLines"))}</h2></div>${emptyState({
        message: t("nearby.noFavLines"),
        actions: [button({ label: t("nav.hatlar"), size: "kucuk", variant: "birincil", attrs: { "data-sekme": "otobus" } })],
      })}`;
    } else if (secim === "bogaz") {
      govde = await bogazHTML(refPoint);
      if (no !== callbacks.getCizimNo()) return null;
    } else {
      const duraklar = panoDuraklari(groups);
      const donus = isRemote
        ? { bolge: t("ana.bolge", { ad: remoteArea.ad || t("nearby.thisArea") }), dugme: { attr: "data-semt-temizle", label: S.ben ? t("nearby.backToLocation") : t("common.clear") } }
        : !S.ben && !S.konumReddedildi ? { bolge: t("ana.varsayilan", { ad: DEFAULT_HUB.ad }), dugme: { attr: "data-konum-iste", label: t("ana.konumKullan") } } : {};
      govde = panoBasHTML(donus) + locationNoticeHTML
        + (duraklar.length ? panoHTML(duraklar) : String(emptyState({ message: t(isRemote ? "discovery.areaEmpty" : "nearby.noStopsAround") })));
    }
    return `<div class="ana-govde nearby-favs" data-ana="${secim}">${govde}</div>${html}${corridorsHTML}${foot}`;
  }

  return { render };
}
