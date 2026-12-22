// Faz 9 accessibility scan (axe-core) against an already served build.
//   A11Y_URL=http://127.0.0.1:4173 node tests/browser/a11y.mjs
// Optional: A11Y_OUT=<file.json> writes the raw findings, A11Y_THEMES=iskele,harita,peron
// A11Y_VIEWPORTS=390x844,1280x800 narrow the matrix ("none" skips axe), A11Y_REFLOW=320x568,844x390 sets the small
// viewports of the reflow pass (empty value skips it), PLAYWRIGHT_MODULE points at a Playwright
// installation whose browser build is available on this machine. A11Y_OFFLINE=1 aborts /api and
// third-party requests at once, so the empty/error states are scanned without waiting for
// upstream timeouts.
// Besides axe it checks: exactly one h1 per screen, and on the small viewports (200 % zoom of a
// 640 px window, landscape phone) no horizontal page scroll, every control reachable and the
// shell controls not covered by another layer.
// Exits non-zero when a critical or serious violation is found.
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "package.json"));
const origin = (process.env.A11Y_URL || process.env.ORIGIN || "http://127.0.0.1:4173").replace(/\/$/, "");
const list = (name, fallback) => (process.env[name] || fallback).split(",").map((v) => v.trim()).filter((v) => v && v !== "none");
// Üç görünüm; açık/koyu görünümün kendisinden gelir (Koyu Peron koyu, diğerleri açık).
const THEMES = list("A11Y_THEMES", "iskele,harita,peron");
const modeOf = (theme) => (theme === "peron" ? "dark" : "light");
const size = (v) => {
  const [width, height] = v.split("x").map(Number);
  return { width, height };
};
const VIEWPORTS = list("A11Y_VIEWPORTS", "390x844,1280x800").map(size);
const REFLOW_VIEWPORTS = (process.env.A11Y_REFLOW ?? "320x568,844x390").split(",").map((v) => v.trim()).filter(Boolean).map(size);
const BLOCKING = new Set(["critical", "serious"]);
const IMPACT_ORDER = ["critical", "serious", "moderate", "minor"];
// MapLibre draws the map (and its markers) into this container; it is not part of the DOM UI.
const EXCLUDE = ["#harita .maplibregl-canvas-container", "#harita canvas"];

async function loadPlaywright() {
  if (process.env.PLAYWRIGHT_MODULE) return import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
  // A locally installed `playwright` wins; then the global one (its browsers are the ones that
  // are usually downloaded); `playwright-core` (peer of @axe-core/playwright) is the last resort.
  const globalRoot = path.resolve(path.dirname(process.execPath), "../lib/node_modules");
  const candidates = [
    () => require.resolve("playwright"),
    () => createRequire(path.join(globalRoot, "x.js")).resolve("playwright"),
    () => require.resolve("playwright-core"),
  ];
  for (const resolve of candidates) {
    try {
      return await import(pathToFileURL(resolve()).href);
    } catch {
      // try the next candidate
    }
  }
  throw new Error("Playwright bulunamadı: PLAYWRIGHT_MODULE ile yolunu verin.");
}

const playwright = await loadPlaywright();
const chromium = playwright.chromium || playwright.default?.chromium;
const { AxeBuilder } = require("@axe-core/playwright");

const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

// Wait until the loading skeleton is replaced by content (or by an empty/error state).
async function settle(page, ms = 900) {
  await page.waitForTimeout(ms);
  await page.waitForFunction(() => !document.querySelector("#icerik .skeleton, #altModal .skeleton"), null, { timeout: 20_000 })
    .catch(() => {});
}

async function tab(page, name) {
  await page.locator(`#sekmeler button[data-sekme="${name}"]`).click();
  await settle(page);
}

async function lineTab(page, name) {
  await tab(page, "hatlar");
  await page.locator(`#altSekmeler button[data-sekme="${name}"]`).click();
  await settle(page, 1500);
}

async function closeModal(page) {
  await page.keyboard.press("Escape");
  await page.locator("#altModal").waitFor({ state: "hidden", timeout: 4000 }).catch(() => {});
  await settle(page, 300);
}

