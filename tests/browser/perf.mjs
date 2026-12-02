// Start-up performance measurement against an already served production build.
//   node tests/e2e/preview-server.mjs &            (serves dist/ on :4319, /api answers 503)
//   PERF_URL=http://127.0.0.1:4319 node tests/browser/perf.mjs
// Emulates a mid-range phone: 4x CPU slowdown and "Slow 4G" (150 ms RTT, 1.6 Mbit/s down,
// 750 kbit/s up) through the Chrome DevTools Protocol. Third-party requests (map tiles, fonts)
// are answered with 503 so the numbers do not depend on a live service.
// Reported per run (median of PERF_RUNS, default 3): FCP, LCP, TBT (long tasks until the nearby
// list is up + 3 s), the User Timing marks/measures of src/core/perfMarks.js and the bytes of
// JS/CSS/JSON transferred until then. A second pass measures a live refresh of the nearby page.
// PERF_OUT=<file.json> writes the raw numbers. PLAYWRIGHT_MODULE overrides the Playwright path.
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "package.json"));
const origin = (process.env.PERF_URL || "http://127.0.0.1:4319").replace(/\/$/, "");
const RUNS = Number(process.env.PERF_RUNS || 3);
const CPU_RATE = Number(process.env.PERF_CPU || 4);
const SLOW_4G = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };

async function loadPlaywright() {
  if (process.env.PLAYWRIGHT_MODULE) return import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
  for (const name of ["playwright", "@playwright/test", "playwright-core"]) {
    try {
      return await import(pathToFileURL(require.resolve(name)).href);
    } catch {
      // try the next candidate
    }
  }
  throw new Error("Playwright bulunamadı: PLAYWRIGHT_MODULE ile yolunu verin.");
}

const playwright = await loadPlaywright();
const chromium = playwright.chromium || playwright.default?.chromium;
const median = (values) => {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
};

