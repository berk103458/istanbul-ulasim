// Arama motorlarının okuyabildiği statik sayfalar: her otobüs, raylı sistem ve vapur hattı için
// duraklar ve sefer saatleri, hat dizinleri, ücret sayfası ve sitemap.xml.
//
// Uygulama tek sayfalık ve harita tabanlı olduğundan hat bilgisi yalnız JavaScript ile görünür.
// Bu betik aynı açık veriyi (public/data) düz HTML olarak dist/ altına yazar. Metin yalnız veriden
// türetilir: verisi olmayan alan sayfaya yazılmaz, dolgu paragraf üretilmez.
//
// Kullanım: node scripts/build-seo-pages.mjs [çıktı dizini=dist]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { OFFICIAL_DISCLAIMER } from "../shared/disclaimer.js";
import { closureText, lineClosure } from "../shared/lineClosures.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ORIGIN = "https://istanbululasim.org";
const SITE = "BeMu İstanbul Ulaşım";

// ---------- metin yardımcıları ----------

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  uuml: "ü",
  Uuml: "Ü",
  ouml: "ö",
  Ouml: "Ö",
  ccedil: "ç",
  Ccedil: "Ç",
  scedil: "ş",
  Scedil: "Ş",
  rsquo: "’",
  lsquo: "‘",
  ndash: "–",
  mdash: "—",
};

export function decodeEntities(text) {
  return String(text ?? "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&([a-zA-Z]+);/g, (m, name) => ENTITIES[name] ?? m);
}

export function esc(text) {
  return String(text ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

const TR_MAP = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };

export function slugify(text) {
  return String(text ?? "")
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşüâîû]/g, (c) => TR_MAP[c])
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Kısaltmalar ve hat/kurum kodları büyük kalır; gerisi Türkçe kurallarla baş harfi büyük yazılır.
const KEEP_UPPER = new Set([
  "İETT",
  "İBB",
  "AVM",
  "TEM",
  "YHT",
  "İDO",
  "İSKİ",
  "PTT",
  "TRT",
  "SGK",
  "THY",
  "İTÜ",
  "İÜ",
  "OSB",
  "TOKİ",
  "İSTOÇ",
  "İSPARK",
]);

export function titleCase(text) {
  return String(text ?? "")
    .trim()
    .replace(/\s+/g, " ")
    // İETT adlarında tek yanı boşluklu tire ("AVCILAR -TOPKAPI", "METRO- TAKSİM") uç ayıracıdır.
    .replace(/ -(?=\S)|(?<=\S)- /g, " - ")
    .split(" ")
    .map((word) =>
      word
        .split("-")
        .map((part) => {
          const numbered = part.match(/^(\d+\.)([A-ZÇĞİÖŞÜ]{2,})$/);
          if (numbered) return numbered[1] + numbered[2].charAt(0) + numbered[2].slice(1).toLocaleLowerCase("tr");
          if (!part || KEEP_UPPER.has(part) || /\d/.test(part) || /^(?:[A-ZÇĞİÖŞÜ]\.)+$/.test(part)) return part;
          const lower = part.toLocaleLowerCase("tr");
          return lower.charAt(0).toLocaleUpperCase("tr") + lower.slice(1);
        })
        .join("-"),
    )
    .join(" ");
}

export function hhmm(minutes) {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}

const num = (value, digits = 0) => Number(value).toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const lira = (value) => num(value, 2) + " TL";

function trDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" });
}
const isoDay = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
};

// ---------- başlık ve açıklama sınırları ----------

// Arama sonucunda kesilmeden görünen yaklaşık uzunluklar (karakter).
export const TITLE_MAX = 60;
export const DESC_MAX = 160;
const charLen = (text) => [...text].length;

/** Metni sözcük sınırında kısaltır; kısaltıldıysa sonuna "…" koyar. */
/** Kapalı hat bandı (shared/lineClosures.js); hat açıksa boş. */
function closureBanner(closure) {
  if (!closure) return "";
  return `<p class="uyari" role="note"><b>Hat kapalı.</b> ${esc(closureText(closure, "tr"))} <span class="not">Kaynak: ${esc(closure.kaynak)}.</span></p>`;
}

/** Kapalı hatta sitemap lastmod'u kapanış gününden eski kalmaz (arama motoru sayfayı yeniden tarar). */
function closureLastmod(iso, closure) {
  return closure && (!iso || closure.baslangic > iso) ? closure.baslangic : iso;
}

export function clip(text, max) {
  const chars = [...text];
  if (chars.length <= max) return text;
  const cut = chars.slice(0, max - 1).join("");
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:/|–-]+$/u, "") + "…";
}

/** Sınıra sığan ilk adayı döndürür; hiçbiri sığmazsa sonuncuyu kısaltır. */
export function fit(max, candidates) {
  const list = [candidates].flat().filter(Boolean);
  return list.find((c) => charLen(c) <= max) ?? clip(list.at(-1), max);
}

// ---------- sefer saati yardımcıları ----------

/** İETT hizmet günü 04:00'te başlar: daha erken kalkışlar önceki günün son seferleridir. */
export const SERVICE_DAY_START = 4 * 60;

/**
 * "390,580,1430,5" → hizmet günü sırasında dakikalar. Gece yarısından sonraki seferler (04:00
 * öncesi) +1440 ile sona dizilir; hhmm() saati yine 00:05 yazar. Veri yoksa boş dizi.
 */
export function parseTimes(csv) {
  if (csv == null) return [];
  return String(csv)
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .map(Number)
    .filter(Number.isFinite)
    .map((x) => (x < SERVICE_DAY_START ? x + 1440 : x))
    .sort((a, b) => a - b);
}

