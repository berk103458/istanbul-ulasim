/**
 * Harita görsel dili (Faz 8) — tasarım tokenı → MapLibre köprüsü.
 *
 * MapLibre boya (paint) özellikleri CSS değişkeni çözemez; bu modül belge
 * kökündeki CSS özel özelliklerini (tokens.css) getComputedStyle ile okuyup
 * düz renk değerlerine çevirir. Böylece harita renkleri JS içinde sabit hex
 * yerine tokenlardan gelir ve tema/mod değişince yeniden okunur.
 *
 * DOM olmayan ortamlarda (node testleri) veya token çözülemediğinde aşağıdaki
 * yedek tablo kullanılır. Yedek tablo tokens.css ile birebir aynıdır; bunu
 * tests/app/map-tokens.test.mjs doğrular.
 */

/** Zoom eşikleri — uygulama ölçeğinde (TransitMap.getZoom(), 256 px karo). */
export const MAP_ZOOM = Object.freeze({
  /** Durak kümeleri bu zoom'dan itibaren görünür. */
  STOP_CLUSTER_MIN: 10,
  /** Tekil durak iğneleri (küme dışı noktalar). */
  STOP_POINT_MIN: 13,
  /** Kümeleme bu zoom'un üstünde biter; her durak tek iğne olur. */
  STOP_CLUSTER_MAX: 14,
  /** Minibüs durakları daha yakın zoom'da açılır (kalabalığı azaltır). */
  MINIBUS_STOP_MIN: 15,
  /** Durak yön okları (Faz 13). */
  STOP_ARROW_MIN: 15,
  /** İğne içi mod simgeleri. */
  STOP_ICON_MIN: 16,
  /** Durak adı etiketleri. */
  STOP_LABEL_MIN: 16,
  /** Otobüs/minibüs durak adları yalnız çok yakında. */
  STOP_LABEL_MINOR_MIN: 17,
});

/** Pilot (geometri) katmanlarının çizilmeye başladığı uygulama zoom'u. */
export const PILOT_LAYER_MIN_ZOOM = Object.freeze({
  deniz: 10,
  taksi_dolmus: 12,
  minibus_hatlar: 13,
  minibus_duraklar: 14,
});

/** Uygulama zoom'unu MapLibre (512 px karo) zoom'una çevirir. */
export const toNativeZoom = (appZoom) => appZoom - 1;

/** Ulaşım türü (`tur`) → mod tokenı. Boya, iğne ve lejant aynı tablodan beslenir. */
export const MODE_TOKENS = Object.freeze({
  otobus: "--mod-otobus",
  mb: "--mod-mb",
  metro: "--mod-metro",
  rayli: "--mod-metro",
  marmaray: "--mod-marmaray",
  tram: "--mod-tram",
  vapur: "--mod-vapur",
  fun: "--mod-fun",
  tf: "--mod-fun",
  minibus: "--mod-aktarma",
});

/** Pilot katman modu → mod tokenı. */
export const PILOT_MODE_TOKENS = Object.freeze({
  maritime: "--mod-vapur",
  minibus: "--mod-aktarma",
  taxi_dolmus: "--mod-tram",
});

/** Etiket/iğne çakışmasında öncelik (küçük olan önce yerleşir). */
export const MODE_PRIORITY = Object.freeze({
  marmaray: 1, rayli: 1, metro: 1, tram: 2, fun: 2, tf: 2, vapur: 3, mb: 4, otobus: 6, minibus: 8,
});

const SHARED_TOKENS = Object.freeze({
  "--simge-beyaz": "#fff",
  "--mod-otobus": "#b45309",
  "--mod-mb": "#c83219",
  "--mod-metro": "#0a56e0",
  "--mod-marmaray": "#1d4ed8",
  "--mod-tram": "#0f766e",
  "--mod-vapur": "#0369a1",
  "--mod-fun": "#7c3aed",
  "--mod-aktarma": "#d97706",
  "--mod-wifi": "#0284c7",
});

const THEME_TOKENS = Object.freeze({
  "iskele-light": {
    "--color-surface": "#ffffff", "--color-text": "#11161c", "--color-muted": "#4e5a65",
    "--color-accent": "#0b3954", "--color-accent-ink": "#ffffff", "--map-water": "#c6dde6",
  },
  "harita-light": {
    "--color-surface": "#ffffff", "--color-text": "#14171a", "--color-muted": "#525b62",
    "--color-accent": "#0f5c5c", "--color-accent-ink": "#ffffff", "--map-water": "#b8cfd8",
  },
  "peron-dark": {
    "--color-surface": "#181d22", "--color-text": "#f4f6f8", "--color-muted": "#9ba6b2",
    "--color-accent": "#f2c94c", "--color-accent-ink": "#14171a", "--map-water": "#0c2233",
  },
});

