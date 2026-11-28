import assert from "node:assert/strict";
import test, { describe } from "node:test";
import {
  buildIettStopCatalog,
  collectAreaStops,
  filterStopAnnouncements,
  getLinesForStop,
  inferAreaName,
  searchAreasAndStops,
} from "../../src/core/stopDiscovery.js";

const SAMPLE_AG = {
  duraklar: {
    "224671": [40.99101, 29.02563, "KADIKÖY ÇARŞI"],
    "224691": [40.98996, 29.02984, "ALTIYOL"],
    "224711": [40.9827, 29.0281, "MODA İLKOKULU"],
    "214431": [41.03407, 29.17485, "KÖYİÇİ"],
  },
  hatlar: [
    { kod: "19F", mb: false, yon: { G: ["224671", "224691"], D: ["224691"] } },
    { kod: "14R", mb: false, yon: { G: ["224671"], D: ["224671"] } },
    { kod: "4", mb: false, yon: { G: ["224671", "224711"] } },
    { kod: "11ÜS", mb: false, yon: { G: ["214431"] } },
  ],
};

const METRO_HAT = [{ id: 4, ad: "M4", renk: "#e11d48" }];
const METRO_IST = [{ id: 104, ad: "Kadıköy", hatId: 4, hat: "M4", lat: 40.9906, lon: 29.0229 }];
const MR_IST = [{ id: "mr:26", idx: 26, ad: "Söğütlüçeşme", lat: 40.9909, lon: 29.0376 }];
const PIERS = [{ ad: "Kadıköy", lat: 40.9922, lon: 29.0222, op: "Şehir Hatları" }];

describe("Faz 10 — Uzak durak keşfi ve bölge arama", () => {
  test("buildIettStopCatalog durak-hat indeksini kurar ve getLinesForStop doğal sırada döner", () => {
    const catalog = buildIettStopCatalog(SAMPLE_AG);
    assert.equal(catalog.stops.length, 4);
    assert.deepEqual(getLinesForStop({ kod: "224671" }, null, catalog), ["4", "14R", "19F"]);
    assert.deepEqual(getLinesForStop({ kod: "214431" }, null, catalog), ["11ÜS"]);
  });

  test("arama kutusu semt/mahalle (Kadıköy, Moda, Üsküdar) ve durak adı/kodu eşleştirir", () => {
    const catalog = buildIettStopCatalog(SAMPLE_AG);
    const opts = { iettCatalog: catalog, metroIst: METRO_IST, metroHat: METRO_HAT, mrIst: MR_IST, iskeleler: PIERS };

    for (const [query, expectedArea] of [
      ["Kadıköy", "Kadıköy"],
      ["kadikoy", "Kadıköy"],
      ["Moda", "Moda"],
      ["Üsküdar", "Üsküdar"],
      ["uskudar", "Üsküdar"],
    ]) {
      const res = searchAreasAndStops(query, opts);
      assert.equal(res.results[0]?.kind, "area", `${query} için ilk sonuç bölge olmalı`);
      assert.equal(res.results[0]?.ad, expectedArea);
    }

    const stopByName = searchAreasAndStops("köy içi", opts);
    assert.ok(stopByName.stops.some((s) => s.kod === "214431"), "boşluklu 'köy içi' sorgusu KÖYİÇİ durağını bulmalı");

    const stopByCode = searchAreasAndStops("224671", opts);
    assert.equal(stopByCode.results[0]?.kind, "stop");
    assert.equal(stopByCode.results[0]?.kod, "224671");
  });

  test("collectAreaStops Kadıköy bölgesindeki otobüs, metro, Marmaray ve vapur duraklarını toplar ve Transitous stopId birleştirir", async () => {
    const catalog = buildIettStopCatalog(SAMPLE_AG);
    const kadikoyCenter = { lat: 40.9904, lon: 29.0235 };

    const stops = await collectAreaStops(kadikoyCenter, {
      iettCatalog: catalog,
      trStops: [
        { stopId: "tr:224671", kod: "224671", ad: "KADIKÖY ÇARŞI", lat: 40.99101, lon: 29.02563, modlar: ["BUS"] },
      ],
      metroIst: METRO_IST,
      metroHat: METRO_HAT,
      mrIst: MR_IST,
      iskeleler: PIERS,
      radiusM: 1200,
      railRadiusM: 1600,
    });

    assert.ok(stops.some((s) => s.tur === "otobus" && s.kod === "224671" && s.stopId === "tr:224671"));
    assert.ok(stops.some((s) => s.tur === "rayli" && s.ad === "Kadıköy"));
    assert.ok(stops.some((s) => s.tur === "marmaray" && s.ad === "Söğütlüçeşme"));
    assert.ok(stops.some((s) => s.tur === "vapur" && s.ad === "Kadıköy"));
    assert.ok(!stops.some((s) => s.kod === "214431"), "Çekmeköy durağı Kadıköy listesinde olmamalı");

    // Sorted by distance ascending
    for (let i = 1; i < stops.length; i++) {
      assert.ok(stops[i].m >= stops[i - 1].m);
    }

    // Viewport bounds filtering
    const bounded = await collectAreaStops(kadikoyCenter, {
      bounds: { south: 40.988, north: 40.993, west: 29.021, east: 29.027 },
      iettCatalog: catalog,
      trStops: [],
      metroIst: METRO_IST,
      metroHat: METRO_HAT,
      mrIst: MR_IST,
      iskeleler: PIERS,
    });
    assert.ok(bounded.some((s) => s.kod === "224671"));
    assert.ok(!bounded.some((s) => s.kod === "224711"), "bounds dışındaki Moda durağı gelmemeli");
  });

  test("inferAreaName harita ortasından bölge adını bulur", () => {
    assert.equal(inferAreaName({ lat: 40.9905, lon: 29.024 }), "Kadıköy");
    assert.equal(inferAreaName({ lat: 40.9825, lon: 29.028 }), "Moda");
    assert.equal(inferAreaName({ lat: 41.0259, lon: 29.015 }), "Üsküdar");
  });

  test("filterStopAnnouncements duraktan geçen hat ve durak adına göre duyuruları süzer", () => {
    const duyurular = [
      { hatKod: "19F", mesaj: "Güzergah değişikliği yapılmıştır.", saat: "10:15" },
      { hatKod: "500T", mesaj: "Trafik yoğunluğu", saat: "10:20" },
      { hatKod: "10B", mesaj: "KADIKÖY ÇARŞI durağı geçici olarak taşınmıştır.", saat: "10:25" },
    ];
    const matched = filterStopAnnouncements(duyurular, { kod: "224671", ad: "Kadıköy Çarşı" }, ["19F", "14R"]);
    assert.equal(matched.length, 2);
    assert.equal(matched[0].hat, "10B", "durağı doğrudan anan duyuru öncelikli olmalı");
    assert.equal(matched[1].hat, "19F");
  });
});