/** Sefer aralığı (dakika): ardışık kalkışlar arasındaki farkların ortancası. */
export function medianHeadway(times) {
  if (times.length < 3) return null;
  const gaps = [];
  for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

function hourTable(times) {
  const byHour = new Map();
  for (const t of times) {
    const h = Math.floor(t / 60) % 24;
    if (!byHour.has(h)) byHour.set(h, []);
    byHour.get(h).push(String(t % 60).padStart(2, "0"));
  }
  const rows = [...byHour].map(([h, mins]) => `<tr><th scope="row">${String(h).padStart(2, "0")}</th><td>${mins.join(" ")}</td></tr>`);
  return `<table class="saat"><thead><tr><th scope="col">Saat</th><th scope="col">Dakika</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

// ---------- sayfa iskeleti ----------

/** H1'in altındaki kısa bağımsızlık notu: başlıktaki kurum adı resmî sayfa izlenimi vermesin. */
export const INDEPENDENT_NOTE =
  'Bağımsız ulaşım rehberi: İBB, İETT, Metro İstanbul, Şehir Hatları veya Marmaray/TCDD\'nin resmî sitesi değildir; saatler bilgilendirme amaçlıdır, resmî kaynak esastır. <a href="/kullanim-sartlari/">Ayrıntı</a>';

const SECTIONS = [
  ["/otobus/", "Otobüs"],
  ["/metrobus/", "Metrobüs"],
  ["/metro/", "Metro"],
  ["/vapur/", "Vapur"],
  ["/ucretler/", "Ücretler"],
];

/** Üst menü; bulunulan bölüm aria-current ile vurgulanır (alt sayfalarda "true", bölüm sayfasında "page"). */
export function sectionNav(pathName = "") {
  return SECTIONS.map(([href, label]) => {
    const current = pathName === href ? ` aria-current="page"` : pathName.startsWith(href) ? ` aria-current="true"` : "";
    return `<a href="${href}"${current}>${label}</a>`;
  }).join("");
}

function page({ pathName, title: titles, description: descriptions, h1, crumbs, body, modified, schema = [], titleMax = TITLE_MAX }) {
  const url = ORIGIN + pathName;
  const title = fit(titleMax, titles);
  const description = fit(DESC_MAX, descriptions);
  const crumbList = [{ name: SITE, path: "/" }, ...crumbs];
  const graph = [
    {
      "@type": "WebPage",
      "@id": url + "#page",
      url,
      name: title,
      description,
      inLanguage: "tr-TR",
      isPartOf: { "@id": ORIGIN + "/#website" },
      ...(modified ? { dateModified: modified } : {}),
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: crumbList.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: ORIGIN + c.path })),
    },
    ...schema,
  ];
  const nav = crumbList
    .map((c, i) =>
      i === crumbList.length - 1 ? `<span aria-current="page">${esc(c.name)}</span>` : `<a href="${c.path}">${esc(c.name)}</a>`,
    )
    .join(" › ");
  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${url}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${SITE}">
  <meta property="og:locale" content="tr_TR">
  <meta property="og:url" content="${url}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${ORIGIN}/og-image.png">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="theme-color" content="#ffffff">
  <link rel="icon" type="image/png" href="/icons/favicon.png">
  <link rel="stylesheet" href="/sayfa.css">
  <script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c")}</script>
</head>
<body>
  <header class="ust"><a class="marka" href="/">${SITE}</a><nav aria-label="Bölümler">${sectionNav(pathName)}</nav></header>
  <main>
    <nav class="iz" aria-label="Konum">${nav}</nav>
    <h1>${esc(h1)}</h1>
    <p class="bagimsiz">${INDEPENDENT_NOTE}</p>
${body}
  </main>
  <footer class="alt"><a href="/">Canlı harita ve rota</a> · <a href="/otobus/">Otobüs hatları</a> · <a href="/metrobus/">Metrobüs durakları</a> · <a href="/metro/">Metro ve tramvay</a> · <a href="/metro/harita/">Raylı sistem haritası</a> · <a href="/vapur/">Vapur saatleri</a> · <a href="/ucretler/">Ücretler</a> · <a href="/hakkinda/">Hakkında</a> · <a href="/kaynaklar/">Veri kaynakları ve atıf</a> · <a href="/gizlilik/">Gizlilik</a> · <a href="/kullanim-sartlari/">Kullanım şartları</a> · <a href="/kaynaklar/lisans-metinleri/">Açık kaynak lisansları</a><p>${esc(OFFICIAL_DISCLAIMER.tr)} İBB Açık Veri Portalı: “Atıf 4.0 Uluslararası (CC BY 4.0) kapsamında lisanslanan kamu sektörü bilgilerini içerir.”</p></footer>
</body>
</html>
`;
}

const CSS = `:root{color-scheme:light dark;--bg:#fff;--ink:#1f1f1f;--soft:#5f6368;--line:#e3e3e3;--link:#0b57d0;--card:#f6f8fc}
@media (prefers-color-scheme:dark){:root{--bg:#131314;--ink:#e3e3e3;--soft:#a8abb0;--line:#2d2e30;--link:#a8c7fa;--card:#1e1f20}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--link)}
.ust{display:flex;flex-wrap:wrap;gap:8px 20px;align-items:center;max-width:880px;margin:0 auto;padding:14px 20px;border-bottom:1px solid var(--line)}
.ust .marka{font-weight:700;color:var(--ink);text-decoration:none;margin-right:auto}
.ust nav{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:15px}
.ust nav a{display:inline-block;padding:10px 0;text-decoration:none;border-bottom:2px solid transparent}
.ust nav a:hover{text-decoration:underline}
.ust nav a[aria-current]{color:var(--ink);font-weight:700;border-bottom-color:var(--link)}
.bagimsiz{margin:-4px 0 14px;font-size:14px;color:var(--soft)}
main{max-width:880px;margin:0 auto;padding:20px 20px 48px}
.iz{font-size:14px;color:var(--soft);margin-bottom:16px}
h1{font-size:28px;line-height:1.25;margin:0 0 12px;letter-spacing:-.01em}
h2{font-size:21px;margin:36px 0 10px}
h3{font-size:17px;margin:22px 0 8px}
.ozet{font-size:17px}
.not{color:var(--soft);font-size:14px}
.uyari{margin:12px 0;padding:12px 16px;border-left:4px solid #c5221f;background:var(--card)}
.cta{display:inline-block;margin:8px 0 4px;padding:12px 20px;border-radius:999px;background:var(--link);color:var(--bg);text-decoration:none;font-weight:600}
dl.bilgi{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:18px 0}
dl.bilgi div{background:var(--card);border-radius:10px;padding:10px 12px}
dl.bilgi dt{font-size:13px;color:var(--soft)}
dl.bilgi dd{margin:0;font-weight:600}
table{width:100%;border-collapse:collapse;font-size:15px}
th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th.num,td.num{text-align:right;font-variant-numeric:tabular-nums}
td.num{white-space:nowrap}
td.guz{min-width:7em}
@media (max-width:480px){table{font-size:14px}th,td{padding:7px 5px}}
tbody tr:hover{background:var(--card)}
thead th{color:var(--soft);font-weight:600}
table.saat th[scope=row]{width:64px;font-variant-numeric:tabular-nums}
table.saat td{font-variant-numeric:tabular-nums;word-spacing:.35em}
.kaydir{overflow-x:auto}
ol.durak{columns:2 260px;padding-left:28px;margin:8px 0}
ol.durak li{break-inside:avoid;padding:2px 0}
ul.hatlar{list-style:none;padding:0;margin:8px 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:2px 16px}
ul.hatlar a{display:block;padding:9px 0;text-decoration:none}
ul.hatlar b{display:inline-block;min-width:52px;color:var(--ink)}
.harf{display:flex;flex-wrap:wrap;gap:6px;margin:14px 0}
.harf a{min-width:44px;min-height:44px;display:grid;place-items:center;background:var(--card);border-radius:8px;text-decoration:none;font-weight:600}
.alt{max-width:880px;margin:0 auto;padding:18px 20px 40px;border-top:1px solid var(--line);font-size:14px;color:var(--soft);line-height:2}
.alt p{margin:8px 0 0;line-height:1.5}
.sema-kutu{margin:18px 0;overflow-x:auto}
.sema{display:block;width:100%;min-width:640px;height:auto;background:var(--card);border-radius:12px}
.sema .su{fill:#cfe3f5;stroke:none}.sema .su-serit{stroke:#cfe3f5}
.sema .istasyon{fill:var(--bg);stroke:var(--ink);stroke-width:1.2}.sema .aktarma{fill:var(--bg);stroke:var(--ink);stroke-width:2.2}
.sema .etiket{font:600 15px system-ui,sans-serif;fill:var(--ink);paint-order:stroke;stroke:var(--card);stroke-width:4px}
@media (prefers-color-scheme:dark){.sema .su{fill:#1d3347}.sema .su-serit{stroke:#1d3347}}
ul.renkli .renk{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:8px;vertical-align:-1px}
`;

// ---------- otobüs ----------

const DAYS = [
  ["I", "Hafta içi"],
  ["C", "Cumartesi"],
  ["P", "Pazar"],
];

export function buildBusModel(ag, hatListesi, sefer) {
  const meta = new Map(hatListesi.map((h) => [h.kod, h]));
  const stopName = (id) => titleCase(ag.duraklar[id]?.[2] ?? "");
  const lines = Object.values(ag.hatlar)
    .map((h) => {
      const info = meta.get(h.kod) ?? {};
      const dirs = ["G", "D"]
        .filter((y) => h.yon?.[y]?.length > 1)
        .map((y) => {
          const stops = h.yon[y].map(stopName).filter(Boolean);
          const days = DAYS.map(([key, label]) => ({ key, label, times: parseTimes(sefer.hatlar?.[h.kod]?.[y]?.[key]) })).filter(
            (d) => d.times.length,
          );
          return { key: y, ids: h.yon[y], stops, from: stops[0], to: stops.at(-1), days };
        });
      return {
        kod: h.kod,
        slug: slugify(h.kod),
        mb: Boolean(h.mb),
        ad: info.ad ? titleCase(info.ad) : "",
        tarife: info.tarife ?? "",
        km: info.km,
        dk: info.dk,
        dirs,
      };
    })
    .filter((l) => l.dirs.length && l.slug);

  const slugs = new Set();
  for (const l of lines) {
    if (slugs.has(l.slug)) throw new Error(`Aynı adres iki hatta düşüyor: ${l.slug}`);
    slugs.add(l.slug);
  }

  // Ortak durak sayısına göre ilgili hatlar.
  const byStop = new Map();
  for (const l of lines) {
    for (const id of new Set(l.dirs.flatMap((d) => d.ids))) {
      if (!byStop.has(id)) byStop.set(id, []);
      byStop.get(id).push(l);
    }
  }
  for (const l of lines) {
    const counts = new Map();
    for (const id of new Set(l.dirs.flatMap((d) => d.ids))) {
      for (const other of byStop.get(id)) if (other !== l) counts.set(other, (counts.get(other) ?? 0) + 1);
    }
    l.related = [...counts]
      .filter(([, n]) => n >= 3)
      .sort((a, b) => b[1] - a[1] || a[0].kod.localeCompare(b[0].kod, "tr", { numeric: true }))
      .slice(0, 10)
      .map(([other, n]) => ({ line: other, shared: n }));
  }
  lines.sort((a, b) => a.kod.localeCompare(b.kod, "tr", { numeric: true }));
  return lines;
}

const lineLabel = (l) => l.ad || `${l.dirs[0].from} - ${l.dirs[0].to}`;

// Kısaltılan uç adının sonunda kalırsa anlamsızlaşan bağlaçlar ve ayraçlar.
const DANGLING = /^(?:-|–|\/|&|ve|,)$/u;

/** Hattın iki ucu: İETT hat adı tam iki parçaysa o, değilse ilk yönün ilk ve son durağı. */
function lineEnds(l) {
  const parts = (l.ad || "").split(/\s+-\s+/);
  return parts.length === 2 && parts.every(Boolean) ? parts : [l.dirs[0].from, l.dirs[0].to];
}

/**
 * Hat sayfası başlığı: "<kod> Otobüs Saatleri: <ilk uç> – <son uç>", en çok TITLE_MAX karakter.
 * Sığmazsa önce "/" sonrası (ikinci ad) atılır, sonra uç adları sondan sözcük sözcük kısaltılır;
 * sözcük ortasında kesilmez, "…" eklenmez. Kod her başlıkta olduğundan başlıklar tekildir.
 */
export function busTitle(l) {
  const head = `${l.kod} ${l.mb ? "Metrobüs" : "Otobüs"} Saatleri`;
  const fits = (t) => charLen(t) <= TITLE_MAX;
  const [a, b] = lineEnds(l);
  const full = [`${head} ve Durakları: ${a} – ${b}`, `${head}: ${a} – ${b}`].find(fits);
  if (full) return full;
  const words = (s) => s.split(" / ")[0].trim().split(/\s+/);
  const wa = words(a);
  const wb = words(b);
  const join = (w) => {
    const out = [...w];
    while (out.length > 1 && DANGLING.test(out.at(-1))) out.pop();
    return out.join(" ").replace(/[,;:/-]+$/u, "");
  };
  const make = () => `${head}: ${join(wa)} – ${join(wb)}`;
  while (!fits(make()) && (wa.length > 1 || wb.length > 1)) {
    const longerB = charLen(join(wb)) >= charLen(join(wa));
    if (wb.length > 1 && (longerB || wa.length === 1)) wb.pop();
    else wa.pop();
  }
  if (fits(make())) return make();
  return fits(`${head}: ${join(wa)}`) ? `${head}: ${join(wa)}` : head;
}

function busLinePage(l, ctx) {
  const tur = l.mb ? "metrobüs" : "otobüs";
  const closure = lineClosure(l.kod, ctx.now);
  const main = l.dirs[0];
  const weekday = main.days.find((d) => d.key === "I") ?? main.days[0];
  const hasTimes = l.dirs.some((d) => d.days.length);

  const sentences = [`${l.kod} ${tur} hattı ${main.from} ile ${main.to} arasında çalışır.`];
  sentences.push(`Bu yönde ${main.stops.length} durak var.`);
  if (l.km && l.dk) sentences.push(`İETT verisine göre hat uzunluğu ${num(l.km, 1)} km, sefer süresi ${num(l.dk)} dakika.`);
  if (weekday) {
    const head = medianHeadway(weekday.times);
    sentences.push(
      `${weekday.label} ${main.from} durağından ilk sefer ${hhmm(weekday.times[0])}, son sefer ${hhmm(weekday.times.at(-1))}; günde ${weekday.times.length} sefer` +
        (head ? `, seferler çoğunlukla ${head} dakikada bir.` : "."),
    );
  }

  const info = [
    ["Hat", l.kod],
    ["Durak", l.dirs.map((d) => d.stops.length).join(" / ")],
    l.km ? ["Uzunluk", `${num(l.km, 1)} km`] : null,
    l.dk ? ["Sefer süresi", `${num(l.dk)} dk`] : null,
    l.tarife ? ["Tarife", titleCase(l.tarife)] : null,
  ].filter(Boolean);

  const timetable = l.dirs
    .filter((d) => d.days.length)
    .map(
      (d) =>
        `<h3>${esc(d.from)} → ${esc(d.to)}</h3>` +
        d.days
          .map((day) => {
            const head = medianHeadway(day.times);
            return `<h4>${day.label}: ${hhmm(day.times[0])} – ${hhmm(day.times.at(-1))}, ${day.times.length} sefer${head ? `, ${head} dk arayla` : ""}</h4>${hourTable(day.times)}`;
          })
          .join(""),
    )
    .join("");

  const stops = l.dirs
    .map(
      (d) =>
        `<h3>${esc(d.from)} → ${esc(d.to)} (${d.stops.length} durak)</h3><ol class="durak">${d.stops.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>`,
    )
    .join("");

  const fare =
    l.tarife === "TEK BİLETLİ" && ctx.tarife?.standart?.dogrulandi
      ? `<p>${l.kod} tek biletli bir hattır: İstanbulkart ile tam ${lira(ctx.tarife.standart.tam)}, öğrenci ${lira(ctx.tarife.standart.ogrenci)}. Aktarma indirimleri ve diğer kart türleri için <a href="/ucretler/">ücretler</a> sayfasına bak.</p>`
      : l.mb
        ? `<p>Metrobüste ücret gidilen durak sayısına göre değişir; kademeler <a href="/ucretler/">ücretler</a> sayfasında.</p>`
        : "";

  const related = l.related.length
    ? `<h2>Aynı duraklardan geçen hatlar</h2><ul class="hatlar">${l.related.map((r) => `<li><a href="/otobus/${r.line.slug}/"><b>${esc(r.line.kod)}</b> ${esc(lineLabel(r.line))} <span class="not">(${r.shared} ortak durak)</span></a></li>`).join("")}</ul>`
    : "";

  if (closure) sentences.unshift(`${l.kod} şu anda kapalı; aşağıdaki saatler normal işletme tarifesidir.`);
  const body = `${closureBanner(closure)}
    <p class="ozet">${esc(sentences.join(" "))}</p>
    <a class="cta" href="/#hat=${encodeURIComponent(l.kod)}">${esc(l.kod)} şimdi nerede? Canlı haritada aç</a>
    <dl class="bilgi">${info.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
    ${fare}
    <h2>${esc(l.kod)} sefer saatleri</h2>
    ${hasTimes ? `<p class="not">Kalkış saatleri hattın ilk durağına göredir. Kaynak: İETT planlanan sefer saatleri, ${ctx.seferTarih} tarihinde alındı. Trafik ve sefer iptalleri için canlı haritaya bak.</p>${timetable}` : `<p>Bu hat için İETT'nin yayımladığı planlı sefer saati verisi yok. Araçların anlık konumu <a href="/#hat=${encodeURIComponent(l.kod)}">canlı haritada</a> görünür.</p>`}
    <h2>${esc(l.kod)} durakları</h2>
    ${stops}
    ${related}`;

  const range = weekday ? ` İlk sefer ${hhmm(weekday.times[0])}, son sefer ${hhmm(weekday.times.at(-1))}.` : "";
  const label = lineLabel(l);
  const stopCount = `${main.stops.length} durak`;
  return page({
    pathName: `/otobus/${l.slug}/`,
    title: busTitle(l),
    description: [
      ...(closure ? [`${l.kod} ${label} hattı şu anda kapalı (bakım, ${trDate(closure.baslangic)} tarihinden beri). ${stopCount}, normal işletme sefer saatleri.`, `${l.kod} hattı şu anda kapalı (bakım). ${stopCount}, normal işletme sefer saatleri.`] : []),
      `${l.kod} ${label} ${tur} hattı: ${stopCount}${hasTimes ? ", hafta içi, cumartesi ve pazar sefer saatleri" : ""}.${range} Canlı araç konumu.`,
      `${l.kod} ${label} ${tur} hattı: ${stopCount}${hasTimes ? ", sefer saatleri" : ""}.${range} Canlı araç konumu.`,
      `${l.kod} ${tur} hattı: ${stopCount}${hasTimes ? ", sefer saatleri" : ""}.${range} Canlı araç konumu.`,
    ],
    h1: `${l.kod} ${lineLabel(l)} sefer saatleri ve durakları`,
    crumbs: [
      { name: "Otobüs hatları", path: "/otobus/" },
      { name: l.kod, path: `/otobus/${l.slug}/` },
    ],
    modified: closureLastmod(ctx.seferIso, closure),
    body,
  });
}

function busHubPage(lines, ctx) {
  const groups = new Map();
  for (const l of lines) {
    const key = /^\d/.test(l.kod) ? l.kod.match(/^\d/)[0] : l.kod.charAt(0).toLocaleUpperCase("tr");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(l);
  }
  const keys = [...groups.keys()];
  const mb = lines.filter((l) => l.mb);
  const item = (l) => `<li><a href="/otobus/${l.slug}/"><b>${esc(l.kod)}</b> ${esc(lineLabel(l))}</a></li>`;
  const body = `    <p class="ozet">İETT'nin ${lines.length} otobüs ve metrobüs hattı. Her hattın sayfasında iki yöndeki durak sırası ile hafta içi, cumartesi ve pazar kalkış saatleri var; araçların anlık konumu canlı haritada.</p>
    <p class="not">Sefer saatleri ${ctx.seferTarih} tarihinde İETT'den alındı.</p>
    <a class="cta" href="/#tab=otobus">Canlı haritada hat ara</a>
    <nav class="harf" aria-label="Hat koduna göre">${keys.map((k) => `<a href="#g-${slugify(k)}">${esc(k)}</a>`).join("")}</nav>
    <h2 id="metrobus">Metrobüs hatları</h2>
    <p>Beylikdüzü – Söğütlüçeşme durak sırası ve hangi metrobüsün hangi durakta durduğu <a href="/metrobus/">metrobüs durakları</a> sayfasında.</p>
    <ul class="hatlar">${mb.map(item).join("")}</ul>
    ${keys.map((k) => `<h2 id="g-${slugify(k)}">${esc(k)} ile başlayan hatlar</h2><ul class="hatlar">${groups.get(k).map(item).join("")}</ul>`).join("\n    ")}`;
  return page({
    pathName: "/otobus/",
    title: `İETT Otobüs Saatleri ve Durakları: ${lines.length} Hat`,
    description: `İstanbul'daki ${lines.length} İETT otobüs ve metrobüs hattının sefer saatleri, durak listeleri ve canlı araç konumları. Hat koduna göre dizin.`,
    h1: "İETT otobüs hatları ve sefer saatleri",
    crumbs: [{ name: "Otobüs hatları", path: "/otobus/" }],
    modified: ctx.seferIso,
    body,
  });
}

