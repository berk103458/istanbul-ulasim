import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { extractSection, inline, LICENSES_PATHS, markdownToHtml, PAGES, syncLegalSitemap } from "../../scripts/build-legal-pages.mjs";
import { formatReport, isProductionBuild, placeholderFields, scanPlaceholders } from "../../scripts/legal-guard.mjs";
import { isNoindex } from "../../scripts/build-seo-pages.mjs";
import { OFFICIAL_DISCLAIMER } from "../../shared/disclaimer.js";
import { LEGAL_LINKS, TRANSITOUS_SOURCES_URL } from "../../src/views/settingsPanel.js";

const fileURLToPathSafe = (rel) => fileURLToPath(new URL(rel, import.meta.url));

const pub = (p) => new URL(`../../public${p}index.html`, import.meta.url);
const read = (p) => fs.readFileSync(pub(p), "utf8");
const PATHS = PAGES.flatMap((p) => [p.tr.path, p.en.path]).concat(LICENSES_PATHS.tr, LICENSES_PATHS.en);

test("hukuk sayfaları public/ altında, dilli, tek h1 ve canonical ile", () => {
  for (const p of PATHS) {
    const html = read(p);
    assert.match(html, new RegExp(`<html lang="${p.startsWith("/en/") ? "en" : "tr"}">`), p);
    assert.equal((html.match(/<h1>/g) || []).length, 1, `${p}: tek h1`);
    assert.ok(html.includes(`<link rel="canonical" href="https://istanbululasim.org${p}">`), `${p}: canonical`);
  }
});

test("taslağın iç notları sayfaya girmez, [DOLDURULACAK] alanları korunur", () => {
  for (const p of PATHS) {
    const html = read(p);
    for (const bad of ["Emre için", "Yayın bilgisi", "TASLAK", "bu satırı sil", "**"]) assert.ok(!html.includes(bad), `${p}: ${bad}`);
  }
  assert.ok(read("/gizlilik/").includes("info@bemustudio.com"));
  assert.ok(!read("/en/terms/").includes("[DOLDURULACAK"));
});

test("zorunlu atıflar veri kaynakları sayfasında", () => {
  for (const p of ["/kaynaklar/", "/en/sources/"]) {
    const html = read(p);
    assert.ok(html.includes('<a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a>'), `${p}: Open-Meteo`);
    assert.ok(html.includes('<a href="https://www.rainviewer.com/">Weather data by RainViewer</a>'), `${p}: RainViewer`);
    assert.ok(html.includes("https://transitous.org/sources/"), `${p}: Transitous`);
    assert.ok(html.includes("CC BY 4.0"), `${p}: İBB lisansı`);
    assert.ok(html.includes(`href="${LICENSES_PATHS[p.startsWith("/en/") ? "en" : "tr"]}"`), `${p}: lisans metinleri bağlantısı`);
  }
  assert.match(read("/kaynaklar/lisans-metinleri/"), /<h3>maplibre-gl [\d.]+ <small>\(BSD-3-Clause\)<\/small><\/h3>/);
});

test("lisans metinleri: BSD/MIT/ISC, OFL ve APK/IPA yerel bileşenleri tam metinle", () => {
  const html = read("/kaynaklar/lisans-metinleri/");
  assert.equal(read(LICENSES_PATHS.en).replace(/[\s\S]*<h2>Software<\/h2>|<footer>[\s\S]*/g, ""), html.replace(/[\s\S]*<h2>Yazılım<\/h2>|<footer>[\s\S]*/g, "").replace("Yazı tipleri (SIL Open Font License 1.1)", "Fonts (SIL Open Font License 1.1)").replace("Android ve iOS uygulaması (yerel bileşenler)", "Android and iOS app (native components)"), "EN lisans sayfası aynı metinleri taşır");
  assert.match(html, /<h3>@capacitor\/android [\d.]+ <small>\(MIT\)<\/small><\/h3>\s*<pre>MIT License/);
  assert.match(html, /<h3>@capacitor\/ios [\d.]+ <small>\(MIT\)<\/small><\/h3>/);
  assert.ok(html.includes("AndroidX (activity, appcompat"), "AndroidX listede");
  assert.ok(html.includes("TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION"), "Apache-2.0 tam metni");
  assert.ok((html.match(/SIL OPEN FONT LICENSE/g) || []).length >= 7, "7 yazı tipinin OFL metni");
  assert.ok(html.includes("Redistribution and use in source and binary forms"), "BSD metni");
});

