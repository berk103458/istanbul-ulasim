// Sistem bildirimi: Android uygulamasında yerel "Alerts" eklentisi (WebView'da tarayıcının
// Notification API'si yoktur), web'de Notification API. Android'de bildirim tahmini zamana
// önceden kurulabilir: uygulama arka plandayken ya da kapalıyken de gelir.

/** @returns {null | { check: Function, request: Function, notify: Function, schedule: Function, cancel: Function }} */
function yerel() {
  if (typeof window === "undefined" || window.Capacitor?.getPlatform?.() !== "android") return null;
  return window.Capacitor.Plugins?.Alerts || null;
}

const webVar = () => typeof Notification !== "undefined";

/** Android uygulamasında yerel bildirim mi kullanılıyor? */
export const yerelMi = () => Boolean(yerel());

/** "granted" | "denied" | "default" | "unsupported" — son bilinen durum (eşzamanlı okunur). */
let sonIzin = webVar() ? normWeb() : "default";

function normWeb() {
  const p = Notification.permission;
  return p === "granted" || p === "denied" ? p : "default";
}

const normYerel = (r) => (r?.display === "granted" ? "granted" : r?.display === "denied" ? "denied" : "default");

/** Bildirim gönderilebilecek bir yol var mı (Android uygulaması ya da tarayıcı)? */
export function destekleniyor() {
  return Boolean(yerel()) || webVar();
}

/** Son bilinen izin durumu; `izinYenile` ile güncellenir. */
export function izinDurumu() {
  if (!destekleniyor()) return "unsupported";
  if (!yerel() && webVar()) sonIzin = normWeb();
  return sonIzin;
}

/** İzin durumunu cihazdan okur (Android'de eşzamansız). */
export async function izinYenile() {
  const a = yerel();
  if (a) {
    try {
      sonIzin = normYerel(await a.check());
    } catch {
      sonIzin = "default";
    }
  }
  return izinDurumu();
}

/** İzin ister; sonuç durumu döner. */
export async function izinIste() {
  const a = yerel();
  try {
    if (a) sonIzin = normYerel(await a.request());
    else if (webVar()) sonIzin = (await Notification.requestPermission()) || normWeb();
  } catch {
    // izin penceresi açılamadı: durum olduğu gibi kalır
  }
  return izinDurumu();
}

/** Bildirim kimliği: aynı kimlikli bildirim öncekinin yerine geçer. */
export function bildirimKimligi(anahtar) {
  let h = 0;
  for (const c of String(anahtar)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h) % 100000;
}

/** Hemen gösterir. */
export function goster(id, baslik, metin) {
  const a = yerel();
  if (a) {
    a.notify({ id, title: baslik, body: metin }).catch(() => {});
    return;
  }
  if (!webVar() || Notification.permission !== "granted") return;
  try {
    new Notification(baslik, { body: metin, tag: baslik });
  } catch {
    // bazı tarayıcılar sayfa içinden Notification oluşturmaya izin vermez
  }
}

/**
 * `zamanMs` (epoch) anında gösterilmek üzere kurar; aynı kimlikle yeniden kurmak öncekinin yerine geçer.
 * Yalnız Android uygulamasında; web'de false döner (uyarı uygulama açıkken ekranda verilir).
 */
export function zamanla(id, zamanMs, baslik, metin) {
  const a = yerel();
  if (!a || !Number.isFinite(zamanMs)) return false;
  a.schedule({ id, at: zamanMs, title: baslik, body: metin }).catch(() => {});
  return true;
}

/** Kurulu bildirimi kaldırır. */
export function iptal(id) {
  yerel()
    ?.cancel({ id })
    .catch(() => {});
}
