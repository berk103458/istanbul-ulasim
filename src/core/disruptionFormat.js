/**
 * Duyuru/kesinti kartlarının saat, sıralama ve gruplama yardımcıları (saf; DOM ve ağ yok).
 *
 * İETT duyuru API'si TARİH VERMEZ, yalnız "Kayit Saati: HH:MM" verir. Bu yüzden tarih asla
 * uydurulmaz: kayıt saati olduğu gibi gösterilir, tarih bilgisi yalnız uygulamanın duyuruyu
 * ilk gördüğü an (cihazda saklanır) olarak ayrıca verilir.
 */
import { hizmetGunu } from "./time.js";

const ISTANBUL_HHMM = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

/** "Kayit Saati: 16:07", "16:07" ya da ISO zaman damgası → "HH:MM"; okunamazsa null. */
export function parseNoticeTime(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  // Bölge bilgisi taşıyan ISO zaman ("…Z", "…+00:00") İstanbul saatine çevrilir; bölgesiz ISO
  // zaten yerel duvar saatidir ve olduğu gibi okunur.
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const ms = Date.parse(text);
    if (Number.isFinite(ms)) return ISTANBUL_HHMM.format(new Date(ms));
  }
  const iso = /^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})/.exec(text);
  const m = iso || /(?:^|\D)(\d{1,2})[:.](\d{2})(?!\d)/.exec(text);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** Sefer iptali metnindeki kalkış saati: "… Saat 07:38 de hareket …" → "07:38". */
export function parseTripTime(message) {
  const m = /\bsaat\s*(\d{1,2})[:.](\d{2})(?!\d)/i.exec(String(message ?? ""));
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

const toMinutes = (hhmm) => (hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : null);

/**
 * Sefer saati bugün (İstanbul saatiyle) geçti mi? Yalnız sefer iptali gibi saatli
 * duyurular için. Gece yarısından sonra dünün seferleri "geçmiş" sayılmaz (tarih bilinmiyor).
 */
export function isTripPast(tripTime, now = new Date()) {
  const trip = toMinutes(tripTime);
  if (trip == null) return false;
  const day = hizmetGunu(now, 0);
  return Boolean(day) && day.dakika > trip;
}

/** Duyurunun cihazda saklanan kimliği: kaynak + hat + tür + metin. */
export function noticeKey(item) {
  return item?.id || JSON.stringify([item?.source, item?.lineCode, item?.kind, item?.message]);
}

/**
 * İlk görülme kaydını günceller: yeni duyurulara `now` atanır, artık yayında olmayanlar
 * `keepMs` sonra silinir. Girdi değiştirilmez.
 */
export function updateFirstSeen(stored, items, now = Date.now(), keepMs = 3 * 24 * 60 * 60 * 1000) {
  const prev = stored && typeof stored === "object" ? stored : {};
  const next = {};
  const live = new Set(items.map(noticeKey));
  for (const [key, at] of Object.entries(prev)) {
    if (Number.isFinite(at) && (live.has(key) || now - at < keepMs)) next[key] = at;
  }
  for (const key of live) if (!Number.isFinite(next[key])) next[key] = now;
  return next;
}

/** "02.12 07:12" (İstanbul saati). */
export function formatFirstSeen(ms) {
  if (!Number.isFinite(ms)) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(ms)).map(({ type, value }) => [type, value]));
  return `${p.day}.${p.month} ${p.hour}:${p.minute}`;
}

/**
 * Duyuruları gruplar ve sıralar.
 * - Aynı hat + tür duyuruları bir grupta; aynı metin tekrarları tek satır.
 * - Sefer saati geçmiş duyurular `past`; grubun tamamı geçmişse grup da geçmiş.
 * - Sıra: önce etkin gruplar, sonra geçmiş; kendi içinde en yeni (kayıt saati / ilk görülme)
 *   önce, eşitlikte önem sırası (`kindRank`).
 *
 * @returns {{ key, lineCode, kind, items: object[], past: boolean, latest: number }[]}
 */
export function groupNotices(items, { now = new Date(), firstSeen = {}, kindRank = () => 0 } = {}) {
  const groups = new Map();
  for (const item of items) {
    const key = item.lineCode ? `${item.source}|${item.lineCode}|${item.kind}` : `${item.source}|${noticeKey(item)}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, lineCode: item.lineCode || null, kind: item.kind, items: [], seen: new Set() };
      groups.set(key, group);
    }
    if (group.seen.has(item.message)) continue;
    group.seen.add(item.message);
    const time = parseNoticeTime(item.updatedAt);
    const tripTime = item.kind === "cancellation" ? parseTripTime(item.message) : null;
    group.items.push({
      ...item,
      time,
      tripTime,
      past: isTripPast(tripTime, now),
      firstSeen: firstSeen[noticeKey(item)] ?? null,
      order: toMinutes(time) ?? -1,
    });
  }
  const byNewest = (a, b) => (b.order - a.order) || ((b.firstSeen ?? 0) - (a.firstSeen ?? 0));
  const result = [...groups.values()].map(({ seen: _seen, ...group }) => {
    group.items.sort((a, b) => Number(a.past) - Number(b.past) || byNewest(a, b));
    const head = group.items[0];
    return { ...group, past: group.items.every((i) => i.past), latest: head.order, latestSeen: head.firstSeen ?? 0 };
  });
  result.sort((a, b) =>
    Number(a.past) - Number(b.past) ||
    (b.latest - a.latest) || (b.latestSeen - a.latestSeen) ||
    kindRank(a.kind) - kindRank(b.kind));
  return result;
}