// ---------- raylı sistem ----------

const RAIL_KIND = { metro: "metro", tram: "tramvay", fun: "füniküler", tf: "teleferik", marmaray: "banliyö treni" };

export function buildRailModel(metro) {
  const lines = metro.hatlar.map((h) => ({
    kod: h.ad,
    slug: slugify(h.ad),
    uzun: h.uzun,
    tur: RAIL_KIND[h.tur] ?? "raylı sistem",
    ilk: h.ilk,
    son: h.son,
    operator: h.operator,
    appId: h.id,
    stations: metro.istasyonlar.filter((s) => s.hatId === h.id).sort((a, b) => a.sira - b.sira),
  }));
  for (const e of metro.ekHatlar ?? []) {
    // Sefer saati doğrulanmamış hatlar (M11, T6, F2, F3) için sayfa üretilmez.
    if (!e.timetableVerified || !e.istasyonlar?.length) continue;
    lines.push({
      kod: e.ad === "MR" ? "Marmaray" : e.ad,
      slug: e.ad === "MR" ? "marmaray" : slugify(e.ad),
      uzun: e.uzun,
      tur: RAIL_KIND[e.tur] ?? "raylı sistem",
      ilk: e.ilk,
      son: e.son,
      operator: e.operator,
      appId: e.id,
      stations: [...e.istasyonlar].sort((a, b) => a.sira - b.sira),
    });
  }
  const byName = new Map();
  for (const l of lines) {
    for (const s of l.stations) {
      const key = slugify(s.ad);
      if (!byName.has(key)) byName.set(key, new Set());
      byName.get(key).add(l);
    }
  }
  for (const l of lines) {
    for (const s of l.stations) s.transfers = [...byName.get(slugify(s.ad))].filter((o) => o !== l);
  }
  return lines.filter((l) => l.stations.length > 1);
}

