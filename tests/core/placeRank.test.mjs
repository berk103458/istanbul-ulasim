import test from "node:test";
import assert from "node:assert/strict";
import { yerSirala, yerSinifi, aramaNorm } from "../../src/core/placeRank.js";
import { oneriSirala } from "../../src/views/route/form.js";

// u06/u07 (Rota) ve u30 (Yakınımda) ekranlarındaki "Halkalı" sonucunun sadeleştirilmiş hali.
const halkaliRota = [
  { ad: "HALKALI", tur: "durak", kod: "1" },
  { ad: "HALKALI", tur: "durak", kod: "2" },
  { ad: "HALKALI CAMİİ", tur: "durak", kod: "3" },
  { ad: "HALKALI", tur: "durak", kod: "4" },
  { ad: "HALKALI", tur: "durak", kod: "5" },
  { ad: "HALKALI", tur: "durak", kod: "6" },
  { ad: "Halkalı Caddesi", tur: "yer", placeType: "STREET" },
  { ad: "HALKALI MARMARAY", tur: "durak", kod: "7" },
  { ad: "Halkalı", tur: "marmaray" },
  { ad: "Halkalı", tur: "yer", placeType: "PLACE" },
];

test("Halkalı: bölge ve raylı istasyon, aynı adlı otobüs duraklarından önce", () => {
  const out = yerSirala("Halkalı", halkaliRota);
  assert.deepEqual(out.slice(0, 2).map((x) => x.tur), ["yer", "marmaray"]);
  const ilkOtobus = out.findIndex((x) => x.tur === "durak");
  assert.equal(ilkOtobus, 2);
  // Aynı adlı otobüs durağının tekrarları ilk HALKALI'dan sonra, "HALKALI MARMARAY"dan sonra gelir.
  assert.deepEqual(out.slice(2, 5).map((x) => x.kod), ["1", "3", "7"]);
  assert.equal(out.at(-1).placeType, "STREET");
});

test("Yakınımda (kind) ve Rota (tur) biçimleri aynı sırayı verir", () => {
  const yakin = [
    { kind: "stop", tur: "otobus", ad: "HALKALI", kod: "1" },
    { kind: "stop", tur: "marmaray", ad: "Halkalı" },
    { kind: "area", ad: "Halkalı" },
  ];
  const rota = [
    { tur: "durak", ad: "HALKALI", kod: "1" },
    { tur: "marmaray", ad: "Halkalı" },
    { tur: "yer", ad: "Halkalı" },
  ];
  assert.deepEqual(yerSirala("halkali", yakin).map(yerSinifi), yerSirala("halkali", rota).map(yerSinifi));
  assert.deepEqual(yerSirala("halkali", rota).map(yerSinifi), [0, 1, 3]);
});

test("durak kodu birebir en üstte; eşleşme gücü sınıftan önce gelir", () => {
  const list = [{ ad: "Moda", tur: "yer" }, { ad: "Kadıköy Moda", tur: "metro" }, { ad: "X", tur: "durak", kod: "212345" }];
  assert.equal(yerSirala("212345", list)[0].kod, "212345");
  assert.deepEqual(yerSirala("moda", list.slice(0, 2)).map((x) => x.ad), ["Moda", "Kadıköy Moda"]);
});

test("oneriSirala ortak kuralı kullanır ve girdiyi değiştirmez", () => {
  const kopya = halkaliRota.slice();
  assert.deepEqual(oneriSirala("Halkalı", halkaliRota), yerSirala("Halkalı", halkaliRota));
  assert.deepEqual(halkaliRota, kopya);
  assert.equal(aramaNorm("HALKALI Çİ"), "halkalici");
});
