// Bağlantı önizlemesi görseli (WhatsApp, X, Telegram, iMessage…): 1200x630 PNG.
// Uygulama simgesi + ad + kısa tanıtım. Çıktı: public/og-image.png
//   node scripts/generate-og-image.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { chromium } from "@playwright/test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const W = 1200;
const H = 630;
const ICON = 300;

const bg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0b2a8f"/>
      <stop offset="1" stop-color="#1557e6"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#g)"/>
  <path d="M0 520 C 300 440, 600 600, 1200 470 L1200 630 L0 630 Z" fill="#ffffff" opacity="0.06"/>
  <g font-family="Inter, 'DejaVu Sans', sans-serif" fill="#ffffff">
    <text x="440" y="250" font-size="62" font-weight="800">BeMu İstanbul Ulaşım</text>
    <text x="442" y="318" font-size="34" font-weight="500" fill="#cfe0ff">Canlı otobüs, metro, Marmaray, vapur</text>
    <text x="442" y="366" font-size="34" font-weight="500" fill="#cfe0ff">ve akıllı rota planlayıcı</text>
    <text x="442" y="460" font-size="30" font-weight="700" fill="#5ee7f5">istanbululasim.org</text>
  </g>
</svg>`;

const radius = 64;
const mask = Buffer.from(`<svg width="${ICON}" height="${ICON}"><rect width="${ICON}" height="${ICON}" rx="${radius}" ry="${radius}"/></svg>`);
const icon = await sharp(path.join(root, "public/icons/icon-512.png"))
  .resize(ICON, ICON)
  .composite([{ input: mask, blend: "dest-in" }])
  .png()
  .toBuffer();

// Yazı, bilgisayarda Inter kurulu olmasa da aynı çıksın diye tarayıcıda paketteki yazı tipiyle çizilir.
const font = fs.readFileSync(path.join(root, "node_modules/inter-ui/variable/InterVariable.woff2")).toString("base64");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(`<style>@font-face{font-family:Inter;font-weight:100 900;src:url(data:font/woff2;base64,${font})}body{margin:0}svg{display:block}</style>${bg}`);
await page.evaluate("document.fonts.ready.then(() => true)");
const zemin = await page.screenshot();
await browser.close();

await sharp(zemin)
  .composite([{ input: icon, left: 90, top: Math.round((H - ICON) / 2) - 10 }])
  .png({ compressionLevel: 9 })
  .toFile(path.join(root, "public/og-image.png"));
console.log("public/og-image.png yazıldı");