test("Transitous kaynakları ve Open-Meteo atfı arayüzde görünür", async () => {
  assert.equal(TRANSITOUS_SOURCES_URL, "https://transitous.org/sources/");
  const panel = fs.readFileSync(new URL("../../src/views/settingsPanel.js", import.meta.url), "utf8");
  assert.ok(panel.includes('href="${TRANSITOUS_SOURCES_URL}"'), "Ayarlar'da Transitous bağlantısı");
  assert.ok(panel.includes('<a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a>'), "Ayarlar'da Open-Meteo");
  const { weatherCredit } = await import("../../src/app/weatherTheme.js");
  const base = weatherCredit({ kind: "clear" });
  assert.ok(base.includes('<a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a>'));
  assert.ok(!base.includes("rainviewer"), "radar okunmadıysa RainViewer yok");
  assert.ok(weatherCredit({ kind: "rain", rainviewer: true }).includes('href="https://www.rainviewer.com/"'));
});

test("SEO sayfası alt bilgisi: İBB atfı, resmi değildir notu, kaynaklar bağlantısı", () => {
  const src = fs.readFileSync(new URL("../../scripts/build-seo-pages.mjs", import.meta.url), "utf8");
  const footer = /<footer class="alt">[\s\S]*?<\/footer>/.exec(src)?.[0] || "";
  assert.ok(footer.includes('<a href="/kaynaklar/">'));
  assert.ok(footer.includes("${esc(OFFICIAL_DISCLAIMER.tr)}"), "resmî olmama beyanı");
  assert.ok(src.includes('<p class="bagimsiz">${INDEPENDENT_NOTE}</p>'), "H1 altında bağımsızlık notu");
  assert.ok(footer.includes('<a href="/kaynaklar/lisans-metinleri/">'));
  assert.ok(footer.includes("Atıf 4.0 Uluslararası (CC BY 4.0) kapsamında lisanslanan kamu sektörü bilgilerini içerir."));
});

test("ayarlardaki bağlantılar var olan sayfalara gider; sitemap'te yalnız yer tutucusuz olanlar", () => {
  const sitemap = fs.readFileSync(new URL("../../public/sitemap.xml", import.meta.url), "utf8");
  for (const lang of ["tr", "en"]) {
    for (const href of Object.values(LEGAL_LINKS[lang])) {
      const p = href.replace(/^\./, "");
      assert.ok(fs.existsSync(pub(p)), `${href} public/ altında yok`);
      const open = placeholderFields(read(p)).length > 0;
      assert.equal(sitemap.includes(`<loc>https://istanbululasim.org${p}</loc>`), !open, `${p}: sitemap ${open ? "dışında olmalı" : "içinde olmalı"}`);
    }
  }
});

test("yayın koruması: [DOLDURULACAK] kalan sayfa noindex, temiz sayfa indekslenebilir", (t) => {
  const open = [];
  for (const p of PATHS) {
    const html = read(p);
    const fields = placeholderFields(html);
    assert.equal(/<meta name="robots" content="noindex">/.test(html), fields.length > 0, `${p}: noindex yalnız yer tutucu varsa`);
    if (fields.length) open.push({ path: p, fields });
  }
  // Uyarı: alanlar dolana kadar her test koşusu kalan alanları gösterir.
  if (open.length) t.diagnostic(formatReport(open));
  assert.ok(!placeholderFields(read(LICENSES_PATHS.tr)).length, "lisans sayfası yer tutucusuz");
});

