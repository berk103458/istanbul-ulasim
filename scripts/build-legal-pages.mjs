// Hukuk sayfalarını üretir: gizlilik/KVKK, kullanım şartları, veri kaynakları ve atıf,
// açık kaynak lisans metinleri (TR + EN). Metin Aylin'in docs/hukuk/ taslaklarından AYNEN alınır;
// "Yayın bilgisi" ve "Emre için" gibi iç notlar sayfaya girmez. Çıktı public/ altına yazılır,
// böylece hem web (Vite → dist) hem Capacitor (dist) aynı sayfaları sunar.
//
// Kullanım: node scripts/build-legal-pages.mjs [taslak-dizini]
// Taslak değişince yeniden çalıştırıp public/ çıktısını commit'leyin.
//
// Yayın koruması: içinde "[DOLDURULACAK: …]" kalan sayfa noindex yazılır, public/sitemap.xml'den
// çıkarılır ve üretici uyarır; alanlar dolunca sayfa kendiliğinden sitemap'e döner. Üretim yayını
// ayrıca "npm run check:yayin" (scripts/legal-guard.mjs) ile durur.

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { OFFICIAL_DISCLAIMER } from "../shared/disclaimer.js";
import { formatReport, placeholderFields } from "./legal-guard.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ORIGIN = "https://istanbululasim.org";
export const LICENSES_PATHS = { tr: "/kaynaklar/lisans-metinleri/", en: "/en/sources/licenses/" };

export const PAGES = [
  {
    key: "privacy",
    src: "01-gizlilik-ve-kvkk.md",
    tr: { path: "/gizlilik/", crumb: "Gizlilik", desc: "BeMu İstanbul Ulaşım gizlilik politikası ve KVKK aydınlatma metni: hangi verilerin neden işlendiği, üçüncü taraf servisler, saklama süreleri ve haklarınız." },
    en: { path: "/en/privacy/", crumb: "Privacy", desc: "BeMu İstanbul Ulaşım privacy policy and data protection notice: what data is processed and why, third-party services, international transfers and your rights." },
  },
  {
    key: "terms",
    src: "02-kullanim-sartlari.md",
    tr: { path: "/kullanim-sartlari/", crumb: "Kullanım şartları", desc: "BeMu İstanbul Ulaşım kullanım şartları: bağımsız ve resmî olmayan bir hizmet olduğumuz, verilerin doğruluğu, güvenli kullanım, sorumluluk ve uygulanacak hukuk." },
    en: { path: "/en/terms/", crumb: "Terms of use", desc: "BeMu İstanbul Ulaşım terms of use: an independent, unofficial service, accuracy of transit data, safe use, permitted use, liability and governing law." },
  },
  {
    key: "sources",
    src: "03-veri-kaynaklari-ve-atif.md",
    tr: { path: "/kaynaklar/", crumb: "Veri kaynakları", desc: "BeMu İstanbul Ulaşım veri kaynakları ve atıflar: İBB Açık Veri, İETT, Metro İstanbul, Şehir Hatları, TCDD ve harita verileri ile açık kaynak lisansları." },
    en: { path: "/en/sources/", crumb: "Data sources", desc: "BeMu İstanbul Ulaşım data sources and attributions: İBB Open Data, İETT, Metro İstanbul, Şehir Hatları, TCDD and map data, plus open-source licences." },
  },
];

const FOOTER = {
  tr: { privacy: "Gizlilik", terms: "Kullanım şartları", sources: "Veri kaynakları ve atıf", licenses: "Açık kaynak lisansları", about: "Hakkında", app: "Uygulamaya dön", other: "English" },
  en: { privacy: "Privacy", terms: "Terms of use", sources: "Data sources and attribution", licenses: "Open-source licences", about: "About", app: "Back to the app", other: "Türkçe" },
};

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Taslaktan dil bölümünü keser: "# TÜRKÇE METİN" … "# ENGLISH VERSION" … dosya sonu. */
export function extractSection(md, lang) {
  const text = md.replace(/\r\n/g, "\n");
  const trStart = text.indexOf("\n# TÜRKÇE METİN\n");
  const enStart = text.indexOf("\n# ENGLISH VERSION\n");
  if (trStart < 0 || enStart < 0) throw new Error("Taslakta '# TÜRKÇE METİN' / '# ENGLISH VERSION' başlığı yok");
  const body = lang === "tr" ? text.slice(trStart, enStart) : text.slice(enStart);
  return body
    .split("\n")
    .slice(2) // boş satır + "# …" başlığı
    .join("\n")
    .replace(/\n-{3,}\s*$/, "")
    .trim();
}

