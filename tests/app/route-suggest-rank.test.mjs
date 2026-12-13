import test from "node:test";
import assert from "node:assert/strict";
import { oneriSirala } from "../../src/views/route/form.js";

const norm = (s) => String(s).toLocaleLowerCase("tr").trim();

test("öneri: adı birebir tutan yer, benzer adlı uzak duraktan önce", () => {
  const list = [
    { ad: "Ayasofya Caddesi", tur: "durak" },
    { ad: "KÜÇÜK AYASOFYA", tur: "durak" },
    { ad: "Ayasofya", tur: "yer" },
  ];
  assert.deepEqual(oneriSirala("ayasofya", list, norm).map((x) => x.ad), ["Ayasofya", "Ayasofya Caddesi", "KÜÇÜK AYASOFYA"]);
});

test("öneri: birebir durak, kısmi eşleşmelerden önce; eşitlikte sıra korunur", () => {
  const list = [{ ad: "Kadıköy Metro M4", tur: "durak" }, { ad: "Kadıköy", tur: "durak" }, { ad: "Moda", tur: "yer" }];
  assert.deepEqual(oneriSirala("Kadıköy", list, norm).map((x) => x.ad), ["Kadıköy", "Kadıköy Metro M4", "Moda"]);
});
