// BeMu introsunun oynayıp oynamayacağına karar verir. Ayrı modül: yazı tipi varlıklarını içermez,
// Node testlerinde de yüklenebilir. index.html'deki satır içi betik aynı koşulu kullanır.

export const SESSION_KEY = "bemu-intro-oynadi";

/** Introyu oynatmalı mı? Yerel uygulama + bu oturumda ilk açılış; `?bemu-intro=1` test bayrağı. */
export function shouldPlayIntro(win = globalThis.window) {
  if (!win) return false;
  let forced;
  try {
    forced = new URL(win.location.href).searchParams.get("bemu-intro") === "1";
  } catch {
    forced = false;
  }
  const native = Boolean(win.Capacitor?.isNativePlatform?.());
  if (!native && !forced) return false;
  try {
    if (!forced && win.sessionStorage?.getItem(SESSION_KEY)) return false;
    win.sessionStorage?.setItem(SESSION_KEY, "1");
  } catch {
    // Depolama kapalıysa yine bir kez oynar.
  }
  return true;
}
