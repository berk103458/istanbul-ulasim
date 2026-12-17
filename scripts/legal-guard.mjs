// Hukuk sayfası yayın koruması: içinde "[DOLDURULACAK: …]" yer tutucusu kalan bir sayfa
// üretim yayınına girmesin.
//
//   node scripts/legal-guard.mjs [dizin]            → yer tutucuları listeler (uyarı, çıkış 0)
//   node scripts/legal-guard.mjs [dizin] --strict   → yer tutucu varsa çıkış 1 (npm run check:yayin)
//
// Derleme (vite.config.js) aynı taramayı uyarı olarak yapar; Cloudflare Pages'in main dalı
// derlemesinde (CF_PAGES=1, CF_PAGES_BRANCH=main) ya da YAYIN=1 ile derlemeyi durdurur.
// Yer tutucusu kalan hukuk sayfası scripts/build-legal-pages.mjs tarafından noindex yazılır ve
// sitemap'e girmez; bu koruma ondan bağımsız son kontroldür.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PLACEHOLDER_RE = /\[DOLDURULACAK(?::\s*([^\]]*))?\]/g;

/** Metindeki yer tutucu alan adları (tekrarsız, sırayla). */
export function placeholderFields(text) {
  return [...new Set([...String(text).matchAll(PLACEHOLDER_RE)].map((m) => (m[1] || "").trim() || "?"))];
}

function* htmlFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      yield* htmlFiles(full);
    } else if (/\.html?$/i.test(entry.name)) yield full;
  }
}

/** Dizindeki HTML dosyalarından yer tutucu içerenler: [{ file, path, fields }]. */
export function scanPlaceholders(dir) {
  if (!fs.existsSync(dir)) return [];
  const found = [];
  for (const file of htmlFiles(dir)) {
    const text = fs.readFileSync(file, "utf8");
    if (!text.includes("[DOLDURULACAK")) continue;
    const rel = path.relative(dir, file).split(path.sep).join("/");
    found.push({ file, path: "/" + rel.replace(/(^|\/)index\.html$/, "$1"), fields: placeholderFields(text) });
  }
  return found.sort((a, b) => a.path.localeCompare(b.path));
}

export function formatReport(found) {
  if (!found.length) return "Hukuk sayfaları: yer tutucu yok.";
  return [
    `Hukuk sayfası yayın koruması: ${found.length} sayfada [DOLDURULACAK] alanı var (noindex, sitemap dışı; üretime yayınlanamaz):`,
    ...found.map((f) => `  ${f.path}: ${f.fields.join(" · ")}`),
  ].join("\n");
}

/** Bu ortamdaki derleme üretim yayını mı? (Cloudflare Pages git bağlantısı main dalı ya da YAYIN=1) */
export function isProductionBuild(env = process.env) {
  return env.YAYIN === "1" || (env.CF_PAGES === "1" && env.CF_PAGES_BRANCH === "main");
}

/** Vite eklentisi: derleme sonunda dist/'i tarar; uyarır, üretim derlemesinde hata verir. */
export function legalGuardPlugin() {
  let outDir = path.join(root, "dist");
  return {
    name: "legal-guard",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const found = scanPlaceholders(outDir);
      if (!found.length) return;
      const report = formatReport(found);
      if (isProductionBuild()) throw new Error(report);
      console.warn(`\n⚠ ${report}\n  Üretim yayını "npm run check:yayin" ile bu durumda durur.\n`);
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const strict = args.includes("--strict");
  const dir = path.resolve(args.find((a) => !a.startsWith("--")) ?? path.join(root, "dist"));
  if (!fs.existsSync(dir)) {
    console.error(`Dizin yok: ${dir}. Önce "npm run build" çalıştırın.`);
    process.exit(1);
  }
  const found = scanPlaceholders(dir);
  const report = formatReport(found);
  if (found.length && strict) {
    console.error(`HATA: ${report}\nAlanları docs/hukuk/ taslaklarında doldurup "node scripts/build-legal-pages.mjs" çalıştırın.`);
    process.exit(1);
  }
  console[found.length ? "warn" : "log"](report);
}
