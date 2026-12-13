import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { esc, html, raw, SafeHtml } from "../../src/ui/html.js";
import { bas, metre, saat, renkKod, metrobusMu } from "../../src/ui/format.js";
import * as mapController from "../../src/map/mapController.js";

const PAYLOADS = [
  `<script>alert(1)</script>`,
  `"><img src=x onerror=alert(1)>`,
  `' onmouseover='alert(1)`,
  `&lt;already&gt;`,
  `<svg/onload=alert(1)>`,
];

test("esc neutralises markup, quotes and ampersands", () => {
  for (const p of PAYLOADS) {
    const out = esc(p);
    assert.doesNotMatch(out, /[<>"']/);
  }
  assert.equal(esc("a & b"), "a &amp; b");
  assert.equal(esc(null), "");
  assert.equal(esc(undefined), "");
  assert.equal(esc(0), "0");
});

test("html template escapes interpolations, keeps literal markup", () => {
  for (const p of PAYLOADS) {
    const out = String(html`<div title="${p}">${p}</div>`);
    assert.equal(out, `<div title="${esc(p)}">${esc(p)}</div>`);
  }
});

test("html nests fragments and arrays without double escaping", () => {
  const items = ["<a>", "b&c"];
  const out = String(html`<ul>${items.map((i) => html`<li>${i}</li>`)}</ul>`);
  assert.equal(out, "<ul><li>&lt;a&gt;</li><li>b&amp;c</li></ul>");
  const inner = html`<b>${"x<y"}</b>`;
  assert.equal(String(html`<p>${inner}</p>`), "<p><b>x&lt;y</b></p>");
});

test("html renders null/undefined/false as empty and 0 as text", () => {
  assert.equal(String(html`[${null}][${undefined}][${false}][${0}][${""}]`), "[][][][0][]");
  assert.equal(String(html`${[1, [2, null, html`<i>3</i>`]]}`), "12<i>3</i>");
});

test("raw marks trusted markup only and is idempotent", () => {
  const r = raw("<svg></svg>");
  assert.ok(r instanceof SafeHtml);
  assert.equal(raw(r), r);
  assert.equal(String(html`<span>${r}</span>`), "<span><svg></svg></span>");
});

test("formatters live in ui/format.js and mapController re-exports them", () => {
  assert.equal(metre(null), "");
  assert.equal(metre(123), "120 m");
  assert.equal(metre(1530), "1.5 km");
  assert.equal(saat(65), "01:05");
  assert.equal(saat(-5), "23:55");
  assert.equal(bas("KADIKÖY İSKELESİ"), "Kadıköy İskelesi");
  assert.equal(renkKod("500T"), renkKod("500T"));
  assert.equal(metrobusMu({ tarife: "METROBÜS" }), true);
  for (const name of ["esc", "bas", "metre", "saat", "renkKod", "metrobusMu", "hataMesaji"]) {
    assert.equal(typeof mapController[name], "function", name);
  }
});

test("there is a single HTML escape implementation in src", () => {
  const files = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith(".js")) files.push(p);
    }
  };
  walk(fileURLToPath(new URL("../../src", import.meta.url)));
  const withEscapeTable = files.filter((f) => /"&":\s*"&amp;"/.test(readFileSync(f, "utf8")));
  assert.deepEqual(withEscapeTable.map((f) => f.replaceAll("\\", "/").split("/src/")[1]), ["ui/html.js"]);
  for (const f of files) assert.doesNotMatch(readFileSync(f, "utf8"), /function escHtml/, f);
});
