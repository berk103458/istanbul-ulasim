import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { LINE_TABS, navGroup, resolveTab } from "../../src/app/navigation.js";

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

test("bottom navigation has four top-level destinations", () => {
  const start = html.indexOf('<nav id="sekmeler"');
  const nav = html.slice(start, html.indexOf("</nav>", start));
  const tabs = [...nav.matchAll(/data-sekme="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ["yakin", "duraklar", "hatlar", "kesinti"]);
});

test("line sub-tabs live in the panel, outside #icerik", () => {
  const sub = html.slice(html.indexOf('id="altSekmeler"'), html.indexOf('<div id="icerik">'));
  assert.deepEqual([...sub.matchAll(/data-sekme="([a-z]+)"/g)].map((m) => m[1]), ["otobus", "rayli", "vapur"]);
  assert.ok(html.indexOf('id="altSekmeler"') < html.indexOf('<div id="icerik">'));
});

test("site directory links are crawlable static anchors next to #icerik", () => {
  // #icerik'te yalnız JS'siz ilk ekran (#ilkEkran) var: e2e settle() ve a11y betiği uygulamanın ilk
  // çizimini "#icerik > :not(#ilkEkran)" ile bekler; ilk çizim #icerik'i yeniden yazar.
  const icerik = /<div id="icerik">(<div id="ilkEkran" class="ilk-ekran">[\s\S]*?<\/div>)<\/div>/.exec(html);
  assert.ok(icerik, "#icerik yalnız #ilkEkran'ı taşır");
  assert.doesNotMatch(icerik[1], /<a |<button|<h1/, "ilk ekranda denetim ya da başlık yok");
  const start = html.indexOf('<nav id="siteDizin"');
  assert.ok(start > html.indexOf('<div id="icerik">') && start < html.indexOf("</main>"), "dizin #icerik'ten sonra, main içinde");
  const dir = html.slice(start, html.indexOf("</nav>", start));
  assert.deepEqual([...dir.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]), ["/otobus/", "/metrobus/", "/metro/", "/metro/harita/", "/vapur/", "/ucretler/", "/hakkinda/"]);
  assert.ok(!/<noscript>[\s\S]*\/otobus\//.test(html), "bağlantılar noscript içinde değil");
});

test("açıklama ve SSS tek kapalı <details> içinde; beyan ve hukuk bağlantıları dışında", () => {
  const details = /<details id="siteDetay" class="site-detay">\s*<summary>[\s\S]*?<\/details>/.exec(html)?.[0];
  assert.ok(details, "kapalı gelir (open yok), içerik ilk HTML'de");
  for (const part of ['id="siteDizin"', 'id="siteHakkinda"', 'class="sss"']) assert.ok(details.includes(part), part);
  const after = html.slice(html.indexOf(details) + details.length, html.indexOf("</main>"));
  const beyan = /<p id="siteBeyan"[\s\S]*?<\/p>/.exec(after)?.[0];
  assert.ok(beyan?.includes("resmî sitesi ya da uygulaması değildir"), "beyan katlanan bölümün dışında");
  assert.deepEqual([...beyan.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]), ["/kullanim-sartlari/", "/gizlilik/", "/kaynaklar/"]);
});

test("exactly one h1 in the static shell: the site heading", () => {
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.match(html, /<h1 id="sayfaBaslik" class="sr-only">BeMu İstanbul Ulaşım: Canlı Otobüs Takibi, Metro ve Vapur Saatleri<\/h1>/);
  assert.match(html, /<p id="homePlace" class="sr-only">/);
});

test("ana sayfa yapılandırılmış verisi: geçerli türler, SSS görünür metinle birebir, sayılar veriden", () => {
  const graph = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1])["@graph"];
  const types = graph.map((n) => n["@type"]);
  assert.deepEqual(types, ["WebSite", "Organization", "WebPage", "FAQPage"]);
  assert.ok(!JSON.stringify(graph).includes("areaServed"), "areaServed yalnız Organization/Service/Offer… türlerinde geçerli");
  assert.ok(!/aggregateRating|"review"|SoftwareApplication|WebApplication/.test(JSON.stringify(graph)), "uydurma puan yok, zengin sonuç iddiası yok");
  const org = graph[1];
  assert.match(org.logo.url, /^https:\/\/istanbululasim\.org\/icons\/icon-512\.png$/);
  const text = (h) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  const sss = /<div class="sss">([\s\S]*?)<\/div>/.exec(html)[1];
  const visible = [...sss.matchAll(/<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)].map((m) => [text(m[1]), text(m[2])]);
  const faq = graph[3].mainEntity.map((q) => [q.name, q.acceptedAnswer.text]);
  assert.deepEqual(faq, visible);
  assert.ok(faq.length >= 5 && faq.length <= 6);

  // SSS'deki sayılar depodaki veriye dayanır; veri değişince bu test metni güncellemeyi hatırlatır.
  const read = (f) => JSON.parse(readFileSync(new URL(`../../public/data/${f}`, import.meta.url), "utf8"));
  const mr = read("metro-ag.json").ekHatlar.find((h) => h.ad === "MR");
  assert.ok(html.includes(`ilk sefer ${mr.ilk}, son sefer ${mr.son}`), "Marmaray ilk/son sefer");
  const ag = read("iett-ag.json");
  const g = Object.values(ag.hatlar).find((h) => h.kod === "34G").yon.G;
  assert.ok(html.includes(`${g.length} durak`), `metrobüs durak sayısı ${g.length}`);
  const names = g.map((id) => ag.duraklar[id][2].toLocaleLowerCase("tr")).join(" ");
  for (const n of ["avcılar", "cevizlibağ", "edirnekapı", "mecidiyeköy", "zincirlikuyu"]) assert.ok(names.includes(n), n);
});

