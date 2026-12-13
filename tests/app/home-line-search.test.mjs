import test from "node:test";
import assert from "node:assert/strict";
import { lineMatches } from "../../src/app/homeSearch.js";

const lines = [
  { kod: "500T", ad: "Tuzla - Cevizlibağ" },
  { kod: "500L", ad: "Sefaköy - Tuzla" },
  { kod: "15F", ad: "Kadıköy - Beykoz" },
  { kod: "15", ad: "Üsküdar - Beykoz" },
  { kod: "34AS", ad: "Avcılar - Söğütlüçeşme" },
];

test("hat kodu: tam eşleşme önce, küçük harf ve boşluk sorun değil", () => {
  assert.deepEqual(lineMatches("500t", lines).map((x) => x.hat), ["500T"]);
  assert.deepEqual(lineMatches("15", lines).map((x) => x.hat), ["15", "15F"]);
  assert.deepEqual(lineMatches("34 as", lines).map((x) => x.hat), ["34AS"]);
  assert.equal(lineMatches("500", lines).length, 2);
});

test("rakamsız sorgu (semt/durak adı) hat aramasına girmez", () => {
  assert.deepEqual(lineMatches("Kadıköy", lines), []);
  assert.deepEqual(lineMatches("", lines), []);
  assert.deepEqual(lineMatches("500T", null), []);
});