/** Görünüm × mod → palet anahtarı. Koyu mod (hava teması dâhil) her görünümde koyu peron paletidir. */
export const paletAnahtari = (theme, mode) =>
  mode === "dark" || theme === "peron" ? "peron-dark" : theme === "harita" ? "harita-light" : "iskele-light";

/** Yedek token tablosu (tema × mod); tokens.css ile eşleşir. */
export function fallbackTokens(theme = "iskele", mode = "light") {
  return { ...SHARED_TOKENS, ...THEME_TOKENS[paletAnahtari(theme, mode)] };
}

/** MapLibre'nin ayrıştırabildiği düz renk mi? (color-mix(), var() vb. reddedilir) */
export function isPlainColor(value) {
  const v = String(value ?? "").trim();
  return /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) || /^(?:rgb|hsl)a?\([\d\s.,%/-]+\)$/i.test(v);
}

/**
 * Belgeden CSS özel özelliklerini okuyan TEK yardımcı.
 * @param {string[]} names `--token` adları
 * @param {{ root?: Element|null, fallback?: Record<string,string> }} [options]
 * @returns {Record<string,string>} her ad için çözülmüş düz renk (yoksa yedek)
 */
export function readCssTokens(names, { root, fallback = {} } = {}) {
  const el = root === undefined ? globalThis.document?.documentElement : root;
  let computed = null;
  try {
    if (el && typeof globalThis.getComputedStyle === "function") computed = globalThis.getComputedStyle(el);
  } catch {
    computed = null;
  }
  const out = {};
  for (const name of names) {
    const raw = computed?.getPropertyValue?.(name);
    const value = typeof raw === "string" ? raw.trim() : "";
    out[name] = isPlainColor(value) ? value : fallback[name];
  }
  return out;
}

/**
 * Harita katmanlarının kullandığı çözülmüş renk seti.
 * Tema/mod değişiminde yeniden çağrılır (TransitMap.syncStopClusterLayer).
 */
export function mapTokens(theme = "iskele", mode = "light", root) {
  const fallback = fallbackTokens(theme, mode);
  const css = readCssTokens(Object.keys(fallback), { root, fallback });
  const modes = {};
  for (const [tur, token] of Object.entries(MODE_TOKENS)) modes[tur] = css[token];
  return {
    css,
    modes,
    /** Durak kümesi: tek anlamsal renk (vurgu). */
    cluster: css["--color-accent"],
    clusterInk: css["--color-accent-ink"],
    /** Seçili durak / takip edilen araç / güzergâh vurgusu. */
    highlight: css["--color-accent"],
    /** Vurgu halkası ile öğe arasındaki boşluk ve güzergâh kılıfı. */
    surface: css["--color-surface"],
    text: css["--color-text"],
    muted: css["--color-muted"],
    pinStroke: css["--simge-beyaz"],
    water: css["--map-water"],
  };
}

/** Tek bir mod rengini (tur) tokenından çözer. */
export function modeColor(tur, root) {
  const token = MODE_TOKENS[tur] || MODE_TOKENS.otobus;
  return readCssTokens([token], { root, fallback: SHARED_TOKENS })[token];
}

/** Temadan bağımsız tek bir renk tokenını (--mod-*) çözer. */
export function tokenColor(token, root) {
  return readCssTokens([token], { root, fallback: SHARED_TOKENS })[token];
}

/** Pilot katman modu (maritime/minibus/taxi_dolmus) rengini tokenından çözer. */
export function pilotModeColor(pilotMode, root) {
  const token = PILOT_MODE_TOKENS[pilotMode] || PILOT_MODE_TOKENS.minibus;
  return readCssTokens([token], { root, fallback: SHARED_TOKENS })[token];
}

/** MapLibre `match` ifadesi: tur → mod rengi. */
export function modeColorExpression(tokens) {
  const expr = ["match", ["get", "tur"]];
  for (const tur of ["rayli", "metro", "tram", "marmaray", "vapur", "mb", "fun", "minibus"]) {
    expr.push(tur, tokens.modes[tur]);
  }
  expr.push(tokens.modes.otobus);
  return expr;
}

/** MapLibre `match` ifadesi: tur → yerleşim önceliği (symbol-sort-key). */
export function modePriorityExpression() {
  const expr = ["match", ["get", "tur"]];
  for (const [tur, priority] of Object.entries(MODE_PRIORITY)) {
    if (tur !== "otobus") expr.push(tur, priority);
  }
  expr.push(MODE_PRIORITY.otobus);
  return expr;
}
