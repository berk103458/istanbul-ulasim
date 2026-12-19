/**
 * Görünüm biçimlendiricileri: mesafe, saat, ad, hat rengi ve hata mesajı.
 * Önceden src/map/mapController.js içindeydi; ekranlar haritayı yüklemeden
 * bunları kullanabilsin diye buraya taşındı.
 */
import { t } from "../i18n/index.js";

// Hat koduna göre kararlı yedek renk (API renk vermediğinde).
// Otobüsler tek renktir (tokens.css --mod-otobus, --mod-mb): renk yalnız raylı hatlarda hat anlamı taşır.
const OTOBUS_RENK = "#b45309";
const METROBUS_RENK = "#c83219";
// Yalnız hat koduyla gelen raylı hat (kapanış uyarısı, duyuru) resmî rengini alır (metro-ag.json).
const RAYLI_RENK = {
  M1A: "#ee3124", M1B: "#ee3124", M2: "#009944", M3: "#00a8e1", M4: "#e91e76", M5: "#683064", M6: "#caa977", M7: "#f89aba",
  M8: "#447abe", M9: "#f0e514", M11: "#9333ea", M12: "#c1d32f", T1: "#004f7d", T3: "#a86528", T4: "#f47e46", T5: "#7c72b3",
  T6: "#0f766e", F1: "#7c7358", F2: "#7c7358", F3: "#7c7358", F4: "#7c7358", TF1: "#68bcb0", TF2: "#68bcb0",
};

export const bas = (s) =>
  String(s || "")
    .toLocaleLowerCase("tr")
    .replace(/(^|[\s/(.-])([^\s/(.-])/g, (_, a, b) => a + b.toLocaleUpperCase("tr"))
    .trim();

export const metre = (m) =>
  m == null ? "" : m < 1000 ? Math.round(m / 10) * 10 + " m" : (m / 1000).toFixed(1) + " km";

// Sayıların Türkçe okunuşunun son sözcüğüne göre bulunma eki: 3 "üç" → 'te, 40 "kırk" → 'ta.
const BIRLER_EK = ["da", "de", "de", "te", "te", "te", "da", "de", "de", "da"];
const ONLAR_EK = ["da", "da", "de", "da", "ta", "de", "ta", "te", "de", "da"];

/**
 * "HH:MM" saatine gelen bulunma eki ("08:43" → "'te", "09:40" → "'ta", "10:00" → "'da").
 * Saat dakikayla okunur; dakika 00 ise saatin kendisi okunur. Sayılar düzenli olduğu için ek hep doğrudur.
 */
export function saatEki(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ""));
  if (!m) return "";
  const n = Number(m[2]) || Number(m[1]);
  const ek = n % 10 ? BIRLER_EK[n % 10] : ONLAR_EK[Math.floor(n / 10) % 10];
  return `'${ek}`;
}

export const saat = (dk) => {
  dk = Math.round(dk);
  dk = ((dk % 1440) + 1440) % 1440;
  return String(Math.floor(dk / 60)).padStart(2, "0") + ":" + String(dk % 60).padStart(2, "0");
};

/** Hat kodunun rozet rengi: raylı hat resmî renginde, metrobüs (34, 34A, 34BZ…) kırmızı, diğerleri otobüs. */
export const renkKod = (kod) => {
  const k = String(kod ?? "").trim().toLocaleUpperCase("tr");
  return RAYLI_RENK[k] || (/^34(AS|BZ|[ABCGTUZ])?$/.test(k) ? METROBUS_RENK : OTOBUS_RENK);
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

/**
 * Kalan süre metni, dile göre: "Şimdi" / "4 dk sonra" / "1 sa 5 dk sonra" ("Now" / "In 4 min" …).
 * Eski kalıp kalanYazi() + "sonra" birleşince "şimdi sonra" oluyordu ve birimler hep Türkçeydi.
 */
export function kalanSonra(k) {
  if (k == null || !Number.isFinite(k)) return "";
  const n = Math.round(k);
  if (n <= 0) return t("common.now");
  if (n < 60) return t("bus.departureIn", { n });
  return t("bus.departureInHours", { h: Math.floor(n / 60), m: n % 60 });
}
