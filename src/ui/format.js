/**
 * Görünüm biçimlendiricileri: mesafe, saat, ad, hat rengi ve hata mesajı.
 * Önceden src/map/mapController.js içindeydi; ekranlar haritayı yüklemeden
 * bunları kullanabilsin diye buraya taşındı.
 */
import { t } from "../i18n/index.js";

// Hat koduna göre kararlı yedek renk (API renk vermediğinde).
const RENKLER = ["#e4572e", "#0f62fe", "#0a8f4f", "#8e44ad", "#d97706", "#0891b2", "#be185d", "#4d7c0f"];

export const bas = (s) =>
  String(s || "")
    .toLocaleLowerCase("tr")
    .replace(/(^|[\s/(.-])([^\s/(.-])/g, (_, a, b) => a + b.toLocaleUpperCase("tr"))
    .trim();

export const metre = (m) =>
  m == null ? "" : m < 1000 ? Math.round(m / 10) * 10 + " m" : (m / 1000).toFixed(1) + " km";

export const saat = (dk) => {
  dk = Math.round(dk);
  dk = ((dk % 1440) + 1440) % 1440;
  return String(Math.floor(dk / 60)).padStart(2, "0") + ":" + String(dk % 60).padStart(2, "0");
};

export const renkKod = (kod) => {
  let h = 0;
  for (const c of String(kod)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return RENKLER[h % RENKLER.length];
};

export const metrobusMu = (h) => Boolean(h && /METROBÜS/i.test(h.tarife || ""));

export const hataMesaji = (e) => {
  const m = String((e && e.message) || e);
  // Bridge.http ağ hataları koda göre ayrılır; zaman aşımı "internetinizi kontrol edin" demez.
  if (e?.code === "timeout") return t("common.timeoutError");
  if (e?.code === "offline" || e?.code === "network" || e?.code === "abort") return t("common.networkError");
  if (e?.status === 503 || /\b503\b|circuit open/i.test(m)) {
    return t("bus.liveServiceUnavailable");
  }
  if (/Sunucu hatası|network|Load failed|timed out|Could not connect|offline|Failed to fetch/i.test(m)) {
    return t("common.networkError");
  }
  return m;
};