/** Hattın tam adı; ad zaten kodla başlıyorsa (Marmaray) kod tekrarlanmaz. */
export function railFullName(l) {
  return l.uzun.startsWith(l.kod) ? l.uzun : `${l.kod} ${l.uzun}`;
}

/** Özet cümlesindeki ad: "M2 (Yenikapı – Hacıosman …)" ya da kod tekrarı olmadan "Marmaray (…)". */
/** Güzergâh adı, baştaki hat kodu olmadan (kod yanında ayrıca yazıldığında). */
const railRoute = (l) => (l.uzun.startsWith(l.kod) ? l.uzun.slice(l.kod.length).trim() : l.uzun);

const railLeadName = (l) => (l.uzun.startsWith(l.kod) ? l.uzun : `${l.kod} (${l.uzun})`);

function railLinePage(l, ctx) {
  const closure = lineClosure(l.kod, ctx.now);
  const first = l.stations[0].ad;
  const last = l.stations.at(-1).ad;
  const totalMin = l.stations.at(-1).dk;
  const hasAccess = l.stations.some((s) => s.detay);
  const rows = l.stations
    .map((s) => {
      const tr = s.transfers.map((o) => `<a href="/metro/${o.slug}/">${esc(o.kod)}</a>`).join(", ");
      const d = s.detay;
      return `<tr><td>${s.sira}</td><th scope="row">${esc(s.ad)}</th><td>${tr || "–"}</td>${hasAccess ? `<td>${d?.asansor ?? "–"}</td><td>${d?.yuruyen ?? "–"}</td><td>${d ? (d.wc ? "Var" : "Yok") : "–"}</td>` : `<td>${s.dk != null ? num(s.dk) + " dk" : "–"}</td>`}</tr>`;
    })
    .join("");
  const transferCount = l.stations.filter((s) => s.transfers.length).length;
  const ozet = closure
    ? `${railLeadName(l)} ${first} ile ${last} arasında ${l.stations.length} istasyonlu bir ${l.tur} hattıdır ve şu anda kapalıdır. Normal işletmede ilk sefer ${l.ilk}, son sefer ${l.son}.`
    : `${railLeadName(l)} ${first} ile ${last} arasında ${l.stations.length} istasyonla çalışan bir ${l.tur} hattıdır. İlk sefer ${l.ilk}, son sefer ${l.son}.`;
  const body = `${closureBanner(closure)}
    <p class="ozet">${esc(ozet)}${totalMin ? esc(` ${first} – ${last} arası yaklaşık ${num(totalMin)} dakika sürer.`) : ""}</p>
    <a class="cta" href="/#tab=rayli">İstasyondaki sıradaki seferleri gör</a>
    <dl class="bilgi"><div><dt>Hat</dt><dd>${esc(l.kod)}</dd></div>${closure ? `<div><dt>Durum</dt><dd>Kapalı (${esc(trDate(closure.baslangic))} tarihinden beri)</dd></div>` : ""}<div><dt>İstasyon</dt><dd>${l.stations.length}</dd></div><div><dt>İlk sefer</dt><dd>${esc(l.ilk)}</dd></div><div><dt>Son sefer</dt><dd>${esc(l.son)}</dd></div><div><dt>Aktarma istasyonu</dt><dd>${transferCount}</dd></div><div><dt>İşletmeci</dt><dd>${esc(l.operator)}</dd></div></dl>
    <h2>${esc(l.kod)} istasyonları</h2>
    <div class="kaydir"><table><thead><tr><th scope="col">#</th><th scope="col">İstasyon</th><th scope="col">Aktarma</th>${hasAccess ? `<th scope="col">Asansör</th><th scope="col">Yürüyen merdiven</th><th scope="col">WC</th>` : `<th scope="col">${esc(first)}'den süre</th>`}</tr></thead><tbody>${rows}</tbody></table></div>
    <p class="not">Kaynak: ${esc(l.operator)}${ctx.metroTarih ? `, ${ctx.metroTarih} tarihinde doğrulandı` : ""}. İlk ve son sefer saatleri hattın işletme saatleridir; istasyona göre birkaç dakika değişir.</p>
    <h2>Diğer raylı sistem hatları</h2>
    <ul class="hatlar">${ctx.rail
      .filter((o) => o !== l)
      .map((o) => `<li><a href="/metro/${o.slug}/"><b>${esc(o.kod)}</b> ${esc(railRoute(o))}</a></li>`)
      .join("")}</ul>`;
  return page({
    pathName: `/metro/${l.slug}/`,
    // Marmaray başlığı arama ifadesiyle ("Marmaray saatleri") başlar; istenen biçim 60 karakteri
    // birkaç karakter aşar, o yüzden bu sayfada sınır 70.
    ...(l.slug === "marmaray" ? { titleMax: 70 } : {}),
    title: [
      ...(l.slug === "marmaray" ? [`Marmaray Saatleri ${ctx.metroYil}: ${first} – ${last} Sefer Saatleri ve Durakları`] : []),
      `${l.kod} Durakları ve Sefer Saatleri: ${first} – ${last}`,
      `${l.kod} Sefer Saatleri: ${first} – ${last}`,
      `${l.kod}: ${first} – ${last}`,
    ],
    description: [
      ...(closure ? [`${railFullName(l)} şu anda kapalı (bakım, ${trDate(closure.baslangic)} tarihinden beri). ${l.stations.length} istasyon, aktarmalar ve normal işletme saatleri.`, `${l.kod} şu anda kapalı (bakım). ${l.stations.length} istasyon, aktarmalar ve normal işletme saatleri.`] : []),
      `${railFullName(l)}: ${l.stations.length} istasyon, ilk sefer ${l.ilk}, son sefer ${l.son}. İstasyon sırası, aktarmalar${hasAccess ? ", asansör ve yürüyen merdiven bilgisi" : " ve istasyonlar arası süre"}.`,
      `${railFullName(l)}: ${l.stations.length} istasyon, ilk sefer ${l.ilk}, son sefer ${l.son}. İstasyon sırası ve aktarmalar.`,
      `${l.kod}: ${l.stations.length} istasyon, ilk sefer ${l.ilk}, son sefer ${l.son}. İstasyon sırası ve aktarmalar.`,
    ],
    h1: `${railFullName(l)}: istasyonlar ve sefer saatleri`,
    crumbs: [
      { name: "Metro ve tramvay", path: "/metro/" },
      { name: l.kod, path: `/metro/${l.slug}/` },
    ],
    modified: closureLastmod(ctx.metroIso, closure),
    body,
  });
}

function railHubPage(lines, ctx) {
  const rows = lines
    .map(
      (l) =>
        `<tr><th scope="row"><a href="/metro/${l.slug}/">${esc(l.kod)}</a></th><td class="guz">${esc(railRoute(l))}${lineClosure(l.kod, ctx.now) ? " <b>(şu anda kapalı)</b>" : ""}</td><td class="num">${l.stations.length}</td><td class="num">${esc(l.ilk)}</td><td class="num">${esc(l.son)}</td></tr>`,
    )
    .join("");
  const body = `    <p class="ozet">İstanbul'da metro, tramvay, füniküler, teleferik ve Marmaray'ı kapsayan ${lines.length} raylı sistem hattının istasyonları ile ilk ve son sefer saatleri.</p>
    <a class="cta" href="/#tab=rayli">Raylı sistem haritasını aç</a>
    <p>Tüm hatların aktarma noktalarıyla birlikte şeması: <a href="/metro/harita/">İstanbul raylı sistem haritası</a>.</p>
    <div class="kaydir"><table><thead><tr><th scope="col">Hat</th><th scope="col">Güzergâh</th><th scope="col" class="num">İstasyon</th><th scope="col" class="num">İlk sefer</th><th scope="col" class="num">Son sefer</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="not">Kaynak: Metro İstanbul ve TCDD Taşımacılık${ctx.metroTarih ? `, ${ctx.metroTarih} tarihinde doğrulandı` : ""}. M11, T6, F2 ve F3 için doğrulanmış sefer saati verisi olmadığından listede yoklar.</p>`;
  return page({
    pathName: "/metro/",
    title: "İstanbul Metro, Tramvay ve Marmaray: İlk ve Son Seferler",
    description: `İstanbul'daki ${lines.length} metro, tramvay, füniküler ve Marmaray hattının istasyon listeleri, ilk ve son sefer saatleri ve aktarma istasyonları.`,
    h1: "İstanbul metro, tramvay ve Marmaray hatları",
    crumbs: [{ name: "Metro ve tramvay", path: "/metro/" }],
    modified: closureLastmod(ctx.metroIso, ctx.railClosure),
    body,
  });
}

