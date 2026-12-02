import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { preview } from "vite";

// Run after npm run build. PLAYWRIGHT_MODULE can point to playwright-core/index.mjs.
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
    : "playwright-core"
);

let offline = false;
const { httpServer: server } = await preview({
  preview: { host: "localhost", port: 0 },
  plugins: [{
    name: "offline-rail-fixtures",
    configurePreviewServer({ middlewares }) {
      middlewares.use((req, res, next) => {
        if (offline) return req.socket.destroy();
        if (!req.url.startsWith("/api/")) return next();
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end('{"ok":false}');
      });
    },
  }],
});
const origin = `http://localhost:${server.address().port}`;
const datasets = ["metro-ag", "rail-schematic", "rail-exits"];
let context;

try {
  context = await chromium.launchPersistentContext("", {
    channel: "chrome", headless: false, locale: "tr-TR", timeout: 10000,
  });
  await context.route("**/*", (route) =>
    route.request().url().startsWith(origin + "/") ? route.continue() : route.abort());
  const [setupPage] = context.pages();
  setupPage.setDefaultTimeout(8000);
  await setupPage.goto(origin);
  await setupPage.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const cdp = await context.newCDPSession(setupPage);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  assert.deepEqual(installabilityErrors, []);
  const manifestId = origin + "/";
  await cdp.send("PWA.install", { manifestId });
  await cdp.send("PWA.changeAppUserSettings", { manifestId, displayMode: "standalone" });
  const cacheHas = (path) => setupPage.evaluate(async (url) => Boolean(await caches.match(url)), path);

  for (const name of datasets) assert.equal(await cacheHas(`/data/${name}.json`), true, name);
  assert.equal(await cacheHas("/data/pilot-deniz.json"), false);

  await setupPage.locator("[data-pilot-open-toggle]").click();
  await setupPage.locator('[data-pilot-toggle="deniz"]').click();
  await setupPage.waitForFunction(async () => Boolean(await caches.match("/data/pilot-deniz.json")));
  await setupPage.locator(".pilot-status-pill").getByText(/Sadece geometri/).waitFor();
  assert.equal(await cacheHas("/data/pilot-minibus-hatlar.json"), false);
  await setupPage.locator("[data-pilot-close]").click();

  // Load the disruption view online once so its current runtime-cache behavior is exercised.
  await setupPage.locator('#sekmeler [data-sekme="kesinti"]').click();
  await setupPage.locator('.disruption-panel [data-disruption-link="metro"]').waitFor();
  assert.equal(await setupPage.locator(".offline-rail-screen").count(), 0);

  offline = true;
  await context.setOffline(true);
  const [page] = await Promise.all([
    context.waitForEvent("page", { timeout: 8000 }),
    cdp.send("PWA.launch", { manifestId }),
  ]);
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  assert.equal(await page.evaluate(() => matchMedia("(display-mode: standalone)").matches), true);
  await setupPage.close();

  const entry = page.locator("[data-ray-sema]");
  const screen = page.locator(".offline-rail-screen");
  const heading = screen.locator("h2");
  const line = screen.locator("[data-rail-line]");
  const station = screen.locator("[data-rail-station]");
  const schematic = page.locator('[data-rail-offline="on"]');
  const railTab = page.locator('#sekmeler [data-sekme="rayli"]');
  const disruptionTab = page.locator('#sekmeler [data-sekme="kesinti"]');
  const sea = page.locator('[data-pilot-toggle="deniz"]');
  const seaStatus = page.locator(".pilot-status-pill");

  await railTab.press("Enter");
  await entry.press("Enter");
  await schematic.waitFor();
  assert.equal(await heading.innerText(), "Çevrimdışı raylı sistem");
  assert.equal(await heading.evaluate((el) => el === document.activeElement), true);
  assert.equal(await screen.evaluate((el) => getComputedStyle(el).display), "grid");
  await page.keyboard.press("Tab");
  assert.equal(await line.evaluate((el) => el === document.activeElement), true);
  await line.press("ArrowDown");
  assert.ok(await line.inputValue());
  await page.keyboard.press("Tab");
  assert.equal(await station.evaluate((el) => el === document.activeElement), true);
  await station.press("ArrowDown");
  const selectedStation = await station.inputValue();
  assert.ok(selectedStation);
  await screen.locator(".rail-guide-card").waitFor();
  console.log("First offline launch in the installed Chrome PWA, schematic CSS and keyboard selection passed");

  await page.locator("#katmanBtn").click();
  await page.locator('#langSegment [data-lang="en"]').click();
  await page.locator("[data-modal-kapat]").click();
  assert.equal(await heading.innerText(), "Offline rail network");
  assert.equal(await station.inputValue(), selectedStation);
  await page.locator("#katmanBtn").click();
  await page.locator('#langSegment [data-lang="tr"]').click();
  await page.locator("[data-modal-kapat]").click();
  assert.equal(await heading.innerText(), "Çevrimdışı raylı sistem");
  assert.equal(await station.inputValue(), selectedStation);

  await page.locator("#icerik [data-geri]").press("Enter");
  await screen.waitFor({ state: "detached" });
  assert.equal(await entry.evaluate((el) => el === document.activeElement), true);
  await entry.press("Space");
  await schematic.waitFor();
  assert.equal(await station.inputValue(), "");
  assert.equal(await screen.count(), 1);
  console.log("Offline TR/EN, back focus, and fresh mount passed");

  await disruptionTab.click();
  await page.locator('.disruption-panel [data-disruption-link="metro"]').waitFor();
  await page.locator(".disruption-panel [data-disruption-status]")
    .filter({ hasText: "İETT, Metro İstanbul ve TKM duyurularına ulaşılamadı." }).waitFor();
  assert.equal(await screen.count(), 0);
  await seaStatus.waitFor();
  assert.match(await seaStatus.innerText(), /Sadece geometri/);
  await page.locator("[data-pilot-open-toggle]").click();
  assert.equal(await sea.getAttribute("aria-pressed"), "true");
  await page.locator("[data-pilot-close]").click();
  console.log("Offline disruption/night service and cached sea pilot restoration passed");

  const missingPath = "/data/rail-schematic.json";
  const savedData = await page.evaluate(async (path) => {
    const keys = await caches.keys();
    const cacheName = keys.find((key) => key.startsWith("istanbul-ulasim-data-"));
    const cache = await caches.open(cacheName);
    const data = await (await cache.match(path)).text();
    await cache.delete(path);
    return { cacheName, data };
  }, missingPath);
  await railTab.click();
  await entry.click();
  const retry = screen.locator("[data-rail-retry]");
  await retry.waitFor();
  assert.match(await screen.locator("[data-rail-status]").innerText(), /Yerel şema verisi/);
  assert.equal(await schematic.count(), 0);
  await page.evaluate(async ({ path, cacheName, data }) => {
    const cache = await caches.open(cacheName);
    await cache.put(path, new Response(data, { headers: { "Content-Type": "application/json" } }));
  }, { path: missingPath, ...savedData });
  await retry.press("Enter");
  await schematic.waitFor();
  assert.equal(await line.evaluate((el) => el === document.activeElement), true);
  assert.deepEqual(errors, []);
  console.log("Missing schematic and keyboard retry passed");
} finally {
  await context?.close();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