// Each step prepares one screen; `scope` narrows the scan to the open dialog.
const SCREENS = [
  { name: "yakinimda", open: async (page) => { await tab(page, "yakin"); await settle(page, 1500); } },
  {
    name: "ana-sik",
    open: async (page) => { await tab(page, "yakin"); await page.locator('[data-ana-secim="sik"]').click(); await settle(page); },
  },
  {
    name: "ana-bogaz",
    open: async (page) => { await tab(page, "yakin"); await page.locator('[data-ana-secim="bogaz"]').click(); await settle(page, 1500); },
    close: async (page) => { await page.locator('[data-ana-secim="yakin"]:visible, [data-theme="harita"] [data-ana-secim="bogaz"]').first().click(); await settle(page); },
  },
  { name: "duraklar", open: async (page) => { await tab(page, "duraklar"); await settle(page, 1500); } },
  {
    name: "arama",
    open: async (page) => { await tab(page, "yakin"); await page.locator("#homeSearchInput").click(); await page.locator("#homeSearchInput").fill("Kadıköy"); await settle(page, 1500); },
    close: async (page) => { await page.locator("#homeSearchInput").fill(""); await page.keyboard.press("Escape"); await settle(page, 300); },
  },
  {
    name: "rota",
    open: async (page) => {
      await tab(page, "yakin");
      await page.locator("#homeSearchInput").click();
      await page.locator("#homeSearchResults [data-home-result]").filter({ hasText: "Rota planla" }).click();
      await settle(page);
    },
  },
  { name: "hatlar-otobus", open: (page) => lineTab(page, "otobus") },
  {
    name: "hatlar-otobus-favori",
    open: async (page) => {
      await lineTab(page, "otobus");
      await page.locator('[data-bus-kat="fav"]').click();
      await settle(page);
    },
  },
  { name: "hatlar-rayli", open: (page) => lineTab(page, "rayli") },
  {
    name: "rayli-sema",
    open: async (page) => {
      await lineTab(page, "rayli");
      await page.locator("button[data-ray-sema]").first().click();
      await settle(page, 1500);
    },
  },
  { name: "hatlar-vapur", open: (page) => lineTab(page, "vapur") },
  { name: "kesinti", open: async (page) => { await tab(page, "kesinti"); await settle(page, 1500); } },
  {
    name: "ayarlar",
    scope: "#altModal",
    open: async (page) => {
      await tab(page, "yakin");
      await page.locator("#katmanBtn").click();
      await page.locator("#altModal:not([hidden])").waitFor();
      await settle(page, 600);
    },
    close: closeModal,
  },
  {
    name: "hesap",
    scope: "#altModal",
    open: async (page) => {
      await tab(page, "yakin");
      await page.locator("#homeSearchInput").click();
      await page.locator("#homeProfile").click();
      await page.locator("#altModal:not([hidden])").waitFor();
      await settle(page, 600);
    },
    close: closeModal,
  },
];

async function openPage(theme, mode, viewport) {
  const mobile = viewport.width < 900;
  const context = await browser.newContext({
    viewport, hasTouch: mobile, isMobile: mobile,
    colorScheme: mode, locale: "tr-TR", timezoneId: "Europe/Istanbul",
    geolocation: { latitude: 41.03412, longitude: 29.17487, accuracy: 8 }, permissions: ["geolocation"],
  });
  await context.addInitScript(({ theme }) => {
    localStorage.setItem("ulasim.gorunum", JSON.stringify({ t: Date.now(), d: theme }));
    localStorage.setItem("ulasim.lang", "tr");
    // Favourite lines so that the Yakınımda and Otobüs favourite rows are rendered and scanned.
    localStorage.setItem("ulasim.favorites", JSON.stringify({
      t: Date.now(), d: { favoriler: ["34", "500T"], favoriDuraklar: [], favoriteFolders: [] },
    }));
  }, { theme });
  if (process.env.A11Y_OFFLINE === "1") {
    await context.route(
      (url) => url.origin !== new URL(origin).origin || url.pathname.startsWith("/api/"),
      (route) => route.abort(),
    );
  }
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(origin, { waitUntil: "load" });
  // Fail the variant when the requested theme or colour mode was not applied.
  await page.locator(`html[data-theme="${theme}"][data-color-mode="${mode}"]`).waitFor({ state: "attached" });
  await page.locator("#icerik > :not(#ilkEkran)").first().waitFor().catch(() => {});
  // First load: Yakınımda waits for several upstreams before it leaves the skeleton.
  await page.waitForFunction(() => !document.querySelector("#icerik .skeleton"), null, { timeout: 45_000 }).catch(() => {});
  await settle(page, 2000);
  return { context, page };
}

