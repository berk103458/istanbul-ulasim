/**
 * Uzun süreli hat kapanışları (bakım, yenileme). Canlı Metro İstanbul hizmet durumu yalnız
 * Hatlar → Raylı'ya bağlı ve canlı uç düşünce boş döner; durak panosu, Yakınımda, rota ve SEO
 * sayfaları ise tarifeyi kapanıştan habersiz gösteriyordu. Bu kayıt tek kaynaktır: uygulama ve
 * SEO üreticisi (scripts/build-seo-pages.mjs) aynı listeyi okur.
 *
 * Kayıt elle tutulur ve kaynak gösterilir. `bitis` bilinmiyorsa null kalır; hat açılınca bitiş
 * tarihi yazılır (o günden sonra uyarı kendiliğinden kalkar) ya da kayıt silinir.
 */
export const LINE_CLOSURES = Object.freeze([
  Object.freeze({
    hat: "T3",
    baslangic: "2026-10-19",
    bitis: null,
    metin: {
      tr: "T3 Kadıköy–Moda tramvayı bakım çalışması nedeniyle 19 Ekim 2026'dan beri kapalı; sefer yapılmıyor. Yeniden açılış 2027 başı olarak duyuruldu.",
      en: "The T3 Kadıköy–Moda tram has been closed for maintenance since 19 October 2026; no services run. Reopening has been announced for early 2027.",
    },
    kaynak: "NTV, Yeniçağ (17.10.2026)",
  }),
]);

const normCode = (code) => String(code ?? "").trim().toLocaleUpperCase("tr");

/** İstanbul takvim günü (YYYY-AA-GG); cihazın saat diliminden bağımsız. */
export function istanbulDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Verilen gün itibarıyla süren kapanışlar. */
export function activeClosures(now = new Date(), list = LINE_CLOSURES) {
  const day = istanbulDate(now);
  return list.filter((c) => c.baslangic <= day && (!c.bitis || day <= c.bitis));
}

/** Hat kapalıysa kapanış kaydı, değilse null. */
export function lineClosure(code, now = new Date(), list = LINE_CLOSURES) {
  const k = normCode(code);
  if (!k) return null;
  return activeClosures(now, list).find((c) => normCode(c.hat) === k) || null;
}

/** Kapalı hat kodları (rota motorunun `yasakHat` seçeneği için). */
export function closedLineCodes(now = new Date(), list = LINE_CLOSURES) {
  return new Set(activeClosures(now, list).map((c) => c.hat));
}

/** Bir durağın (raylı istasyon: `hat`, otobüs durağı: `hatlar`) kapalı hatları. */
export function closedLinesForStop(stop, now = new Date(), list = LINE_CLOSURES) {
  const codes = [stop?.hat, ...(stop?.hatlar || [])].filter(Boolean);
  const out = [];
  for (const code of codes) {
    const c = lineClosure(code, now, list);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

/** Kapanış metni; dil yoksa Türkçe. */
export function closureText(closure, lang = "tr") {
  return closure?.metin?.[lang] || closure?.metin?.tr || "";
}

/** `bitis`i olmayan kayıt bu kadar gün sonra elle doğrulanmalı (duman testi uyarır). */
export const CLOSURE_REVIEW_DAYS = 90;

const dayIndex = (iso) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86400000);

/**
 * Kayıt bakım uyarıları (tests/smoke/line-closures.test.mjs). Kayıt elle tutulduğu için hat açılınca
 * unutulursa uygulama açık hattı kapalı gösterip rotadan çıkarmaya devam eder.
 * - `bitis` geçmiş: uyarı zaten kalktı, kayıt silinebilir.
 * - `bitis` yok ve başlangıç {@link CLOSURE_REVIEW_DAYS} günden eski: kaynağı yeniden doğrula.
 * - `liveLines` (Metro GetServiceStatuses'ta etkin hat kodları) verildiyse ve Metro hattı orada yoksa:
 *   Metro kapanışı artık bildirmiyor, hat açılmış olabilir. `metroLines` Metro İstanbul'un işlettiği
 *   hat kodlarıdır; diğer işletmecilerin (İETT, Marmaray…) kayıtları bu denetime girmez.
 */
export function closureWarnings({ now = new Date(), list = LINE_CLOSURES, liveLines = null, metroLines = null } = {}) {
  const today = istanbulDate(now);
  const out = [];
  for (const c of list) {
    if (c.bitis && c.bitis < today) {
      out.push({ hat: c.hat, kind: "expired", message: `${c.hat}: bitiş ${c.bitis} geçti; kaydı shared/lineClosures.js'ten sil.` });
      continue;
    }
    if (c.baslangic > today) continue;
    const age = dayIndex(today) - dayIndex(c.baslangic);
    if (!c.bitis && age > CLOSURE_REVIEW_DAYS) {
      out.push({ hat: c.hat, kind: "stale", message: `${c.hat}: ${age} gündür bitiş tarihsiz kapalı (${CLOSURE_REVIEW_DAYS} gün sınırı). Kaynağı doğrula; açıldıysa bitis yaz.` });
    }
    const code = normCode(c.hat);
    const isMetro = !metroLines || [...metroLines].some((m) => normCode(m) === code);
    if (liveLines && isMetro && ![...liveLines].some((l) => normCode(l) === code)) {
      out.push({ hat: c.hat, kind: "notLive", message: `${c.hat}: Metro İstanbul hizmet durumu bu kapanışı artık bildirmiyor; hat açıldıysa bitis yaz.` });
    }
  }
  return out;
}
