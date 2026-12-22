// Findings of the first phone trial. The Android journey plugin is imitated: the rest of the app
// still runs as a web page (no native network, no remote proxy).
import { expect, test } from "@playwright/test";
import { metroHandlers, openApp, openRoute, settle, trackPageErrors } from "./helpers.mjs";

const kadikoy = { ad: "Kadıköy", lat: 40.9903, lon: 29.0275 };
const kartal = { ad: "Kartal", lat: 40.8906, lon: 29.1897 };

async function androidEklentisi(page) {
  await page.addInitScript(() => {
    let state = { status: "idle", reason: null };
    window.__journey = { started: [] };
    const Journey = {
      getState: async () => state,
      addListener: async () => ({ remove: async () => {} }),
      start: async (args) => {
        window.__journey.started.push(args);
        const leg = args.legs[0];
        state = {
          journeyId: "e2e", status: "active", reason: null, gpsStatus: "live", gpsAgeMs: 1000,
          progress: { legIndex: 0, nextStopIndex: leg.stops.length - 1, remainingStops: 1, remainingDistanceM: 300, source: "gps" },
        };
        return state;
      },
      cancel: async () => (state = { status: "cancelled", reason: null }),
      board: async () => state,
      setWalk: async () => state,
      setArrival: async () => state,
    };
    const cap = { Plugins: { Journey } };
    // @capacitor/core assigns its own platform helpers; the imitation keeps its answers.
    Object.defineProperty(cap, "getPlatform", { get: () => () => "android", set() {} });
    Object.defineProperty(cap, "isNativePlatform", { get: () => () => false, set() {} });
    window.Capacitor = cap;
  });
}

for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, geolocation: { latitude: kadikoy.lat, longitude: kadikoy.lon }, permissions: ["geolocation"] });

    test("rota detayı: yalnız başlat düğmesi yapışır, ilk adımlar görünür; başlayınca yönlendirme görünür", async ({ page }) => {
      const errors = trackPageErrors(page);
      await androidEklentisi(page);
      await openApp(page, { handlers: metroHandlers(), storage: { savedPlaces: { ev: kartal } } });
      await openRoute(page);
      await page.locator("[data-kayitli=ev][data-kayitli-alan=nereye]").click();
      // The search runs on the whole bundled network; it is slow while other specs share the machine.
      await page.locator("[data-rota]").first().click({ timeout: 30_000 });
      const start = page.locator('[data-jp-action="start"]');
      await expect(start).toBeVisible();

      const panel = await page.locator("#icerik").boundingBox();
      const steps = page.locator(".rota-adimlar .rota-adim");
      // Late data may redraw the page between two measurements: measure again as one block.
      await expect(async () => {
        const bar = await page.locator(".rota-baslat .jp-actions").boundingBox();
        expect(bar.height).toBeLessThanOrEqual(72);
        expect((await start.boundingBox()).height).toBeGreaterThanOrEqual(48);
        // Nothing shows through between the bar and the bottom menu.
        const menu = await page.locator("#sekmeler").boundingBox();
        expect(Math.abs(menu.y - (bar.y + bar.height))).toBeLessThanOrEqual(3);
        const visibleBottom = Math.min(viewport.height, panel.y + panel.height, bar.y);
        const first = await steps.first().boundingBox();
        expect(first.y).toBeGreaterThanOrEqual(panel.y);
        expect(first.y + first.height).toBeLessThanOrEqual(visibleBottom);
        if (viewport.height > 700) expect((await steps.nth(1).boundingBox()).y).toBeLessThan(visibleBottom);
      }).toPass({ timeout: 10_000 });
      await expect(start).toHaveCSS("border-radius", "4px");

      // The reminder choice sits in the flow below the steps and still reaches the plugin.
      const two = page.locator('[data-jp-alert-stops="2"]');
      await two.click();
      await expect(two).toHaveAttribute("aria-pressed", "true");
      const last = await steps.last().boundingBox();
      expect((await two.boundingBox()).y).toBeGreaterThanOrEqual(last.y + last.height);

      await start.click();
      await expect(page.locator('[data-journey-panel][data-status="active"]')).toBeVisible();
      await expect.poll(() => page.locator("#icerik").evaluate((el) => el.scrollTop)).toBe(0);
      const guide = await page.locator("[data-journey-panel] .jp-badges").boundingBox();
      expect(guide.y).toBeGreaterThanOrEqual(panel.y);
      expect(guide.y).toBeLessThan(panel.y + panel.height);
      expect(await page.evaluate(() => window.__journey.started.map((a) => a.alertStops))).toEqual([2]);
      expect(errors).toEqual([]);
    });
  });
}

test.describe("telefon", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("arama kapanınca yarım kalan yazı silinir; tam panel kaydı açılışta yarım olur", async ({ page }) => {
    await openApp(page, { raw: { "iu.sheetDetent": "tam" } });
    await expect(page.locator("body")).toHaveAttribute("data-sheet", "yarim");
    const input = page.locator("#homeSearchInput");
    await input.click();
    await input.fill("taksim");
    await expect(page.locator("#homeSearchResults [data-home-result]").first()).toBeVisible();
    await page.locator("#aramaKapat").click();
    await expect(input).toHaveValue("");
    await expect(page.locator("#homeSearchResults")).toBeHidden();
  });
});

test.describe("ana pano", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, geolocation: { latitude: kadikoy.lat, longitude: kadikoy.lon }, permissions: ["geolocation"] });

  test("liste görünümünde hat + yön tek satırdır; Harita Öncelikli'de durak kartları elenmez", async ({ page }) => {
    await openApp(page, { gorunum: "iskele" });
    const rows = () => page.locator(".pano-satir").evaluateAll((els) => els
      .filter((el) => el.querySelector(".pano-hedef .sr-only"))
      .map((el) => `${el.querySelector(".pano-hat").textContent}|${el.querySelector(".pano-hedef").textContent}`.replace(/\s+/g, " ")));
    await expect.poll(async () => (await rows()).length).toBeGreaterThan(3);
    const list = await rows();
    expect(new Set(list).size).toBe(list.length);
    await page.locator("#katmanBtn").click();
    await page.locator('#gorunumSecenekler [data-gorunum="harita"]').click();
    await expect.poll(async () => { const r = await rows(); return r.length - new Set(r).size; }).toBeGreaterThan(0);
    await settle(page);
  });
});
