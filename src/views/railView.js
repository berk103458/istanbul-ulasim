/**
 * İstanbul Ulaşım v5.0 — Raylı Sistem (Marmaray 43 İstasyon, Metro, Tramvay, Füniküler, Teleferik)
 */
import { mapGraphics } from "../map/transitMap.js";
import { Zaman, gelecekSaatler } from "../core/time.js";
import { Core } from "../core/geo.js";
import { API } from "../core/api.js";
import { FIRST_PAINT_BUDGET_MS, withinBudget } from "../core/budget.js";
import { Plan } from "../core/router.js";
import { railRouteLatLngs, railStationPoints } from "../core/routeShapes.js";
import { findMarmarayStationIndex, marmarayStationList } from "../core/marmaray.js";
import {
  formatStopNameWithDirection,
  inferMarmarayStationDirection,
  inferRailStationDirection,
  yonHedefTemizle,
} from "../core/stopDirection.js";
import { iconSvg } from "../ui/icons.js";
import { getLang, t } from "../i18n/index.js";
import { esc, raw } from "../ui/html.js";
import { emptyState, errorState, lineBadge, listRow, sectionHeader, statusPill } from "../ui/components/index.js";
import { metre, saat, hataMesaji, kalanSonra } from "../ui/format.js";
import { bindKeyboardActivators, safeColor } from "./a11y.js";
import { renderClosureNoticeHTML } from "./stopDetail/announcements.js";
import { lineClosure } from "../../shared/lineClosures.js";
import { veriEtiketiHTML } from "../ui/dataLabel.js";
import { hataBildirHTML } from "../ui/reportLink.js";


const chevron = () => raw(iconSvg("chevronRight", 16));
const countNote = (text) => raw(`<span class="soluk">${esc(text)}</span>`);
const marmarayBadge = (size = 13) => `<span class="rozet marmaray">${iconSvg("marmaray", size)} MR</span>`;

/** İstasyon listesi satırı: li içinde gerçek düğme. */
function stationItemHTML(s, yakinId, ben) {
  const near = s.id === yakinId;
  return `<li class="durak-satir${near ? " aktif" : ""}"><button type="button" class="durak-btn tik" data-ist="${esc(s.id)}"${near ? ` aria-current="true"` : ""}><span>${esc(s.ad)}</span>${
    near ? `<span class="sure yakin">${metre(Core.mesafe(ben, s))}</span>` : ""
  }</button></li>`;
}

/** Aktarma satırı (başka hattın istasyonu). */
function transferRowHTML(x, color) {
  return listRow({
    title: raw(`${lineBadge({ code: x.hat, color: color || "#333333" })} ${esc(x.ad)}`),
    trailing: chevron(),
    attrs: { "data-ist": x.id },
  });
}

const RAIL_GROUPS = [
  { key: "Metro", i18n: "rail.groupMetro", icon: "metro" },
  { key: "Tramvay", i18n: "rail.groupTram", icon: "tram" },
  { key: "Füniküler", i18n: "rail.groupFunicular", icon: "fun" },
  { key: "Teleferik", i18n: "rail.groupCableCar", icon: "tf" },
];

const toRailStation = (s, i) => ({
  id: s.id || "mr:" + s.ad,
  ad: s.ad,
  lat: s.lat,
  lon: s.lon,
  dk: s.dk ?? i * 2.6,
  sira: s.sira ?? i,
});

async function getMarmarayStations() {
  try {
    const raw =
      typeof API.marmaray?.istasyonlar === "function"
        ? await API.marmaray.istasyonlar()
        : API.marmaray?.istasyonlar;
    if (Array.isArray(raw) && raw.length) {
      return raw.map(toRailStation);
    }
  } catch {
    // API yoksa yerel tek kaynağa düş (core/marmaray.js)
  }
  return marmarayStationList().map(toRailStation);
}

function marmarayNextDepartures(stationIndex, stations, direction, count = 6) {
  const simdi = Zaman.simdi();
  const st = stations[stationIndex];
  const totalDk = stations[stations.length - 1].dk;
  const offset = direction === "halkali" ? st.dk : totalDk - st.dk;
  const pendikIdx = stations.findIndex((s) => s.ad === "Pendik");
  const atakoyIdx = stations.findIndex((s) => s.ad === "Ataköy");
  const inShortLoop = stationIndex >= pendikIdx && stationIndex <= atakoyIdx;

  // 15-min full loop (Gebze-Halkalı), 8-min inner loop (Pendik-Ataköy)
  const times = [];
  const step = inShortLoop ? 8 : 15;
  for (let k = 360; k <= 1440; k += step) {
    const arr = Math.round(k + offset);
    if (arr >= simdi && arr <= 1480) {
      times.push({
        dk: arr,
        tur: inShortLoop && k % 15 !== 0 ? t("rail.marmarayShortLoop") : t("rail.marmarayFullLoop"),
      });
      if (times.length >= count) break;
    }
  }
  return times;
}

