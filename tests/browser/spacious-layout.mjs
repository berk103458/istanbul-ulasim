// Faz 12 screenshot + FPS harness.
//   ORIGIN=http://127.0.0.1:4173 OUT=design/screens-12 LABEL=after node tests/browser/spacious-layout.mjs [--fps]
// Works against both the new layout and older builds (it drives the legacy body classes).
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const origin = process.env.ORIGIN || "http://127.0.0.1:4173";
const out = process.env.OUT || "design/screens-12";
const label = process.env.LABEL || "after";
const measureFps = process.argv.includes("--fps");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright-core");
const browser = await chromium.launch({ channel: "chrome", args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
await mkdir(out, { recursive: true });

// Legacy classes: kapali -> body.tam, yarim -> none, tam -> body.genis
const DETENTS = { kapali: "tam", yarim: "", tam: "genis" };
const fps = {};

async function open(theme, mode, viewport) {
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 2, hasTouch: viewport.width < 900, isMobile: viewport.width < 900,
    colorScheme: mode, locale: "tr-TR", timezoneId: "Europe/Istanbul",
    geolocation: { latitude: 41.03412, longitude: 29.17487, accuracy: 8 }, permissions: ["geolocation"],
  });
  await context.addInitScript(({ theme, mode }) => {
    for (const [key, d] of Object.entries({ appearance: { theme, onboarded: true }, theme: mode })) {
      localStorage.setItem(`ulasim.${key}`, JSON.stringify({ t: Date.now(), d }));
    }
    localStorage.setItem("ulasim.lang", "tr");
    localStorage.setItem("iu.sheetDetent", "yarim");
  }, { theme, mode });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(origin, { waitUntil: "load" });
  await page.locator(`html[data-theme=${theme}]`).waitFor({ state: "attached" });
  await page.locator(".nearby-stops [data-yakin-durak]").first().waitFor().catch(() => {});
  await page.waitForTimeout(3500);
  return { context, page };
}

async function setDetent(page, d) {
  await page.evaluate((cls) => {
    const b = document.body.classList;
    b.remove("tam", "genis");
    if (cls) b.add(cls);
    document.body.dataset.sheet = { tam: "kapali", genis: "tam", "": "yarim" }[cls];
  }, DETENTS[d]);
  await page.waitForTimeout(700);
}

const shot = (page, name) => page.screenshot({ path: join(out, `${label}-${name}.png`), animations: "disabled" });

async function phone(theme, mode) {
  const { context, page } = await open(theme, mode, { width: 390, height: 844 });
  const tag = `${theme}-${mode}`;
  if (label === "after") await checkSearchBarInsets(page, tag);
  for (const d of Object.keys(DETENTS)) {
    await setDetent(page, d);
    await shot(page, `${tag}-home-${d}`);
  }
  await setDetent(page, "yarim");
  await page.locator(".nearby-stops [data-yakin-durak]").first().click();
  await page.locator(".alt-modal-kutu").waitFor();
  await page.waitForTimeout(2500);
  await shot(page, `${tag}-stop`);
  await page.locator("[data-modal-kapat]").first().click();
  await page.waitForTimeout(400);
  await page.locator("#homeProfile").click();
  await page.locator(".alt-modal-kutu").waitFor();
  await page.waitForTimeout(800);
  await shot(page, `${tag}-account`);
  await page.locator("[data-modal-kapat]").first().click();
  if (measureFps && tag === "a-light") await measure(page, context);
  await context.close();
}

// Visual regression: the floating search bar keeps 20px side insets in every theme/mode.
const insets = {};
async function checkSearchBarInsets(page, tag) {
  const box = await page.locator(".home-search-row").boundingBox();
  const vw = page.viewportSize().width;
  const left = Math.round(box.x);
  const right = Math.round(vw - box.x - box.width);
  insets[tag] = { left, right };
  await page.screenshot({ path: join(out, `inset-${tag}.png`), clip: { x: 0, y: 0, width: vw, height: 96 } });
  if (Math.abs(left - 20) > 1 || Math.abs(right - 20) > 1) throw new Error(`${tag}: search bar insets ${left}/${right}px, expected 20/20`);
  console.log(`  ✓ ${tag} search bar insets ${left}/${right}px`);
}

async function frames(page, action) {
  await page.evaluate(() => {
    window.__f = [];
    const tick = (t) => { window.__f.push(t); if (window.__run) requestAnimationFrame(tick); };
    window.__run = true;
    requestAnimationFrame(tick);
  });
  await action();
  return page.evaluate(() => {
    window.__run = false;
    const f = window.__f;
    const dur = (f.at(-1) - f[0]) / 1000;
    const gaps = f.slice(1).map((t, i) => t - f[i]).sort((a, b) => a - b);
    return { fps: +((f.length - 1) / dur).toFixed(1), p95FrameMs: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1), frames: f.length };
  });
}

async function touchDrag(cdp, x, y0, y1, x1 = x, steps = 40) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: y0 }] });
  for (let i = 1; i <= steps; i++) {
    const p = i / steps;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (x1 - x) * p, y: y0 + (y1 - y0) * p }] });
    await new Promise((r) => setTimeout(r, 16));
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function measure(page, context) {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await setDetent(page, "yarim");
  const sheetTop = await page.evaluate(() => document.querySelector("#panel").getBoundingClientRect().top);
  fps.sheetDrag = await frames(page, async () => {
    for (let i = 0; i < 3; i++) {
      await touchDrag(cdp, 195, sheetTop + 10, sheetTop - 250);
      await page.waitForTimeout(400);
      await touchDrag(cdp, 195, sheetTop - 240, sheetTop + 10);
      await page.waitForTimeout(400);
    }
  });
  await setDetent(page, "kapali");
  fps.mapPan = await frames(page, async () => {
    for (let i = 0; i < 3; i++) {
      await touchDrag(cdp, 120, 300, 520, 300);
      await touchDrag(cdp, 300, 520, 300, 120);
    }
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  console.log(label, "FPS @4x CPU", JSON.stringify(fps));
  await writeFile(join(out, `${label}-fps.json`), JSON.stringify(fps, null, 2));
}

async function desktop(theme, mode) {
  const { context, page } = await open(theme, mode, { width: 1280, height: 800 });
  await setDetent(page, "yarim");
  await shot(page, `desktop-${theme}-${mode}`);
  await context.close();
}

for (const [theme, mode] of [["a", "light"], ["a", "dark"], ["b", "light"], ["b", "dark"]]) {
  console.log(label, theme, mode);
  await phone(theme, mode);
}
await desktop("a", "light");
await desktop("b", "dark");
if (Object.keys(insets).length) await writeFile(join(out, "inset-check.json"), JSON.stringify(insets, null, 2));
await browser.close();
