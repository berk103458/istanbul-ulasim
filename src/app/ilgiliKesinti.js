/**
 * Kullanıcıyı ilgilendiren duyurular: yalnız favori hatlar, favori raylı istasyonların hatları ve son
 * açılan hatlar. Alt menüdeki rozet ve Ana'daki kesinti şeridi bu listeden beslenir; şehirdeki
 * yüzlerce duyuru rozete yansımaz. Zaten yüklenmiş duyurulardan hesaplanır, istek atmaz.
 */
import { lineClosure } from "../../shared/lineClosures.js";
import { t } from "../i18n/index.js";
import { esc } from "../ui/html.js";
import { iconSvg } from "../ui/icons.js";
import { renkKod } from "../ui/format.js";
import { accessibleBadgeStyle } from "../views/a11y.js";
import { izlenecekHatlar } from "./lineAlerts.js";

const kod = (x) => String(x?.hatKod || x?.hat || x?.HATKODU || x?.lineCode || "").trim().toUpperCase();
const metin = (x) => String(x?.mesaj || x?.MESAJ || x?.metin || x?.message || "").trim().replace(/\s+/g, " ");

/** @returns {Array<{hat:string, metin:string, kapali?:true}>} hat başına bir kayıt */
export function ilgiliKesintiler(S, duyurular, now = new Date()) {
  const ilgili = [...new Set([...izlenecekHatlar(S), ...(S.sonHatlar || []).map((h) => String(h).toUpperCase())])];
  const out = new Map();
  for (const hat of ilgili) if (lineClosure(hat, now)) out.set(hat, { hat, metin: t("ana.kapaliHat", { hat }), kapali: true });
  for (const d of duyurular || []) {
    const hat = kod(d);
    if (!ilgili.includes(hat) || out.has(hat) || !metin(d)) continue;
    out.set(hat, { hat, metin: metin(d) });
  }
  return [...out.values()];
}

/** Alt menüdeki Kesinti rozeti: ilgili hat sayısı; yoksa gizli. */
export function kesintiRozetiCiz(n, doc = typeof document !== "undefined" ? document : null) {
  const rozet = doc?.querySelector?.("#kesintiRozet");
  if (!rozet) return;
  rozet.hidden = !n;
  rozet.textContent = n ? String(Math.min(n, 9)) : "";
  const dugme = rozet.closest?.("button");
  if (n) dugme?.setAttribute("title", t("nav.alertsBadge", { n }));
  else dugme?.removeAttribute("title");
}

/** Ana'nın üstündeki tek satır. İlgili duyuru yoksa gizlenir. */
export function kesintiSeridiCiz(liste, doc = typeof document !== "undefined" ? document : null) {
  const serit = doc?.querySelector?.("#kesintiSeridi");
  if (!serit) return;
  serit.hidden = !liste.length;
  const html = !liste.length ? "" : `${iconSvg("alert", 18)}
    <span class="kesinti-hatlar">${liste.slice(0, 3).map(({ hat }) => `<span class="rozet" style="${accessibleBadgeStyle(renkKod(hat))}">${esc(hat)}</span>`).join("")}</span>
    <span class="kesinti-metin">${esc(liste.length === 1 ? liste[0].metin : t("ana.kesintiCok", { n: liste.length }))}</span>
    <span class="kesinti-ok">${esc(t("ana.kesintiAyrinti"))} ${iconSvg("chevronRight", 16)}</span>`;
  if (serit.sonHTML !== html) {
    serit.innerHTML = html;
    serit.sonHTML = html;
  }
}
