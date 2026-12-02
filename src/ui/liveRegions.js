/**
 * Canlı bölgeler (role="status"/"alert", aria-live) ve innerHTML ile yeniden çizim.
 *
 * Panel, yolculuk paneli ve pilot katman seçici her veri güncellemesinde baştan çizilir.
 * İçlerindeki canlı bölge aynı metinle yeniden DOM'a girince ekran okuyucu onu tekrar okur
 * (özellikle role="alert"). Çizimden önce duyurulmuş metinleri topla, çizimden sonra aynı
 * metni taşıyan yeni bölgeleri sustur: yalnız değişen ya da yeni çıkan durum duyurulur.
 */
const LIVE = '[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"]';
const MUTED = "data-live-muted";

const textOf = (el) => String(el.textContent || "").replace(/\s+/g, " ").trim();
const kindOf = (el) => el.getAttribute(MUTED) || el.getAttribute("role") || el.getAttribute("aria-live") || "";

function regions(container, selector) {
  return typeof container?.querySelectorAll === "function" ? [...container.querySelectorAll(selector)] : [];
}

/** Yeniden çizimden önce çağrılır: kapsayıcıda şu an duran canlı bölgelerin imzaları. */
export function announcedLiveRegions(container) {
  const seen = new Set();
  for (const el of regions(container, `${LIVE}, [${MUTED}]`)) {
    const text = textOf(el);
    if (text) seen.add(`${kindOf(el)}|${text}`);
  }
  return seen;
}

/** Yeniden çizimden sonra çağrılır: metni değişmemiş canlı bölgeler bir daha duyurulmaz. */
export function muteRepeatedLiveRegions(container, seen) {
  if (!seen?.size) return;
  for (const el of regions(container, LIVE)) {
    const kind = kindOf(el);
    if (!seen.has(`${kind}|${textOf(el)}`)) continue;
    el.setAttribute(MUTED, kind);
    el.setAttribute("aria-live", "off");
    el.removeAttribute?.("role");
  }
}

/** Kapsayıcıyı yeniden çizer; aynı metinli canlı bölgeler tekrar duyurulmaz. */
export function setHTMLQuietly(container, html) {
  const seen = announcedLiveRegions(container);
  container.innerHTML = html;
  muteRepeatedLiveRegions(container, seen);
}
