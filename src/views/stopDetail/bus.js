/**
 * Otobüs durağı panosu: Transitous tarife/RT kalkışları + İETT canlı yaklaşan otobüsler,
 * geçen hatlar ve durak duyuruları.
 */
import { Zaman } from "../../core/time.js";
import { Core } from "../../core/geo.js";
import {
  filterStopAnnouncements,
  getDirectionForStop,
  getLinesForStop,
  loadIettStopCatalog,
} from "../../core/stopDiscovery.js";
import { API } from "../../core/api.js";
import { withinBudget } from "../../core/budget.js";
import { nextWidgetGpsEta, nextWidgetScheduledEta } from "../../core/favoriteWidget.js";
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { yonSatiriHTML, yonSekmeleriHTML, yonUygula } from "./yonSekmeleri.js";
import { iconSvg } from "../../ui/icons.js";
import { emptyState, lineBadge, statusPill } from "../../ui/components/index.js";
import { bas, saat, renkKod } from "../../ui/format.js";
import { renderAnnouncementsHTML, renderClosureNoticeHTML } from "./announcements.js";
import { closedLinesForStop, lineClosure } from "../../../shared/lineClosures.js";
import { renderPassingLinesHTML, renderStopBoardRowHTML } from "./rows.js";
import { varisKaydet } from "../../core/arrivalCache.js";
import { sonSeferler } from "../../core/scheduledArrivals.js";
import { NotificationEngine } from "../../engines/notificationEngine.js";
import { stopWatchLabel } from "../../app/notifications.js";
import { accessibleBadgeStyle } from "../a11y.js";
import { hataBildirHTML } from "../../ui/reportLink.js";

/**
 * Durak panosunda hat başına "yaklaşınca bildir" (mevcut ETA eşikli bildirim motoru, 3 dk).
 * Yalnız bu durağın bulunduğu, yönü bilinen İETT hatları için; yeni izin ya da istek eklemez.
 */
export function renderStopAlertsHTML(stop, hatlar) {
  if (!stop?.kod || !hatlar?.length) return "";
  const satirlar = hatlar.slice(0, 6).map(({ hat, yon, hedef, renk }, i) => {
    const watched = Boolean(NotificationEngine.getStopWatch?.(hat, String(stop.kod), yon));
    return `
      <div class="kart satir stop-alert-row">
        <span class="kart-sol"><span class="bas" id="durakUyari${i}"><span class="rozet" style="${accessibleBadgeStyle(renk || renkKod(hat))}">${esc(hat)}</span>${hedef ? ` <span>→ ${esc(hedef)}</span>` : ""}</span></span>
        <button type="button" class="btn kucuk ${watched ? "birincil" : ""}" data-bildir-hat="${esc(hat)}" data-bildir-durak="${esc(stop.kod)}" data-bildir-ad="${esc(stop.ad || "")}" data-bildir-yon="${esc(yon)}" aria-pressed="${watched ? "true" : "false"}" aria-describedby="durakUyari${i}">${esc(stopWatchLabel(watched))}</button>
      </div>`;
  });
  return `
        <div class="stop-section">
          <h4 class="departures-title">${esc(t("alert.bell"))}</h4>
          <div class="liste">${satirlar.join("")}</div>
        </div>`;
}

/**
 * Panonun hesapladığı kalkışlar Yakınımda listesi için önbelleğe yazılır (yeni istek yok).
 * Simülasyon, bayat ve güzergâh dışı tahminler canlı sayılmaz ve yazılmaz.
 */
export function panoVarislari(tekil, now = Date.now()) {
  return (tekil || [])
    .filter((k) => Number.isFinite(k.kalan) && !["SIMULATED", "STALE", "OFF_ROUTE"].includes(k.eta?.durumKod) && !k.eta?.dakikaGuvenilmez && !k.ferry)
    .map((k) => {
      const canli = !k.scheduled;
      const yas = Number.isFinite(k.eta?.sonGuncellemeSn) ? k.eta.sonGuncellemeSn : 0;
      return { hat: k.hat, dk: k.kalan, kaynak: canli ? "canli" : "tarife", veriMs: now - yas * 1000, ...(k.yon && { hedef: k.yon }) };
    });
}

/** Günün son seferi yaklaşan hatlar (90 dk içinde), gömülü tarifeden. */
export function renderLastServiceHTML(rows) {
  if (!rows?.length) return "";
  return `
        <div class="duyuru son-sefer" role="note">
          <span class="duyuru-ikon">${iconSvg("clock", 16)}</span>
          <div class="u-min-w-0 u-grow">
            <b>${esc(t("stop.lastServiceTitle"))}</b>
            <div class="son-sefer-hatlar">${rows
    .slice(0, 6)
    .map((r) => `<span><span class="rozet" style="${accessibleBadgeStyle(renkKod(r.hat))}">${esc(r.hat)}</span> <b>${esc(saat(r.kalkisDk))}</b>${r.cikti ? ` <span class="alt">${esc(t("stop.lastServiceLeft"))}</span>` : ""}</span>`)
    .join("")}</div>
            <div class="alt">${esc(t("stop.lastServiceNote"))}</div>
          </div>
        </div>`;
}

