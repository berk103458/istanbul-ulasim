/**
 * Durak / hat duyuruları bölümü.
 */
import { iconSvg } from "../../ui/icons.js";
import { getLang, t } from "../../i18n/index.js";
import { esc } from "../../ui/html.js";
import { renkKod } from "../../ui/format.js";
import { accessibleBadgeStyle } from "../a11y.js";
import { parseNoticeTime } from "../../core/disruptionFormat.js";
import { closureText } from "../../../shared/lineClosures.js";

/**
 * Tamamı BÜYÜK HARF gelen API duyurularını cümle düzenine çevirir (Türkçe kurallarıyla).
 * Karışık harfli metne dokunmaz. Türkçe karakterleri olmayan metni düzeltmez — eksik
 * harfleri tahmin etmek yanlış bilgi üretebilir.
 */
export function readableAnnouncement(text) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  const letters = s.replace(/[^A-Za-zÇĞİÖŞÜçğıöşü]/g, "");
  if (letters.length < 12 || letters !== letters.toLocaleUpperCase("tr")) return s;
  // Türkçe büyük harf (İ, Ş, Ğ, Ç, Ö, Ü) yoksa metin ASCII'ye indirgenmiştir: "I"yı "ı"
  // yapmamak için Türkçe olmayan kuralla küçült ("CALISMASI" → "calismasi", "calısması" değil).
  const locale = /[İŞĞÇÖÜ]/.test(s) ? "tr" : "en";
  const lower = s.toLocaleLowerCase(locale);
  return lower.replace(/(^|[.!?]\s+)(\p{L})/gu, (_, sep, ch) => sep + ch.toLocaleUpperCase(locale));
}

/** Uzun duyurular 3 satırda kesilir; "devamı" ile tamamı açılır (<details>, JS gerekmez). */
const LONG_ANNOUNCEMENT = 140;

function messageHTML(text) {
  const msg = readableAnnouncement(text);
  if (msg.length <= LONG_ANNOUNCEMENT) return `<div class="u-ink u-mt-2 alt">${esc(msg)}</div>`;
  return `<details class="duyuru-uzun u-mt-2">
                    <summary><span class="u-ink alt duyuru-ozet">${esc(msg)}</span><span class="duyuru-devami">${esc(t("modal.readMore"))}</span></summary>
                  </details>`;
}

/** Aynı metin tekrarları tek; en yeni kayıt saati önce (saatsizler sonda, sırası korunur). */
export function orderAnnouncements(items) {
  const seen = new Set();
  const order = (a) => {
    const time = parseNoticeTime(a.saat);
    return time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : -1;
  };
  return (items || [])
    .filter((a) => {
      const key = `${a.hat || ""}|${a.mesaj || ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((a, i) => ({ a, i, o: order(a) }))
    .sort((x, y) => y.o - x.o || x.i - y.i)
    .map(({ a }) => a);
}

export function renderAnnouncementsHTML(items) {
  items = orderAnnouncements(items);
  if (!items.length) return "";
  return `
        <div class="stop-section stop-announcements">
          <h4 class="departures-title">${esc(t("modal.stopAlerts"))}</h4>
          <div class="liste">
            ${items
          .slice(0, 4)
          .map(
            (a) => `
              <div class="duyuru">
                <span class="duyuru-ikon">${iconSvg("alert", 16)}</span>
                <div class="u-min-w-0 u-grow">
                  <div class="u-text-sm bas">
                    ${a.hat ? `<span class="rozet" style="${accessibleBadgeStyle(renkKod(a.hat))}">${esc(a.hat)}</span>` : ""}
                    ${parseNoticeTime(a.saat) ? `<span class="alt">${esc(t("disruption.recordedAt", { time: parseNoticeTime(a.saat) }))}</span>` : ""}
                  </div>
                  ${messageHTML(a.mesaj)}
                </div>
              </div>`
          )
          .join("")}
          </div>
        </div>`;
}

/**
 * Kapalı hat uyarısı (shared/lineClosures.js): panonun en üstünde, tarife ve duyurulardan önce.
 * Yolcu kapalı hattın aracını beklememeli; bu yüzden durak duyurularının dörtlü sınırına girmez.
 */
export function renderClosureNoticeHTML(closures) {
  if (!closures?.length) return "";
  return closures
    .map(
      (c) => `
        <div class="duyuru stop-closure" role="note">
          <span class="duyuru-ikon">${iconSvg("alert", 16)}</span>
          <div class="u-min-w-0 u-grow">
            <div class="u-text-sm bas"><span class="rozet" style="${accessibleBadgeStyle(renkKod(c.hat))}">${esc(c.hat)}</span> <b>${esc(t("line.closedNotice"))}</b></div>
            <div class="u-ink u-mt-2 alt">${esc(closureText(c, getLang()))}</div>
          </div>
        </div>`
    )
    .join("");
}
