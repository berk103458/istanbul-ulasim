// Offline rail screen served by the service worker (port of tests/browser/offline-rail.mjs).
// The original installs the PWA through CDP (PWA.install / PWA.launch), which needs a headful
// Google Chrome. Here the same build is loaded once online in a normal headless tab, the
// network is cut and the page is reloaded: the app shell, the lazy chunks and the rail data
// must then come from the service worker caches.
import { expect as baseExpect, test } from "@playwright/test";
import { openApp, settle, trackPageErrors } from "./helpers.mjs";

// context.route does not see the service worker's own fetches (map tiles are fetched by it), so
// name resolution is limited to the local preview server: no request can reach a real host.
// Software WebGL starves the main thread on a loaded machine: a single step can exceed 10 s.
const expect = baseExpect.configure({ timeout: 30_000 });

test.use({
  actionTimeout: 30_000,
  serviceWorkers: "allow",
  launchOptions: {
    args: [
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost",
    ],
  },
});

const datasets = ["metro-ag", "rail-schematic", "rail-exits"];

// "activated" (not only "has a controller") also means the activate handlers are done.
const swActivated = (page) => page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated");

test("çevrimdışı açılışta raylı sistem şeması: klavye, TR/EN, geri odağı ve eksik veri", async ({ page, context }) => {
  // Service worker install, two page loads and software WebGL: up to ~70 s on a loaded machine.
  test.slow();
  // The app warms up the bus and route chunks a few seconds after start. Those are not part of the
  // offline package, so cutting the network mid warm-up raises vite:preloadError, and the stale
  // chunk guard (src/app/views.js) then reloads the page under the test. The guard reloads once per
  // session: mark it as already used.
  await page.addInitScript(() => sessionStorage.setItem("ulasim.chunkReload", "1"));
  // The clock stays real: the service worker runs outside the page's fake timers.
  await openApp(page, { clock: false });
  await swActivated(page);
  const cacheHas = (path) => page.evaluate(async (url) => Boolean(await caches.match(url)), path);
  for (const name of datasets) await expect.poll(() => cacheHas(`/data/${name}.json`), { message: name }).toBe(true);
  // Optional pilot layers are not part of the offline package.
  expect(await cacheHas("/data/pilot-deniz.json")).toBe(false);

  // The disruption view is not precached: it is opened once online and then served from the
  // runtime cache.
  await page.locator('#sekmeler [data-sekme="kesinti"]').click();
  await expect(page.locator('.disruption-panel [data-disruption-link="metro"]')).toBeVisible();
  await expect(page.locator(".offline-rail-screen")).toHaveCount(0);

  await context.setOffline(true);
  await page.reload();
  const errors = trackPageErrors(page);
  await swActivated(page);
  await settle(page);
  // Really offline: a file outside the precache cannot be fetched.
  expect(await page.evaluate(() => fetch("/data/pilot-deniz.json").then((r) => r.ok, () => false))).toBe(false);

  const entry = page.locator("[data-ray-sema]");
  const screen = page.locator(".offline-rail-screen");
  const heading = screen.locator("h2");
  const line = screen.locator("[data-rail-line]");
  const station = screen.locator("[data-rail-station]");
  const schematic = page.locator('[data-rail-offline="on"]');

  await page.locator('#sekmeler [data-sekme="hatlar"]').press("Enter");
  await page.locator('#altSekmeler [data-sekme="rayli"]').press("Enter");
  await entry.press("Enter");
  await expect(schematic).toBeVisible();
  await expect(heading).toHaveText("Çevrimdışı raylı sistem");
  await expect(heading).toBeFocused();
  await expect(screen).toHaveCSS("display", "grid");
  await page.keyboard.press("Tab");
  await expect(line).toBeFocused();
  // Combobox: odakta liste açılır; ilk satır "Tüm hatlar", ikinci satır ilk hat.
  await expect(line).toHaveAttribute("aria-expanded", "true");
  await line.press("ArrowDown");
  await line.press("ArrowDown");
  await expect(line).toHaveAttribute("aria-activedescendant", /-1$/);
  await line.press("Enter");
  await expect(line).toHaveAttribute("aria-expanded", "false");
  const selectedLine = await line.getAttribute("data-value");
  expect(selectedLine).toBeTruthy();
  await page.keyboard.press("Tab");
  await expect(station).toBeFocused();
  // Yazarak arama: Türkçe harf duyarsız; seçili hattın istasyonları süzülür.
  await station.press("ArrowDown");
  await station.press("Enter");
  const selectedStation = await station.getAttribute("data-value");
  expect(selectedStation).toBeTruthy();
  await expect(screen.locator(".rail-guide-card")).toBeVisible();
  // Lines and stations are drawn on the main map (no white SVG box in the panel); the selection
  // drives the map.
  await expect(screen.locator(":not(.arama-ikon) > svg")).toHaveCount(0);
  await expect(schematic).toHaveAttribute("data-rail-map-station", selectedStation);
  await expect(schematic).toHaveAttribute("data-rail-map-line", selectedLine);

  // Language switch offline keeps the selection (the settings dialog chunk is precached).
  for (const [lang, title] of [["en", "Offline rail network"], ["tr", "Çevrimdışı raylı sistem"]]) {
    await page.locator("#katmanBtn").click();
    await page.locator(`#langSegment [data-lang="${lang}"]`).click();
    await page.locator("[data-modal-kapat]").click();
    await expect(heading).toHaveText(title);
    await expect(station).toHaveAttribute("data-value", selectedStation);
  }

  // Back returns focus to the entry button; reopening mounts a fresh screen.
  await page.locator("#icerik [data-geri]").press("Enter");
  await expect(screen).toHaveCount(0);
  // Leaving the screen removes the rail layers from the main map.
  await expect(schematic).toHaveCount(0);
  await expect(entry).toBeFocused();
  await entry.press("Space");
  await expect(schematic).toBeVisible();
  await expect(station).toHaveAttribute("data-value", "");
  await expect(screen).toHaveCount(1);

  // Disruption screen offline: the static night service guide plus an "unreachable" status.
  await page.locator('#sekmeler [data-sekme="kesinti"]').click();
  await expect(page.locator('.disruption-panel [data-disruption-link="metro"]')).toBeVisible();
  await expect(page.locator(".disruption-panel [data-disruption-status]")
    .filter({ hasText: "İETT, Metro İstanbul ve TKM duyurularına ulaşılamadı." })).toBeVisible();
  await expect(screen).toHaveCount(0);

  // Missing schematic data: an error with a retry button; restoring the file recovers.
  const missingPath = "/data/rail-schematic.json";
  const savedData = await page.evaluate(async (path) => {
    const keys = await caches.keys();
    const cacheName = keys.find((key) => key.startsWith("istanbul-ulasim-data-"));
    const cache = await caches.open(cacheName);
    const data = await (await cache.match(path)).text();
    await cache.delete(path);
    return { cacheName, data };
  }, missingPath);
  await page.locator('#sekmeler [data-sekme="hatlar"]').click();
  await page.locator('#altSekmeler [data-sekme="rayli"]').click();
  await entry.click();
  const retry = screen.locator("[data-rail-retry]");
  await expect(retry).toBeVisible();
  await expect(screen.locator("[data-rail-status]")).toContainText(/Yerel şema verisi/);
  await expect(schematic).toHaveCount(0);
  await page.evaluate(async ({ path, cacheName, data }) => {
    const cache = await caches.open(cacheName);
    await cache.put(path, new Response(data, { headers: { "Content-Type": "application/json" } }));
  }, { path: missingPath, ...savedData });
  await retry.press("Enter");
  await expect(schematic).toBeVisible();
  await expect(line).toBeFocused();
  expect(errors).toEqual([]);
});
