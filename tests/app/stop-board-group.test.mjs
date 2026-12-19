// Durak panosu: aynı hattın aynı yöne kalkışları tek satır, sonraki saatleri altında.
import assert from "node:assert/strict";
import test from "node:test";
import { hatBasinaGrupla } from "../../src/views/stopDetail/bus.js";
import { renderStopBoardRowHTML } from "../../src/views/stopDetail/rows.js";

const k = (hat, yon, kalan, saatStr, o = {}) => ({ hat, yon, kalan, saatStr, scheduled: true, ...o });

test("aynı hat ve yön tek grupta; farklı yön ve vapur ayrı", () => {
  const g = hatBasinaGrupla([
    k("11ÇB", "ELMALIKENT", 3, "17:26"),
    k("11ÇB", "Elmalıkent", 14, "17:37"),
    k("11ÇB", "KAVACIK AKTARMA", 18, "17:41"),
    k("11ÇB", "ELMALIKENT", 40, "18:03"),
    k("11ÇB", "ELMALIKENT", 70, "18:33"),
    k("11ÇB", "ELMALIKENT", 5, "17:28", { ferry: true }),
  ]);
  assert.deepEqual(g.map((x) => [x.ilk.saatStr, x.sonraki]), [["17:26", ["17:37", "18:03"]], ["17:41", []], ["17:28", []]]);
});

test("satır: son durak okunur yazılır, sonraki saatler dakikanın altında", () => {
  const html = renderStopBoardRowHTML(k("122Y", "YEŞİLTEPE SON DURAK", 2, "17:25"), ["17:55", "18:25"]);
  assert.match(html, /<span>Yeşiltepe Son Durak<\/span>/);
  assert.match(html, /eta-sonraki">[\s\S]*17:55, 18:25<\/span>/);
  assert.match(renderStopBoardRowHTML(k("M", "Kadıköy İDO", 2, "17:25")), /<span>Kadıköy İDO<\/span>/);
  assert.doesNotMatch(renderStopBoardRowHTML(k("M", "X", 2, "17:25")), /eta-sonraki/);
});
