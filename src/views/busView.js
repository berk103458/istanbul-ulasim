/**
 * İstanbul Ulaşım v5.0 — Otobüs & Metrobüs (Search, Line Detail, Live Vehicle Card + 9-Factor ETA & Alerts)
 */
import { Zaman } from "../core/time.js";
import { Core } from "../core/geo.js";
import { API } from "../core/api.js";
import { favoriteFoldersFor } from "../core/favorites.js";
import { KV } from "../core/storage.js";
import { readableAnnouncement } from "./stopDetail/announcements.js";
import { iconSvg } from "../ui/icons.js";
import { t } from "../i18n/index.js";
import { EtaEngine } from "../engines/etaEngine.js";
import { TrafficEngine } from "../engines/trafficEngine.js";
import { NotificationEngine } from "../engines/notificationEngine.js";
import { esc, raw } from "../ui/html.js";
import { stopWatchLabel } from "../app/notifications.js";
import { hataBildirHTML } from "../ui/reportLink.js";
import { FIRST_PAINT_BUDGET_MS, withinBudget } from "../core/budget.js";
import { emptyState, button, chip, lineBadge, sectionHeader, statusPill } from "../ui/components/index.js";
import { liveErrorBanner, liveErrorMessage, liveErrorPill } from "../ui/liveStatus.js";
import { bas, metre, saat, renkKod, metrobusMu } from "../ui/format.js";
import {
  describeEtaTrust,
  parseGpsAgeSec,
  parseGpsTimestampMs,
  FRESH_GPS_SEC,
  renderTrustBadgesHTML,
  renderGpsAgeHTML,
  summarizeVehiclesFreshness,
} from "../ui/etaIndicators.js";
import { otobusSatiriHTML } from "./nearbyView.js";
import { accessibleBadgeStyle, bindKeyboardActivators, safeColor } from "./a11y.js";

function dayLabel(code) {
  if (code === "C") return t("bus.daySaturday");
  if (code === "P") return t("bus.daySunday");
  return t("bus.dayWeekday");
}

export function buildBusEtaContext(hatVeri, arac, incidents = []) {
  return {
    hatBilgi: hatVeri?.bilgi,
    fleetItem: arac?.b || undefined,
    observedSpeedKmH: Number.isFinite(arac?.hiz) ? arac.hiz : undefined,
    trafficEngine: typeof TrafficEngine?.getCorridorSpeed === "function" ? TrafficEngine : undefined,
    incidents: Array.isArray(incidents) ? incidents : [],
  };
}

