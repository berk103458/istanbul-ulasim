// Statik hat sayfaları: gerçek veriden üretilir, her sayfanın kendi başlığı ve canonical adresi
// vardır, sitemap üretilen her sayfayı içerir.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { DESC_MAX, INDEPENDENT_NOTE, ORIGIN, TITLE_MAX, buildSite, sectionNav, clip, decodeEntities, fit, hhmm, medianHeadway, parseTimes, slugify, titleCase, vapurDate, busTitle } from "../../scripts/build-seo-pages.mjs";
import { locationParams, parseDeepLink } from "../../src/app/deepLink.js";

test("metin yardımcıları", () => {
  assert.equal(slugify("15ÇK"), "15ck");
  assert.equal(slugify("E-10"), "e-10");
  assert.equal(titleCase("BURHANİYE MAHALLESİ - ÜSKÜDAR MARMARAY"), "Burhaniye Mahallesi - Üsküdar Marmaray");
  assert.equal(titleCase("4.LEVENT METRO"), "4.Levent Metro");
  assert.equal(titleCase("AVCILAR -TOPKAPI"), "Avcılar - Topkapı");
  assert.equal(titleCase("YENİBOSNA METRO- TAKSİM"), "Yenibosna Metro - Taksim");
  assert.equal(titleCase("AVCILAR-ZİNCİRLİKUYU"), "Avcılar-Zincirlikuyu");
  assert.equal(titleCase("IŞIKLAR İETT GARAJI"), "Işıklar İETT Garajı");
  assert.equal(decodeEntities("K&uuml;&ccedil;&uuml;ksu"), "Küçüksu");
  assert.equal(hhmm(350), "05:50");
  assert.equal(hhmm(1445), "00:05");
  assert.deepEqual(parseTimes("620,360,480"), [360, 480, 620]);
  assert.deepEqual(parseTimes(""), []);
  assert.deepEqual(parseTimes(undefined), [], "verisi olmayan hat 00:00 seferi almaz");
  assert.deepEqual(parseTimes("1430,5,300"), [300, 1430, 1445], "gece yarısı sonrası seferler sona dizilir");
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
  // Statik sayfalar # biçimini kullanır (sorgu parametreli adres ayrı sayfa olarak taranmasın).
  assert.deepEqual(parseDeepLink(locationParams({ hash: "#hat=500t", search: "" })), { tur: "hat", hat: "500T" });
  assert.equal(locationParams({ hash: "#tab=rayli", search: "?x=1" }), "tab=rayli");
  assert.equal(locationParams({ hash: "#bolum", search: "?hat=1" }), "?hat=1");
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
      const description = decodeEntities(html.match(/<meta name="description" content="([^"]*)">/)[1]);
      // Marmaray başlığı istenen arama ifadesiyle 70 karaktere kadar çıkabilir.
      const max = loc.endsWith("/metro/marmaray/") ? 70 : TITLE_MAX;
      assert.ok([...decodeEntities(title)].length <= max, `başlık ${max} karakteri aşıyor: ${title}`);
      assert.ok(!title.includes("…"), `başlık kesilmiş: ${title}`);
      assert.ok([...description].length <= DESC_MAX, `açıklama ${DESC_MAX} karakteri aşıyor: ${loc}`);
      if (/\/otobus\/[^/]+\/$/.test(loc)) assert.match(title, /Otobüs|Metrobüs/, `hat türü başlıkta yok: ${title}`);
      titles.add(title);
      JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    }

    const line = fs.readFileSync(path.join(outDir, "otobus", "500t", "index.html"), "utf8");
    assert.match(line, /href="\/#hat=500T"/);
    assert.ok(!/href="\/\?/.test(line), "statik sayfada sorgu parametreli iç bağlantı yok");
    assert.match(line, /<table class="saat">/);
    assert.match(line, /<ol class="durak">/);
    assert.ok(!/FAQPage|HowTo/.test(line));
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("başlık ve açıklama sınırı: aday seçimi ve sözcük sınırında kısaltma", () => {
  assert.equal(fit(10, ["çok uzun bir başlık", "kısa"]), "kısa");
  assert.equal(fit(60, "tek aday"), "tek aday");
  assert.equal(clip("Tuzla / Evora Konutları - Kartal Metro / Uzun", 40), "Tuzla / Evora Konutları - Kartal Metro…");
  assert.ok([...fit(20, ["Üsküdar Kadıköy Beşiktaş Sarıyer Eminönü"])].length <= 20);
});

test("vapur veri tarihi: dosyadaki üretim tarihi önce gelir", () => {
  assert.equal(vapurDate("/yok/vapur.json", { meta: { olusturma: "2026-12-01T10:00:00Z" } }), "2026-12-01T10:00:00Z");
  assert.equal(vapurDate("/yok/vapur.json", {}), "", "git dışı yolda tarih uydurulmaz");
});

test("kapalı hat (T3) sayfaları kapanışı söyler; kapanıştan önce söylemez", () => {
  const read = (dir, ...p) => fs.readFileSync(path.join(dir, ...p, "index.html"), "utf8");
  const acik = fs.mkdtempSync(path.join(os.tmpdir(), "seo-acik-"));
  const kapali = fs.mkdtempSync(path.join(os.tmpdir(), "seo-kapali-"));
  try {
    buildSite({ outDir: acik, now: new Date("2026-09-01T12:00:00Z") });
    buildSite({ outDir: kapali, now: new Date("2026-12-16T12:00:00Z") });
    const metro = read(kapali, "metro", "t3");
    assert.match(metro, /<p class="uyari" role="note"><b>Hat kapalı\.<\/b>/);
    assert.match(metro, /Kapalı \(19 Ekim 2026 tarihinden beri\)/);
    assert.match(metro, /<meta name="description" content="[^"]*kapalı/i);
    assert.match(read(kapali, "metro"), /\(şu anda kapalı\)/);
    assert.doesNotMatch(read(acik, "metro", "t3"), /Hat kapalı|şu anda kapalı/);
    assert.doesNotMatch(read(acik, "metro"), /şu anda kapalı/);
    assert.doesNotMatch(read(kapali, "metro", "m2"), /Hat kapalı/);
    const sitemap = fs.readFileSync(path.join(kapali, "sitemap.xml"), "utf8");
    const lastmod = sitemap.match(/metro\/t3\/<\/loc><lastmod>([^<]+)</)[1];
    assert.ok(lastmod >= "2026-10-19", `kapanış sitemap tarihine yansımalı: ${lastmod}`);
  } finally {
    fs.rmSync(acik, { recursive: true, force: true });
    fs.rmSync(kapali, { recursive: true, force: true });
  }
});

test("üst menüde bulunulan bölüm vurgulanır, H1 altında bağımsızlık notu", () => {
  assert.equal(sectionNav("/metro/"), '<a href="/otobus/">Otobüs</a><a href="/metrobus/">Metrobüs</a><a href="/metro/" aria-current="page">Metro</a><a href="/vapur/">Vapur</a><a href="/ucretler/">Ücretler</a>');
  assert.ok(sectionNav("/otobus/500t/").includes('<a href="/otobus/" aria-current="true">'));
  assert.ok(!sectionNav("/").includes("aria-current"));
  assert.ok(sectionNav("/metrobus/").includes('<a href="/metrobus/" aria-current="page">'));
  assert.ok(!sectionNav("/metrobus/").includes('<a href="/metro/" aria-current'), "/metrobus/ Metro bölümü sayılmaz");
  assert.match(INDEPENDENT_NOTE, /resmî sitesi değildir/);
});
test("hat sayfası başlığı: kod + saatler + iki uç, 60 karakter, kesmesiz ve tekil", () => {
  const mk = (kod, ad, mb = false) => ({ kod, ad, mb, dirs: [{ from: "A", to: "B" }] });
  assert.equal(busTitle(mk("500T", "Tuzla - Cevizlibağ")), "500T Otobüs Saatleri ve Durakları: Tuzla – Cevizlibağ");
  const long = busTitle(mk("11A", "Özyeğin Üniversitesi / Alemdağ - Altunizade Metrobüs Peronlar Uzun Ad"));
  assert.ok([...long].length <= TITLE_MAX && !long.includes("…"), long);
  assert.match(long, /^11A Otobüs Saatleri: Özyeğin/);
  assert.equal(busTitle(mk("34", "Avcılar - Zincirlikuyu", true)).startsWith("34 Metrobüs Saatleri"), true);
  // Uç adı tire ile bitmez, sözcük yarıda kalmaz.
  const dangling = busTitle(mk("1X", "Birinci İkinci Üçüncü Dördüncü Beşinci - Altıncı Yedinci Sekizinci Dokuzuncu"));
  assert.ok(!/[-–/]$/.test(dangling) && [...dangling].length <= TITLE_MAX, dangling);
});

test("statik sayfalar: Marmaray kod tekrarı yok, metrobüs ve harita sayfaları üretilir, vapur adresi yeni", () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "seo-yeni-"));
  try {
    buildSite({ outDir });
    const read = (...p) => fs.readFileSync(path.join(outDir, ...p, "index.html"), "utf8");
    const mr = read("metro", "marmaray");
    assert.doesNotMatch(mr, /Marmaray Marmaray/);
    assert.match(mr, /<title>Marmaray Saatleri \d{4}: Gebze – Halkalı Sefer Saatleri ve Durakları<\/title>/);
    assert.match(read("otobus"), /<title>İETT Otobüs Saatleri/);
    const mb = read("metrobus");
    assert.match(mb, /<title>Metrobüs Durakları ve Saatleri: Beylikdüzü – Söğütlüçeşme<\/title>/);
    for (const kod of ["34", "34a", "34as", "34bz", "34c", "34g", "34z"]) assert.ok(mb.includes(`href="/otobus/${kod}/"`), kod);
    const map = read("metro", "harita");
    assert.match(map, /<svg class="sema"/);
    assert.ok(map.includes('href="/metro/m2/"') && map.includes('href="/metro/marmaray/"') && map.includes('href="/metrobus/"'));
    assert.ok(fs.existsSync(path.join(outDir, "vapur", "eminonu-sariyer-bogaz-hatti", "index.html")));
    assert.ok(!fs.existsSync(path.join(outDir, "vapur", "bogaz-dan-gelis-bogaz-a-gidis")));
    const redirects = fs.readFileSync(new URL("../../public/_redirects", import.meta.url), "utf8");
    assert.match(redirects, /^\/vapur\/bogaz-dan-gelis-bogaz-a-gidis\/ \/vapur\/eminonu-sariyer-bogaz-hatti\/ 301$/m);
    const sitemap = fs.readFileSync(path.join(outDir, "sitemap.xml"), "utf8");
    for (const p of ["/metrobus/", "/metro/harita/"]) assert.ok(sitemap.includes(`<loc>${ORIGIN}${p}</loc>`), p);
    assert.match(sitemap, /metro\/m2\/<\/loc><lastmod>\d{4}-\d{2}-\d{2}</);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
