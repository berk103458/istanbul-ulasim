// Faz 9 accessibility scan (axe-core) against an already served build.
//   A11Y_URL=http://127.0.0.1:4173 node tests/browser/a11y.mjs
// Optional: A11Y_OUT=<file.json> writes the raw findings, A11Y_THEMES=a,b A11Y_MODES=light,dark
// A11Y_VIEWPORTS=390x844,1280x800 narrow the matrix, PLAYWRIGHT_MODULE points at a Playwright
// installation whose browser build is available on this machine.
// Exits non-zero when a critical or serious violation is found.
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "package.json"));
const origin = (process.env.A11Y_URL || process.env.ORIGIN || "http://127.0.0.1:4173").replace(/\/$/, "");
const list = (name, fallback) => (process.env[name] || fallback).split(",").map((v) => v.trim()).filter(Boolean);
const THEMES = list("A11Y_THEMES", "a,b");
const MODES = list("A11Y_MODES", "light,dark");
const VIEWPORTS = list("A11Y_VIEWPORTS", "390x844,1280x800").map((v) => {
  const [width, height] = v.split("x").map(Number);
  return { width, height };
});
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

async function settle(page, ms = 900) {
  await page.waitForTimeout(ms);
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
  { name: "rota", open: (page) => tab(page, "rota") },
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
  await context.addInitScript(({ theme, mode }) => {
    localStorage.setItem("ulasim.appearance", JSON.stringify({ t: Date.now(), d: { theme, onboarded: true } }));
    localStorage.setItem("ulasim.theme", JSON.stringify({ t: Date.now(), d: mode }));
    localStorage.setItem("ulasim.lang", "tr");
    // Favourite lines so that the Yakınımda and Otobüs favourite rows are rendered and scanned.
    localStorage.setItem("ulasim.favorites", JSON.stringify({
      t: Date.now(), d: { favoriler: ["34", "500T"], favoriDuraklar: [], favoriteFolders: [] },
    }));
  }, { theme, mode });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(origin, { waitUntil: "load" });
  // Fail the variant when the requested theme or colour mode was not applied.
  await page.locator(`html[data-theme="${theme}"][data-color-mode="${mode}"]`).waitFor({ state: "attached" });
  await page.locator("#icerik > *").first().waitFor().catch(() => {});
  await settle(page, 3000);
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
async function headingFindings(page) {
  const count = await page.evaluate(() => [...document.querySelectorAll("h1")]
    .filter((h) => h.checkVisibility({ visibilityProperty: true }) && !h.closest("[aria-hidden='true']")).length);
  return count === 1 ? [] : [{
    rule: "app-single-h1", impact: "serious", help: "Her ekranda tam bir h1 olmalı",
    target: "h1", summary: `${count} h1 bulundu`,
  }];
}

const findings = [];
const errors = [];
const unresolved = new Map();
for (const theme of THEMES) {
  for (const mode of MODES) {
    for (const viewport of VIEWPORTS) {
      const variant = `${theme}/${mode}/${viewport.width}x${viewport.height}`;
      const { context, page } = await openPage(theme, mode, viewport);
      for (const screen of SCREENS) {
        const where = `${variant} ${screen.name}`;
        try {
          await screen.open(page);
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
          for (const extra of await headingFindings(page)) findings.push({ where, screen: screen.name, variant, ...extra });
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
console.log(`matris: tema ${THEMES.join("/")} × ${MODES.join("/")} × ${VIEWPORTS.map((v) => `${v.width}x${v.height}`).join(", ")} × ${SCREENS.length} ekran`);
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