const gpsClock = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function createBusView(S, mc, callbacks) {
  bindKeyboardActivators();

  /** Son bakılan hatlar: yalnız cihazda, en çok 5. */
  async function sonHatlariOku() {
    if (!Array.isArray(S.sonHatlar)) {
      const kayit = await KV.get("sonHatlar").catch(() => null);
      S.sonHatlar = Array.isArray(kayit) ? kayit.filter((k) => typeof k === "string") : [];
    }
    return S.sonHatlar;
  }
  async function sonHatEkle(hat) {
    S.sonHatlar = [hat, ...(await sonHatlariOku()).filter((k) => k !== hat)].slice(0, 5);
    await KV.set("sonHatlar", S.sonHatlar);
  }

  async function renderList(p, ilk) {
    if (ilk) {
      callbacks.onYukle(t("bus.title"), false);
      mc.aktifHatlarAyarla([]);
    }
    const [hatlar, duyurular] = await Promise.all([
      API.iett.hatlar(),
      API.iett.duyurular ? API.iett.duyurular().catch(() => []) : Promise.resolve([]),
    ]);

    const q = (S.arama || "").trim().toLocaleUpperCase("tr");
    const kat = S.busKat || "tumu"; // tumu | fav | mb | duyuru
    const duyuruMap = new Map();
    for (const d of duyurular || []) {
      const k = String(d.hat || d.HATKODU || "").trim();
      if (!k) continue;
      if (!duyuruMap.has(k)) duyuruMap.set(k, []);
      duyuruMap.get(k).push(d.mesaj || d.MESAJ || d.tip || t("bus.alertDefault"));
    }

    const katChip = (id, label, icon) =>
      chip({
        label: icon ? raw(`${iconSvg(icon, 14)} ${esc(label)}`) : label,
        active: kat === id,
        attrs: { "data-bus-kat": id },
      });
    const countNote = (n) => raw(`<span class="soluk">${esc(t("nearby.linesCount", { n }))}</span>`);
    const foldersBtn = () => raw(`<button type="button" class="btn kucuk" data-klasor-yonet="">${iconSvg("folder", 13)} ${esc(t("favorites.folders"))}</button>`);

    // Üstteki "Otobüs" sekmesi başlığı zaten söylüyor; başlık yalnız ekran okuyucuya kalır.
    let html = `<div class="sr-only">${callbacks.baslikHTML(esc(t("bus.title")), false)}</div>`;
    html += `
      <div class="arama-kutu">
        <span class="arama-ikon" aria-hidden="true">${iconSvg("search", 17)}</span>
        <input type="search" class="giris" id="ara" aria-label="${esc(t("bus.searchLabel"))}" placeholder="${esc(t("bus.searchPlaceholder"))}" value="${esc(S.arama || "")}" autocomplete="off" autocapitalize="characters">
      </div>
      <div class="cip-satir" role="group" aria-label="${esc(t("bus.categoriesAria"))}">
        ${katChip("tumu", t("bus.catAll"))}
        ${katChip("fav", t("bus.catFav"), "starFill")}
        ${katChip("mb", t("bus.catMb"), "mb")}
        ${katChip("duyuru", `${t("bus.catAnn")} (${duyuruMap.size})`, "alert")}
      </div>`;

    const folders = favoriteFoldersFor(S);
    const activeFolder = S.favKlasor ? folders.find((f) => f.id === S.favKlasor) || null : null;

    const satir = (h) => {
      const fav = S.favoriler.includes(h.kod);
      const mb = metrobusMu(h);
      const dVar = duyuruMap.has(h.kod);
      const favLabel = fav ? t("bus.favRemove", { hat: h.kod }) : t("bus.favAdd", { hat: h.kod });
      const lineFolders = fav ? folders.filter((f) => f.lines.includes(h.kod)) : [];
      const folderTags = lineFolders.length
        ? `<span class="klasor-etiketler">${lineFolders
            .map((folder) => `<span class="klasor-etiket">${iconSvg("folder", 11)} ${esc(folder.name)}</span>`)
            .join("")}</span>`
        : "";
      return `
        <div class="kart satir tik" data-hat="${esc(h.kod)}">
          <button type="button" class="kart-sol kart-dugme" data-kart-ac="${esc(h.kod)}">
            <span class="bas">
              <span class="rozet ${mb ? "mb" : "otobus"}" style="${mb ? "" : accessibleBadgeStyle(renkKod(h.kod))}">${iconSvg(mb ? "mb" : "otobus", 13)} ${esc(h.kod)}</span>
              <span>${esc(bas(h.ad))}</span>
            </span>
            ${dVar ? `<span class="hat-duyuru-rozet">${statusPill({ kind: "uyari", text: t("rail.hasAlert") })}</span>` : ""}
            ${folderTags}
          </button>
          <div class="kart-sag">
            <button type="button" class="btn ikon fav-btn" data-fav="${esc(h.kod)}" title="${esc(favLabel)}" aria-label="${esc(favLabel)}" aria-pressed="${fav ? "true" : "false"}">${iconSvg(fav ? "starFill" : "star", 20)}</button>
          </div>
        </div>`;
    };

    if (q) {
      const bulunan = hatlar
        .filter((h) => h.kod.startsWith(q))
        .concat(hatlar.filter((h) => !h.kod.startsWith(q) && (h.kod.includes(q) || h.ad.toLocaleUpperCase("tr").includes(q))))
        .slice(0, 40);
      html += sectionHeader({ title: t("bus.results"), trailing: countNote(bulunan.length) });
      html += `<div class="liste">${bulunan.map(satir).join("") || `${emptyState({ message: t("bus.noMatch") })}`}</div>`;
    } else if (kat === "duyuru") {
      const duyurulu = hatlar.filter((h) => duyuruMap.has(h.kod));
      html += sectionHeader({ title: t("bus.annLines"), trailing: countNote(duyurulu.length) });
      html += `<div class="liste">${duyurulu.map(satir).join("") || `${emptyState({ message: t("bus.noAnn") })}`}</div>`;
    } else if (kat === "mb") {
      const mb = hatlar.filter(metrobusMu).sort((a, b) => a.kod.localeCompare(b.kod, "tr"));
      html += sectionHeader({ title: t("bus.mbLines"), trailing: countNote(mb.length) });
      html += `<div class="liste">${mb.map(satir).join("") || `${emptyState({ message: t("bus.noMatch") })}`}</div>`;
    } else if (kat === "fav") {
      const visibleCodes = activeFolder ? S.favoriler.filter((k) => activeFolder.lines.includes(k)) : S.favoriler;
      const favs = visibleCodes.map((k) => hatlar.find((h) => h.kod === k) || { kod: k, ad: "" });
      html += `
        <div class="baslik-satir">
          <h2>${esc(t("bus.favLines"))}</h2>
          <span class="u-flex u-items-center u-gap-8">
            <span class="soluk">${esc(t("nearby.linesCount", { n: favs.length }))}</span>
            ${foldersBtn()}
          </span>
        </div>`;
      if (folders.length) {
        html += `
          <div class="cip-satir" role="group" aria-label="${esc(t("favorites.folderFilterAria"))}">
            ${chip({ label: t("common.all"), active: !activeFolder, attrs: { "data-fav-klasor": "" } })}
            ${folders
              .map((folder) =>
                chip({
                  label: raw(`${iconSvg("folder", 13)} ${esc(folder.name)} (${folder.lines.length})`),
                  active: activeFolder?.id === folder.id,
                  attrs: { "data-fav-klasor": folder.id },
                })
              )
              .join("")}
          </div>`;
      }
      if (!favs.length && activeFolder) {
        html += `
          ${emptyState({
            message: t("favorites.emptyFolderLines", { name: activeFolder.name }),
            actions: [
              button({ label: t("favorites.editMembers"), size: "kucuk", variant: "birincil", attrs: { "data-klasor-yonet": activeFolder.id } }),
              button({ label: t("favorites.clearFilter"), size: "kucuk", attrs: { "data-fav-klasor": "" } }),
            ],
          })}`;
      } else {
        html += `<div class="liste">${favs.map(satir).join("") || `${emptyState({ message: t("bus.noFavShort") })}`}</div>`;
      }
    } else {
      const favs = S.favoriler.map((k) => hatlar.find((h) => h.kod === k) || { kod: k, ad: "" });
      const sonlar = (await sonHatlariOku()).filter((k) => !S.favoriler.includes(k)).map((k) => hatlar.find((x) => x.kod === k)).filter(Boolean);
      // Boş favori bölümü gösterilmez: ilk ekran hat listesine kalır (ekleme, satırdaki yıldızdan).
      if (favs.length) {
        html += sectionHeader({ title: t("bus.favLines"), trailing: foldersBtn() });
        html += `<div class="liste">${favs.map(satir).join("")}</div>`;
      }
      if (sonlar.length) {
        html += sectionHeader({ title: t("bus.recentLines") });
        html += `<div class="liste">${sonlar.map(satir).join("")}</div>`;
      }
      const mb = hatlar.filter(metrobusMu).sort((a, b) => a.kod.localeCompare(b.kod, "tr"));
      html += sectionHeader({ title: t("bus.mbLines") });
      html += `<div class="liste">${mb.map(satir).join("")}</div>`;
      html += `<p class="u-mt-12 alt">${esc(t("bus.totalInfo", { n: hatlar.length }))}</p>`;
    }

    return html;
  }

  async function renderLine(p, ilk, no) {
    const hat = p.hat;
    if (ilk) {
      callbacks.onYukle(esc(hat), true);
      mc.aktifHatlarAyarla([hat]);
    }
    // Hat sayfası durak listesini hemen gösterir; canlı konum, duyurular ve sefer saatleri en fazla
    // bütçe kadar beklenir, geç gelen veri sayfayı bir kez yeniden çizer.
    const geciken = () => {
      const p2 = callbacks.sayfa();
      if (no === callbacks.getCizimNo() && p2.tur === "hat" && p2.hat === hat) callbacks.panelYenile?.();
    };
    const [v, hatDuyurular] = await Promise.all([
      mc.hatHazirla(hat),
      API.iett.hatDuyurulari
        ? withinBudget(API.iett.hatDuyurulari(hat).catch(() => []), FIRST_PAINT_BUDGET_MS, [], geciken)
        : Promise.resolve([]),
    ]);
    if (!v.otobusler || ilk) {
      const konum = API.iett.konum(hat).then(
        (l) => {
          mc.temizleCanliHata?.(hat);
          mc.konumIsle(hat, l);
        },
        (err) => {
          mc.kaydetCanliHata?.(hat, err);
          if (!v.otobusler) v.otobusler = [];
        },
      );
      await withinBudget(konum, FIRST_PAINT_BUDGET_MS, undefined, geciken);
    }
    if (no !== callbacks.getCizimNo()) return null;
    if (!v.seferler) {
      v.seferlerYukleniyor ||= API.iett.seferler(hat).then(
        (seferler) => { v.seferler = seferler; },
        () => { v.seferler = {}; },
      ).finally(() => { v.seferlerYukleniyor = null; });
      await withinBudget(v.seferlerYukleniyor, FIRST_PAINT_BUDGET_MS, undefined, geciken);
    }

    const yonler = Object.keys(v.duraklar).sort();
    if (ilk && yonler.length) void sonHatEkle(hat).catch(() => {});
    if (!yonler.includes(p.yon)) p.yon = yonler[0];
    if (!p.gun) p.gun = Zaman.gunTipi();

    const liste = v.duraklar[p.yon] || [];
    const b = v.bilgi || {};
    const fav = S.favoriler.includes(hat);
    const favLabel = fav ? t("bus.favRemove", { hat }) : t("bus.favAdd", { hat });

    if (ilk || p.cizilenYon !== p.yon) {
      mc.katman.clearLayers();
      const pts = mc.guzergahCiz(hat, p.yon);
      if (ilk) mc.sigdir(S.ben ? pts.concat([[S.ben.lat, S.ben.lon]]) : pts);
      p.cizilenYon = p.yon;
    }
    mc.aracCiz(hat);

    const folderBtn = fav
      ? `<button type="button" class="btn ikon" data-klasor-yonet-hat="${esc(hat)}" title="${esc(t("favorites.lineFolders"))}" aria-label="${esc(t("favorites.lineFolders"))}">${iconSvg("folder", 18)}</button>`
      : "";
    const favBtn = `<span class="u-inline-flex u-items-center u-gap-4">${folderBtn}<button type="button" class="btn ikon fav-btn" data-fav="${esc(hat)}" title="${esc(favLabel)}" aria-label="${esc(favLabel)}" aria-pressed="${fav ? "true" : "false"}">${iconSvg(fav ? "starFill" : "star", 22)}</button></span>`;
    let html = callbacks.baslikHTML(
      `${lineBadge({ code: hat, color: v.renk, icon: raw(iconSvg(v.mb ? "mb" : "otobus", 14)) })} <span class="u-text-md">${esc(bas(b.ad || ""))}</span>`,
      true,
      favBtn
    );

    const liveErr = S.canliHata?.[hat] || null;
    // Hata sırasında son başarılı konumlar ekranda kalır; "canlı" yerine "eski veri" + saat gösterilir.
    const liveState = { hasData: Boolean((v.otobusler || []).length), lastOkMs: v.zaman ?? null };
    const lineFresh = summarizeVehiclesFreshness(v.otobusler);
    const lineAgeHTML = renderGpsAgeHTML({
      sonGuncellemeSn: lineFresh.freshestSec,
      gpsTier: lineFresh.state === "stale" ? "stale" : lineFresh.freshestSec <= FRESH_GPS_SEC ? "fresh" : "aging",
    }, { liveMs: lineFresh.freshestMs });
    const lineStatusHTML =
      liveErr
        ? `${liveErrorPill(liveErr, liveState)}`
        : lineFresh.state === "live"
        ? `<span class="canli">${esc(t("common.live"))}</span>`
        : lineFresh.state === "stale"
        ? `${statusPill({ kind: "eski", text: t("eta.status.STALE") })} ${lineAgeHTML}`
        : lineFresh.state === "missing"
        ? `<span class="durum-rozet soluk">${esc(t("eta.gpsUnknown"))}</span>`
        : `<span class="durum-rozet soluk">${esc(t("eta.noLiveVehicle"))}</span>`;

    html += `<div class="u-mb-8 alt">${[
      b.dk ? t("bus.tripDuration", { n: Math.round(b.dk) }) : "",
      // Araç yokken yalnız "Canlı araç yok" yazılır; "0 araç seferde" aynı şeyi tekrar ediyordu.
      v.otobusler?.length ? t("bus.inService", { n: v.otobusler.length }) : "",
    ]
      .filter(Boolean)
      .map(esc)
      .join(" · ")} ${lineStatusHTML}</div>`;

    html += `${liveErrorBanner(liveErr, liveState)}`;

    // Announcements banner
    const duyuruMetinleri = [...new Set((hatDuyurular || []).map((d) => d.mesaj || d.MESAJ || d.tip || "").filter(Boolean))];
    const duyuruHTML = duyuruMetinleri
      .map((msg) => `<div class="duyuru"><span class="duyuru-ikon">${iconSvg("alert", 18)}</span><span>${esc(readableAnnouncement(msg))}</span></div>`)
      .join("");
    // Canlı yenileme sayfayı yeniden çizer: kullanıcının açtığı liste kapanmasın.
    const duyuruAcik = typeof document !== "undefined" && document.querySelector?.(".hat-duyurular")?.open === true && !ilk;
    // Birden çok duyuru tek satıra toplanır: yön, sıradaki otobüs ve duraklar ilk ekranda kalsın.
    html += duyuruMetinleri.length > 1
      ? `<details class="hat-duyurular"${duyuruAcik ? " open" : ""}><summary class="duyuru"><span class="duyuru-ikon">${iconSvg("alert", 18)}</span><b>${esc(t("bus.lineAnnouncements", { n: duyuruMetinleri.length }))}</b><span class="hat-duyurular-ok" aria-hidden="true">${iconSvg("chevronRight", 16)}</span></summary>${duyuruHTML}</details>`
      : duyuruHTML;

    // Timetable metadata (also used for schedule-based fallback estimate during live outage)
    const gunler = v.seferler?.[p.yon] || {};
    const saatler = gunler[p.gun] || [];
    const bugun = p.gun === Zaman.gunTipi();
    const simdi = Zaman.simdi();
    const sonraki = bugun ? saatler.find((s) => Zaman.dk(s) >= simdi) : null;

    // Direction switcher
    html += `<div class="segment" role="group" aria-label="${esc(t("bus.directionAria"))}">${yonler
      .map((y) => {
        const l = v.duraklar[y];
        const active = y === p.yon;
        return `<button type="button" data-yon="${esc(y)}" class="${active ? "aktif" : ""}" aria-pressed="${active ? "true" : "false"}">→ ${esc(bas(l[l.length - 1].ad))}</button>`;
      })
      .join("")}</div>`;

    const h = mc.hedefDurak(hat, p.yon);
    mc.hedefKatmani.clearLayers();
    if (h) {
      mc.durakIsaretle(hat, h.d, v.renk);
      const gel = mc.yaklasanOtobusler(hat, p.yon, h.i).slice(0, 4);
      const watched = Boolean(NotificationEngine.getStopWatch(hat, h.d.kod, p.yon));
      const emptyApproachingHTML =
        liveErr && sonraki
          ? `<div class="alt">${statusPill({ kind: "tarife", text: t("eta.sourceSchedule") })} ${esc(t("bus.scheduleEstimate", { time: sonraki }))}</div>`
          : `<div class="alt">${esc(liveErr ? liveErrorMessage(liveErr.kind) : t("nearby.noApproaching"))}</div>`;
      html += `
        <div class="u-mb-10 kart">
          <div class="u-flex u-items-center u-justify-between u-gap-8 u-wrap">
            <div class="alt">${esc(h.secili ? t("nearby.myStop") : t("nearby.nearestStop"))}: <b class="u-ink">${esc(bas(h.d.ad))}</b>${h.metre != null ? " · " + metre(h.metre) : ""}</div>
            <button type="button" class="btn kucuk ${watched ? "birincil" : ""}" data-bildir-hat="${esc(hat)}" data-bildir-durak="${esc(h.d.kod)}" data-bildir-ad="${esc(bas(h.d.ad))}" data-bildir-yon="${esc(p.yon)}" aria-pressed="${watched ? "true" : "false"}">${esc(stopWatchLabel(watched))}</button>
          </div>
          <div class="u-mt-6 liste">${gel.length ? gel.map((x) => otobusSatiriHTML(hat, x)).join("") : emptyApproachingHTML}</div>
        </div>`;
    } else {
      html += `<div class="u-mb-8 alt">${esc(t("bus.pickStopHint"))}</div>`;
    }

    // Timetable

    // Tarife durak listesinin altında durur: yolcu önce sıradaki otobüsü ve durağını arar.
    const durakOncesi = html;
    html = "";
    html += sectionHeader({ title: t("bus.timetable"), trailing: raw(`<span class="soluk">${esc(t("bus.departureFrom", { ad: bas(liste[0]?.ad || "") }))}</span>`) });
    const saatlerAcik = typeof document !== "undefined" && document.querySelector?.(".hat-saatler")?.open === true && !ilk;
    if (sonraki) {
      const siradakiler = saatler.slice(saatler.indexOf(sonraki), saatler.indexOf(sonraki) + 3);
      html += `<div class="hat-siradaki">${siradakiler.map((s, i) => `<time class="sure tarife${i ? "" : " u-next-time"}">${esc(s)}</time>`).join("")}<span class="alt">${esc(t("data.schedule"))}</span></div>`;
    }
    html += `<details class="hat-saatler"${saatlerAcik ? " open" : ""}><summary class="btn">${iconSvg("clock", 15)} ${esc(t("bus.allTimes"))}</summary>`;
    html += `<div class="segment" role="group" aria-label="${esc(t("bus.dayTypeAria"))}">${["I", "C", "P"]
      .map((g) => {
        const active = g === p.gun;
        return `<button type="button" data-gun="${g}" class="${active ? "aktif" : ""}" aria-pressed="${active ? "true" : "false"}">${esc(dayLabel(g))}${g === Zaman.gunTipi() ? " •" : ""}</button>`;
      })
      .join("")}</div>`;

    html += `<div class="u-mb-12 kart">`;
    if (saatler.length) {
      if (sonraki) {
        const remaining = Zaman.dk(sonraki) - simdi;
        const countdown = remaining === 0
          ? t("common.now")
          : remaining < 60
          ? t("bus.departureIn", { n: remaining })
          : t("bus.departureInHours", { h: Math.floor(remaining / 60), m: remaining % 60 });
        html += `<div class="alt">${statusPill({ kind: "tarife", text: t("eta.sourceSchedule") })} ${esc(t("bus.nextDep"))} <b class="u-ink">${esc(sonraki)}</b> · ${esc(countdown)}</div>`;
      }
      html += `<div class="u-flex u-wrap u-gap-6 u-mt-4">${saatler
        .map((s) => {
          const gecti = bugun && Zaman.dk(s) < simdi;
          const isNext = s === sonraki;
          return `<span class="sure tarife${gecti ? " u-bg-transparent" : isNext ? " u-next-time" : ""}">${esc(s)}</span>`;
        })
        .join("")}</div>`;
    } else {
      html += `<div class="alt">${esc(t(v.seferler ? "bus.noSchedule" : "bus.scheduleLoading"))}</div>`;
    }
    html += `</div></details>`;
    const tarifeHTML = html;
    html = durakOncesi;

    // Interactive Stop Timeline with Live Vehicles
    const durakta = {};
    const arada = {};
    const hiz0 = v.hiz || 15;
    const lineIncidents = mc.getTrafikIncidents?.() || [];
    for (const a of S.arac.values()) {
      if (a.hat !== hat || a.yon !== p.yon) continue;
      const yer = mc.aracYeri(liste, a);
      if (!yer) continue;
      let eta = null;
      if (h && h.i >= yer.sonraki) {
        if (typeof EtaEngine?.predict === "function") {
          eta = EtaEngine.predict(
            liste,
            { ...(a.b || {}), lat: a.gor.lat, lon: a.gor.lon },
            h.i,
            buildBusEtaContext(v, a, lineIncidents)
          );
        } else {
          eta = Core.varisTahmini(liste, a.gor, h.i, mc.aracHizi(hat, a.kapino) || hiz0);
        }
      }
      const trust = describeEtaTrust(eta, { fallbackAgeSec: parseGpsAgeSec(a.b?.zaman) });
      const kayit = { a, yer, t: eta, trust };
      if (yer.durakta != null) (durakta[yer.durakta] ||= []).push(kayit);
      else (arada[yer.sonraki] ||= []).push(kayit);
    }

    const kalanYazi = (k) => {
      if (!k.t) return "";
      const suffix = k.trust?.isStale ? ` (${esc(t("eta.status.STALE"))})` : "";
      return ` · <b>${esc(k.trust.pillText)}</b>${suffix}`;
    };
    let lis = "";
    liste.forEach((d, i) => {
      for (const k of (arada[i] || []).sort((x, y) => y.yer.oran - x.yer.oran)) {
        const staleCls = k.trust?.isStale ? " eski" : "";
        lis += `
          <li class="durak-satir arada">
            <button type="button" class="durak-btn tik" data-arac="${esc(k.a.kapino)}">
              <span class="arac-cip${staleCls}" style="${accessibleBadgeStyle(v.renk)}">${iconSvg(v.mb ? "mb" : "otobus", 12)} ${esc(k.a.kapino)}</span>
              <span class="alt">${esc(t("bus.toStopDist", { ad: bas(d.ad), m: metre(k.yer.metre) }))}${kalanYazi(k)}</span>
            </button>
          </li>`;
      }
      const bu = durakta[i] || [];
      lis += `
        <li class="durak-satir${h && h.i === i ? " aktif" : ""}">
          <button type="button" class="durak-btn tik" data-durak="${i}"${h && h.i === i ? ` aria-current="true"` : ""}><span>${esc(bas(d.ad))}</span></button>
          ${bu.length ? `<span class="durak-araclar">${bu.map((k) => `<button type="button" class="u-border-0 u-pointer arac-cip${k.trust?.isStale ? " eski" : ""}" data-arac="${esc(k.a.kapino)}" style="${accessibleBadgeStyle(v.renk)}">${iconSvg(v.mb ? "mb" : "otobus", 12)} ${esc(k.a.kapino)}</button>`).join("")}</span>` : ""}
        </li>`;
    });

    const toplam = Object.values(durakta).flat().length + Object.values(arada).flat().length;
    html += sectionHeader({ title: t("bus.stops", { n: liste.length }), trailing: raw(`<span class="soluk">${esc(t("bus.vehiclesOnDir", { n: toplam }))}</span>`) });
    html += `<div class="kart"><ol class="duraklar" style="--hat-renk:${esc(safeColor(v.renk))}">${lis}</ol></div>`;
    html += tarifeHTML;
    html += hataBildirHTML(t("report.lineTopic", { hat }));
    return html;
  }

  async function renderVehicle(p, ilk, no) {
    const key = p.hat + "/" + p.kapino;
    if (ilk) {
      mc.aktifHatlarAyarla([p.hat]);
      callbacks.onYukle(`${esc(p.hat)} · ${esc(p.kapino)}`, true);
    }
    const v = await mc.hatHazirla(p.hat);
    if (!v.otobusler || ilk) {
      try {
        const l = await API.iett.konum(p.hat);
        mc.temizleCanliHata?.(p.hat);
        mc.konumIsle(p.hat, l);
      } catch (err) {
        mc.kaydetCanliHata?.(p.hat, err);
        if (!v.otobusler) v.otobusler = [];
      }
    }
    if (no !== callbacks.getCizimNo()) return null;

    const a = S.arac.get(key);
    // Hat odağı: yalnız bu aracın yönündeki güzergâh, duraklar ve aynı hat+yön araçları çizilir.
    // Yön sonradan gelirse güzergâh bir kez yenilenir; iki yön birlikte çizilmez.
    mc.enterLineFocus({ hat: p.hat, kapino: p.kapino, yon: a?.yon }, { takip: false });
    if (a && ilk) mc.map.setView([a.gor.lat, a.gor.lon], Math.max(mc.map.getZoom(), 15));
    if (a) {
      mc.hedefKatmani.clearLayers();
      const hd = mc.hedefDurak(p.hat, a.yon);
      if (hd) mc.durakIsaretle(p.hat, hd.d, v.renk);
    }
    if (!v.seferler) {
      API.iett
        .seferler(p.hat)
        .then((x) => {
          v.seferler = x || {};
          if (callbacks.sayfa() === p) callbacks.panelYenile();
        })
        .catch(() => {
          v.seferler = {};
        });
    }

    const baslik = callbacks.baslikHTML(
      `${lineBadge({ code: p.hat, color: v.renk, icon: raw(iconSvg(v.mb ? "mb" : "otobus", 14)) })} <span class="u-text-md">${esc(t("bus.vehicleLabel", { id: p.kapino }))}</span>`,
      true
    );

    const liveErr = S.canliHata?.[p.hat] || null;
    const liveErrBanner = `${liveErrorBanner(liveErr, { hasData: Boolean(a), lastOkMs: v.zaman ?? null })}`;

    if (!a) {
      return baslik + liveErrBanner + `${emptyState({ message: t("bus.vehicleMissing") })}`;
    }

    const liste = v.duraklar?.[a.yon] || [];
    const simdi = Zaman.simdi();
    const s = liste.length ? Core.siradakiDurak(liste, a.gor) : -1;
    const hiz = mc.aracHizi(p.hat, a.kapino);
    const ti = mc.getTrafikIndeks?.()?.TI ?? null;
    const incidents = mc.getTrafikIncidents?.() || [];
    const etaCtx = buildBusEtaContext(v, a, incidents);
    const tah = (i) => {
      if (!liste.length || s < 0 || i < s) return null;
      if (typeof EtaEngine?.predict === "function") {
        return EtaEngine.predict(liste, { ...(a.b || {}), lat: a.gor.lat, lon: a.gor.lon }, i, etaCtx);
      }
      return Core.varisTahmini(liste, a.gor, i, hiz);
    };

    const hd = mc.hedefDurak(p.hat, a.yon);
    const tEta = hd && s >= 0 ? tah(hd.i) : null;
    const refEta = tEta || (liste.length && s >= 0 ? tah(Math.min(liste.length - 1, s)) : null);
    const validMs = parseGpsTimestampMs(a.b?.zaman);
    const fallbackAgeSec = refEta?.sonGuncellemeSn != null ? refEta.sonGuncellemeSn : parseGpsAgeSec(a.b?.zaman);
    const refTrust = describeEtaTrust(refEta, { fallbackAgeSec });
    const etaTrust = tEta ? describeEtaTrust(tEta, { fallbackAgeSec }) : null;

    const badges = [];
    const trustBadges = renderTrustBadgesHTML(refTrust, { compact: false, showOnTime: true });
    if (trustBadges) badges.push(trustBadges);
    if ((a.b?.sapma || a.b?.deviation) && refTrust.durumKod !== "OFF_ROUTE") {
      badges.push(`${statusPill({ kind: "uyari", text: t("eta.deviation") })}`);
    }
    if ((a.b?.gecikme || a.b?.delayed) && refTrust.durumKod !== "DELAYED") {
      badges.push(`${statusPill({ kind: "uyari", text: t("eta.delayed") })}`);
    }
    if (a.b?.hizmetDisi || a.b?.outOfService) {
      badges.push(`${statusPill({ kind: "hata", text: t("eta.outOfService") })}`);
    }

    const plaka = refEta?.plaka || a.b?.plaka || a.b?.plate || "";
    const operator = refEta?.operator || a.b?.operator || v.bilgi?.operator || "";
    const gpsAgeSpan = renderGpsAgeHTML(refTrust, { prefix: false, liveMs: validMs });
    const lastUpdateDetail =
      refTrust.sonGuncellemeSn != null && validMs != null
        ? `<b class="u-ink">${esc(gpsClock.format(validMs))}</b> · ${gpsAgeSpan}`
        : gpsAgeSpan;

    let kart = `${liveErrBanner}<div class="kart">`;
    if (a.sonGorulme) {
      kart += `<div class="eta-not son-gorulme" role="note">${iconSvg("alert", 14)} <span>${esc(t("bus.lastSeenNotice"))}</span></div>`;
    }
    if (liste.length) {
      kart += `<div class="u-justify-between bas"><span>→ ${esc(bas(liste[liste.length - 1].ad))}</span><span class="u-flex u-gap-4 u-wrap">${badges.join("")}</span></div>`;
    } else if (badges.length) {
      kart += `<div class="eta-guven-serit">${badges.join("")}</div>`;
    }
    if (v.bilgi?.ad) kart += `<div class="alt">${esc(bas(v.bilgi.ad))}</div>`;
    kart += `<div class="alt">${esc(t("eta.lastUpdate"))}: ${lastUpdateDetail}${a.hiz != null ? ` · ~${Math.round(a.hiz)} ${esc(t("unit.kmh"))}` : ""}</div>`;
    if (plaka || operator) {
      kart += `<div class="alt">${plaka ? `${esc(t("eta.plate"))}: <b class="u-ink">${esc(plaka)}</b>` : ""}${plaka && operator ? " · " : ""}${operator ? `${esc(t("eta.operator"))}: <b class="u-ink">${esc(operator)}</b>` : ""}</div>`;
    }

    const yer = liste.length ? mc.aracYeri(liste, a) : null;
    if (yer) {
      kart += `<div class="u-bg-surface-2 u-my-6 kart">
        <div class="alt">${iconSvg("konum", 14)} <b class="u-ink">${esc(t("bus.nowAt"))}</b> ${
        yer.durakta != null
          ? esc(t("bus.atStop", { ad: bas(liste[yer.durakta].ad) }))
          : yer.sonraki > 0
          ? `<b>${esc(bas(liste[yer.sonraki - 1].ad))}</b> → <b>${esc(bas(liste[yer.sonraki].ad))}</b> (${metre(yer.metre)})`
          : esc(t("bus.toStopDist", { ad: bas(liste[0].ad), m: metre(yer.metre) }))
      }</div></div>`;
    }

    if (hd && s >= 0) {
      const watched = Boolean(NotificationEngine.getStopWatch(p.hat, hd.d.kod, a.yon));
      const minUnit = t("unit.minShort");
      const speedVal = Number.isFinite(tEta?.hizKmSa) ? `${Math.round(tEta.hizKmSa)} ${t("unit.kmh")}` : "–";
      const trafficFactor =
        Number.isFinite(tEta?.trafikEtkisiDk) && tEta.trafikEtkisiDk > 0
          ? `+${Number(tEta.trafikEtkisiDk).toFixed(1)} ${minUnit}`
          : ti != null
          ? `%${Math.round(ti)}`
          : "–";
      const dwellMin = Number.isFinite(tEta?.duraklamaDk)
        ? `${Number(tEta.duraklamaDk).toFixed(1)} ${minUnit}`
        : "–";
      const delayBadge =
        Number.isFinite(tEta?.gecikmeDk) && tEta.gecikmeDk >= 1
          ? `${statusPill({ kind: "uyari", text: t("eta.delayAmount", { n: Number(tEta.gecikmeDk).toFixed(1) }) })}`
          : "";
      const hasIncident = Number.isFinite(tEta?.kazaEtkisiDk) && tEta.kazaEtkisiDk > 0;
      const cardVariant = etaTrust ? etaTrust.cardClass : "eksik-kart";
      const etaHeadlineColor =
        etaTrust?.isStale
          ? "var(--uyari)"
          : etaTrust?.isOffRoute
          ? "var(--hata)"
          : etaTrust?.isMissing
          ? "var(--soluk)"
          : "var(--vurgu)";
      const clockText =
        tEta && Number.isFinite(tEta.dakika)
          ? `${etaTrust?.isLive && !etaTrust?.isMissing ? "" : "~"}${saat(simdi + tEta.dakika)}`
          : "";
      const liveEtaAttr = etaTrust?.canSurgicalUpdate ? ` data-live-eta="${esc(key)}"` : "";

      kart += `<div class="kart eta-detay-kart ${cardVariant}">
        <div class="u-flex u-items-center u-justify-between u-gap-8 u-wrap">
          <div class="alt">${esc(hd.secili ? t("nearby.myStop") : t("nearby.nearestStop"))} (${esc(bas(hd.d.ad))})</div>
          <button type="button" class="btn kucuk ${watched ? "birincil" : ""}" data-bildir-hat="${esc(p.hat)}" data-bildir-durak="${esc(hd.d.kod)}" data-bildir-ad="${esc(bas(hd.d.ad))}" data-bildir-yon="${esc(a.yon)}" aria-pressed="${watched ? "true" : "false"}">${esc(stopWatchLabel(watched))}</button>
        </div>
        ${
          tEta && etaTrust
            ? `<div class="u-fg-var u-text-xl bas" style="--fg:${etaHeadlineColor}"${liveEtaAttr}>${esc(etaTrust.pillText)} <span class="alt">${esc(t("eta.stopsAway", { n: tEta.durakSayisi }))} · ${metre(tEta.metre)}${clockText ? ` · ${esc(clockText)}` : ""}</span></div>
               <div class="eta-guven-serit">
                 ${renderTrustBadgesHTML(etaTrust, { compact: false, showOnTime: true })}
                 ${renderGpsAgeHTML(etaTrust, { prefix: true, liveMs: validMs })}
                 ${delayBadge}
               </div>
               ${etaTrust.notice ? `<div class="eta-not">${iconSvg("alert", 14)} <span>${esc(etaTrust.notice)}</span></div>` : ""}
               <div class="u-mt-4 u-gap-8 u-wrap alt">
                 <span>${esc(t("eta.speed"))}: <b>${esc(speedVal)}</b></span>
                 <span>· ${esc(t("eta.trafficImpact"))}: <b>${esc(trafficFactor)}</b></span>
                 <span>· ${esc(t("eta.stopDwell"))}: <b>${esc(dwellMin)}</b></span>
                 ${hasIncident ? `<span class="durum-rozet uyari">${iconSvg("alert", 12)} ${esc(t("eta.incidentWarn"))} (+${Math.round(tEta.kazaEtkisiDk)} ${esc(minUnit)})</span>` : ""}
               </div>`
            : `<div class="alt">${esc(t("bus.passedStop"))}</div>`
        }
      </div>`;
    }

    if (s >= 0) {
      const son = liste.length - 1;
      const approxPrefix = refTrust.isLive && !refTrust.isMissing ? "" : "~";
      const satirlar = [];
      for (let i = s; i <= son && satirlar.length < 5; i++) {
        const tItem = tah(i);
        if (tItem && Number.isFinite(tItem.dakika)) {
          satirlar.push(`<div class="u-justify-between u-w-full alt"><span>${esc(bas(liste[i].ad))}</span><b class="${approxPrefix ? "u-muted" : "u-ink"}">${approxPrefix}${saat(simdi + tItem.dakika)}</b></div>`);
        }
      }
      const yuzde = Math.round((s / Math.max(1, son)) * 100);
      kart += `
        <div class="u-m-6-0-4 baslik-satir"><h3>${esc(t("bus.nextStops"))}</h3><span class="soluk">${esc(t("bus.remaining", { n: son - s + 1 }))}</span></div>
        ${satirlar.join("")}
        <div class="doluluk-bar"><span style="--fill:${yuzde}%;--bg:${esc(safeColor(v.renk))}"></span></div>
        <div class="u-justify-between alt"><span>${esc(bas(liste[0].ad))}</span><span>%${yuzde}</span></div>`;
    }

    const tracking = mc.getTakipArac() === key;
    kart += `
      <div class="u-flex u-gap-8 u-mt-10">
        <button type="button" class="u-grow btn" data-ak="takip" aria-pressed="${tracking ? "true" : "false"}">${esc(tracking ? t("bus.following") : t("bus.followMap"))}</button>
        <button type="button" class="u-grow btn birincil" data-ak="hat" data-akhat="${esc(p.hat)}" data-akyon="${esc(a.yon)}">${esc(t("bus.linePage"))}</button>
      </div>
    </div>`;

    return baslik + kart;
  }

  return { renderList, renderLine, renderVehicle };
}
