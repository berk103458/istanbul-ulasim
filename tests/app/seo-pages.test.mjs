// Statik hat sayfaları: gerçek veriden üretilir, her sayfanın kendi başlığı ve canonical adresi
// vardır, sitemap üretilen her sayfayı içerir.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { ORIGIN, buildSite, decodeEntities, hhmm, medianHeadway, parseTimes, slugify, titleCase } from "../../scripts/build-seo-pages.mjs";
import { parseDeepLink } from "../../src/app/deepLink.js";

test("metin yardımcıları", () => {
  assert.equal(slugify("15ÇK"), "15ck");
  assert.equal(slugify("E-10"), "e-10");
  assert.equal(titleCase("BURHANİYE MAHALLESİ - ÜSKÜDAR MARMARAY"), "Burhaniye Mahallesi - Üsküdar Marmaray");
  assert.equal(titleCase("4.LEVENT METRO"), "4.Levent Metro");
  assert.equal(titleCase("IŞIKLAR İETT GARAJI"), "Işıklar İETT Garajı");
  assert.equal(decodeEntities("K&uuml;&ccedil;&uuml;ksu"), "Küçüksu");
  assert.equal(hhmm(350), "05:50");
  assert.equal(hhmm(1445), "00:05");
  assert.deepEqual(parseTimes("620,360,480"), [360, 480, 620]);
  assert.deepEqual(parseTimes(""), []);
  assert.equal(medianHeadway([360, 370, 380, 400]), 10);
  assert.equal(medianHeadway([360]), null);
});

test("derin bağlantı yalnız hat kodu biçimini kabul eder", () => {
  assert.deepEqual(parseDeepLink("?hat=500t"), { tur: "hat", hat: "500T" });
  assert.deepEqual(parseDeepLink("?hat=15%C3%87K"), { tur: "hat", hat: "15ÇK" });
  assert.deepEqual(parseDeepLink("?rhat=1"), { tur: "rhat", id: 1 });
  assert.equal(parseDeepLink("?hat=<script>"), null);
  assert.equal(parseDeepLink("?tab=rota"), null);
  assert.equal(parseDeepLink(""), null);
});

test("site üretimi: sayfalar, canonical, sitemap", () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "seo-"));
  try {
    const result = buildSite({ outDir, staticPages: [{ pathName: "/", lastmod: "2026-01-01" }] });
    assert.ok(result.bus > 500, "otobüs hatları");
    assert.ok(result.rail >= 18, "raylı hatlar");
    assert.ok(result.ferry > 20, "vapur hatları");

    const sitemap = fs.readFileSync(path.join(outDir, "sitemap.xml"), "utf8");
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    assert.equal(locs.length, result.urls);
    assert.equal(new Set(locs).size, locs.length, "sitemap adresleri tekil");
    assert.equal(locs[0], ORIGIN + "/");

    const titles = new Set();
    for (const loc of locs.slice(1)) {
      const file = path.join(outDir, ...loc.replace(ORIGIN, "").split("/").filter(Boolean), "index.html");
      const html = fs.readFileSync(file, "utf8");
      assert.ok(html.includes(`<link rel="canonical" href="${loc}">`), `canonical: ${loc}`);
      assert.equal((html.match(/<h1>/g) || []).length, 1, `tek h1: ${loc}`);
      assert.ok(!/undefined|NaN|\[object/.test(html.replace(/<script[\s\S]*?<\/script>/g, "")), `boş alan sızmış: ${loc}`);
      const title = html.match(/<title>([^<]+)<\/title>/)[1];
      assert.ok(!titles.has(title), `başlık yineleniyor: ${title}`);
      titles.add(title);
      JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    }

    const line = fs.readFileSync(path.join(outDir, "otobus", "500t", "index.html"), "utf8");
    assert.match(line, /href="\/\?hat=500T"/);
    assert.match(line, /<table class="saat">/);
    assert.match(line, /<ol class="durak">/);
    assert.ok(!/FAQPage|HowTo/.test(line));
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