test("yayın koruması: tarayıcı, sitemap eşitleyici ve --strict komutu", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "legal-guard-"));
  try {
    fs.mkdirSync(path.join(dir, "gizlilik"));
    fs.writeFileSync(path.join(dir, "gizlilik", "index.html"), '<meta name="robots" content="noindex"><p>[DOLDURULACAK: iletişim e-postası] [DOLDURULACAK]</p>');
    fs.writeFileSync(path.join(dir, "index.html"), "<p>temiz</p>");
    const found = scanPlaceholders(dir);
    assert.deepEqual(found.map((f) => [f.path, f.fields]), [["/gizlilik/", ["iletişim e-postası", "?"]]]);
    assert.ok(isNoindex(path.join(dir, "gizlilik", "index.html")));
    assert.ok(!isNoindex(path.join(dir, "index.html")));
    assert.ok(!isNoindex(path.join(dir, "yok", "index.html")));
    const script = fileURLToPathSafe("../../scripts/legal-guard.mjs");
    assert.throws(() => execFileSync(process.execPath, [script, dir, "--strict"], { stdio: "pipe" }), /DOLDURULACAK/);
    fs.rmSync(path.join(dir, "gizlilik"), { recursive: true });
    execFileSync(process.execPath, [script, dir, "--strict"], { stdio: "pipe" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(isProductionBuild({}), false);
  assert.equal(isProductionBuild({ CF_PAGES: "1", CF_PAGES_BRANCH: "po-18" }), false);
  assert.equal(isProductionBuild({ CF_PAGES: "1", CF_PAGES_BRANCH: "main" }), true);
  assert.equal(isProductionBuild({ YAYIN: "1" }), true);

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<urlset>",
    "  <url><loc>https://istanbululasim.org/</loc></url>",
    "  <url><loc>https://istanbululasim.org/hakkinda/</loc></url>",
    "  <url><loc>https://istanbululasim.org/gizlilik/</loc><lastmod>2026-12-01</lastmod></url>",
    "</urlset>",
  ].join("\n");
  const out = syncLegalSitemap(xml, [{ path: "/gizlilik/", fields: ["x"] }, { path: "/en/terms/", fields: [] }], "2026-12-17");
  assert.ok(!out.includes("/gizlilik/"), "yer tutuculu sayfa çıkar");
  assert.ok(out.includes("<loc>https://istanbululasim.org/en/terms/</loc><lastmod>2026-12-17</lastmod>"), "temiz sayfa girer");
  assert.ok(out.indexOf("/en/terms/") > out.indexOf("/hakkinda/") && out.trim().endsWith("</urlset>"));
});

test("resmî olmama beyanı: Kullanım Şartları, hukuk alt bilgisi, Hakkında, ana sayfa dizini (TR + EN)", () => {
  assert.match(read("/kullanim-sartlari/"), /Resmî site ya da uygulama değildir\.<\/strong> BeMu İstanbul Ulaşım bağımsız bir projedir\. İBB, İETT, Metro İstanbul, Şehir Hatları, İSPARK, Marmaray\/TCDD/);
  assert.match(read("/kullanim-sartlari/"), /resmî kaynağı esas alınmalıdır/);
  assert.match(read("/en/terms/"), /Not an official site or app\.<\/strong> BeMu İstanbul Ulaşım is an independent project/);
  assert.match(read("/en/terms/"), /official source of the operator always prevails/);
  for (const p of PATHS) {
    const lang = p.startsWith("/en/") ? "en" : "tr";
    assert.ok(read(p).includes(`<p class="beyan">${OFFICIAL_DISCLAIMER[lang]}</p>`), `${p}: alt bilgide beyan`);
  }
  const about = read("/hakkinda/");
  assert.ok(about.includes(OFFICIAL_DISCLAIMER.tr) && about.includes(OFFICIAL_DISCLAIMER.en), "Hakkında: TR + EN beyan");
  assert.ok(about.includes('<header class="ust">') && about.includes('href="/kaynaklar/lisans-metinleri/"'), "Hakkında: üst menü ve lisans bağlantısı");
  const index = fs.readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  assert.ok(index.includes(OFFICIAL_DISCLAIMER.tr), "ana sayfa dizininde beyan");
});
test("markdown dönüştürücü: başlık, tablo, liste, bağlantı, kaçış", () => {
  const md = "# T\n\nx\n\n# TÜRKÇE METİN\n\n## Başlık\nSatır 1\nSatır 2 <b>\n\n| A | B |\n|---|---|\n| **k** | [l](https://a.b/) |\n\n- bir https://c.d/x.\n\n---\n\n# ENGLISH VERSION\n\n## Title\n";
  const { title, html } = markdownToHtml(extractSection(md, "tr"));
  assert.equal(title, "Başlık");
  assert.ok(html.includes("<h1>Başlık</h1>"));
  assert.ok(html.includes("<p>Satır 1<br>\nSatır 2 &lt;b&gt;</p>"));
  assert.ok(html.includes('<td><strong>k</strong></td><td><a href="https://a.b/">l</a></td>'));
  assert.ok(html.includes('<li>bir <a href="https://c.d/x">https://c.d/x</a>.</li>'));
  assert.ok(!html.includes("<hr") && !html.includes("---"));
  assert.equal(markdownToHtml(extractSection(md, "en")).title, "Title");
  assert.equal(inline("*(not)* a *b* c"), "<em>(not)</em> a <em>b</em> c");
  // Cloudflare e-posta gizlemesi dışında kalır, JS'siz okuyucuda da adres görünür.
  assert.equal(
    inline("İletişim: info@bemustudio.com."),
    'İletişim: <!--email_off--><a href="mailto:info@bemustudio.com">info@bemustudio.com</a><!--/email_off-->.',
  );
});