/** Satır içi biçim: kaçış, [metin](url), çıplak URL, **kalın**, *eğik*. */
export function inline(raw, lang = "tr") {
  const slots = [];
  const hold = (html) => `\uE000${slots.push(html) - 1}\uE000`;
  let s = raw.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const url = href === "lisans-metinleri" ? LICENSES_PATHS[lang] : href;
    return hold(`<a href="${esc(url)}">${inline(label, lang)}</a>`);
  });
  s = s.replace(/https?:\/\/[^\s<>()\uE000]+/g, (m) => {
    const url = m.replace(/[.,;:]+$/, "");
    return hold(`<a href="${esc(url)}">${esc(url)}</a>`) + m.slice(url.length);
  });
  // Cloudflare'in e-posta gizlemesi adresi JS'siz okuyucuda "[email protected]" ve 404 veren
  // /cdn-cgi/l/email-protection bağlantısına çeviriyor; iletişim adresi her okuyucuda görünmeli.
  s = s.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (m) => {
    const mail = m.replace(/\.+$/, "");
    return hold(`<!--email_off--><a href="mailto:${esc(mail)}">${esc(mail)}</a><!--/email_off-->`) + m.slice(mail.length);
  });
  s = esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=$|[\s).,;:])/g, "$1<em>$2</em>");
  return s.replace(/\uE000(\d+)\uE000/g, (_, i) => slots[Number(i)]);
}

const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

