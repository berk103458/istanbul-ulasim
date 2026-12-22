import { selectAppearance } from "../state/store.js";

/** Koyu çizilen görünüm; diğerleri açıktır. */
const KOYU = "peron";

/** Ayarlar'daki seçim + sistem tercihi → çizilecek görünüm. Otomatik: açıkta iskele, koyuda peron. */
export function etkinGorunum(secim, sistemKoyu) {
  return ["iskele", "harita", KOYU].includes(secim) ? secim : sistemKoyu ? KOYU : "iskele";
}

/**
 * Görünüm (html[data-theme]: iskele | harita | peron) ve renk modu (html[data-color-mode]) tek yerden
 * konur. Üç görünüm aynı DOM'u ve mantığı kullanır; fark token seti ve yerleşim CSS'idir.
 */
export function createAppearance(store, { root, systemDark, onChange, forceDark = () => false }) {
  let previousMode;
  let previousTheme;

  function refresh() {
    const theme = etkinGorunum(store.get().gorunum, systemDark.matches);
    // Hava teması gece/fırtınada koyu arayüz ister; kullanıcının seçimi ve yerleşimi saklı kalır.
    const colorMode = theme === KOYU || forceDark() ? "dark" : "light";
    if (previousTheme === theme && previousMode === colorMode) return;
    const modeChanged = previousMode !== colorMode;
    const themeChanged = previousTheme !== theme;
    previousTheme = theme;
    previousMode = colorMode;
    root.dataset.theme = theme;
    root.dataset.colorMode = colorMode;
    onChange({ theme, colorMode, modeChanged, themeChanged });
  }

  store.subscribe(refresh);
  systemDark.addEventListener("change", refresh);

  return { refresh, select: (gorunum) => selectAppearance(store, gorunum) };
}