function observeVitals() {
  window.__perf = { lcp: 0, longTasks: [], mutations: 0 };
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const el = entry.element;
      window.__perf.lcp = entry.startTime;
      window.__perf.lcpElement = el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${[...el.classList].join(".")}` : "";
    }
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) window.__perf.longTasks.push([entry.startTime, entry.duration]);
  }).observe({ type: "longtask", buffered: true });
}

async function newPage(browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    geolocation: { latitude: 41.03412, longitude: 29.17487, accuracy: 8 },
    permissions: ["geolocation"],
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    return route.fulfill({ status: 503, contentType: "text/plain", body: "perf: unavailable" });
  });
  await context.addInitScript(() => {
    const record = JSON.stringify({ t: Date.now(), d: { theme: "a", onboarded: true } });
    localStorage.setItem("ulasim.appearance", record);
    localStorage.setItem("ulasim.lang", "tr");
  });
  await context.addInitScript(observeVitals);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", SLOW_4G);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_RATE });
  return { context, page, cdp };
}

async function coldLoad(browser) {
  const { context, page, cdp } = await newPage(browser);
  const transfers = new Map();
  const types = new Map();
  cdp.on("Network.responseReceived", ({ requestId, response }) => types.set(requestId, response.url));
  cdp.on("Network.loadingFinished", ({ requestId, encodedDataLength }) => {
    const url = types.get(requestId);
    if (url?.startsWith(origin)) transfers.set(url, encodedDataLength);
  });
  await page.goto(origin + "/", { waitUntil: "commit" });
  await page.waitForFunction(() => performance.getEntriesByName("app:nearby-first-list").length > 0, null, { timeout: 120_000 });
  await page.waitForTimeout(3000);
  const result = await page.evaluate(() => {
    const paint = Object.fromEntries(performance.getEntriesByType("paint").map((e) => [e.name, e.startTime]));
    const marks = Object.fromEntries(performance.getEntriesByType("mark").map((e) => [e.name, e.startTime]));
    const measures = Object.fromEntries(performance.getEntriesByType("measure").map((e) => [e.name, e.duration]));
    const fcp = paint["first-contentful-paint"] ?? 0;
    const tbt = window.__perf.longTasks
      .filter(([start]) => start >= fcp)
      .reduce((sum, [, duration]) => sum + Math.max(0, duration - 50), 0);
    const longest = Math.max(0, ...window.__perf.longTasks.map(([, duration]) => duration));
    const resources = performance.getEntriesByType("resource").map((e) => ({
      name: e.name.replace(location.origin, ""), start: Math.round(e.startTime), end: Math.round(e.responseEnd), status: e.responseStatus,
    }));
    return {
      fcp, lcp: window.__perf.lcp, lcpElement: window.__perf.lcpElement, tbt, longest, marks, measures,
      longTasks: window.__perf.longTasks.map(([start, duration]) => [Math.round(start), Math.round(duration)]), resources,
    };
  });
  const bytes = { js: 0, css: 0, json: 0, other: 0 };
  const files = [];
  for (const [url, size] of transfers) {
    const name = new URL(url).pathname;
    const kind = /\.m?js$/.test(name) ? "js" : name.endsWith(".css") ? "css" : name.endsWith(".json") ? "json" : "other";
    bytes[kind] += size;
    files.push([name, size]);
  }
  await context.close();
  return { ...result, bytes, files: files.sort((a, b) => b[1] - a[1]).slice(0, 12) };
}

// Counts DOM writes inside the panel while the page asks for a redraw of unchanged content
// (the same path a live poll takes), and checks that focus and scroll survive it.
async function liveRefresh(browser) {
  const { context, page } = await newPage(browser);
  await page.goto(origin + "/", { waitUntil: "commit" });
  await page.waitForFunction(() => performance.getEntriesByName("app:nearby-first-list").length > 0, null, { timeout: 120_000 });
  await page.waitForTimeout(2500);
  const result = await page.evaluate(async () => {
    const panel = document.querySelector("#icerik");
    const target = panel.querySelector(".nearby-stops button, .nearby-stops [tabindex]") || panel.querySelector("button");
    target?.focus({ preventScroll: true });
    panel.scrollTop = 120;
    const scrollBefore = panel.scrollTop;
    let added = 0;
    let removed = 0;
    let other = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        added += record.addedNodes.length;
        removed += record.removedNodes.length;
        if (record.type !== "childList") other++;
      }
    });
    observer.observe(panel, { childList: true, subtree: true, attributes: true, characterData: true });
    const nodesBefore = panel.querySelectorAll("*").length;
    const start = performance.now();
    // "Fleet" toggle twice = two same-page redraws that end in the starting state.
    const toggle = panel.querySelector("[data-filo-toggle]");
    toggle?.click();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    panel.querySelector("[data-filo-toggle]")?.click();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    observer.disconnect();
    return {
      nodes: nodesBefore,
      added,
      removed,
      other,
      ms: performance.now() - start - 3000,
      focusKept: Boolean(target) && document.activeElement === target,
      scrollKept: panel.scrollTop === scrollBefore,
    };
  });
  await context.close();
  return result;
}

const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await coldLoad(browser));
  const pick = (fn) => median(runs.map(fn));
  const names = (key) => [...new Set(runs.flatMap((run) => Object.keys(run[key])))].sort();
  const summary = {
    conditions: `CPU ${CPU_RATE}x, Slow 4G (150 ms, 1.6 Mbit/s), 390x844 @2x, ${RUNS} runs (median)`,
    fcpMs: pick((r) => r.fcp),
    lcpMs: pick((r) => r.lcp),
    lcpElement: runs[0].lcpElement,
    tbtMs: pick((r) => r.tbt),
    longestTaskMs: pick((r) => r.longest),
    marksMs: Object.fromEntries(names("marks").map((name) => [name, pick((r) => r.marks[name])])),
    measuresMs: Object.fromEntries(names("measures").map((name) => [name, pick((r) => r.measures[name])])),
    transferredBytes: Object.fromEntries(["js", "css", "json", "other"].map((kind) => [kind, pick((r) => r.bytes[kind])])),
    largestTransfers: runs[0].files,
    liveRefresh: await liveRefresh(browser),
  };
  const round = (value) => (typeof value === "number" ? Math.round(value) : value);
  console.log(JSON.stringify(summary, (key, value) => round(value), 2));
  if (process.env.PERF_OUT) await writeFile(process.env.PERF_OUT, JSON.stringify({ summary, runs }, null, 2));
} finally {
  await browser.close();
}