// ---------- vapur ----------

/**
 * Şehir Hatları adı adres için anlamsız olan hatlar: okunur ad ve adres. Eski adres
 * public/_redirects'te 301 ile yeniye gider; tarifedeki asıl ad sayfada yazılı kalır.
 */
export const FERRY_RENAMES = {
  "bogaz-dan-gelis-bogaz-a-gidis": { ad: "Eminönü - Sarıyer Boğaz Hattı", slug: "eminonu-sariyer-bogaz-hatti" },
};

export function buildFerryModel(vapur) {
  const seen = new Set();
  return vapur.hatlar
    .map((h) => {
      const ad = titleCase(
        decodeEntities(h.ad)
          .replace(/\s*-\s*/g, " - ")
          .replace(/\s+hatti$/i, "")
          .replace(/\s+HATTI$/, ""),
      );
      const rename = FERRY_RENAMES[slugify(ad)];
      let slug = rename?.slug ?? slugify(ad);
      while (seen.has(slug)) slug += "-2";
      seen.add(slug);
      const tables = (vapur.tarifeler[h.url] ?? [])
        .map((t) => ({
          baslik: decodeEntities(t.baslik),
          not: decodeEntities(t.not),
          head: (t.basliklar?.[0] ?? []).map(decodeEntities),
          rows: (t.satirlar ?? []).map((r) => r.map(decodeEntities)),
        }))
        .filter((t) => t.rows.length);
      return { ad: rename?.ad ?? ad, tarifeAdi: rename ? ad : "", slug, grup: h.grup, url: h.url, tables };
    })
    .filter((l) => l.tables.length);
}

function ferryTable(t) {
  const single = t.rows.every((r) => r.length === 1);
  const title = `<h3>${esc(t.baslik)}${t.not ? ` <span class="not">${esc(t.not)}</span>` : ""}</h3>`;
  if (single) {
    const times = t.rows.map((r) => r[0]).filter((x) => /^\d{1,2}:\d{2}/.test(x));
    return `${title}<p>${times.length} sefer: ${times.map(esc).join(" · ")}</p>`;
  }
  const head = t.head.length ? `<thead><tr>${t.head.map((c) => `<th scope="col">${esc(c)}</th>`).join("")}</tr></thead>` : "";
  return `${title}<div class="kaydir"><table>${head}<tbody>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

/** Vapur başlığı adayları; uzun adda ara iskeleler atılır (ilk – son), "…" ile kesilmez. */
function ferryTitles(ad) {
  const parts = ad.split(" - ");
  const ends = parts.length > 2 ? `${parts[0]} - ${parts.at(-1)}` : ad;
  return [`${ad} Vapur Saatleri (Şehir Hatları)`, `${ad} Vapur Saatleri`, `${ends} Vapur Saatleri (Şehir Hatları)`, `${ends} Vapur Saatleri`];
}

function ferryLinePage(l, ctx) {
  const piers = [...new Set(l.tables.flatMap((t) => t.head))].filter(Boolean);
  const sameGroup = ctx.ferry.filter((o) => o !== l && o.grup === l.grup);
  const body = `    <p class="ozet">${esc(`${l.ad} vapur hattının Şehir Hatları tarifesindeki kalkış ve varış saatleri.${l.tarifeAdi ? ` Tarifedeki adı: ${l.tarifeAdi}.` : ""}`)}${piers.length ? esc(` Uğradığı iskeleler: ${piers.join(", ")}.`) : ""}</p>
    <a class="cta" href="/#tab=vapur">Sıradaki vapuru gör</a>
    <h2>${esc(l.ad)} vapur saatleri</h2>
    ${l.tables.map(ferryTable).join("\n    ")}
    <p class="not">Kaynak: <a href="${esc(l.url)}" rel="noopener">Şehir Hatları tarifesi</a>${ctx.vapurTarih ? `, ${ctx.vapurTarih} tarihinde alındı` : ""}. Hava muhalefetinde seferler iptal edilebilir.</p>
    ${sameGroup.length ? `<h2>${esc(l.grup)} grubundaki diğer hatlar</h2><ul class="hatlar">${sameGroup.map((o) => `<li><a href="/vapur/${o.slug}/">${esc(o.ad)}</a></li>`).join("")}</ul>` : ""}`;
  return page({
    pathName: `/vapur/${l.slug}/`,
    title: ferryTitles(l.ad),
    description: [4, 3, 2, 0].map(
      (n) => `${l.ad} vapur saatleri: Şehir Hatları tarifesine göre kalkış ve varış saatleri${n && piers.length ? `, ${piers.slice(0, n).join(", ")} iskeleleri` : ""}.`,
    ),
    h1: `${l.ad} vapur saatleri`,
    crumbs: [
      { name: "Vapur saatleri", path: "/vapur/" },
      { name: l.ad, path: `/vapur/${l.slug}/` },
    ],
    modified: ctx.vapurIso,
    body,
  });
}

function ferryHubPage(lines, ctx) {
  const groups = [...new Set(lines.map((l) => l.grup))];
  const body = `    <p class="ozet">Şehir Hatları'nın ${lines.length} vapur hattının kalkış ve varış saatleri: İstanbul içi, Boğaz ve Adalar hatları.</p>
    <a class="cta" href="/#tab=vapur">Sıradaki vapuru gör</a>
    ${groups
      .map(
        (g) =>
          `<h2>${esc(g)} hatları</h2><ul class="hatlar">${lines
            .filter((l) => l.grup === g)
            .map((l) => `<li><a href="/vapur/${l.slug}/">${esc(l.ad)}</a></li>`)
            .join("")}</ul>`,
      )
      .join("\n    ")}
    <p class="not">Kaynak: Şehir Hatları${ctx.vapurTarih ? `, ${ctx.vapurTarih} tarihinde alındı` : ""}. Vapur ücretleri <a href="/ucretler/">ücretler</a> sayfasında.</p>`;
  return page({
    pathName: "/vapur/",
    title: "İstanbul Vapur Saatleri: Şehir Hatları Tarifeleri",
    description: `Şehir Hatları'nın ${lines.length} vapur hattının sefer saatleri: Kadıköy, Karaköy, Eminönü, Beşiktaş, Üsküdar, Boğaz ve Adalar hatları.`,
    h1: "İstanbul vapur saatleri",
    crumbs: [{ name: "Vapur saatleri", path: "/vapur/" }],
    modified: ctx.vapurIso,
    body,
  });
}

