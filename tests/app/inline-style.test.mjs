import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { accessibleBadgeStyle, isSafeCssColor, safeColor } from "../../src/views/a11y.js";

const ROOT = fileURLToPath(new URL("../../src/", import.meta.url));
const files = [];
for (const dir of ["views", "ui", "map", "app"]) {
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith(".js")) files.push(p);
    }
  };
  walk(join(ROOT, dir));
}

test("templates only assign CSS custom properties through style attributes", () => {
  const offenders = [];
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const line of src.split("\n")) {
      for (const m of line.matchAll(/style="/g)) {
        const v = line.slice(m.index + 7);
        // izinli: boş, CSS değişkeni ataması ya da accessibleBadgeStyle() (--line-color/--line-ink döndürür)
        if (v.startsWith('"') || v.startsWith("--") || (v.startsWith("${") && /^\$\{[^`]*accessibleBadgeStyle\(/.test(v))) continue;
        offenders.push(`${f.replace(ROOT, "src/")}: style="${v.slice(0, 60)}`);
      }
    }
  }
  // a11y.js yalnız yorumlarda style="" geçirir
  assert.deepEqual(offenders.filter((o) => !o.startsWith("src/views/a11y.js")), []);
});

test("badge colours become contrast-checked CSS variables", () => {
  assert.equal(accessibleBadgeStyle("#ffd000"), "--line-color:#ffd000;--line-ink:#111827");
  assert.match(accessibleBadgeStyle("#e91e76"), /^--line-color:rgb\(\d+,\d+,\d+\);--line-ink:#ffffff$/);
  assert.equal(accessibleBadgeStyle("var(--uyari)"), "--line-color:var(--uyari);--line-ink:var(--pin-yazi)");
});

test("unsafe colour values from data never reach a style attribute", () => {
  for (const bad of ["red;background:url(https://x)", "url(x)", "expression(alert(1))", "#12345g", "</style>"]) {
    assert.equal(isSafeCssColor(bad), false, bad);
    assert.equal(safeColor(bad), "var(--vurgu)");
    assert.equal(accessibleBadgeStyle(bad), "--line-color:var(--vurgu);--line-ink:var(--vurgu-yazi)");
  }
  for (const ok of ["#fff", "#0a56e0", "rgb(1, 2, 3)", "rgba(1,2,3,.5)", "hsl(200, 50%, 40%)", "var(--mod-metro)", "crimson"]) {
    assert.equal(isSafeCssColor(ok), true, ok);
  }
});