/**
 * Aynı hattın aynı yöne kalkışları tek satırda toplanır: en yakını büyük, sonraki ikisinin saati altında.
 * Girdi yakından uzağa sıralıdır. Yönü farklı kalkış (başka son durak) ayrı satır kalır.
 */
export function hatBasinaGrupla(kalkislar) {
  const gruplar = new Map();
  for (const k of kalkislar || []) {
    const key = `${k.ferry ? "v" : "o"}|${k.hat}|${bas(k.yon)}`;
    const g = gruplar.get(key);
    if (!g) gruplar.set(key, { ilk: k, sonraki: [] });
    else if (k.saatStr && k.saatStr !== g.ilk.saatStr && !g.sonraki.includes(k.saatStr) && g.sonraki.length < 2) g.sonraki.push(k.saatStr);
  }
  return [...gruplar.values()];
}

/**
 * Tarife yedeği: her hat ve yön için bugünkü gün tipinde hat başından sıradaki kalkış.
 * İETT tarifesi duraktan değil hattın ilk durağından verildiği için böyle etiketlenir.
 */
export async function scheduleFallback(mc, lines, simdi, { fetchSeferler = (hat) => API.iett.seferler(hat), gunTipi = Zaman.gunTipi() } = {}) {
  const rows = [];
  await Promise.all(
    (lines || []).map(async (hat) => {
      try {
        const v = await mc.hatHazirla(hat);
        if (!v.seferler) v.seferler = await fetchSeferler(hat).catch(() => ({}));
        for (const [yon, gunler] of Object.entries(v.seferler || {})) {
          const next = (gunler?.[gunTipi] || []).find((s) => Zaman.dk(s) >= simdi);
          if (!next) continue;
          const liste = v.duraklar?.[yon] || [];
          rows.push({ hat, hedef: bas(liste[liste.length - 1]?.ad || ""), saat: next, dk: Zaman.dk(next), renk: v.renk || renkKod(hat) });
        }
      } catch {
        // hat verisi yoksa atla
      }
    })
  );
  return rows.sort((a, b) => a.dk - b.dk).slice(0, 6);
}

export function renderScheduleFallbackHTML(rows) {
  return `<div class="stop-schedule-fallback">
            <div class="alt">${statusPill({ kind: "tarife", text: t("eta.sourceSchedule") })}</div>
            <div class="liste u-mt-8">${rows
    .map((r) => `
              <div class="kart satir">
                <span class="kart-sol">
                  <span class="bas">${lineBadge({ code: r.hat, color: r.renk })}${r.hedef ? ` <span>→ ${esc(r.hedef)}</span>` : ""}</span>
                  <span class="alt">${esc(t("modal.fromLineStart", { time: r.saat }))}</span>
                </span>
              </div>`)
    .join("")}</div>
          </div>`;
}

// Her veri adımının ilk çizimi en fazla ne kadar bekleteceği. Yerel uygulamada doğrudan istek
// düşüp proxy'ye geçerken tek bir istek 25 sn+ sürebiliyor; pano bunları sırayla beklediği için
// iskelette kalıyordu. Bütçe dolunca elde olanla çizilir, geç gelen veri sonra eklenir.
export const BUS_BOARD_BUDGET = { catalog: 5000, schedule: 8000, line: 12000, fallback: 10000 };

