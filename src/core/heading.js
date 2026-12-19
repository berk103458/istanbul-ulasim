/**
 * Pusula: telefonun baktığı yön (kuzeyden saat yönünde derece). Yalnız dinleyen varken ve sayfa
 * görünürken açıktır. Mutlak yön vermeyen cihazda (ya da iOS izni yoksa) hiç çağrılmaz.
 */
const dinleyenler = new Set();
let son = null;
let sonMs = 0;
let acik = false;

/** Telefon eğikken de doğru pusula yönü (W3C cihaz yönelimi formülü). */
export function pusulaYonu(alpha, beta, gamma, ekran = 0) {
  if (![alpha, beta, gamma].every(Number.isFinite)) return null;
  const r = Math.PI / 180;
  const [a, b, g] = [alpha * r, beta * r, gamma * r];
  // Telefon yatıkken üst kenarın, dikken arkasının baktığı yön.
  const dik = Math.abs(beta) > 60 && Math.abs(beta) < 120;
  const x = dik ? -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g) : -Math.sin(a) * Math.cos(b);
  const y = dik ? -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g) : Math.cos(a) * Math.cos(b);
  if (Math.hypot(x, y) < 1e-6) return null;
  return (((Math.atan2(x, y) / r + ekran) % 360) + 360) % 360;
}

function olay(e) {
  if (e.absolute === false && e.webkitCompassHeading == null) return;
  const ekran = globalThis.screen?.orientation?.angle ?? 0;
  const yon = Number.isFinite(e.webkitCompassHeading) ? (e.webkitCompassHeading + ekran) % 360 : pusulaYonu(e.alpha, e.beta, e.gamma, ekran);
  const now = Date.now();
  if (yon == null || now - sonMs < 80) return;
  // Titremeyi yumuşat (kısa yoldan).
  son = son == null ? yon : (son + ((((yon - son) % 360) + 540) % 360 - 180) * 0.35 + 360) % 360;
  sonMs = now;
  for (const f of [...dinleyenler]) f(son);
}

function ayarla() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const iste = dinleyenler.size > 0 && !document.hidden;
  if (iste === acik) return;
  acik = iste;
  if (!iste) son = null;
  const tur = "ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation";
  window[iste ? "addEventListener" : "removeEventListener"](tur, olay);
}
if (typeof document !== "undefined") document.addEventListener?.("visibilitychange", ayarla);

let hareket = null;
let hareketMs = 0;

/** GPS'in yürürken verdiği yön: pusulası olmayan telefonda onun yerine kullanılır. */
export function hareketYonu(derece) {
  hareket = derece;
  hareketMs = Date.now();
}

/**
 * Yalnız pusula (yürüyüş yönü yerine geçmez). Telefon kıpırdamayınca tarayıcı olay göndermez: sensör açık
 * olduğu sürece son yön geçerlidir.
 */
export const pusulaSon = () => (acik ? son : null);

/** Pusula yönü, yoksa yakın zamandaki yürüyüş yönü; ikisi de yoksa null. */
export const sonYon = () =>
  pusulaSon() ?? (hareket != null && Date.now() - hareketMs < 10_000 ? hareket : null);

export function yonDinle(f) {
  dinleyenler.add(f);
  ayarla();
  return () => {
    dinleyenler.delete(f);
    ayarla();
  };
}