async function scan(page, scope) {
  let builder = new AxeBuilder({ page });
  if (scope) builder = builder.include(scope);
  for (const selector of EXCLUDE) builder = builder.exclude(selector);
  const { violations, incomplete } = await builder.analyze();
  for (const item of incomplete) unresolved.set(item.id, (unresolved.get(item.id) || 0) + item.nodes.length);
  return violations;
}

// App rule that axe does not check: every screen renders exactly one visible-to-AT h1.
async function headingFindings(page, scope) {
  // Behind an open dialog the page (and its h1) is hidden from assistive technology.
  if (scope) return [];
  const count = await page.evaluate(() => [...document.querySelectorAll("h1")]
    .filter((h) => h.checkVisibility({ visibilityProperty: true }) && !h.closest("[aria-hidden='true']")).length);
  return count === 1 ? [] : [{
    rule: "app-single-h1", impact: "serious", help: "Her ekranda tam bir h1 olmalı",
    target: "h1", summary: `${count} h1 bulundu`,
  }];
}

// Small-viewport rules: no horizontal page scroll, controls reachable, shell controls uncovered.
async function reflowFindings(page, scope) {
  const issues = await page.evaluate((scope) => {
    const out = [];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const name = (el) => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${[...el.classList].slice(0, 2).map((c) => "." + c).join("")}`;
    const doc = document.scrollingElement;
    if (doc.scrollWidth > vw + 1) out.push({ rule: "app-reflow-scroll", target: "html", summary: `sayfa yatay kayıyor: ${doc.scrollWidth}px > ${vw}px` });
    const scrolls = (el, axis) => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const cs = getComputedStyle(p);
        const overflow = axis === "x" ? cs.overflowX : cs.overflowY;
        const room = axis === "x" ? p.scrollWidth > p.clientWidth + 1 : p.scrollHeight > p.clientHeight + 1;
        if (/auto|scroll/.test(overflow) && room) return true;
      }
      return false;
    };
    const root = scope ? document.querySelector(scope) : document;
    const controls = root.querySelectorAll("button, a[href], input, select, textarea, summary, [tabindex='0']");
    for (const el of controls) {
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || el.closest("[inert], [aria-hidden='true']")) continue;
      if (el.closest(".maplibregl-canvas-container")) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if ((r.right > vw + 1 || r.left < -1) && !scrolls(el, "x")) {
        out.push({ rule: "app-reflow-reach", target: name(el), summary: `yatayda görünüm dışında (${Math.round(r.left)}–${Math.round(r.right)} / ${vw}) ve kaydırılamıyor` });
      } else if ((r.top > vh - 1 || r.bottom < 1) && !scrolls(el, "y")) {
        out.push({ rule: "app-reflow-reach", target: name(el), summary: `dikeyde görünüm dışında (${Math.round(r.top)}–${Math.round(r.bottom)} / ${vh}) ve kaydırılamıyor` });
      }
    }
    if (!scope) {
      for (const selector of ["#sekmeler button[data-sekme]", "#tutamak", "#katmanBtn", "#trafikBtn", "#isparkBtn", "#konumBtn", "#homeProfile", "#homeSearchInput"]) {
        for (const el of document.querySelectorAll(selector)) {
          if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
          if (getComputedStyle(el).pointerEvents === "none" || el.closest("[inert]")) continue;
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          if (x < 0 || x > vw || y < 0 || y > vh) continue;
          const top = document.elementFromPoint(x, y);
          if (top && top !== el && !el.contains(top) && !top.contains(el)) {
            out.push({ rule: "app-reflow-covered", target: name(el), summary: `üstünde başka öğe var: ${name(top)}` });
          }
        }
      }
    }
    return out;
  }, scope);
  return issues.map((issue) => ({ impact: "serious", help: "Küçük görünümde yatay kayma yok, denetimlere ulaşılır", ...issue }));
}

const findings = [];
const errors = [];
const unresolved = new Map();
// Full axe matrix, then the reflow pass (layout only, so one colour mode is enough).
const RUNS = [
  ...THEMES.flatMap((theme) => VIEWPORTS.map((viewport) => ({ theme, mode: modeOf(theme), viewport, reflow: false }))),
  ...THEMES.flatMap((theme) => REFLOW_VIEWPORTS.map((viewport) => ({ theme, mode: modeOf(theme), viewport, reflow: true }))),
];
{
  {
    for (const { theme, mode, viewport, reflow } of RUNS) {
      const variant = `${theme}/${mode}/${viewport.width}x${viewport.height}`;
      const { context, page } = await openPage(theme, mode, viewport);
      for (const screen of SCREENS) {
        const where = `${variant} ${screen.name}`;
        try {
          await screen.open(page);
          if (reflow) {
            for (const extra of await reflowFindings(page, screen.scope)) findings.push({ where, screen: screen.name, variant, ...extra });
            await screen.close?.(page);
            continue;
          }
          for (const violation of await scan(page, screen.scope)) {
            for (const node of violation.nodes) {
              findings.push({
                where, screen: screen.name, variant,
                rule: violation.id, impact: violation.impact || node.impact || "minor",
                help: violation.help, target: node.target.join(" "),
                summary: (node.failureSummary || "").replace(/\s+/g, " ").slice(0, 260),
              });
            }
          }
          for (const extra of await headingFindings(page, screen.scope)) findings.push({ where, screen: screen.name, variant, ...extra });
          await screen.close?.(page);
        } catch (error) {
          errors.push(`${where}: ${String(error.message || error).split("\n")[0]}`);
          await closeModal(page).catch(() => {});
        }
      }
      await context.close();
      process.stdout.write(`taranan: ${variant}\n`);
    }
  }
}
await browser.close();

// Summary by rule and impact; each distinct target is listed once with the screens it appears on.
const byRule = new Map();
for (const f of findings) {
  const rule = byRule.get(f.rule) || { impact: f.impact, help: f.help, count: 0, targets: new Map() };
  rule.count++;
  const target = rule.targets.get(f.target) || { screens: new Set(), variants: new Set(), summary: f.summary };
  target.screens.add(f.screen);
  target.variants.add(f.variant);
  rule.targets.set(f.target, target);
  byRule.set(f.rule, rule);
}
const rules = [...byRule.entries()].sort(
  ([, a], [, b]) => IMPACT_ORDER.indexOf(a.impact) - IMPACT_ORDER.indexOf(b.impact) || b.count - a.count,
);

console.log(`\naxe taraması: ${origin}`);
console.log(`matris: görünüm ${THEMES.join("/")} × ${VIEWPORTS.map((v) => `${v.width}x${v.height}`).join(", ")} × ${SCREENS.length} ekran`);
if (REFLOW_VIEWPORTS.length) console.log(`küçük ekran: görünüm ${THEMES.join("/")} × ${REFLOW_VIEWPORTS.map((v) => `${v.width}x${v.height}`).join(", ")}`);
console.log("\nEtkiye göre (düğüm sayısı):");
for (const impact of IMPACT_ORDER) {
  const nodes = findings.filter((f) => f.impact === impact).length;
  const ruleCount = rules.filter(([, r]) => r.impact === impact).length;
  console.log(`  ${impact.padEnd(9)} ${String(nodes).padStart(5)} düğüm, ${ruleCount} kural`);
}
console.log("\nKurala göre:");
for (const [id, rule] of rules) {
  console.log(`\n[${rule.impact}] ${id} — ${rule.help} (${rule.count} düğüm, ${rule.targets.size} farklı hedef)`);
  const limit = BLOCKING.has(rule.impact) ? 40 : 6;
  let shown = 0;
  for (const [target, info] of rule.targets) {
    if (shown++ >= limit) {
      console.log(`    … +${rule.targets.size - limit} hedef daha`);
      break;
    }
    console.log(`    ${target}`);
    console.log(`      ekran: ${[...info.screens].join(", ")} | ${info.variants.size} varyant (${[...info.variants].slice(0, 3).join("; ")}${info.variants.size > 3 ? "; …" : ""})`);
    if (BLOCKING.has(rule.impact)) console.log(`      ${info.summary}`);
  }
}
if (!rules.length) console.log("  ihlal yok");
if (unresolved.size) {
  // axe could not decide these (e.g. text over gradients/images); they need a manual look.
  console.log("\nElle bakılacaklar (axe 'incomplete', düğüm sayısı):");
  for (const [id, count] of [...unresolved].sort((a, b) => b[1] - a[1])) console.log(`  ${id}: ${count}`);
}
if (errors.length) {
  console.log("\nTaranamayan ekranlar:");
  for (const error of errors) console.log(`  ${error}`);
}
if (process.env.A11Y_OUT) await writeFile(process.env.A11Y_OUT, JSON.stringify({ origin, findings, errors }, null, 2));

const blocking = findings.filter((f) => BLOCKING.has(f.impact)).length;
console.log(`\n${blocking ? "BAŞARISIZ" : "BAŞARILI"}: ${blocking} critical/serious düğüm, ${errors.length} tarama hatası`);
process.exit(blocking || errors.length ? 1 : 0);