// ---------- ücretler ----------

function farePage(t) {
  const cols = [
    ["tam", "Tam"],
    ["ogrenci", "Öğrenci"],
    ["sosyal", "Sosyal"],
  ];
  const head = (first) =>
    `<thead><tr><th scope="col">${first}</th>${cols.map(([, label]) => `<th scope="col" class="num">${label}</th>`).join("")}</tr></thead>`;
  const cells = (row) => cols.map(([key]) => `<td class="num">${row[key] != null ? lira(row[key]) : "–"}</td>`).join("");
  const parts = [];
  if (t.standart?.dogrulandi) {
    const aktarma = t.aktarma?.dogrulandi
      ? t.aktarma.standart.map((a) => `<tr><th scope="row">${a.sira}. aktarma</th>${cells(a)}</tr>`).join("")
      : "";
    parts.push(`<h2>Otobüs, metro ve tramvay</h2>
    <div class="kaydir"><table>${head("Geçiş")}<tbody><tr><th scope="row">İlk biniş</th>${cells(t.standart)}</tr>${aktarma}</tbody></table></div>
    ${t.aktarma?.dogrulandi ? `<p class="not">Aktarma indirimi ilk binişten sonraki ${t.aktarma.sureDk} dakika içinde ve en çok ${t.aktarma.maxAktarma} aktarma için geçerlidir; kişiselleştirilmiş İstanbulkart gerekir.</p>` : ""}`);
  }
  if (t.metrobus?.dogrulandi) {
    parts.push(`<h2>Metrobüs</h2>
    <div class="kaydir"><table>${head("Gidilen durak")}<tbody>${t.metrobus.kademeler.map((k) => `<tr><th scope="row">${k.minDurak === k.maxDurak ? k.minDurak : k.maxDurak >= 99 ? `${k.minDurak} ve üzeri` : `${k.minDurak} – ${k.maxDurak}`}</th>${cells(k)}</tr>`).join("")}</tbody></table></div>
    <p class="not">Binişte en uzun mesafe ücreti alınır; inilen durakta kart iade cihazına okutulunca fark ${t.metrobus.iadeSuresiDk} dakika içinde geri yüklenir.</p>`);
  }
  if (t.vapur?.dogrulandi && t.vapur.hatlar?.length) {
    parts.push(`<h2>Vapur (Şehir Hatları)</h2>
    <div class="kaydir"><table>${head("Hat")}<tbody>${t.vapur.hatlar.map((h) => `<tr><th scope="row">${esc(titleCase(h.ad))}</th>${cells(h)}</tr>`).join("")}</tbody></table></div>`);
  }
  if (t.abonman?.dogrulandi) {
    parts.push(`<h2>Aylık abonman (Mavi Kart)</h2>
    <div class="kaydir"><table><thead><tr><th scope="col">Kart</th><th scope="col">Aylık ücret</th><th scope="col">Geçiş hakkı</th></tr></thead><tbody>${Object.values(
      t.abonman.aylik,
    )
      .filter((a) => a.dogrulandi)
      .map((a) => `<tr><th scope="row">${esc(a.ad)}</th><td>${lira(a.ucret)}</td><td>${a.gecis ?? "–"}</td></tr>`)
      .join("")}</tbody></table></div>`);
  }
  if (t.elektronikBilet?.dogrulandi) {
    const e = t.elektronikBilet;
    const rows = [
      ["1 geçiş", e.tek],
      ["2 geçiş", e.iki],
      ["3 geçiş", e.uc],
      ["5 geçiş", e.bes],
      ["10 geçiş", e.on],
    ].filter(([, v]) => v != null);
    parts.push(`<h2>Elektronik bilet (sınırlı kullanımlık)</h2>
    <div class="kaydir"><table><thead><tr><th scope="col">Bilet</th><th scope="col">Ücret</th></tr></thead><tbody>${rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${lira(v)}</td></tr>`).join("")}</tbody></table></div>`);
  }
  const yururluk = trDate(t.meta.yururlukTarihi);
  const dogrulama = trDate(t.meta.dogrulamaTarihi);
  const body = `    <p class="ozet">${esc(`İstanbul'da toplu taşıma ücretleri ${yururluk} tarihinden beri geçerli tarifeye göre: İstanbulkart ile tam biniş ${lira(t.standart.tam)}, öğrenci ${lira(t.standart.ogrenci)}.`)}</p>
    <p class="not">Tarife ${dogrulama} tarihinde resmi kaynaklardan doğrulandı (UKOME kararı ${esc(t.meta.kararNo)}). Marmaray ücretleri doğrulanamadığı için bu sayfada yer almıyor.</p>
    ${parts.join("\n    ")}
    <h2>Kaynaklar</h2>
    <ul>${t.meta.kaynaklar
      .filter((k) => k.dogrulandi)
      .map((k) => `<li><a href="${esc(k.url)}" rel="noopener">${esc(k.ad)}</a></li>`)
      .join("")}</ul>`;
  return page({
    pathName: "/ucretler/",
    title: `İstanbulkart Ücretleri ${new Date(t.meta.yururlukTarihi).getFullYear()}: Otobüs, Metro, Metrobüs, Vapur`,
    description: `İstanbul toplu taşıma ücretleri: İstanbulkart tam ${lira(t.standart.tam)}, öğrenci ${lira(t.standart.ogrenci)}. Aktarma, metrobüs kademeleri, vapur ve Mavi Kart abonman fiyatları.`,
    h1: "İstanbulkart ve toplu taşıma ücretleri",
    crumbs: [{ name: "Ücretler", path: "/ucretler/" }],
    modified: isoDay(t.meta.dogrulamaTarihi),
    body,
  });
}

// ---------- metrobüs ----------

/** Koridorun tamamını kat eden hat: durak sırası bundan alınır. */
const MB_CORRIDOR = "34G";

/**
 * Metrobüs hatları ve Beylikdüzü – Söğütlüçeşme durak sırası. Veride metrobüs işaretli hatlar ile
 * durağının en az %70'i koridorda olan 34 ailesi hatları (ör. 34Z) alınır; her durakta hangi
 * hattın durduğu hat yönlerindeki durak kimliklerinden çıkarılır.
 */
export function buildMetrobusModel(bus) {
  const corridor = bus.find((l) => l.kod === MB_CORRIDOR);
  if (!corridor) return null;
  const dir = corridor.dirs.find((d) => d.key === "G") ?? corridor.dirs[0];
  const corridorIds = new Set(corridor.dirs.flatMap((d) => d.ids));
  const onCorridor = (l) => {
    const ids = new Set(l.dirs.flatMap((d) => d.ids));
    let hit = 0;
    for (const id of ids) if (corridorIds.has(id)) hit++;
    return ids.size > 0 && hit / ids.size >= 0.7;
  };
  const lines = bus.filter((l) => l.mb || (/^34[A-ZÇĞİÖŞÜ]{0,2}$/.test(l.kod) && onCorridor(l)));
  // Duraklar ad üzerinden eşlenir: iki yönün durak kimlikleri farklıdır, adları aynıdır.
  const servedBy = (name) => lines.filter((l) => l.dirs.some((d) => d.stops.includes(name)));
  const stops = dir.stops.map((name) => ({ name, lines: servedBy(name) }));
  // İETT durak adı "B.sondurak" Beylikdüzü son durağıdır; başlık ve özette semt adı yazılır.
  const place = (n) => n.replace(/^B\.sondurak$/i, "Beylikdüzü");
  return { corridor, from: place(dir.from), to: place(dir.to), stops, lines };
}

function metrobusPage(model, ctx) {
  const { lines, stops } = model;
  const weekdayRange = (l) => {
    const d = l.dirs[0].days.find((x) => x.key === "I");
    return d ? `${hhmm(d.times[0])} – ${hhmm(d.times.at(-1))}` : "–";
  };
  const lineRows = lines
    .map(
      (l) =>
        `<tr><th scope="row"><a href="/otobus/${l.slug}/">${esc(l.kod)}</a></th><td class="guz">${esc(l.dirs[0].from)} – ${esc(l.dirs[0].to)}</td><td class="num">${l.dirs[0].stops.length}</td><td class="num">${weekdayRange(l)}</td></tr>`,
    )
    .join("");
  const stopRows = stops
    .map(
      (st, i) =>
        `<tr><td class="num">${i + 1}</td><th scope="row">${esc(st.name)}</th><td>${st.lines.map((l) => `<a href="/otobus/${l.slug}/">${esc(l.kod)}</a>`).join(", ") || "–"}</td></tr>`,
    )
    .join("");
  const body = `    <p class="ozet">${esc(`Metrobüs, İstanbul'un Avrupa yakasında ${model.from} ile Anadolu yakasında ${model.to} arasında ayrı yolda çalışan otobüs sistemidir. Koridorun tamamını ${model.corridor.kod} hattı kat eder; bu yönde ${stops.length} durak var. Diğer metrobüs hatları koridorun bir bölümünde çalışır.`)}</p>
    <a class="cta" href="/#tab=otobus">Metrobüsleri canlı haritada gör</a>
    <h2>Metrobüs hatları</h2>
    <div class="kaydir"><table><thead><tr><th scope="col">Hat</th><th scope="col">Güzergâh</th><th scope="col" class="num">Durak</th><th scope="col" class="num">Hafta içi ilk – son</th></tr></thead><tbody>${lineRows}</tbody></table></div>
    <p class="not">İlk ve son sefer saatleri hattın ilk durağından kalkıştır. Kaynak: İETT planlanan sefer saatleri, ${ctx.seferTarih} tarihinde alındı. İETT'nin planlı sefer listesi bazı metrobüs hatlarında günün her saatini kapsamıyor; aracın gerçek konumu için canlı haritaya bak.</p>
    <h2>Metrobüs durakları: ${esc(model.from)} – ${esc(model.to)}</h2>
    <p>Durak sırası ${esc(model.corridor.kod)} hattının ${esc(model.from)} → ${esc(model.to)} yönündendir. Son sütun, o durakta duran metrobüs hatlarıdır.</p>
    <div class="kaydir"><table><thead><tr><th scope="col" class="num">#</th><th scope="col">Durak</th><th scope="col">Duran hatlar</th></tr></thead><tbody>${stopRows}</tbody></table></div>
    <p>Metrobüs ücreti gidilen durak sayısına göre değişir; kademeler <a href="/ucretler/">ücretler</a> sayfasında. Raylı sistem aktarmaları için <a href="/metro/harita/">raylı sistem haritasına</a> bak.</p>`;
  return page({
    pathName: "/metrobus/",
    title: `Metrobüs Durakları ve Saatleri: ${model.from} – ${model.to}`,
    description: `İstanbul metrobüs durakları: ${model.from} – ${model.to} arası ${stops.length} durağın sırası, ${lines.length} metrobüs hattı (${lines.slice(0, 4).map((l) => l.kod).join(", ")} …), duran hatlar ve ilk–son seferler.`,
    h1: "Metrobüs durakları ve hatları",
    crumbs: [{ name: "Metrobüs", path: "/metrobus/" }],
    modified: ctx.seferIso,
    body,
  });
}

// ---------- raylı sistem haritası ----------

const SVG_ESC = (t) => esc(t).replace(/'/g, "&#39;");

/**
 * Raylı sistem şeması: public/data/rail-schematic.json'daki özgün topolojik düzenden (uygulamanın
 * çevrimdışı şeması) statik SVG. Resmî ağ haritasının kopyası değildir; ölçeksizdir.
 */
export function railSchematicSvg(schema) {
  const { width, height } = schema.canvas;
  const nodes = new Map(schema.nodes.map((n) => [n.id, n]));
  const water = schema.waterways
    .map((w) =>
      w.type === "polygon"
        ? `<path d="${w.d}" class="su"/>`
        : `<path d="${w.d}" class="su-serit" stroke-width="${Number(w.width) || 12}"/>`,
    )
    .join("");
  const lines = schema.lines
    .map((l) => {
      const color = /^#[0-9a-f]{3,8}$/i.test(l.color) ? l.color : "#888";
      const paths = l.segments
        .map((seg) => seg.map((id) => nodes.get(id)).filter(Boolean))
        .filter((pts) => pts.length > 1)
        .map((pts) => `<polyline points="${pts.map((p) => `${p.x},${p.y}`).join(" ")}" stroke="${color}" stroke-width="${Number(l.strokeWidth) || 4}"${l.partial ? ' stroke-dasharray="10 6"' : ""}/>`)
        .join("");
      return `<g class="hat"><title>${SVG_ESC(l.code)} ${SVG_ESC(l.name)}</title>${paths}</g>`;
    })
    .join("");
  const stations = schema.nodes
    .map((n) => `<circle cx="${n.x}" cy="${n.y}" r="${n.isInterchange ? 5.5 : 3}" class="${n.isInterchange ? "aktarma" : "istasyon"}"><title>${SVG_ESC(n.name)}</title></circle>`)
    .join("");
  const labels = schema.nodes
    .filter((n) => n.isMajorHub)
    .map((n) => `<text x="${n.x + 8}" y="${n.y - 8}">${SVG_ESC(n.name)}</text>`)
    .join("");
  return `<svg class="sema" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="semaBaslik semaAciklama" xmlns="http://www.w3.org/2000/svg"><title id="semaBaslik">İstanbul raylı sistem şeması</title><desc id="semaAciklama">Metro, Marmaray, tramvay, füniküler, teleferik hatları ve metrobüs koridoru; ölçeksiz topolojik şema.</desc><g fill="none" stroke-linecap="round" stroke-linejoin="round">${water}${lines}</g>${stations}<g class="etiket">${labels}</g></svg>`;
}

const SCHEMA_GROUPS = [
  ["metro", "Metro"],
  ["marmaray", "Marmaray"],
  ["tram", "Tramvay"],
  ["fun", "Füniküler"],
  ["tf", "Teleferik"],
  ["metrobus", "Metrobüs"],
];

function railMapPage(schema, ctx) {
  const pageFor = (code) => ctx.rail.find((l) => l.kod === code || (code === "MR" && l.slug === "marmaray"));
  const groups = SCHEMA_GROUPS.map(([g, label]) => {
    const items = schema.lines
      .filter((l) => l.group === g)
      .map((l) => {
        const p = g === "metrobus" ? { slug: null, href: "/metrobus/" } : pageFor(l.code);
        const href = p?.href ?? (p ? `/metro/${p.slug}/` : "");
        const sw = `<span class="renk" style="background:${/^#[0-9a-f]{3,8}$/i.test(l.color) ? l.color : "#888"}" aria-hidden="true"></span>`;
        const text = `<b>${esc(l.code === "MR" ? "Marmaray" : l.code)}</b> ${esc(l.code === "MR" ? l.name.replace(/^Marmaray\s*/, "") : l.name)}`;
        return href ? `<li><a href="${href}">${sw}${text}</a></li>` : `<li>${sw}${text} <span class="not">(sayfası yok: doğrulanmış sefer saati verisi bulunmuyor)</span></li>`;
      });
    return items.length ? `<h3>${label}</h3><ul class="hatlar renkli">${items.join("")}</ul>` : "";
  }).join("");
  const hubs = schema.nodes.filter((n) => n.isInterchange).length;
  const body = `    <p class="ozet">${esc(`İstanbul'daki raylı sistem hatlarının ve metrobüs koridorunun tek şemada gösterimi: ${schema.lines.length} hat, ${schema.nodes.length} istasyon ve ${hubs} aktarma noktası. Hatların istasyon listesi ve ilk–son sefer saatleri için aşağıdaki hat sayfalarına geç.`)}</p>
    <figure class="sema-kutu">${railSchematicSvg(schema)}<figcaption class="not">Ölçeksiz topolojik şema; büyük daireler aktarma istasyonları. Özgün düzendir, Metro İstanbul'un resmî ağ haritası değildir. Kaynak: İBB Açık Veri ve Metro İstanbul istasyon verileri${ctx.metroTarih ? `, ${ctx.metroTarih} tarihinde doğrulandı` : ""}.</figcaption></figure>
    <a class="cta" href="/#tab=rayli">Canlı uygulamada raylı sistem ekranını aç</a>
    <h2>Hatlar</h2>
    ${groups}`;
  return page({
    pathName: "/metro/harita/",
    title: "İstanbul Metro Haritası: Raylı Sistem ve Aktarma Şeması",
    description: `İstanbul metro haritası: metro, Marmaray, tramvay, füniküler ve teleferik hatlarıyla metrobüs koridorunun aktarma noktalarını gösteren şema ve hat sayfaları.`,
    h1: "İstanbul metro ve raylı sistem haritası",
    crumbs: [
      { name: "Metro ve tramvay", path: "/metro/" },
      { name: "Raylı sistem haritası", path: "/metro/harita/" },
    ],
    modified: ctx.metroIso,
    body,
  });
}

// ---------- çıktı ----------

/**
 * vapur.json'un gerçek veri tarihi: dosyadaki meta.olusturma, yoksa dosyanın son git commit'i.
 * Dosya mtime'ı kullanılmaz (CI'da her checkout'ta "bugün" olur). Sığ klonda (CI) git tarihi de
 * güvenilmez; tarih bilinmiyorsa boş döner ve sitemap'e lastmod yazılmaz.
 */
export function vapurDate(file, data) {
  return data?.meta?.olusturma || gitDate(file);
}

/** Dosyanın son commit tarihi; sığ klonda ya da git dışında boş (tarih uydurulmaz). */
export function gitDate(file) {
  try {
    const git = (...args) => execFileSync("git", args, { cwd: path.dirname(file), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (git("rev-parse", "--is-shallow-repository") !== "false") return "";
    return git("log", "-1", "--format=%cI", "--", path.basename(file));
  } catch {
    return "";
  }
}

/** Raylı veri tarihi: doğrulama, üretim ve dosyanın son commit tarihinden en yenisi (gün). */
export function metroDate(file, data) {
  return [data?.verifiedAt, data?.generatedAt, gitDate(file)].map(isoDay).filter(Boolean).sort().at(-1) ?? "";
}

export function buildSite({ dataDir = path.join(root, "public", "data"), outDir = path.join(root, "dist"), staticPages = [], now = new Date() } = {}) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), "utf8"));
  const sefer = read("iett-sefer.json");
  const metro = read("metro-ag.json");
  const schema = read("rail-schematic.json");
  const vapurFile = path.join(dataDir, "vapur.json");
  const tarife = read("tarife.json");

  const bus = buildBusModel(read("iett-ag.json"), read("iett-hatlar.json"), sefer);
  const rail = buildRailModel(metro);
  const vapur = read("vapur.json");
  const ferry = buildFerryModel(vapur);
  const vapurIso = vapurDate(vapurFile, vapur);
  const ctx = {
    now,
    tarife,
    rail,
    ferry,
    seferIso: isoDay(sefer.meta?.olusturma),
    seferTarih: trDate(sefer.meta?.olusturma),
    metroIso: metroDate(path.join(dataDir, "metro-ag.json"), metro),
    metroYil: (metroDate(path.join(dataDir, "metro-ag.json"), metro) || now.toISOString()).slice(0, 4),
    metroTarih: trDate(metro.verifiedAt),
    vapurIso: isoDay(vapurIso),
    // Sayfada "şu tarihte alındı" yalnız dosyanın kendi üretim tarihiyle yazılır; git tarihi
    // yalnız sitemap lastmod'u içindir (biçim düzeltmesi gibi commit'ler veri tarihi değildir).
    vapurTarih: vapur.meta?.olusturma ? trDate(vapur.meta.olusturma) : "",
  };

  const pages = [];
  const add = (pathName, html, lastmod) => pages.push({ pathName, html, lastmod });
  add("/otobus/", busHubPage(bus, ctx), ctx.seferIso);
  for (const l of bus) add(`/otobus/${l.slug}/`, busLinePage(l, ctx), closureLastmod(ctx.seferIso, lineClosure(l.kod, now)));
  ctx.railClosure = rail.map((l) => lineClosure(l.kod, now)).filter(Boolean).sort((x, y) => x.baslangic.localeCompare(y.baslangic)).at(-1);
  const metrobus = buildMetrobusModel(bus);
  if (metrobus) add("/metrobus/", metrobusPage(metrobus, ctx), ctx.seferIso);
  add("/metro/", railHubPage(rail, ctx), closureLastmod(ctx.metroIso, ctx.railClosure));
  add("/metro/harita/", railMapPage(schema, ctx), [ctx.metroIso, isoDay(schema.verifiedAt)].filter(Boolean).sort().at(-1));
  for (const l of rail) add(`/metro/${l.slug}/`, railLinePage(l, ctx), closureLastmod(ctx.metroIso, lineClosure(l.kod, now)));
  add("/vapur/", ferryHubPage(ferry, ctx), ctx.vapurIso);
  for (const l of ferry) add(`/vapur/${l.slug}/`, ferryLinePage(l, ctx), ctx.vapurIso);
  if (tarife.standart?.dogrulandi) add("/ucretler/", farePage(tarife), isoDay(tarife.meta.dogrulamaTarihi));

  for (const p of pages) {
    const dir = path.join(outDir, ...p.pathName.split("/").filter(Boolean));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), p.html);
  }
  fs.writeFileSync(path.join(outDir, "sayfa.css"), CSS);

  // Yayın koruması: noindex yazılmış statik sayfa (ör. [DOLDURULACAK] alanı kalan hukuk sayfası)
  // public/sitemap.xml'de kalmış olsa da sitemap'e girmez.
  const indexable = staticPages.filter((p) => !isNoindex(path.join(outDir, ...p.pathName.split("/").filter(Boolean), "index.html")));
  const urls = [...indexable, ...pages.map((p) => ({ pathName: p.pathName, lastmod: p.lastmod }))];
  const sitemap =
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map((u) => `  <url><loc>${ORIGIN}${u.pathName}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}</url>`).join("\n") +
    `\n</urlset>\n`;
  fs.writeFileSync(path.join(outDir, "sitemap.xml"), sitemap);
  return { pages: pages.length, bus: bus.length, rail: rail.length, ferry: ferry.length, urls: urls.length };
}

/** Sayfa robots noindex taşıyor mu? (Dosya yoksa hayır.) */
export function isNoindex(file) {
  if (!fs.existsSync(file)) return false;
  return /<meta\s+name="robots"\s+content="[^"]*noindex/i.test(fs.readFileSync(file, "utf8"));
}

/** public/sitemap.xml içindeki elle yazılmış sayfaları (ana sayfa, hakkında) korur. */
export function readStaticSitemap(file) {
  if (!fs.existsSync(file)) return [{ pathName: "/" }];
  const xml = fs.readFileSync(file, "utf8");
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g)].map((m) => ({
    pathName: m[1].replace(ORIGIN, ""),
    lastmod: m[2],
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outDir = path.resolve(process.argv[2] ?? path.join(root, "dist"));
  if (!fs.existsSync(outDir)) {
    console.error(`Çıktı dizini yok: ${outDir}. Önce "npm run build" çalıştırın.`);
    process.exit(1);
  }
  const result = buildSite({ outDir, staticPages: readStaticSitemap(path.join(root, "public", "sitemap.xml")) });
  console.log(
    `SEO sayfaları: ${result.pages} sayfa (${result.bus} otobüs, ${result.rail} raylı, ${result.ferry} vapur), sitemap ${result.urls} adres → ${outDir}`,
  );
}
