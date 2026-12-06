// Playwright Test: end-to-end ("e2e") and visual regression ("visual") suites against the
// production build served by tests/e2e/preview-server.mjs.
//   npm run test:e2e      functional specs
//   npm run test:visual   screenshot comparison (npm run test:visual:update rewrites baselines)
// No spec talks to a live İBB service: every /api/* and third-party request is mocked or
// answered with 503 (tests/e2e/helpers.mjs).
import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT || 4319);
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.mjs",
  outputDir: "test-results",
  // Baselines are per platform: font rasterisation differs between operating systems.
  snapshotPathTemplate: "{testDir}/__screenshots__/{platform}/{arg}{ext}",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      scale: "css",
      maxDiffPixelRatio: 0.01,
    },
  },
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: BASE_URL,
    browserName: "chromium",
    headless: true,
    trace: "off",
    screenshot: "only-on-failure",
    video: "off",
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    geolocation: { latitude: 41.03412, longitude: 29.17487, accuracy: 8 },
    permissions: ["geolocation"],
    // page.route does not see requests made by a service worker; only offline.spec enables it.
    serviceWorkers: "block",
    actionTimeout: 10_000,
    launchOptions: {
      // Software WebGL for MapLibre on machines without a GPU (CI).
      args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  },
  projects: [
    { name: "e2e", testIgnore: "**/visual.spec.mjs" },
    { name: "visual", testMatch: "**/visual.spec.mjs" },
  ],
  webServer: {
    command: "npm run build && node tests/e2e/preview-server.mjs",
    url: BASE_URL,
    // Türkiye proxy'si olmadan derlenir: sahte ağ yalnız aynı kökendeki ./api/proxy'yi karşılar.
    // (Türkiye proxy'si ve yedeğe düşme davranışı tests/core/bridge.test.mjs'te.)
    env: { PORT: String(PORT), VITE_TR_PROXY_BASE: "" },
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