test("'hatlar' resolves to the last used line tab and never becomes S.sekme", () => {
  assert.deepEqual(LINE_TABS, ["otobus", "rayli", "vapur"]);
  assert.equal(resolveTab("hatlar"), "otobus");
  assert.equal(resolveTab("hatlar", "vapur"), "vapur");
  assert.equal(resolveTab("hatlar", "kesinti"), "otobus");
  assert.equal(resolveTab("rota", "vapur"), "rota");
  for (const tab of LINE_TABS) assert.equal(navGroup(tab), "hatlar");
  assert.equal(navGroup("yakin"), "yakin");
  assert.equal(navGroup("duraklar"), "duraklar");
  assert.equal(navGroup("rota"), "yakin", "rota Ana'nın içinden açılır");
  assert.equal(navGroup("kesinti"), "kesinti");
});

test("kesinti rozeti yalnız favori ve son açılan hatlardaki duyuruları sayar", async () => {
  const { ilgiliKesintiler, kesintiRozetiCiz } = await import("../../src/app/ilgiliKesinti.js");
  const duyurular = [
    { hatKod: "500T", mesaj: "Güzergâh değişikliği" },
    { hatKod: "500T", mesaj: "İkinci duyuru aynı hatta" },
    { hatKod: "14ES", mesaj: "Durak iptali" },
    { hatKod: "99", mesaj: "Kullanıcıyı ilgilendirmeyen hat" },
    { hatKod: "", mesaj: "Hatsız genel duyuru" },
  ];
  const S = { favoriler: ["500T"], favoriDuraklar: [], sonHatlar: ["14ES"] };
  assert.deepEqual(ilgiliKesintiler(S, duyurular).map((x) => x.hat), ["500T", "14ES"]);
  assert.deepEqual(ilgiliKesintiler({ favoriler: [], favoriDuraklar: [] }, duyurular), []);
  assert.deepEqual(ilgiliKesintiler(S, null), []);

  const attrs = {};
  const button = { setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } };
  const badge = { hidden: true, textContent: "", closest: () => button };
  const doc = { querySelector: (sel) => (sel === "#kesintiRozet" ? badge : null) };
  kesintiRozetiCiz(2, doc);
  assert.equal(badge.hidden, false);
  assert.equal(badge.textContent, "2");
  assert.match(attrs.title, /2/);
  kesintiRozetiCiz(0, doc);
  assert.equal(badge.hidden, true);
  assert.equal(attrs.title, undefined);
});