/**
 * Hat sayfası için her yönün ilk istasyondan sıradaki kalkışı (resmî tarifeden üretilen seferler).
 * Tarife yoksa boş döner; saat uydurulmaz.
 * @param {Array<{hedef:string, d:Array<{ad:string}>, t:number[]}>} seferler
 * @param {number} simdi gün dakikası
 */
export function siradakiKalkislar(seferler, simdi) {
  const enYakin = new Map();
  for (const sf of seferler || []) {
    const k = sf?.t?.[0];
    if (!Number.isFinite(k) || k < simdi) continue;
    const e = enYakin.get(sf.hedef);
    if (!e || k < e.dk) enYakin.set(sf.hedef, { hedef: sf.hedef, bas: sf.d?.[0]?.ad || "", dk: k });
  }
  return [...enYakin.values()].sort((a, b) => a.dk - b.dk);
}

export function createRailView(S, mc, callbacks) {
  bindKeyboardActivators();

  async function renderList() {
    // Hizmet durumu (canlı) listeyi en fazla bütçe kadar bekletir; geç gelirse liste yeniden çizilir.
    const [anaHatlar, durum, mrIst, ekHatlar] = await Promise.all([
      API.metro.hatlar(),
      withinBudget(API.metro.durum(), FIRST_PAINT_BUDGET_MS, [], () => {
        if (callbacks.sayfa()?.tur === "rayli") callbacks.panelYenile?.();
      }),
      getMarmarayStations(),
      API.metro.ekHatlar?.() ?? [],
    ]);
    const hatlar = anaHatlar.concat(ekHatlar.filter((e) => !anaHatlar.some((h) => h.ad === e.ad)));

    const q = (S.rayliArama || "").trim().toLocaleLowerCase("tr");
    const grup = (h) => ({ tram: "Tramvay", tf: "Teleferik", fun: "Füniküler", metro: "Metro" }[Plan.turOf(h.ad)]);

    let html = `
      <div class="arama-kutu">
        <span class="arama-ikon" aria-hidden="true">${iconSvg("search", 17)}</span>
        <input type="search" class="giris" id="rayliAra" aria-label="${esc(t("rail.searchLabel"))}" placeholder="${esc(t("rail.searchPlaceholder"))}" value="${esc(S.rayliArama || "")}" autocomplete="off">
      </div>`;

    // Arama yapılırken genel hizmet duyuruları listeyi aşağı itmez (hat rozetleri durumu zaten gösterir).
    if (durum.length && !q) {
      html += durum
        .map(
          (d) =>
            `<div class="duyuru"><span class="duyuru-ikon">${iconSvg("alert", 18)}</span><span><b>${esc(d.hat)}</b> · ${esc(d.metin)}</span></div>`
        )
        .join("");
    }

    let toplam = 0;

    // Marmaray Section
    const mrMatch = !q || "marmaray gebze halkalı".includes(q) || mrIst.some((s) => s.ad.toLocaleLowerCase("tr").includes(q));
    if (mrMatch) {
      html += sectionHeader({ title: t("rail.groupMarmaray"), trailing: countNote(t("rail.stationsCount", { n: mrIst.length })) });
      html += `<div class="liste">${listRow({
        title: raw(`${marmarayBadge()} <span>${esc(t("rail.marmarayRoute"))}</span>`),
        meta: t("rail.marmarayMeta"),
        trailing: chevron(),
        attrs: { "data-rhat": "MR" },
      })}</div>`;
      toplam += 1;
    }

    // Metro, Tramvay, Füniküler, Teleferik
    for (const g of RAIL_GROUPS) {
      const l = hatlar.filter((h) => {
        if (grup(h) !== g.key) return false;
        if (!q) return true;
        return h.ad.toLocaleLowerCase("tr").includes(q) || h.uzun.toLocaleLowerCase("tr").includes(q);
      });
      if (!l.length) continue;
      toplam += l.length;

      html += sectionHeader({ title: t(g.i18n), trailing: countNote(t("nearby.linesCount", { n: l.length })) });
      html += `<div class="liste">${l
        .map((h) => {
          const hours = h.ek ? esc(t("rail.noTimetableShort")) : h.ilk && h.son ? esc(t("rail.firstLast", { first: h.ilk, last: h.son })) : "";
          const alert = lineClosure(h.ad)
            ? `${statusPill({ kind: "hata", text: t("line.closedPill", { line: h.ad }) })}`
            : durum.some((d) => d.hatId === h.id) ? `${statusPill({ kind: "uyari", text: t("rail.hasAlert") })}` : "";
          return listRow({
            title: raw(
              `${lineBadge({ code: h.ad, color: h.renk, icon: raw(iconSvg(g.icon, 13)) })} <span>${esc(h.uzun.replace(/\s*(Metro|Tramvay|Füniküler|Teleferik)?\s*Hattı$/i, ""))}</span>`
            ),
            meta: hours || alert ? raw([hours, alert].filter(Boolean).join(" ")) : "",
            trailing: chevron(),
            attrs: { "data-rhat": h.id },
          });
        })
        .join("")}</div>`;
    }

    if (!toplam) html += `${emptyState({ message: t("rail.noMatch") })}`;

    return html;
  }

  async function renderLine(p, ilk) {
    if (p.id === "MR") {
      return renderMarmarayLine(p, ilk);
    }

    const hatlar = await API.metro.hatlar();
    const hat = hatlar.find((h) => h.id === p.id);
    if (!hat) {
      const ek = (await (API.metro.ekHatlar?.() ?? [])).find((h) => h.id === p.id);
      if (ek) return renderEkLine(ek, ilk);
      return callbacks.baslikHTML(esc(t("rail.lineNotFound")), true) + `${emptyState({ message: t("rail.lineNotFoundDesc") })}`;
    }
    if (ilk) {
      callbacks.onYukle(esc(hat.ad), true);
      mc.aktifHatlarAyarla([]);
    }
    const ist = (await API.metro.istasyonlar()).filter((s) => s.hatId === p.id).sort((a, b) => a.sira - b.sira);
    const durum = (await API.metro.durum()).filter((d) => d.hatId === p.id);
    const closure = lineClosure(hat.ad);

    if (ilk) {
      const ll = ist.map((s) => [s.lat, s.lon]);
      const kod = String(hat.ad || hat.id || "");
      mapGraphics.polyline(await railRouteLatLngs(ll, kod), { color: hat.renk, weight: 4, opacity: 0.85, interactive: false }).addTo(mc.katman);
      const rayda = await railStationPoints(ll, kod);
      ist.forEach((s, i) => {
        const dir = inferRailStationDirection(s, ist);
        mapGraphics.circleMarker(rayda[i], {
          radius: 4.5,
          color: hat.renk,
          weight: 2,
          fillColor: "#fff",
          fillOpacity: 1,
        })
          .bindTooltip(esc(formatStopNameWithDirection(s.ad, dir)))
          .on("click", () => callbacks.git({ tur: "ist", id: s.id }))
          .addTo(ist.length > 12 ? mc.durakKatmani : mc.katman);
      });
      mc.zoomAyarla();
      mc.sigdir(ll);
      // Kapalı hatta tarifeden tahmini tren çizilmez.
      if (!closure) mc.rayliTahminiHazirla(hat, ist)
        .then((sf) => {
          if (callbacks.sayfa() === p) {
            const s = Zaman.simdi();
            p.trenSayisi = sf.filter((x) => s >= x.t[0] && s <= x.t[x.t.length - 1]).length;
            p.siradaki = siradakiKalkislar(sf, s);
            mc.tahminiAyarla({ seferler: sf });
            callbacks.panelYenile();
          }
        })
        .catch(() => {});
    }

    let yakinId = null;
    if (S.ben && ist.length) yakinId = ist[Core.enYakinIndex(ist, S.ben).index].id;

    let html = callbacks.baslikHTML(
      `${lineBadge({ code: hat.ad, color: hat.renk })} <span class="u-text-md">${esc(hat.uzun)}</span>`,
      true
    );
    html += renderClosureNoticeHTML(closure ? [closure] : []);
    if (hat.not) html += `<div class="duyuru bilgi"><span>${esc(hat.not[getLang()] || hat.not.tr)}</span></div>`;
    html += durum
      .map((d) => `<div class="duyuru"><span class="duyuru-ikon">${iconSvg("alert", 18)}</span><span>${esc(d.metin)}</span></div>`)
      .join("");
    html += `<div class="u-mb-8 alt">${esc(t("rail.firstLast", { first: hat.ilk || "–", last: hat.son || "–" }))}${
      p.trenSayisi != null ? ` · ${esc(t("rail.estTrainsOnMap", { n: p.trenSayisi }))}` : ""
    }</div>`;
    // Sıradaki kalkış (her yön, hat başından): yalnız resmî tarife geldiyse; istasyona inmeden görülür.
    if (p.siradaki?.length) {
      html += `<div class="kart rail-siradaki" role="group" aria-label="${esc(t("rail.nextDeparture"))}">
        <div class="stop-next-label">${esc(t("rail.nextDeparture"))} ${veriEtiketiHTML({ kaynak: "tarife" })}</div>
        ${p.siradaki
          .slice(0, 2)
          .map((k) => `<div class="rail-siradaki-satir"><span>→ ${esc(yonHedefTemizle(k.hedef))}</span><b><time>${esc(saat(k.dk))}</time></b><span class="alt">${esc(t("rail.nextDepartureSource", { stop: k.bas }))}</span></div>`)
          .join("")}
      </div>`;
    }
    html += sectionHeader({ title: t("rail.stationsHeading", { n: ist.length }), trailing: countNote(t("rail.tapForTimes")) });
    html += `<div class="kart"><ol class="duraklar" style="--hat-renk:${esc(safeColor(hat.renk))}">${ist.map((s) => stationItemHTML(s, yakinId, S.ben)).join("")}</ol></div>`;
    html += hataBildirHTML(t("report.lineTopic", { hat: hat.ad }));
    return html;
  }

  // Ek hat (M11, T6, F2, F3): istasyonlar ve harita; sefer saati verisi yok diye açıkça yazılır.
  async function renderEkLine(hat, ilk) {
    const ist = [...hat.istasyonlar].sort((a, b) => a.sira - b.sira);
    if (ilk) {
      callbacks.onYukle(esc(hat.ad), true);
      mc.aktifHatlarAyarla([]);
      const ll = ist.map((s) => [s.lat, s.lon]);
      const kod = String(hat.ad || hat.id || "");
      mapGraphics.polyline(await railRouteLatLngs(ll, kod), { color: hat.renk, weight: 4, opacity: 0.85, interactive: false }).addTo(mc.katman);
      const rayda = await railStationPoints(ll, kod);
      ist.forEach((s, i) => {
        mapGraphics.circleMarker(rayda[i], { radius: 4.5, color: hat.renk, weight: 2, fillColor: "#fff", fillOpacity: 1 })
          .bindTooltip(esc(s.ad))
          .addTo(mc.katman);
      });
      mc.zoomAyarla();
      mc.sigdir(ll);
    }
    let yakinId = null;
    if (S.ben && ist.length) yakinId = ist[Core.enYakinIndex(ist, S.ben).index].id;
    let html = callbacks.baslikHTML(`${lineBadge({ code: hat.ad, color: hat.renk })} <span class="u-text-md">${esc(hat.uzun)}</span>`, true);
    html += sectionHeader({ title: t("rail.stationsHeading", { n: ist.length }) });
    html += `<div class="kart"><ol class="duraklar" style="--hat-renk:${esc(safeColor(hat.renk))}">${ist
      .map((s) => {
        const near = s.id === yakinId;
        return `<li class="durak-satir${near ? " aktif" : ""}"><span class="durak-btn"><span>${esc(s.ad)}</span>${
          near ? `<span class="sure yakin">${metre(Core.mesafe(S.ben, s))}</span>` : ""
        }</span></li>`;
      })
      .join("")}</ol></div>`;
    return html;
  }

  async function renderMarmarayLine(p, ilk) {
    if (ilk) {
      callbacks.onYukle(`MR · ${esc(t("rail.groupMarmaray"))}`, true);
      mc.aktifHatlarAyarla([]);
    }
    const ist = await getMarmarayStations();
    if (ilk) {
      const ll = ist.map((s) => [s.lat, s.lon]);
      mapGraphics.polyline(await railRouteLatLngs(ll, "MR"), { color: "#1d4ed8", weight: 4.5, opacity: 0.9, interactive: false }).addTo(mc.katman);
      const rayda = await railStationPoints(ll, "MR");
      ist.forEach((s, idx) => {
        const dir = inferMarmarayStationDirection({ ...s, idx }, ist);
        mapGraphics.circleMarker(rayda[idx], {
          radius: 4.5,
          color: "#1d4ed8",
          weight: 2,
          fillColor: "#fff",
          fillOpacity: 1,
        })
          .bindTooltip(esc(formatStopNameWithDirection(s.ad, dir)))
          .on("click", () => callbacks.git({ tur: "ist", id: s.id }))
          .addTo(mc.durakKatmani);
      });
      mc.zoomAyarla();
      mc.sigdir(ll);
      const sf = mc.marmarayTahminiHazirla();
      const s = Zaman.simdi();
      p.trenSayisi = sf.filter((x) => s >= x.t[0] && s <= x.t[x.t.length - 1]).length;
      mc.tahminiAyarla({ seferler: sf });
    }

    let yakinId = null;
    if (S.ben && ist.length) yakinId = ist[Core.enYakinIndex(ist, S.ben).index].id;

    let html = callbacks.baslikHTML(
      `${marmarayBadge(14)} <span class="u-text-md">${esc(t("rail.marmarayLineTitle"))}</span>`,
      true
    );
    html += `<div class="u-mb-8 alt">${esc(t("rail.marmarayLineMeta", { n: p.trenSayisi ?? 0 }))}</div>`;
    html += sectionHeader({ title: t("rail.stationsHeading", { n: ist.length }), trailing: countNote(t("rail.tapForTimes")) });
    html += `<div class="kart"><ol class="duraklar" style="--hat-renk:var(--mod-marmaray)">${ist.map((s) => stationItemHTML(s, yakinId, S.ben)).join("")}</ol></div>`;
    return html;
  }

  async function renderStation(p, ilk, no) {
    if (String(p.id).startsWith("mr:")) {
      return renderMarmarayStation(p, ilk);
    }

    const [hatlar, tum] = await Promise.all([API.metro.hatlar(), API.metro.istasyonlar()]);
    const s = tum.find((x) => x.id === p.id);
    const hat = s && hatlar.find((h) => h.id === s.hatId);
    if (!s || !hat) {
      return callbacks.baslikHTML(esc(t("rail.stationNotFound")), true) + `${errorState({ message: t("rail.stationDataError") })}`;
    }

    if (ilk) {
      callbacks.onYukle(esc(s.ad), true);
      mc.aktifHatlarAyarla([]);
      mc.map.setView([s.lat, s.lon], 15);
      mapGraphics.circleMarker([s.lat, s.lon], { radius: 9, color: hat.renk, weight: 3, fillColor: hat.renk, fillOpacity: 0.9 }).addTo(mc.katman);
      const ist = tum.filter((x) => x.hatId === s.hatId).sort((a, b) => a.sira - b.sira);
      mapGraphics.polyline(await railRouteLatLngs(ist.map((x) => [x.lat, x.lon]), String(hat.ad || hat.id || "")), { color: hat.renk, weight: 4, opacity: 0.6, interactive: false }).addTo(mc.katman);
      if (!lineClosure(hat.ad)) mc.rayliTahminiHazirla(hat, ist)
        .then((sf) => {
          if (callbacks.sayfa() === p) mc.tahminiAyarla({ seferler: sf });
        })
        .catch(() => {});
    }

    // Kapalı hatta sefer saati sorulmaz; uyarı gösterilir.
    const closure = lineClosure(hat.ad);
    const yonler = closure ? [] : await API.metro.yonler(s.hatId);
    const ss = await Promise.all(
      yonler.map((y) => API.metro.saatler(s.id, s.hatId, y.id).then((res) => ({ y, t: res }), (e) => ({ y, e })))
    );
    if (no !== callbacks.getCizimNo()) return null;

    const aktarma = tum.filter((x) => x.hatId !== s.hatId && Core.mesafe(x, s) < 250);
    let html = callbacks.baslikHTML(`${lineBadge({ code: hat.ad, color: hat.renk })} ${esc(s.ad)}`, true);
    if (S.ben) html += `<div class="u-mb-8 alt">${esc(t("rail.distanceFromYou", { m: metre(Core.mesafe(S.ben, s)) }))}</div>`;
    html += renderClosureNoticeHTML(closure ? [closure] : []);

    for (const { y, t: tt, e } of ss) {
      const saatler = gelecekSaatler(tt?.saatler);
      html += `<div class="baslik-satir"><h2>→ ${esc(tt?.hedef || y.ad.split("->").pop())}</h2></div><div class="u-mb-10 kart">`;
      if (e) {
        html += `<div class="duyuru hata" role="alert"><span class="duyuru-ikon">${iconSvg("alert", 16)}</span><span>${esc(hataMesaji(e))}</span></div>`;
      } else if (!saatler.length) {
        html += `<div class="alt">${esc(t("rail.noUpcoming"))}</div>`;
      } else {
        if (tt.kayitli) html += `<div class="alt">${esc(t("rail.savedTimes"))}</div>`;
        html += `<div class="alt">${esc(t("rail.nextTrain"))} <b class="u-ink">${esc(saatler[0])}</b> · ${esc(kalanSonra(Zaman.kalan(saatler[0])))}</div>`;
        html += `<div class="u-flex u-wrap u-gap-6 u-mt-4">${saatler
          .map((x, i) => `<span class="sure ${i === 0 ? "" : "tarife"}">${esc(x)}</span>`)
          .join("")}</div>`;
      }
      html += `</div>`;
    }

    if (aktarma.length) {
      html += `${sectionHeader({ title: t("rail.transfers") })}<div class="liste">${aktarma
        .map((x) => transferRowHTML(x, hatlar.find((q) => q.id === x.hatId)?.renk))
        .join("")}</div>`;
    }

    return html;
  }

  async function renderMarmarayStation(p, ilk) {
    const [ist, metroIst, metroHat] = await Promise.all([
      getMarmarayStations(),
      API.metro.istasyonlar().catch(() => []),
      API.metro.hatlar().catch(() => []),
    ]);
    const idx = findMarmarayStationIndex(ist, p.id);
    const s = ist[idx];
    if (!s) {
      return callbacks.baslikHTML(esc(t("rail.marmarayStation")), true) + `${emptyState({ message: t("rail.stationNotFoundDesc") })}`;
    }

    if (ilk) {
      callbacks.onYukle(esc(s.ad), true);
      mc.aktifHatlarAyarla([]);
      mc.map.setView([s.lat, s.lon], 15);
      mapGraphics.circleMarker([s.lat, s.lon], { radius: 9, color: "#1d4ed8", weight: 3, fillColor: "#1d4ed8", fillOpacity: 0.9 }).addTo(mc.katman);
      mapGraphics.polyline(await railRouteLatLngs(ist.map((x) => [x.lat, x.lon]), "MR"), { color: "#1d4ed8", weight: 4, opacity: 0.65, interactive: false }).addTo(mc.katman);
      mc.tahminiAyarla({ seferler: mc.marmarayTahminiHazirla() });
    }

    const simdi = Zaman.simdi();
    const halkali = idx < ist.length - 1 ? marmarayNextDepartures(idx, ist, "halkali", 6) : [];
    const gebze = idx > 0 ? marmarayNextDepartures(idx, ist, "gebze", 6) : [];
    const hatMap = new Map((metroHat || []).map((h) => [h.id, h]));
    const aktarma = (metroIst || []).filter((x) => Core.mesafe(x, s) < 350);

    let html = callbacks.baslikHTML(`${marmarayBadge(14)} ${esc(s.ad)}`, true);
    if (S.ben) html += `<div class="u-mb-8 alt">${esc(t("rail.distanceFromYou", { m: metre(Core.mesafe(S.ben, s)) }))}</div>`;

    const yonKutu = (baslik, liste) => {
      if (!liste.length) return "";
      const ilkK = liste[0];
      return `
        <div class="baslik-satir"><h2>→ ${esc(baslik)}</h2><span class="soluk">${esc(ilkK.tur)}</span></div>
        <div class="u-mb-10 kart">
          <div class="alt">${esc(t("rail.nextTrain"))} <b class="u-ink">${saat(ilkK.dk)}</b> · ${esc(kalanSonra(ilkK.dk - simdi))}</div>
          <div class="u-flex u-wrap u-gap-6 u-mt-4">
            ${liste.map((item, i) => `<span class="sure ${i === 0 ? "" : "tarife"}">${saat(item.dk)}</span>`).join("")}
          </div>
        </div>`;
    };

    html += yonKutu(t("rail.dirTo", { dest: "Halkalı" }), halkali);
    html += yonKutu(t("rail.dirTo", { dest: "Gebze" }), gebze);

    if (aktarma.length) {
      html += `${sectionHeader({ title: t("rail.transfers") })}<div class="liste">${aktarma
        .map((x) => transferRowHTML(x, hatMap.get(x.hatId)?.renk))
        .join("")}</div>`;
    }

    return html;
  }

  return { renderList, renderLine, renderStation };
}
