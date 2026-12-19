// Bağlantı önizlemesi: paylaşılan istanbululasim.org bağlantısı başlık, açıklama ve görselle görünür.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const meta = (attr, key) => html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]+)"`))?.[1];

test("Open Graph ve Twitter etiketleri tam ve mutlak adresli", () => {
  assert.equal(meta("property", "og:url"), "https://istanbululasim.org/");
  assert.match(meta("property", "og:title") || "", /BeMu İstanbul Ulaşım/);
  assert.ok((meta("property", "og:description") || "").length > 40);
  assert.equal(meta("property", "og:image"), "https://istanbululasim.org/og-image.png");
  assert.equal(meta("property", "og:image:width"), "1200");
  assert.equal(meta("property", "og:image:height"), "630");
  assert.equal(meta("name", "twitter:card"), "summary_large_image");
  assert.equal(meta("name", "twitter:image"), meta("property", "og:image"));
  assert.match(html, /<link rel="canonical" href="https:\/\/istanbululasim\.org\/">/);
});

test("önizleme görseli public/ altında ve 1200x630 PNG", () => {
  const buf = fs.readFileSync(new URL("../../public/og-image.png", import.meta.url));
  assert.equal(buf.toString("ascii", 1, 4), "PNG");
  assert.equal(buf.readUInt32BE(16), 1200);
  assert.equal(buf.readUInt32BE(20), 630);
  assert.ok(buf.length < 300 * 1024, "WhatsApp için 300 KB altında");
});
