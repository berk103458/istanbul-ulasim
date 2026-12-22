const GUN_DK = 1440;
const DEVIR_DK = 4 * 60;
const istanbulSaati = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function istanbulParcalari(d) {
  if (!(d instanceof Date) || !Number.isFinite(d.getTime())) return null;
  return Object.fromEntries(istanbulSaati.formatToParts(d).map(({ type, value }) => [type, value]));
}

function devirDogrula(devirDk) {
  if (!Number.isInteger(devirDk) || devirDk < 0 || devirDk >= GUN_DK) {
    throw new RangeError("Geçersiz hizmet günü geçiş dakikası");
  }
}

/** devirDk is a wall-clock minute. haftaGunu uses Sunday = 0. */
export function hizmetGunu(d = new Date(), devirDk = DEVIR_DK) {
  devirDogrula(devirDk);
  if (!(d instanceof Date) || !Number.isFinite(d.getTime())) return null;
  const p = istanbulParcalari(d);
  const saatDk = Number(p.hour) * 60 + Number(p.minute);
  const oncekiGun = saatDk < devirDk;
  const tarih = new Date(`${p.year}-${p.month}-${p.day}T00:00:00Z`);
  if (oncekiGun) tarih.setUTCDate(tarih.getUTCDate() - 1);
  const haftaGunu = tarih.getUTCDay();
  return {
    tarih: tarih.toISOString().slice(0, 10),
    haftaGunu,
    gunTipi: haftaGunu === 0 ? "P" : haftaGunu === 6 ? "C" : "I",
    dakika: saatDk + (oncekiGun ? GUN_DK : 0),
  };
}

/** Reads timetable labels such as "06:15 *" and explicit next-day times such as "24:15". */
export function hizmetDakikasi(s, devirDk = DEVIR_DK) {
  devirDogrula(devirDk);
  const m = /\b(\d{1,2})[:.](\d{2})\b/.exec(typeof s === "string" ? s : "");
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours >= 48 || minutes >= 60) return null;
  const dakika = hours * 60 + minutes;
  return dakika + (dakika < devirDk ? GUN_DK : 0);
}

// ---- Zaman yardımcıları (gece yarısı +1440 tutarlı) ----
export const Zaman = {
  dk(s) {
    return hizmetDakikasi(s);
  },
  simdi(d = new Date()) {
    return hizmetGunu(d)?.dakika ?? NaN;
  },
  siraKarsilastir(a, b) {
    return Zaman.dk(a) - Zaman.dk(b);
  },
  gunTipi(d = new Date()) {
    return hizmetGunu(d)?.gunTipi ?? null;
  },
  /** İstanbul duvar saati (cihaz saat diliminden bağımsız), ör. "2026-12-13T08:05:00". */
  yerelISO(d = new Date()) {
    const p = istanbulParcalari(d);
    return p ? `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00` : "";
  },
  /** İstanbul duvar saati "HH:MM"; geçersiz tarihte "". */
  saatDakika(d = new Date()) {
    const p = istanbulParcalari(d);
    return p ? `${p.hour}:${p.minute}` : "";
  },
  kalan(s, d = new Date()) {
    const v = Zaman.dk(s);
    const simdi = Zaman.simdi(d);
    if (v == null || !Number.isFinite(simdi)) return null;
    let k = v - simdi;
    if (k < -720) k += 1440;
    return k;
  },
  kalanYazi(k) {
    if (k == null) return "";
    if (k <= 0) return "şimdi";
    if (k < 60) return k + " dk";
    return Math.floor(k / 60) + " sa " + (k % 60) + " dk";
  },
  saatFormat(dk) {
    if (dk == null || !isFinite(dk)) return "–";
    let m = Math.round(dk);
    m = ((m % 1440) + 1440) % 1440;
    return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  },
  isoDk(iso, planZaman) {
    const d = new Date(iso);
    const now = new Date();
    const z =
      planZaman && planZaman.tabanMs
        ? planZaman
        : { tabanMs: now.getTime(), tabanDk: Zaman.simdi(now) + now.getSeconds() / 60 };
    return z.tabanDk + (d - z.tabanMs) / 60000;
  },
};

/** Kaynak listesi dakikası geçmiş kalkışı da taşıyabilir: "sıradaki" yalnız şimdi ve sonrasıdır. */
export const gelecekSaatler = (saatler) => (saatler || []).filter((s) => {
  const k = Zaman.kalan(s);
  return k == null || k >= 0;
});