/** Taslakta kullanılan kadar Markdown: başlık, paragraf, liste, tablo. "## " sayfanın h1'i olur. */
export function markdownToHtml(md, lang = "tr") {
  const lines = md
    .split("\n")
    // Taslaktaki geliştirici notları ve düzenleme talimatları sayfaya girmez.
    .filter((l) => !/^>\s*\*\*Emre için/.test(l))
    .map((l) => l.replace(/\s*\*\((?:özellik kaldırılırsa)[^)]*\)\*/, ""));
  const out = [];
  let title = "";
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = /^(#{2,4})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1].length - 1;
      if (level === 1 && !title) title = h[2];
      out.push(`<h${level}>${inline(h[2], lang)}</h${level}>`);
      i++;
      continue;
    }
    if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const head = cells(rows[0]);
      const body = rows.slice(2).map(cells);
      out.push(
        `<div class="tablo"><table>\n<thead><tr>${head.map((c) => `<th scope="col">${inline(c, lang)}</th>`).join("")}</tr></thead>\n<tbody>\n${body
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c, lang)}</td>`).join("")}</tr>`)
          .join("\n")}\n</tbody>\n</table></div>`,
      );
      continue;
    }
    if (/^- /.test(line)) {
      const items = [];
      while (i < lines.length && /^- /.test(lines[i])) items.push(lines[i++].slice(2));
      out.push(`<ul>\n${items.map((it) => `<li>${inline(it, lang)}</li>`).join("\n")}\n</ul>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{2,4}\s|\||- )/.test(lines[i])) para.push(lines[i++]);
    out.push(`<p>${para.map((l) => inline(l, lang)).join("<br>\n")}</p>`);
  }
  return { title, html: out.join("\n") };
}

const STYLE = `
    :root { color-scheme: light dark; --bg: #fff; --ink: #1f1f1f; --soft: #5f6368; --line: #e3e3e3; --link: #0b57d0; --card: #f6f8fc; }
    @media (prefers-color-scheme: dark) { :root { --bg: #131314; --ink: #e3e3e3; --soft: #a8abb0; --line: #2d2e30; --link: #a8c7fa; --card: #1e1f20; } }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    main { max-width: 760px; margin: 0 auto; padding: 32px 20px 64px; }
    nav { font-size: 14px; color: var(--soft); margin-bottom: 24px; }
    a { color: var(--link); overflow-wrap: anywhere; }
    h1 { font-size: 28px; line-height: 1.2; margin: 0 0 12px; letter-spacing: -0.01em; }
    h2 { font-size: 20px; margin: 32px 0 8px; }
    h3 { font-size: 17px; margin: 24px 0 6px; }
    .tablo { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 15px; margin-top: 8px; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
    th { color: var(--soft); font-weight: 600; }
    pre { white-space: pre-wrap; font-size: 13px; background: var(--card); padding: 12px; border-radius: 8px; overflow-x: auto; }
    footer { margin-top: 48px; padding-top: 16px; border-top: 1px solid var(--line); font-size: 14px; color: var(--soft); }
    footer .beyan { margin: 0 0 12px; color: var(--ink); }`;

function pageHtml({ lang, path: pathName, title, desc, crumb, body, alternate, footerLinks, noindex = false }) {
  const alt = alternate
    ? `\n  <link rel="alternate" hreflang="tr" href="${ORIGIN}${alternate.tr}">\n  <link rel="alternate" hreflang="en" href="${ORIGIN}${alternate.en}">`
    : "";
  // Doldurulmamış alan kalan sayfa arama motoruna girmez (yayın koruması).
  const robots = noindex ? `\n  <meta name="robots" content="noindex">` : "";
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)} · BeMu İstanbul Ulaşım</title>
  <meta name="description" content="${esc(desc)}">${robots}
  <link rel="canonical" href="${ORIGIN}${pathName}">${alt}
  <meta name="theme-color" content="#ffffff">
  <link rel="icon" type="image/png" href="/icons/favicon.png">
  <style>${STYLE}
  </style>
</head>
<body>
  <main>
    <nav aria-label="${lang === "tr" ? "Konum" : "Breadcrumb"}"><a href="/">BeMu İstanbul Ulaşım</a> › ${esc(crumb)}</nav>
${body}
    <footer>
      <p class="beyan">${esc(OFFICIAL_DISCLAIMER[lang])}</p>
      ${footerLinks}
    </footer>
  </main>
</body>
</html>
`;
}

/** Alt bilgi bağlantıları; `otherPath` sayfanın öteki dildeki karşılığı. */
function footerFor(lang, otherPath) {
  const L = FOOTER[lang];
  const links = PAGES.map((p) => `<a href="${p[lang].path}">${esc(L[p.key])}</a>`);
  links.push(`<a href="${LICENSES_PATHS[lang]}">${esc(L.licenses)}</a>`);
  const about = lang === "tr" ? `<a href="/hakkinda/">${L.about}</a>` : null;
  const other = otherPath ? `<a href="${otherPath}" hreflang="${lang === "tr" ? "en" : "tr"}">${L.other}</a>` : null;
  return [`<a href="/">${L.app}</a>`, ...links, about, other].filter(Boolean).join(" · ");
}

/**
 * Uygulama paketine (APK/IPA) giren ama npm üretim ağacında görünmeyen yerel bileşenler.
 * Capacitor çalışma zamanı devDependency'dir ama yerel kodu pakete girer.
 */
const NATIVE_NPM = ["@capacitor/android", "@capacitor/ios"];
/** Android Gradle bağımlılıkları (android/app/build.gradle, variables.gradle, Capacitor eklentileri); hepsi Apache-2.0. */
export const ANDROID_APACHE = [
  "AndroidX (activity, appcompat, coordinatorlayout, core, core-splashscreen, fragment, webkit), © The Android Open Source Project",
  "Apache Cordova Android (org.apache.cordova:framework), © The Apache Software Foundation",
  "Gson (com.google.code.gson), © Google Inc.",
  "kotlinx.coroutines (org.jetbrains.kotlinx), © JetBrains s.r.o. ve katkıcıları",
];

/** Üretim (dev hariç) bağımlılıklarının lisans dosyaları + yazı tiplerinin OFL metni. */
export function collectLicenses() {
  const out = execSync("npm ls --omit=dev --all --parseable", { cwd: root, encoding: "utf8" });
  const dirs = [...new Set(out.split(/\r?\n/).filter((d) => d && path.resolve(d) !== root))];
  const pkgs = [];
  for (const dir of dirs) {
    const pj = path.join(dir, "package.json");
    if (!fs.existsSync(pj)) continue;
    const meta = JSON.parse(fs.readFileSync(pj, "utf8"));
    const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|-|$)/i.test(f));
    pkgs.push({
      name: meta.name,
      version: meta.version,
      license: typeof meta.license === "string" ? meta.license : meta.license?.type ?? "",
      text: file ? fs.readFileSync(path.join(dir, file), "utf8").trim() : "",
    });
  }
  pkgs.sort((a, b) => a.name.localeCompare(b.name));
  const fontDir = path.join(root, "src", "assets");
  const fonts = fs
    .readdirSync(fontDir)
    .filter((f) => f.endsWith("-OFL.txt"))
    .sort()
    .map((f) => ({ name: f.replace(/-OFL\.txt$/, ""), text: fs.readFileSync(path.join(fontDir, f), "utf8").trim() }));
  const native = NATIVE_NPM.map((name) => {
    const dir = path.join(root, "node_modules", ...name.split("/"));
    const meta = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    return { name: meta.name, version: meta.version, license: meta.license, text: fs.readFileSync(path.join(dir, "LICENSE"), "utf8").trim() };
  });
  const apache = fs.readFileSync(path.join(root, "src", "assets", "licenses", "Apache-2.0.txt"), "utf8").trim();
  return { pkgs, fonts, native, apache };
}

const LICENSE_TEXT = {
  tr: {
    title: "Açık kaynak lisans metinleri",
    sub: `<p lang="en">Open-source licences</p>`,
    desc: "BeMu İstanbul Ulaşım web sitesi ve uygulamasında kullanılan açık kaynak yazılım kütüphanelerinin ve yazı tiplerinin tam lisans metinleri ve sürüm bilgileri.",
    crumb: "Lisans metinleri",
    software: "Yazılım",
    fonts: "Yazı tipleri (SIL Open Font License 1.1)",
    native: "Android ve iOS uygulaması (yerel bileşenler)",
  },
  en: {
    title: "Open-source licences",
    sub: `<p>Full licence texts and version details of the open-source software libraries and fonts used in the BeMu İstanbul Ulaşım website and mobile app. Licence texts are reproduced in their original language.</p>`,
    desc: "Full licence texts of the open-source software and fonts used in BeMu İstanbul Ulaşım.",
    crumb: "Licences",
    software: "Software",
    fonts: "Fonts (SIL Open Font License 1.1)",
    native: "Android and iOS app (native components)",
  },
};

function licensesBody({ pkgs, fonts, native = [], apache = "" }, lang = "tr") {
  const T = LICENSE_TEXT[lang];
  const parts = [`    <h1>${esc(T.title)}</h1>`, `    ${T.sub}`, `    <h2>${esc(T.software)}</h2>`];
  for (const p of pkgs) {
    parts.push(`    <h3>${esc(p.name)} ${esc(p.version)} <small>(${esc(p.license)})</small></h3>`);
    parts.push(p.text ? `    <pre>${esc(p.text)}</pre>` : `    <p>${esc(p.license)}</p>`);
  }
  parts.push(`    <h2>${esc(T.fonts)}</h2>`);
  for (const f of fonts) parts.push(`    <h3>${esc(f.name)}</h3>\n    <pre>${esc(f.text)}</pre>`);
  if (native.length || apache) parts.push(`    <h2>${esc(T.native)}</h2>`);
  for (const p of native) {
    parts.push(`    <h3>${esc(p.name)} ${esc(p.version)} <small>(${esc(p.license)})</small></h3>`);
    parts.push(`    <pre>${esc(p.text)}</pre>`);
  }
  if (apache) {
    parts.push(`    <h3>Apache License 2.0 <small>(Android)</small></h3>`);
    parts.push(`    <ul>\n${ANDROID_APACHE.map((c) => `      <li>${esc(c)}</li>`).join("\n")}\n    </ul>`);
    parts.push(`    <pre>${esc(apache)}</pre>`);
  }
  return parts.join("\n");
}

/** Hukuk sayfalarının tüm yolları (sitemap bakımı için). */
export const LEGAL_PATHS = [...PAGES.flatMap((p) => [p.tr.path, p.en.path]), LICENSES_PATHS.tr, LICENSES_PATHS.en];

/**
 * public/sitemap.xml'deki hukuk sayfası satırlarını yeniden yazar: yer tutucusu kalan sayfa
 * çıkarılır, temiz sayfa (önceki lastmod'u korunarak, yoksa bugünle) /hakkinda/ satırından sonra yer alır.
 */
export function syncLegalSitemap(xml, pages, today = new Date().toISOString().slice(0, 10)) {
  const legal = new Set(LEGAL_PATHS);
  const lines = xml.replace(/\r\n/g, "\n").split("\n");
  const loc = (line) => /<loc>https:\/\/istanbululasim\.org([^<]*)<\/loc>/.exec(line)?.[1];
  const oldLastmod = new Map();
  for (const line of lines) {
    const p = loc(line);
    const m = /<lastmod>([^<]+)<\/lastmod>/.exec(line);
    if (p && legal.has(p) && m) oldLastmod.set(p, m[1]);
  }
  const kept = lines.filter((line) => !legal.has(loc(line)));
  const clean = pages
    .filter((p) => !p.fields.length)
    .map((p) => `  <url><loc>${ORIGIN}${p.path}</loc><lastmod>${oldLastmod.get(p.path) ?? today}</lastmod></url>`);
  let at = kept.findIndex((line) => loc(line) === "/hakkinda/");
  if (at < 0) at = kept.findIndex((line) => line.includes("</urlset>")) - 1;
  kept.splice(at + 1, 0, ...clean);
  return kept.join("\n");
}

export function buildLegalPages({
  srcDir = path.join(root, "docs", "hukuk"),
  outDir = path.join(root, "public"),
  sitemapFile = path.join(root, "public", "sitemap.xml"),
  licenses = collectLicenses(),
} = {}) {
  const written = [];
  const write = (pathName, html) => {
    const dir = path.join(outDir, ...pathName.split("/").filter(Boolean));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), html);
    written.push({ path: pathName, fields: placeholderFields(html) });
  };
  for (const page of PAGES) {
    const md = fs.readFileSync(path.join(srcDir, page.src), "utf8");
    for (const lang of ["tr", "en"]) {
      const meta = page[lang];
      const { title, html } = markdownToHtml(extractSection(md, lang), lang);
      const body = html.replace(/^/gm, "    ");
      write(
        meta.path,
        pageHtml({
          lang,
          path: meta.path,
          title,
          desc: meta.desc,
          crumb: meta.crumb,
          body,
          alternate: { tr: page.tr.path, en: page.en.path },
          footerLinks: footerFor(lang, page[lang === "tr" ? "en" : "tr"].path),
          noindex: placeholderFields(body).length > 0,
        }),
      );
    }
  }
  for (const lang of ["tr", "en"]) {
    const T = LICENSE_TEXT[lang];
    const body = licensesBody(licenses, lang);
    write(
      LICENSES_PATHS[lang],
      pageHtml({
        lang,
        path: LICENSES_PATHS[lang],
        title: T.title,
        desc: T.desc,
        crumb: T.crumb,
        body,
        alternate: LICENSES_PATHS,
        footerLinks: footerFor(lang, LICENSES_PATHS[lang === "tr" ? "en" : "tr"]),
        noindex: placeholderFields(body).length > 0,
      }),
    );
  }
  if (sitemapFile && fs.existsSync(sitemapFile)) {
    fs.writeFileSync(sitemapFile, syncLegalSitemap(fs.readFileSync(sitemapFile, "utf8"), written));
  }
  return written;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const srcDir = path.resolve(process.argv[2] ?? path.join(root, "docs", "hukuk"));
  const written = buildLegalPages({ srcDir });
  console.log(`Hukuk sayfaları: ${written.map((w) => w.path).join(", ")}`);
  const open = written.filter((w) => w.fields.length).map((w) => ({ path: w.path, fields: w.fields }));
  if (open.length) console.warn(`\n⚠ ${formatReport(open)}`);
}