// widget: openStopBoard'un sahip olduğu { vehicles, gps, schedule } durumu (favori widget ETA'ları).
export async function renderBusBoard({
  S,
  mc,
  stop,
  govde,
  isStale,
  updateModalDirection,
  initialDirLabel,
  widget,
  publishWidgetEtas,
  bindModalNavigation,
  budget = BUS_BOARD_BUDGET,
}) {
  const kalkislar = [];
  const simdi = Zaman.simdi();

  // Ensure stop-to-line & direction catalog is loaded when needed
  let iettCatalog = null;
  if (stop.kod && ((!stop.hatlar?.length && !S.stopLinesIndex) || (!initialDirLabel && !S.stopDirectionsIndex))) {
    iettCatalog = await withinBudget(loadIettStopCatalog(S).catch(() => null), budget.catalog, null);
    if (!isStale() && iettCatalog) {
      const catalogDir = getDirectionForStop(stop, S, iettCatalog);
      if (catalogDir) updateModalDirection(catalogDir);
    }
  }

  const trStopId = stop.stopId || stop.id;
  const validTrId = trStopId && !String(trStopId).startsWith("metro:") && !String(trStopId).startsWith("mr:") ? trStopId : "";

  // Aramadan/haritadan açılan İETT durağında Transitous kimliği yok: koordinattan eşleştirilir
  // (önce aynı durak kodu, yoksa 80 m içindeki en yakın durak). Eşleşme yoksa tarife yedeği çalışır.
  const transitousSaatleri = async () => {
    if (typeof API.transitous?.durakSaatleri !== "function") return [];
    let id = validTrId;
    if (!id && Number.isFinite(stop.lat) && Number.isFinite(stop.lon) && typeof API.transitous.yakinDuraklar === "function") {
      const yakin = await API.transitous.yakinDuraklar(stop.lat, stop.lon, 80).catch(() => []);
      const es = (stop.kod && yakin.find((d) => String(d.kod) === String(stop.kod))) || yakin[0];
      id = es?.stopId || "";
    }
    return id ? API.transitous.durakSaatleri(id) : [];
  };

  const [trTimes, duyurular] = await Promise.all([
    withinBudget(transitousSaatleri().catch(() => []), budget.schedule, []),
    API.iett?.duyurular ? withinBudget(API.iett.duyurular().catch(() => []), budget.schedule, []) : Promise.resolve([]),
  ]);
  if (isStale()) return;

  // 1) Transitous stop times if available (scheduled + RT)
  const hatlar = new Set(getLinesForStop(stop, S, iettCatalog));
  const isClosedItem = (item) => item.mod !== "FERRY" && Boolean(lineClosure(item.hat || item.routeShortName));
  const openTrTimes = (trTimes || []).filter((item) => !isClosedItem(item));
  if (widget.vehicles && openTrTimes.length) widget.schedule = nextWidgetScheduledEta(openTrTimes, Date.now());
  for (const item of trTimes || []) {
    const lineName = item.hat || item.routeShortName || "";
    if (lineName && item.mod !== "FERRY") hatlar.add(lineName);
    // Kapalı hattın tarifesi (GTFS kapanışı bilmiyor) kalkış gibi gösterilmez; yerine uyarı çıkar.
    if (isClosedItem(item)) continue;
    const isoRaw = item.kalkisISO || item.iso || item.scheduledTime || item.realTimeDeparture;
    let dk = item.zaman ? Zaman.dk(item.zaman) : null;
    if (dk == null && isoRaw) {
      const parsed = new Date(isoRaw).getTime();
      if (isFinite(parsed)) dk = Math.round((parsed - Date.now()) / 60000 + simdi);
    }
    const kalan = dk != null ? dk - simdi : item.kalanDk;
    // Geçmiş kalkış "sıradaki" sayılmaz (15:30'da 15:29 gösterilmesin); canlı RT bir dakika esnek.
    if (kalan != null && kalan >= (item.canli || item.realTime ? -1 : 0) && kalan <= 180) {
      const isRealTime = Boolean(item.canli || item.realTime);
      const kalanDk = Math.max(0, Math.round(kalan));
      kalkislar.push({
        hat: lineName || "?",
        yon: item.yon || item.headsign || "",
        kalan: kalanDk,
        saatStr: dk != null ? saat(dk) : "",
        canli: isRealTime,
        scheduled: !isRealTime,
        ferry: item.mod === "FERRY",
        eta: { dakika: kalanDk },
        renk: item.mod === "FERRY" ? "var(--mod-vapur)" : renkKod(lineName),
      });
    }
  }

  const favSet = new Set(S.favoriler || []);
  const allPassingLines = [...hatlar];
  const closures = closedLinesForStop({ hatlar: allPassingLines });
  const openLines = allPassingLines.filter((h) => !lineClosure(h));
  // Kapalı hatlar için canlı konum ve hat başı tarifesi sorulmaz ("Hat başından 20:50" gösterilmez).
  const prioritizedLines = [
    ...openLines.filter((h) => favSet.has(h)),
    ...openLines.filter((h) => !favSet.has(h)),
  ].slice(0, 6);
  const stopAlerts = filterStopAnnouncements(duyurular, stop, allPassingLines);
  const uyariHatlari = [];
  let sonSeferHTML = "";
  if (stop.kod) {
    const [ag, sefer] = await withinBudget(Promise.all([API.loadIettAg?.(), API.ag?.sefer?.()]).catch(() => []), budget.catalog, []);
    if (isStale()) return;
    if (ag?.hatlar && sefer?.hatlar) {
      sonSeferHTML = renderLastServiceHTML(sonSeferler({ ag, sefer, kod: stop.kod, hatlar: openLines, simdi, gunTipi: Zaman.gunTipi() }));
    }
  }

  const tekilKalkislar = () => {
    const sirali = [...kalkislar].sort((a, b) => (a.kalan ?? Infinity) - (b.kalan ?? Infinity));
    const tekil = [];
    const gor = new Set();
    for (const k of sirali) {
      const key = `${k.hat}|${k.kapino || k.saatStr}`;
      if (gor.has(key)) continue;
      gor.add(key);
      tekil.push(k);
    }
    return tekil;
  };
  const departuresListHTML = (tekil) => {
    const satirlar = hatBasinaGrupla(tekil).slice(0, 15);
    return `<h4 class="departures-title">${esc(t("appearance.departures"))}</h4>${yonSekmeleriHTML(govde, satirlar.map((s) => s.ilk.yon))}
            <div class="liste">${satirlar.map(({ ilk, sonraki }) => yonSatiriHTML(ilk.yon, renderStopBoardRowHTML(ilk, sonraki))).join("")}</div>`;
  };
  const paint = (departuresHTML) => {
    if (isStale()) return;
    varisKaydet(stop, panoVarislari(tekilKalkislar()));
    govde.innerHTML = renderClosureNoticeHTML(closures) + sonSeferHTML + departuresHTML + renderStopAlertsHTML(stop, uyariHatlari) + renderPassingLinesHTML(allPassingLines) + renderAnnouncementsHTML(stopAlerts) + hataBildirHTML(t("report.stopTopic", { durak: stop.ad || stop.kod || "", kod: stop.kod || "-" }));
    yonUygula(govde);
    bindModalNavigation(govde);
  };

  // İlk çizim: canlı konumlar gelmeden tarife/RT kalkışları ve geçen hatlar hemen görünür.
  const liveLoadingHTML = `<div class="alt u-mb-8" role="status" data-canli-yukleniyor>${esc(t("modal.liveLoading"))}</div>`;
  const ilk = tekilKalkislar();
  paint((ilk.length ? departuresListHTML(ilk) : "") + (prioritizedLines.length ? liveLoadingHTML : ilk.length ? "" : emptyState({ message: t("modal.noDepartures") })));

  // 2) Live IETT approaching buses (prioritize favorite lines first, query up to 6 lines).
  // Her hat kendi bütçesiyle çalışır; gelen hat panoyu hemen günceller.
  const satirDegisti = () => {
    if (isStale()) return;
    const tekil = tekilKalkislar();
    if (tekil.length) paint(departuresListHTML(tekil) + liveLoadingHTML);
  };
  const hatCanli = async (hat) => {
    const v = await mc.hatHazirla(hat);
    if (!v.zaman || Date.now() - v.zaman > 20e3) {
      mc.konumIsle(hat, await API.iett.konum(hat));
    }
    let eklendi = false;
    for (const [yon, liste] of Object.entries(v.duraklar || {})) {
      const i = stop.kod
        ? liste.findIndex((d) => String(d.kod) === String(stop.kod))
        : Core.enYakinIndex(liste, stop).metre < 120
        ? Core.enYakinIndex(liste, stop).index
        : -1;
      if (i < 0) continue;
      if (stop.kod && !uyariHatlari.some((u) => u.hat === hat && u.yon === yon)) {
        uyariHatlari.push({ hat, yon, hedef: bas(liste[liste.length - 1]?.ad || ""), renk: v.renk || renkKod(hat) });
      }
      const gel = mc.yaklasanOtobusler(hat, yon, i).slice(0, 2);
      widget.vehicles?.push(...gel);
      for (const g of gel) {
        const dakika = Number.isFinite(g.t?.dakika) ? g.t.dakika : null;
        kalkislar.push({
          hat,
          yon: bas(liste[liste.length - 1]?.ad || g.bus?.yonAdi || ""),
          kalan: dakika,
          saatStr: dakika != null ? saat(simdi + dakika) : "",
          canli: false,
          scheduled: false,
          eta: g.t || null,
          busZaman: g.bus?.zaman ?? null,
          kapino: g.bus?.kapino || "",
          renk: v.renk || renkKod(hat),
        });
        eklendi = true;
      }
    }
    if (eklendi) satirDegisti();
  };
  await Promise.all(prioritizedLines.map((hat) => withinBudget(hatCanli(hat).catch(() => null), budget.line, null)));

  if (isStale()) return;
  if (widget.vehicles) widget.gps = nextWidgetGpsEta(widget.vehicles, Date.now());
  publishWidgetEtas();

  const tekil = tekilKalkislar();
  if (tekil.length) {
    paint(departuresListHTML(tekil));
    return;
  }
  // Canlı/tarifeli kalkış yok: geçen hatların hat başından sıradaki kalkışları (tarife yedeği).
  const fallback = await withinBudget(scheduleFallback(mc, prioritizedLines, simdi).catch(() => []), budget.fallback, []);
  if (isStale()) return;
  paint(fallback.length ? renderScheduleFallbackHTML(fallback) : `${emptyState({ message: t("modal.noDepartures") })}`);
}
