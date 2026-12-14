/**
 * İstanbul Ulaşım v5.0 — Vapur (Şehir Hatları, İskeleler, Tarife & Tahmini Konum)
 */
import { mapGraphics } from "../map/transitMap.js";
import { Zaman } from "../core/time.js";
import { API } from "../core/api.js";
import { Plan } from "../core/router.js";
import { loadSeaGraph, seaPath } from "../core/routeShapes.js";
import { formatStopNameWithDirection, inferFerryPierDirection } from "../core/stopDirection.js";
import { iconSvg } from "../ui/icons.js";
import { t } from "../i18n/index.js";
import { esc, raw } from "../ui/html.js";
import { chip, emptyState, listRow, sectionHeader, statusPill } from "../ui/components/index.js";
import { bas, kalanSonra } from "../ui/format.js";
import { bindKeyboardActivators } from "./a11y.js";

const GROUP_I18N = {
  "Tümü": "ferry.groupAll",
  "İstanbul İçi": "ferry.groupInner",
  "Boğaz": "ferry.groupBosphorus",
  "Adalar": "ferry.groupIslands",
  "Diğer": "ferry.groupOther",
};

function groupLabel(g) {
  return GROUP_I18N[g] ? t(GROUP_I18N[g]) : g;
}

export function createFerryView(S, mc, callbacks) {
  bindKeyboardActivators();

  async function renderList(p, ilk) {
    if (ilk) {
      callbacks.onYukle(t("ferry.title"), false);
      mc.aktifHatlarAyarla([]);
    }
    const hatlar = await API.vapur.hatlar();
    const grup = S.vapurGrup || "Tümü";
    const q = (S.vapurArama || "").trim().toLocaleLowerCase("tr");

    let html = callbacks.baslikHTML(esc(t("ferry.title")), false);
    html += `
      <div class="arama-kutu">
        <span class="arama-ikon" aria-hidden="true">${iconSvg("search", 17)}</span>
        <input type="search" class="giris" id="vapurAra" aria-label="${esc(t("ferry.searchLabel"))}" placeholder="${esc(t("ferry.searchPlaceholder"))}" value="${esc(S.vapurArama || "")}" autocomplete="off">
      </div>
      <div class="cip-satir" role="group" aria-label="${esc(t("ferry.groupsAria"))}">
        ${["Tümü", "İstanbul İçi", "Boğaz", "Adalar"]
          .map((g) => chip({ label: groupLabel(g), active: grup === g, attrs: { "data-vapur-grup": g } }))
          .join("")}
      </div>`;

    const gruplar = grup === "Tümü" ? ["İstanbul İçi", "Boğaz", "Adalar", "Diğer"] : [grup];
    let toplam = 0;

    for (const g of gruplar) {
      const l = hatlar.filter((h) => {
        if (h.grup !== g) return false;
        if (!q) return true;
        return h.ad.toLocaleLowerCase("tr").includes(q);
      });
      if (!l.length) continue;
      toplam += l.length;

      html += sectionHeader({
        title: groupLabel(g),
        trailing: raw(`<span class="soluk">${esc(t("nearby.linesCount", { n: l.length }))}</span>`),
      });
      html += `<div class="liste iskele-liste">${l
        .map((h) =>
          listRow({
            className: "iskele-kart",
            title: raw(`<span class="rozet vapur">${iconSvg("vapur", 13)} ${esc(t("nav.vapur"))}</span> <span>${esc(bas(h.ad))}</span>`),
            meta: groupLabel(h.grup),
            trailing: raw(iconSvg("chevronRight", 16)),
            attrs: { "data-vhat": h.url },
          })
        )
        .join("")}</div>`;
    }

    if (!toplam) {
      html += `${emptyState({ message: t("ferry.noMatch") })}`;
    }

    return html + `<p class="u-mt-12 alt">${esc(t("ferry.listFootnote"))}</p>`;
  }

  async function renderLine(p, ilk) {
    const hatlar = await API.vapur.hatlar();
    const h = hatlar.find((x) => x.url === p.url) || { ad: t("ferry.lineFallback"), url: p.url };
    if (ilk) {
      callbacks.onYukle(esc(bas(h.ad)), true);
      mc.aktifHatlarAyarla([]);
    }
    const tablolar = await API.vapur.tarife(p.url);
    const simdi = Zaman.simdi();

    if (ilk) {
      API.iskeleler()
        .then((isk) => {
          if (callbacks.sayfa() !== p) return;
          const ag = Plan.kur({ iskeleler: isk, vapur: [{ ad: h.ad, tablolar }], marmaray: false });
          const pts = ag.duraklar.map((d) => [d.lat, d.lon]);
          ag.duraklar.forEach((d) =>
            mapGraphics.circleMarker([d.lat, d.lon], {
              radius: 6,
              color: "#0369a1",
              weight: 3,
              fillColor: "#fff",
              fillOpacity: 1,
            })
              .bindTooltip(esc(formatStopNameWithDirection(d.ad, inferFerryPierDirection(d))))
              .addTo(mc.katman)
          );
          if (pts.length) mc.sigdir(pts, 14);
          // Hat çizgisi: seferlerin geçtiği iskele aralıkları deniz ağı üzerinden.
          loadSeaGraph()
            .then((g) => {
              if (!g || callbacks.sayfa() !== p) return;
              const gorulen = new Set();
              for (const s of ag.seferler) {
                for (let k = 0; k < s.d.length - 1; k++) {
                  const [i, j] = [s.d[k], s.d[k + 1]];
                  const anahtar = i < j ? i + "-" + j : j + "-" + i;
                  if (gorulen.has(anahtar)) continue;
                  gorulen.add(anahtar);
                  const a = ag.duraklar[i];
                  const b = ag.duraklar[j];
                  const yol = seaPath(g, [a.lat, a.lon], [b.lat, b.lon]);
                  if (yol) mapGraphics.polyline(yol, { color: "#0369a1", weight: 3.5, opacity: 0.75, interactive: false }).addTo(mc.katman);
                }
              }
            })
            .catch(() => {});
          mc.tahminiAyarla({
            seferler: ag.seferler.map((s) => ({
              key: "v" + s.id,
              hat: t("nav.vapur"),
              renk: "#0369a1",
              tur: "vapur",
              hedef: ag.duraklar[s.d[s.d.length - 1]].ad,
              d: s.d.map((i) => ag.duraklar[i]),
              t: s.t,
            })),
          });
        })
        .catch(() => {});
    }

    const resmiBtn = `<button type="button" class="btn kucuk" data-ac="${esc(p.url)}">${esc(t("ferry.officialPage"))}</button>`;
    let html = callbacks.baslikHTML(
      `<span class="rozet vapur">${iconSvg("vapur", 14)}</span> <span class="u-text-md">${esc(bas(h.ad))}</span>`,
      true,
      resmiBtn
    );

    if (!tablolar.length) {
      return html + `${emptyState({ message: t("ferry.noTimetable") })}`;
    }

    const sirali = tablolar
      .map((tbl, i) => ({ tbl, i, uygun: Plan.tabloGunUygun(tbl.not) }))
      .sort((a, b) => b.uygun - a.uygun || a.i - b.i);

    for (const { tbl, uygun } of sirali) {
      const yok = Plan.bugunYapilmayanIsaretler(tbl.not);
      const satirZaman = (r) => {
        for (const c of r) {
          const v = Zaman.dk(c);
          if (v != null) return v;
        }
        return null;
      };
      let sonrakiBulundu = false;
      let gizli = 0;

      const govde = tbl.satirlar
        .map((r) => {
          const z = satirZaman(r);
          const iptal = Plan.satirYok(r, yok);
          let cls = "";
          let extra = "";
          if (uygun && z != null && z < simdi) {
            cls = "gecti";
            extra = " u-o-45";
          } else if (iptal) {
            cls = "yok";
            extra = " u-o-45 u-strike";
          } else if (uygun && !sonrakiBulundu && z != null) {
            cls = "siradaki";
            sonrakiBulundu = true;
          }
          if (cls === "gecti" && !p.tumu) {
            gizli++;
            return "";
          }
          return `<tr class="${cls}${extra}">${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`;
        })
        .join("");

      const ilkSonraki = uygun ? tbl.satirlar.find((r) => !Plan.satirYok(r, yok) && (satirZaman(r) ?? -1) >= simdi) : null;

      html += sectionHeader({
        title: tbl.baslik,
        trailing: !uygun ? statusPill({ kind: "bilgi", text: t("ferry.notToday") }) : "",
      });
      html += `<div class="u-mb-10 kart iskele-kart iskele-tarife">`;
      if (tbl.not) html += `<div class="alt">${esc(tbl.not)}</div>`;
      if (ilkSonraki) {
        const z = ilkSonraki.find((c) => Zaman.dk(c) != null);
        html += `<div class="alt">${iconSvg("clock", 14)} ${esc(t("ferry.nextTrip"))} <b class="u-ink">${esc(z)}</b> · <span class="sure yakin">${esc(kalanSonra(Zaman.dk(z) - simdi))}</span></div>`;
      } else if (uygun && !sonrakiBulundu && !gizli) {
        html += `<div class="alt">${esc(t("ferry.noRemainingToday"))}</div>`;
      }

      html += `<div class="u-overflow-x-auto"><table class="tarife"><caption class="sr-only">${esc(tbl.baslik)}</caption>${tbl.basliklar
        .map((r) => `<tr>${r.map((c) => `<th scope="col">${esc(c)}</th>`).join("")}</tr>`)
        .join("")}${govde}</table></div>`;

      if (gizli) {
        html += `<div class="u-mt-8"><button type="button" class="btn kucuk" data-tumu>${esc(t("ferry.showPast", { n: gizli }))}</button></div>`;
      } else if (p.tumu && uygun) {
        html += `<div class="u-mt-8"><button type="button" class="btn kucuk" data-tumu>${esc(t("ferry.hidePast"))}</button></div>`;
      }
      html += `</div>`;
    }

    return html + `<p class="u-mt-10 alt">${esc(t("ferry.detailFootnote"))}</p>`;
  }

  return { renderList, renderLine };
}
