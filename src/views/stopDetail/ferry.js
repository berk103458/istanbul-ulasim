/**
 * Vapur iskelesi panosu: Transitous kalkışları + Şehir Hatları tarifeleri.
 */
import { Zaman } from "../../core/time.js";
import { Plan } from "../../core/router.js";
import { normalizeSearchText } from "../../core/stopDiscovery.js";
import { inferFerryPierDirection } from "../../core/stopDirection.js";
import { API } from "../../core/api.js";
import { iconSvg } from "../../ui/icons.js";
import { t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { emptyState } from "../../ui/components/index.js";
import { bas, saat } from "../../ui/format.js";
import { renderStopBoardRowHTML } from "./rows.js";
import { tabloUclari } from "../ana/bogaz.js";
import { yonSatiriHTML, yonSekmeleriHTML, yonUygula } from "./yonSekmeleri.js";

export async function renderFerryBoard({ stop, govde, updateModalDirection, bindModalNavigation }) {
  updateModalDirection(inferFerryPierDirection(stop));
  const simdi = Zaman.simdi();
  const pierNorm = normalizeSearchText(String(stop.ad || "").replace(/\b(iskelesi|iskele|pier)\b/gi, ""));
  const [hatlar, trTimes] = await Promise.all([
    API.vapur?.hatlar ? API.vapur.hatlar().catch(() => []) : Promise.resolve([]),
    stop.stopId && typeof API.transitous?.durakSaatleri === "function"
      ? API.transitous.durakSaatleri(stop.stopId).catch(() => [])
      : Promise.resolve([]),
  ]);
  if (document.querySelector("#modalGovde") !== govde) return;

  const matchedLines = pierNorm
    ? (hatlar || []).filter((h) => normalizeSearchText(h.ad).includes(pierNorm))
    : [];
  const kalkislar = [];

  // Transitous ferry departures if available
  for (const item of trTimes || []) {
    const isoRaw = item.kalkisISO || item.iso;
    let dk = item.zaman ? Zaman.dk(item.zaman) : null;
    if (dk == null && isoRaw) {
      const parsed = new Date(isoRaw).getTime();
      if (Number.isFinite(parsed)) dk = Math.round((parsed - Date.now()) / 60000 + simdi);
    }
    const kalan = dk != null ? dk - simdi : item.kalanDk;
    if (kalan != null && kalan >= (item.canli ? -1 : 0) && kalan <= 240) {
      const kalanDk = Math.max(0, Math.round(kalan));
      kalkislar.push({
        hat: item.hat || t("nav.vapur"),
        yon: item.yon || "",
        kalan: kalanDk,
        saatStr: dk != null ? saat(dk) : "",
        canli: Boolean(item.canli),
        scheduled: !item.canli,
        ferry: true,
        eta: { dakika: kalanDk },
        renk: "var(--mod-vapur)",
      });
    }
  }

  // Şehir Hatları schedules for up to 5 matched lines
  const schedulePairs = await Promise.all(
    matchedLines.slice(0, 5).map(async (line) => ({
      line,
      tablolar: await API.vapur.tarife(line.url).catch(() => []),
    }))
  );
  if (document.querySelector("#modalGovde") !== govde) return;

  for (const { line, tablolar } of schedulePairs) {
    for (const tbl of tablolar || []) {
      if (!Plan.tabloGunUygun(tbl.not)) continue;
      const headerText = normalizeSearchText(tbl.baslik || "");
      // Find column matching this pier if available, else check first column when heading starts with this pier
      const colHeaders = tbl.basliklar?.[tbl.basliklar.length - 1] || [];
      let colIdx = colHeaders.findIndex((c) => pierNorm && normalizeSearchText(c).includes(pierNorm));
      if (colIdx < 0 && pierNorm && headerText.startsWith(pierNorm)) colIdx = 0;
      if (colIdx < 0) continue;
      const yok = Plan.bugunYapilmayanIsaretler(tbl.not);
      let foundForTable = 0;
      for (const row of tbl.satirlar || []) {
        if (Plan.satirYok(row, yok)) continue;
        const cell = row[colIdx];
        const dk = Zaman.dk(cell);
        if (dk == null || dk < simdi || dk > simdi + 240) continue;
        const kalanDk = Math.max(0, Math.round(dk - simdi));
        kalkislar.push({
          hat: bas(line.ad),
          yon: tabloUclari(line.ad, tbl).hedef || bas(tbl.baslik || line.ad),
          kalan: kalanDk,
          saatStr: saat(dk),
          canli: false,
          scheduled: true,
          ferry: true,
          vhatUrl: line.url,
          eta: { dakika: kalanDk },
          renk: "var(--mod-vapur)",
        });
        if (++foundForTable >= 3) break;
      }
    }
  }

  kalkislar.sort((a, b) => (a.kalan ?? Infinity) - (b.kalan ?? Infinity));
  const tekil = [];
  const gor = new Set();
  for (const k of kalkislar) {
    const key = `${k.yon || k.hat}|${k.saatStr}`;
    if (gor.has(key)) continue;
    gor.add(key);
    tekil.push(k);
  }

  let html = "";
  if (tekil.length) {
    const satirlar = tekil.slice(0, 12);
    html += `${yonSekmeleriHTML(govde, satirlar.map((d) => d.yon))}<div class="liste">${satirlar.map((d) => yonSatiriHTML(d.yon, renderStopBoardRowHTML(d))).join("")}</div>`;
  } else {
    html += `${emptyState({ message: t("modal.noDepartures") })}`;
  }

  if (matchedLines.length) {
    html += `
          <div class="stop-section">
            <h4 class="departures-title">${esc(t("modal.ferryLinesFromPier"))}</h4>
            <div class="liste">
              ${matchedLines
            .slice(0, 8)
            .map(
              (line) => `
                <button type="button" class="kart satir tik" data-modal-vhat="${esc(line.url)}">
                  <span class="kart-sol">
                    <span class="bas"><span class="rozet vapur">${iconSvg("vapur", 13)} ${esc(t("nav.vapur"))}</span> <span>${esc(bas(line.ad))}</span></span>
                    <span class="alt">${esc(line.grup || "")}</span>
                  </span>
                  <span class="kart-sag">${iconSvg("chevronRight", 16)}</span>
                </button>`
            )
            .join("")}
            </div>
          </div>`;
  }

  govde.innerHTML = html;
  yonUygula(govde);
  bindModalNavigation(govde);
}
