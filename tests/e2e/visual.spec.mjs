// Visual regression: 7 screens × theme A/B × light/dark × phone/desktop = 56 screenshots.
//   npm run test:visual            compare with tests/e2e/__screenshots__/<platform>/
//   npm run test:visual:update     rewrite the baselines after an intended design change
//
// What keeps the pictures stable:
// - clock installed at FIXED_TIME (timers keep running), fixed geolocation, tr-TR, Europe/Istanbul;
// - every /api/* and third-party request is mocked (tests/e2e/helpers.mjs): metro and
//   announcements come from fixtures, the rest falls back to the bundled public/data files;
// - the MapLibre canvas and its markers are hidden (WebGL output is not pixel-stable);
// - the system sans-serif stack is replaced by a bundled Inter webfont, because the fonts
//   installed on a developer machine and on the CI runner differ;
// - animations disabled, reduced motion, device scale factor 1.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";
import { json, metroHandlers, openApp, openLineTab, openTab, settle, soapJson } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const fontFile = (name) => readFileSync(require.resolve(`@fontsource-variable/inter/files/${name}`));
const FONTS = {
  "/__e2e/inter-latin.woff2": fontFile("inter-latin-wght-normal.woff2"),
  "/__e2e/inter-latin-ext.woff2": fontFile("inter-latin-ext-wght-normal.woff2"),
};
// Same subsets as the Source Serif 4 faces in src/styles/tokens.css.
const LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const LATIN_EXT = "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF";
// "Segoe UI Variable" is the first family of --font, so the whole sans-serif UI uses these faces.
const STABLE_CSS = `
@font-face { font-family: "Segoe UI Variable"; src: url("/__e2e/inter-latin.woff2") format("woff2"); font-weight: 100 900; unicode-range: ${LATIN}; }
@font-face { font-family: "Segoe UI Variable"; src: url("/__e2e/inter-latin-ext.woff2") format("woff2"); font-weight: 100 900; unicode-range: ${LATIN_EXT}; }
#harita canvas, #harita .maplibregl-marker, #harita .map-availability,
.maplibregl-ctrl, #altModal .maplibregl-map canvas, #altModal .maplibregl-marker { visibility: hidden !important; }
*, *::before, *::after { scroll-behavior: auto !important; caret-color: transparent !important; }
`;

const fonts = ({ url }) => (FONTS[url.pathname]
  ? { status: 200, contentType: "font/woff2", body: FONTS[url.pathname] }
  : undefined);

const announcements = ({ soapMethod, upstream }) => {
  if (soapMethod === "GetDuyurular_json") {
    return soapJson("GetDuyurular_json", [
      { HATKODU: "500T", HAT: "TUZLA - CEVİZLİBAĞ", TIP: "Günlük", GUNCELLEME_SAATI: "Kayit Saati: 11:40", MESAJ: "Yol çalışması nedeniyle Altunizade durağına uğramayacaktır." },
      { HATKODU: "14BK", HAT: "ÇEKMEKÖY - UZUNÇAYIR", TIP: "Günlük", GUNCELLEME_SAATI: "Kayit Saati: 10:15", MESAJ: "ÇEKMEKÖY den saat 13:20 de hareket etmesi planlanan seferimiz yapılamayacaktır." },
      { HATKODU: "34", HAT: "AVCILAR - ZİNCİRLİKUYU", TIP: "Sefer", GUNCELLEME_SAATI: "Kayit Saati: 09:05", MESAJ: "Yoğun trafik nedeniyle seferlerde gecikme yaşanmaktadır." },
    ]);
  }
  if (upstream.endsWith("/IntensityMap/v1/CurrentAnnouncement")) {
    return json([{
      ID: 7001, BASLIK: "Kaza bildirimi", METIN: "D-100 Kartal yönünde kaza: sağ şerit kapalı.",
      LAT: 40.99, LON: 29.07, TUR: "Kaza", ONCELIK: 1, GIRIS_TARIHI: "27.11.2026 11:30",
    }]);
  }
  return undefined;
};

const metroStatus = [{ LineId: 4, LineName: "M4", IsActive: true, Description: "Teknik arıza nedeniyle seferler gecikmeli yapılmaktadır.", UpdateDate: "27.11.2026 11:45" }];

const SCREENS = [
  { name: "yakinimda", open: async () => {} },
  { name: "rota", open: (page) => openTab(page, "rota") },
  { name: "hatlar-otobus", open: (page) => openLineTab(page, "otobus") },
  { name: "hatlar-rayli", open: (page) => openLineTab(page, "rayli") },
  { name: "hatlar-vapur", open: (page) => openLineTab(page, "vapur") },
  { name: "kesinti", open: (page) => openTab(page, "kesinti") },
  {
    name: "ayarlar",
    // The map controls that open the dialog are covered by a fully open sheet.
    sheet: "yarim",
    open: async (page) => {
      await page.locator("#katmanBtn").click();
      await page.locator("#altModal:not([hidden]) .alt-modal-kutu").waitFor();
    },
  },
];
const VIEWPORTS = [
  { label: "390x844", width: 390, height: 844 },
  { label: "1280x800", width: 1280, height: 800 },
];
const VARIANTS = [["a", "light"], ["a", "dark"], ["b", "light"], ["b", "dark"]];

/** No request for `idle` ms, no skeleton, fonts loaded and two animation frames painted. */
async function quiet(page, activity, idle = 700) {
  await settle(page);
  await expect.poll(() => activity.pending === 0 && Date.now() - activity.last >= idle, { timeout: 30_000, intervals: [150] }).toBe(true);
  await settle(page);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

for (const viewport of VIEWPORTS) {
  test.describe(viewport.label, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height }, hasTouch: viewport.width < 900, isMobile: viewport.width < 900 });
    for (const [theme, mode] of VARIANTS) {
      for (const screen of SCREENS) {
        test(`${screen.name} · tema ${theme} · ${mode}`, async ({ page }) => {
          const activity = { pending: 0, last: Date.now() };
          page.on("request", () => { activity.pending++; activity.last = Date.now(); });
          const done = () => { activity.pending = Math.max(0, activity.pending - 1); activity.last = Date.now(); };
          page.on("requestfinished", done);
          page.on("requestfailed", done);

          await page.addInitScript((css) => {
            const add = () => {
              const style = document.createElement("style");
              style.dataset.e2e = "stable";
              style.textContent = css;
              document.head.append(style);
            };
            if (document.head) add();
            else document.addEventListener("DOMContentLoaded", add, { once: true });
          }, STABLE_CSS);
          await openApp(page, {
            theme, mode,
            handlers: [fonts, announcements, ...metroHandlers({ statuses: metroStatus })],
            // Phone: the sheet is fully open so the screenshot shows the screen, not the map.
            raw: { "iu.sheetDetent": screen.sheet || "tam" },
            storage: { favorites: { favoriler: ["34", "500T"], favoriDuraklar: [], favoriteFolders: [] } },
          });
          await quiet(page, activity);
          await screen.open(page);
          await quiet(page, activity);
          // Every weight in use is loaded before the picture is taken.
          await page.evaluate(() => Promise.all(["400", "500", "600", "700", "800"].map((w) => document.fonts.load(`${w} 16px "Segoe UI Variable"`, "ağİıöşü"))));
          await expect(page).toHaveScreenshot(`${screen.name}-${theme}-${mode}-${viewport.label}.png`);
        });
      }
    }
  });
}
