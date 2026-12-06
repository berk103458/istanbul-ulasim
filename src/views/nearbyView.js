/**
 * İstanbul Ulaşım v5.0 — Yakınımda (Non-Blocking GPS, Smart Commute, Favorite Stops, Corridors & Fleet Radar)
 */
import { mapGraphics } from "../map/transitMap.js";
import { Core } from "../core/geo.js";
import { API } from "../core/api.js";
import { FIRST_PAINT_BUDGET_MS, withinBudget } from "../core/budget.js";
import { createCurrentStopTracker } from "../core/currentStop.js";
import { collectAreaStops, getDirectionForStop } from "../core/stopDiscovery.js";
import { formatStopDirection } from "../core/stopDirection.js";
import { favoriteFoldersFor, favoriteStopId } from "../core/favorites.js";
import { placeLabel } from "../core/savedPlaces.js";
import { renderHomeHeader } from "../ui/appearance.js";
import { iconSvg } from "../ui/icons.js";
import { t } from "../i18n/index.js";
import { TrafficEngine } from "../engines/trafficEngine.js";
import { esc } from "../ui/html.js";
import { emptyState, button } from "../ui/components/index.js";
import { liveErrorPill } from "../ui/liveStatus.js";
import { groupNearbyStops } from "../core/stopGrouping.js";
import { bas, metre, renkKod, hataMesaji } from "../ui/format.js";
import {
  describeEtaTrust,
  parseGpsAgeSec,
  parseGpsTimestampMs,
  renderTrustBadgesHTML,
  renderGpsAgeHTML,
  renderEtaPillHTML,
} from "../ui/etaIndicators.js";
import { accessibleBadgeStyle, bindKeyboardActivators } from "./a11y.js";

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

  const badgesHTML = renderTrustBadgesHTML(info, { compact: true });
  const gpsAgeHTML = renderGpsAgeHTML(info, { prefix: true, liveMs: validMs });
  const pillHTML = renderEtaPillHTML(info);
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
    <${tag} class="kart satir tik eta-satir${rowCls}"${dataOdakla}>
      <span class="kart-sol">
        <span class="bas">
          <span>${esc(stopLabel)}</span>
          ${badgesHTML}
        </span>
        <span class="alt">${metaHTML}</span>
      </span>
      <span class="kart-sag"${liveAttrs}>${pillHTML}</span>
    </${tag}>`;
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

/** Tek durak satırı: gerçek <button> (eski div role=button yerine). */
function nearbyStopRowHTML(d, idx, extraClass = "") {
  const dirLabel = formatStopDirection(d);
  return `
            <button type="button" class="kart satir tik${extraClass}" data-yakin-durak="${idx}" data-mode="${esc(d.tur)}">
              <span class="nearby-mode" aria-hidden="true">${iconSvg(nearbyModeIcon(d.tur), 20)}</span>
              <span class="kart-sol">
                <span class="bas">${esc(d.ad)}</span>
                ${dirLabel ? `<span class="stop-dir"><span class="stop-dir-arrow" aria-hidden="true">→</span><span>${esc(dirLabel)}</span></span>` : ""}
                <span class="alt">${esc(d.alt)}</span>
              </span>
              <span class="kart-sag">
                <span class="sure tarife">${metre(d.m)}</span>
                ${iconSvg("chevronRight", 16)}
              </span>
            </button>`;
}

/**
 * Aynı adlı yakın duraklar: tek özet satırı, dokununca yön/tür seçenekleri açılır.
 * Doğal <details>/<summary> klavye ve ekran okuyucuyla açılıp kapanır.
 */
function nearbyStopGroupHTML(g) {
  const modes = [...new Set(g.modes.map(nearbyModeIcon))];
  const dirs = [...new Set(g.members.map(({ stop }) => formatStopDirection(stop)).filter(Boolean))];
  const alts = [...new Set(g.members.map(({ stop }) => stop.alt).filter(Boolean))];
  return `
            <details class="durak-grup" data-durak-grup="${esc(g.key)}">
              <summary class="kart satir tik">
                <span class="nearby-mode nearby-mode-coklu" aria-hidden="true">${modes.slice(0, 3).map((m) => iconSvg(m, modes.length > 1 ? 15 : 20)).join("")}</span>
                <span class="kart-sol">
                  <span class="bas">${esc(g.ad)}</span>
                  ${dirs.length ? `<span class="stop-dir"><span class="stop-dir-arrow" aria-hidden="true">→</span><span>${esc(dirs.slice(0, 2).join(" · "))}${dirs.length > 2 ? " …" : ""}</span></span>` : ""}
                  <span class="alt">${esc(t("nearby.groupStops", { n: g.members.length }))}${alts.length ? ` · ${esc(alts.slice(0, 2).join(" · "))}` : ""}</span>
                </span>
                <span class="kart-sag">
                  <span class="sure tarife">${metre(g.minM)}</span>
                  <span class="durak-grup-ok" aria-hidden="true">${iconSvg("chevronRight", 16)}</span>
                </span>
              </summary>
              <div class="liste durak-grup-secenekler">${g.members.map(({ stop, index }) => nearbyStopRowHTML(stop, index, " durak-grup-uye")).join("")}</div>
            </details>`;
}

export function createNearbyView(S, mc, callbacks) {
  bindKeyboardActivators();
  let gpsPending = false;
  let shortcutHandled = false;
  let corridorCache = { data: null, incidents: [], ts: 0 };
  const currentStopTracker = createCurrentStopTracker();

  function handleManifestShortcut() {
    if (shortcutHandled || typeof window === "undefined") return false;
    shortcutHandled = true;
    try {
      const tab = new URLSearchParams(window.location.search).get("tab");
      if (tab && ["rota", "otobus", "rayli", "vapur"].includes(tab)) {
        const btn = document.querySelector(`#sekmeler button[data-sekme="${tab}"], #altSekmeler button[data-sekme="${tab}"]`);
        if (btn) {
          queueMicrotask(() => btn.click());
          return true;
        }
      }
    } catch {
      // ignore URL parsing errors
    }
    return false;
  }

  function triggerBackgroundGps() {
    if (gpsPending || S.ben || S.semt || S.kesifBolge || S.konumReddedildi) return;
    gpsPending = true;
    mc.benimKonum(false)
      .then((pos) => {
        if (pos && !S.semt && !S.kesifBolge && callbacks.sayfa().tur === "yakin") {
          callbacks.ciz(true);
        }
      })
      .catch((err) => {
        // İzin reddi: bir kez uyarı göster, kullanıcı istemeden yeniden sorma.
        if (isPermissionDenied(err)) {
          S.konumReddedildi = true;
          if (callbacks.sayfa().tur === "yakin") callbacks.ciz(false);
        }
      })
      .finally(() => {
        gpsPending = false;
      });
  }

  function buildPlaceShortcutsHTML() {
    const ev = S.savedPlaces?.ev;
    const is = S.savedPlaces?.is;
    return `<div class="places-shortcuts" role="group" aria-label="${esc(t("route.savedPlacesAria"))}">
      <button type="button" class="cip" data-kayitli="ev" ${ev ? `title="${esc(ev.ad)}"` : ""}>${iconSvg("home", 16)} ${esc(t("route.home"))}${ev ? "" : ` · ${esc(t("places.noAddress"))}`}</button>
      <button type="button" class="cip" data-kayitli="is" ${is ? `title="${esc(is.ad)}"` : ""}>${iconSvg("work", 16)} ${esc(t("route.work"))}${is ? "" : ` · ${esc(t("places.noAddress"))}`}</button>
      ${(S.placeList || []).filter((place) => place.type === "ozel").map((place) => `
        <button type="button" class="cip" data-kayitli="${esc(place.id)}" title="${esc(place.address)}">${iconSvg(place.icon, 16)} ${esc(placeLabel(place.type, place.name))}</button>
      `).join("")}
    </div>`;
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
    const incList = Array.isArray(incidents) ? incidents.slice(0, 3) : [];
    if (!list.length && !incList.length) return "";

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

  async function render(p, ilk, no) {
    if (handleManifestShortcut()) return null;

    if (ilk) {
      callbacks.onYukle(t("nearby.title"), false);
      mc.aktifHatlarAyarla(S.favoriler);
    }

    // Non-blocking GPS: fire in background, render immediately with fallback hub
    triggerBackgroundGps();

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
      if (no === callbacks.getCizimNo() && callbacks.sayfa().tur === "yakin") callbacks.ciz(false);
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
    ]);

    if (no !== callbacks.getCizimNo()) return null;
    const hatalar = hatalarRaw.filter(Boolean);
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

    // Header & Fleet Radar Quick Toggle
    const fleetBtn = `<button type="button" class="btn kucuk ${S.filoRadar ? "birincil" : ""}" data-filo-toggle aria-pressed="${S.filoRadar ? "true" : "false"}">${iconSvg("otobus", 14)} ${esc(S.filoRadar ? t("nearby.fleetOn") : t("nearby.fleetOff"))}${S.filoRadar && mc.getFiloCount() ? ` (${mc.getFiloCount()})` : ""}</button>`;
    let html = callbacks.baslikHTML(esc(t("nearby.quickHubsTitle")), false, fleetBtn);

    if (isRemote) {
      html += `<div class="u-mb-8 alt">${iconSvg("konum", 14)} <b class="u-ink">${esc(remoteArea.ad || t("nearby.thisArea"))}</b> ${esc(t("nearby.hubSelected"))} · <button type="button" class="btn kucuk" data-semt-temizle>${esc(S.ben ? t("nearby.backToLocation") : t("common.clear"))}</button></div>`;
    } else if (S.ben) {
      html += `<div class="u-mb-8 alt">${esc(t("nearby.locLive", { acc: Math.round(S.ben.acc || 0) }))} <span class="canli">${esc(t("common.live"))}</span></div>`;
    } else if (gpsPending) {
      html += `<div class="u-mb-8 alt">${iconSvg("konum", 13)} ${esc(t("nearby.locPending", { ad: refPoint.ad }))}</div>`;
    } else {
      html += `<div class="u-mb-8 alt">${esc(t("nearby.locMissing"))}</div>`;
    }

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

    // Quick Hub Chips
    html += `
      <div class="hizli-yerler" role="group" aria-label="${esc(t("nearby.quickHubsAria"))}">
        ${HIZLI_SEMTLER.map((s) => {
          const aktif = remoteArea?.ad === s.ad || (!isRemote && refPoint.varsayilan && s.ad === refPoint.ad);
          return `<button type="button" class="cip ${aktif ? "aktif" : ""}" data-semt="${esc(s.ad)}" aria-pressed="${aktif ? "true" : "false"}">${esc(s.ad)}</button>`;
        }).join("")}
      </div>`;

    // Smart Commute Suggestion
    const ti = mc.getTrafikIndeks()?.TI ?? null;
    html += buildSmartSuggestionHTML(ti);

    // Favorite Stops
    const hasAnyFavStops = Boolean(S.favoriDuraklar?.length);
    const favStopsResult = buildFavoriteStopsHTML(folders, activeFolder);
    html += favStopsResult.html;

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
    renderHomeHeader(S, "yakin", DEFAULT_HUB);

    const gosterilen = yakinDuraklar.slice(0, isRemote ? 12 : 8);
    callbacks.setNearbyCache(gosterilen);

    for (const d of gosterilen) {
      noktalar.push([d.lat, d.lon]);
    }
    mc.kesifDuraklariCiz?.(gosterilen, (st) => {
      void callbacks.openStopBoard?.(st);
    });

    let yakinHeaderHTML;
    if (isRemote) {
      const areaLabel = remoteArea.ad || t("nearby.thisArea");
      yakinHeaderHTML = `
        <div class="baslik-satir nearby-stops-head">
          <div class="nearby-head-stack">
            <h2>${esc(t("discovery.areaStopsTitle"))}</h2>
            <div class="alt nearby-area-meta">${iconSvg("konum", 13)} <b>${esc(areaLabel)}</b> · ${esc(t("nearby.pointsCount", { n: gosterilen.length }))}</div>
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
          <span class="soluk">${esc(t("nearby.pointsCount", { n: gosterilen.length }))}</span>
        </div>`;
      if (currentState.status === "nearby" && currentState.nearestStop) {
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

    let yakinHTML = `<section class="nearby-stops">${yakinHeaderHTML}${locationNoticeHTML}${buildPlaceShortcutsHTML()}`;
    if (gosterilen.length) {
      const groups = groupNearbyStops(gosterilen, { maxDistanceM: STOP_GROUP_RADIUS_M });
      yakinHTML += `<div class="liste">${groups
        .map((g) => (g.members.length === 1 ? nearbyStopRowHTML(g.members[0].stop, g.members[0].index) : nearbyStopGroupHTML(g)))
        .join("")}</div>`;
    } else if (isRemote) {
      yakinHTML += `${emptyState({ message: t("discovery.areaEmpty") })}`;
    }
    yakinHTML += `</section>`;

    // Favorite Lines
    const favLineFilterHTML = !hasAnyFavStops ? buildFolderFilterHTML(folders, activeFolder) : "";
    const activeBadgeHTML =
      activeFolder && hasAnyFavStops
        ? `<button type="button" class="btn kucuk" data-fav-klasor="" aria-label="${esc(t("favorites.clearFilter"))}">${iconSvg("folder", 13)} ${esc(activeFolder.name)} ×</button>`
        : "";
    let favHTML = `
      <div class="baslik-satir">
        <h2>${esc(t("nearby.favLines"))}</h2>
        <span class="u-flex u-items-center u-gap-8 u-wrap">
          ${activeBadgeHTML}
          <span class="soluk">${esc(t("nearby.linesCount", { n: favs.length }))}</span>
          <button type="button" class="btn kucuk" data-klasor-yonet="">${iconSvg("folder", 13)} ${esc(t("favorites.folders"))}</button>
        </span>
      </div>
      ${favLineFilterHTML}`;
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
      } else {
        favHTML += `${emptyState({ message: t("nearby.noFavLines") })}`;
      }
    } else {
      favHTML += `<div class="liste">`;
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

        if (!v?.duraklar || !Object.keys(v.duraklar).length) {
          favHTML += `
            <button type="button" class="kart satir tik" data-hat="${esc(hat)}">
              <span class="kart-sol">
                <span class="bas"><span class="rozet" style="${accessibleBadgeStyle(renkKod(hat))}">${esc(hat)}</span>${duyuruBadge}<span class="alt">${esc(t("nearby.lineFetchErr"))}</span></span>
                ${lineFolderTags}
              </span>
              <span class="kart-sag">${iconSvg("chevronRight", 16)}</span>
            </button>`;
          continue;
        }

        for (const yon of Object.keys(v.duraklar).sort()) {
          const liste = v.duraklar[yon];
          const origBen = S.ben;
          if (S.semt || !S.ben) S.ben = refPoint;
          const h = mc.hedefDurak(hat, yon);
          S.ben = origBen;

          let govde;
          if (!h) {
            govde = `<div class="alt">${esc(t("nearby.noLocOrStop"))}</div>`;
          } else {
            noktalar.push([h.d.lat, h.d.lon]);
            mc.durakIsaretle(hat, h.d, v.renk);
            const gel = mc.yaklasanOtobusler(hat, yon, h.i).slice(0, 3);
            if (gel[0]) {
              const a = S.arac.get(hat + "/" + gel[0].bus.kapino);
              if (a) noktalar.push([a.gor.lat, a.gor.lon]);
            }
            govde = `<div class="alt">${esc(h.secili ? t("nearby.myStop") : t("nearby.nearestStop"))}: <b class="u-ink">${esc(bas(h.d.ad))}</b>${h.metre != null ? " · " + metre(h.metre) : ""}</div>`;
            govde +=
              `<div class="u-mt-4 liste">` +
              (gel.length ? gel.map((x) => otobusSatiriHTML(hat, x)).join("") : `<div class="alt">${esc(t("nearby.noApproaching"))}</div>`) +
              `</div>`;
          }

          favHTML += `
            <div class="kart">
              <button type="button" class="u-justify-between bas tik kart-dugme" data-hat="${esc(hat)}">
                <span class="u-flex u-items-center u-gap-8 u-min-w-0">
                  <span class="rozet" style="${accessibleBadgeStyle(v.renk)}">${esc(hat)}</span>
                  <span class="u-overflow-hidden u-ellipsis u-nowrap">→ ${esc(bas(liste[liste.length - 1].ad))}</span>
                  ${duyuruBadge}
                </span>
                ${iconSvg("chevronRight", 16)}
              </button>
              ${lineFolderTags}
              ${liveStatusHTML ? `<div class="u-mt-4" data-live-status="${esc(hat)}">${liveStatusHTML}</div>` : ""}
              ${govde}
            </div>`;
        }
      }
      favHTML += `</div>`;
    }

    // Bridges, Tunnels & Traffic Incidents summary
    const corridorsHTML = buildCorridorsHTML(corridorRes.data, corridorRes.incidents);

    if (no !== callbacks.getCizimNo()) return null;

    if (ilk && noktalar.length) {
      // When GPS is unavailable, frame the default hub and the opposite bank.
      if (refPoint.varsayilan) noktalar.push([TAKSIM.lat, TAKSIM.lon]);
      mc.sigdir(noktalar, 15);
    }

    return (
      yakinHTML +
      html +
      favHTML +
      corridorsHTML +
      `<p class="u-mt-14 alt">${esc(t("nearby.etaFootnote"))}</p>`
    );
  }

  return { render };
}
