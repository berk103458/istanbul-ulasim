// Visual regression: 8 screens × 3 views (iskele, harita, peron) × phone/desktop = 48 screenshots.
//   npm run test:visual            compare with tests/e2e/__screenshots__/<platform>/
//   npm run test:visual:update     rewrite the baselines after an intended design change
//
// What keeps the pictures stable:
// - clock installed at FIXED_TIME (timers keep running), fixed geolocation, tr-TR, Europe/Istanbul;
// - every /api/* and third-party request is mocked (tests/e2e/helpers.mjs): metro and
//   announcements come from fixtures, the rest falls back to the bundled public/data files;
// - the MapLibre canvas and its markers are hidden (WebGL output is not pixel-stable);
// - every view brings its own webfont; the first system fallback of the stack is replaced by the
//   Inter webfont of the inter-ui package, because the fonts installed on a developer machine
//   and on the CI runner differ;
// - animations disabled, reduced motion, device scale factor 1.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";
import { json, metroHandlers, openApp, openLineTab, openRoute, openTab, settle, soapJson } from "./helpers.mjs";

const require = createRequire(import.meta.url);
// The complete Inter variable font (not a Unicode subset): arrows such as "→" must not fall back
// to whatever font the machine has.
const FONT_PATH = "/__e2e/InterVariable.woff2";
const FONT = readFileSync(require.resolve("inter-ui/variable/InterVariable.woff2"));
// "Segoe UI" is the first system fallback of --font, so glyphs the view's webfont lacks use this face.
const STABLE_CSS = `
@font-face { font-family: "Segoe UI"; src: url("${FONT_PATH}") format("woff2"); font-weight: 100 900; }
#harita canvas, #harita .maplibregl-marker, #harita .map-availability,
.maplibregl-ctrl, #altModal .maplibregl-map canvas, #altModal .maplibregl-marker { visibility: hidden !important; }
*, *::before, *::after { scroll-behavior: auto !important; caret-color: transparent !important; }
`;

const fonts = ({ url }) => (url.pathname === FONT_PATH
  ? { status: 200, contentType: "font/woff2", body: FONT }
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
  { name: "ana", open: async () => {} },
  { name: "duraklar", open: (page) => openTab(page, "duraklar") },
  // Harita Öncelikli hides the search bar while the sheet is fully open; the form is reached from it.
  { name: "rota", sheet: "yarim", open: openRoute },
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
const VARIANTS = [["iskele", "light"], ["harita", "light"], ["peron", "dark"]];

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
    for (const [gorunum, mode] of VARIANTS) {
      for (const screen of SCREENS) {
        test(`${screen.name} · ${gorunum}`, async ({ page }) => {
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
            gorunum, mode,
            handlers: [fonts, announcements, ...metroHandlers({ statuses: metroStatus })],
            storage: { favorites: { favoriler: ["34", "500T"], favoriDuraklar: [], favoriteFolders: [] } },
          });
          // Phone: the sheet is fully open so the screenshot shows the screen, not the map (a cold start is always half).
          if (viewport.width < 900 && screen.sheet !== "yarim") {
            await page.locator("#tutamak").press("Home");
            await page.locator("#tutamak").blur();
          }
          await quiet(page, activity);
          await screen.open(page);
          await quiet(page, activity);
          // Every weight in use is loaded before the picture is taken.
          await page.evaluate(() => Promise.all(["400", "500", "600", "700", "800"].map((w) => document.fonts.load(`${w} 16px "Segoe UI"`, "ağİıöşü"))));
          await expect(page).toHaveScreenshot(`${screen.name}-${gorunum}-${viewport.label}.png`);
        });
      }
    }
  });
}
