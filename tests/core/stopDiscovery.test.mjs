import assert from "node:assert/strict";
import test, { describe } from "node:test";
import {
  buildDenizPierList,
  buildIettStopCatalog,
  buildMinibusStopCatalog,
  buildStopsGeoJson,
  collectAreaStops,
  filterStopAnnouncements,
  getLinesForStop,
  inferAreaName,
  searchAreasAndStops,
} from "../../src/core/stopDiscovery.js";

// Distant examples across Istanbul: Europe (Beylikdüzü, Sarıyer), Anatolia (Tuzla), and Adalar (Büyükada)
const SAMPLE_AG = {
  duraklar: {
    "126141": [41.01869, 28.63206, "BEYKENT METROBÜS"],
    "128551": [41.01514, 28.64151, "BEYLİKDÜZÜ CUMHURİYET MAHALLESİ"],
    "115011": [41.1684, 29.0569, "SARIYER MERKEZ"],
    "207722": [40.84428, 29.29937, "TUZLA BELEDİYESİ"],
    "225842": [40.84988, 29.29802, "TUZLA İÇMELER KÖPRÜSÜ"],
    "214431": [41.03407, 29.17485, "KÖYİÇİ"],
  },
  hatlar: [
    { kod: "34G", mb: true, yon: { G: ["126141", "128551"] } },
    { kod: "145M", mb: false, yon: { G: ["126141", "128551"] } },
    { kod: "25E", mb: false, yon: { G: ["115011"] } },
    { kod: "500T", mb: false, yon: { G: ["225842"] } },
    { kod: "130E", mb: false, yon: { G: ["207722", "225842"] } },
    { kod: "KM12", mb: false, yon: { G: ["207722"] } },
    { kod: "11ÜS", mb: false, yon: { G: ["214431"] } },
  ],
};

const SAMPLE_MINIBUS = {
  stops: [
    [41.016, 28.638, "Beylikdüzü Migros"],
    [40.845, 29.301, "Tuzla Sahil Minibüs"],
    [41.167, 29.055, "Sarıyer Çayırbaşı"],
  ],
};

const SAMPLE_DENIZ = {
  stops: [
    [40.8744, 29.1286, "Büyükada ŞH."],
    [41.1669, 29.0581, "Sarıyer ŞH."],
  ],
};

const METRO_HAT = [
  { id: 2, ad: "M2", renk: "#00994c" },
  { id: 11, ad: "T1", renk: "#0055a5" },
];
const METRO_IST = [
  { id: 201, ad: "Hacıosman", hatId: 2, hat: "M2", lat: 41.1404, lon: 29.0422 },
  { id: 301, ad: "Kabataş", hatId: 11, hat: "T1", lat: 41.0345, lon: 28.9924 },
];
const MR_IST = [{ id: "mr:5", idx: 5, ad: "Tuzla", lat: 40.82995, lon: 29.32236 }];

describe("Faz 10 — İstanbul geneli uzak durak keşfi (Avrupa, Anadolu, Adalar, tüm modlar)", () => {
  test("buildIettStopCatalog ve buildMinibusStopCatalog uzamsal ızgara ile hat indeksini kurar", () => {
    const catalog = buildIettStopCatalog(SAMPLE_AG);
    const mbCatalog = buildMinibusStopCatalog(SAMPLE_MINIBUS);
    assert.equal(catalog.stops.length, 6);
    assert.ok(catalog.grid.size >= 4);
    assert.deepEqual(getLinesForStop({ kod: "207722" }, null, catalog), ["130E", "KM12"]);
    assert.equal(mbCatalog.stops.length, 3);
    assert.ok(mbCatalog.grid.size >= 3);
  });

  test("arama sabit ilçe listesi olmadan Avrupa (Beylikdüzü, Sarıyer), Anadolu (Tuzla) ve Adalar sonuçlarını bulur", () => {
    const catalog = buildIettStopCatalog(SAMPLE_AG);
    const mbCatalog = buildMinibusStopCatalog(SAMPLE_MINIBUS);
    const piers = buildDenizPierList(SAMPLE_DENIZ);
    const baseOpts = {
      iettCatalog: catalog,
      minibusCatalog: mbCatalog,
      metroIst: METRO_IST,
      metroHat: METRO_HAT,
      mrIst: MR_IST,
      iskeleler: piers,
    };

    // Avrupa: Beylikdüzü (geocoder + İETT + minibüs)
    const bey = searchAreasAndStops("Beylikdüzü", {
      ...baseOpts,
      geocoderPlaces: [{ ad: "Beylikdüzü", alt: "Yer", lat: 41.0038, lon: 28.6373, tur: "yer" }],
    });
    assert.equal(bey.results[0]?.kind, "area");
    assert.equal(bey.results[0]?.ad, "Beylikdüzü");
    assert.ok(bey.stops.some((s) => s.tur === "otobus" && s.kod === "128551"));
    assert.ok(bey.stops.some((s) => s.tur === "minibus" && s.ad.includes("Beylikdüzü")));

    // Anadolu: Tuzla (geocoder kapalıyken bile duraklardan dinamik bölge merkezi çıkarır + Marmaray + İETT + minibüs)
    const tuzla = searchAreasAndStops("Tuzla", baseOpts);
    assert.equal(tuzla.areas[0]?.kind, "area", "çevrimdışı durumda eşleşen duraklardan dinamik bölge üretmeli");
    assert.ok(tuzla.stops.some((s) => s.tur === "marmaray" && s.ad === "Tuzla"));
    assert.ok(tuzla.stops.some((s) => s.tur === "otobus" && s.kod === "207722"));
    assert.ok(tuzla.stops.some((s) => s.tur === "minibus"));

    // Avrupa: Sarıyer (İETT + Vapur + Minibüs)
    const sariyer = searchAreasAndStops("Sarıyer", {
      ...baseOpts,
      geocoderPlaces: [{ ad: "Sarıyer", alt: "Yer", lat: 41.1686, lon: 29.0573, tur: "yer" }],
    });
    assert.equal(sariyer.results[0]?.ad, "Sarıyer");
    assert.ok(sariyer.stops.some((s) => s.tur === "vapur" && s.ad.includes("Sarıyer")));

    // Adalar: Büyükada vapur iskelesi
    const adalar = searchAreasAndStops("Büyükada", baseOpts);
    assert.ok(adalar.stops.some((s) => s.tur === "vapur" && s.ad.includes("Büyükada")));

    // Durak kodu araması
    const byCode = searchAreasAndStops("207722", baseOpts);
    assert.equal(byCode.results[0]?.kind, "stop");
    assert.equal(byCode.results[0]?.kod, "207722");
  });

  test("collectAreaStops Beylikdüzü (Avrupa), Tuzla (Anadolu) ve Adalar için yalnızca o bölgedeki tüm modları döner", async () => {
    const catalog = buildIettStopCatalog(SAMPLE_AG);
    const mbCatalog = buildMinibusStopCatalog(SAMPLE_MINIBUS);
    const piers = buildDenizPierList(SAMPLE_DENIZ);
    const common = {
      iettCatalog: catalog,
      minibusCatalog: mbCatalog,
      trStops: [],
      metroIst: METRO_IST,
      metroHat: METRO_HAT,
      mrIst: MR_IST,
      iskeleler: [],
      denizPiers: piers,
    };

    // Avrupa: Beylikdüzü
    const beyStops = await collectAreaStops({ lat: 41.016, lon: 28.638 }, { ...common, radiusM: 1500 });
    assert.ok(beyStops.some((s) => s.tur === "otobus" && s.kod === "126141"));
    assert.ok(beyStops.some((s) => s.tur === "minibus"));
    assert.ok(!beyStops.some((s) => s.kod === "207722"), "Tuzla durağı Beylikdüzü listesinde olmamalı");

    // Anadolu: Tuzla (İETT + Marmaray + Minibüs)
    const tuzlaStops = await collectAreaStops({ lat: 40.844, lon: 29.302 }, { ...common, radiusM: 1500, railRadiusM: 2500 });
    assert.ok(tuzlaStops.some((s) => s.tur === "otobus" && s.kod === "207722"));
    assert.ok(tuzlaStops.some((s) => s.tur === "marmaray" && s.ad === "Tuzla"));
    assert.ok(tuzlaStops.some((s) => s.tur === "minibus"));
    assert.ok(!tuzlaStops.some((s) => s.kod === "126141"), "Beylikdüzü durağı Tuzla listesinde olmamalı");

    // Adalar: Büyükada
    const adalarStops = await collectAreaStops({ lat: 40.8744, lon: 29.1286 }, { ...common, radiusM: 1200, railRadiusM: 1500 });
    assert.ok(adalarStops.some((s) => s.tur === "vapur" && s.ad.includes("Büyükada")));

    // Tramvay ayrımı (T1 -> tur: "tram")
    const kabatasStops = await collectAreaStops({ lat: 41.0345, lon: 28.9924 }, { ...common, radiusM: 800, railRadiusM: 800 });
    assert.ok(kabatasStops.some((s) => s.tur === "tram" && s.hat === "T1"));
  });

  test("buildStopsGeoJson tek FeatureCollection üretir ve inferAreaName sabit liste olmadan çalışır", () => {
    const fc = buildStopsGeoJson([
      { tur: "otobus", kod: "207722", ad: "Tuzla Belediyesi", lat: 40.84428, lon: 29.29937 },
      { tur: "minibus", stopId: "mb:1", ad: "Beylikdüzü Migros", lat: 41.016, lon: 28.638 },
      { tur: "vapur", ad: "Büyükada ŞH.", lat: 40.8744, lon: 29.1286 },
    ]);
    assert.equal(fc.type, "FeatureCollection");
    assert.equal(fc.features.length, 3);
    assert.deepEqual(fc.features[0].geometry.coordinates, [29.29937, 40.84428]);
    assert.equal(fc.features[1].properties.tur, "minibus");
    assert.equal(inferAreaName({ lat: 40.8744, lon: 29.1286 }, [{ tur: "vapur", ad: "Büyükada ŞH." }]), "Büyükada ŞH.");
  });

  test("filterStopAnnouncements duraktan geçen hat ve durak adına göre duyuruları süzer", () => {
    const duyurular = [
      { hatKod: "130E", mesaj: "Tuzla Belediyesi yönünde çalışma.", saat: "10:15" },
      { hatKod: "500T", mesaj: "Trafik yoğunluğu", saat: "10:20" },
      { hatKod: "KM12", mesaj: "Güzergah düzenlemesi", saat: "10:25" },
    ];
    const matched = filterStopAnnouncements(duyurular, { kod: "207722", ad: "Tuzla Belediyesi" }, ["130E", "KM12"]);
    assert.equal(matched.length, 2);
    assert.equal(matched[0].hat, "130E");
  });
});

test("sade GeoJSON yalnız katmanların okuduğu alanları taşır; kimlik dizi sırasıdır", () => {
  const stops = [
    { tur: "otobus", ad: "Köyiçi", kod: "214431", lat: 41.03, lon: 29.17, yonAci: 186, yonHedef: "Siteler", hat: "", alt: "x" },
    { tur: "metro", ad: "Taksim", id: 20, hatId: 2, lat: 41.04, lon: 28.98 },
    { tur: "otobus", ad: "Bozuk", lat: NaN, lon: 29 },
  ];
  const fc = buildStopsGeoJson(stops, { slim: true });
  assert.equal(fc.features.length, 2);
  assert.deepEqual(fc.features[0].properties, { tur: "otobus", ad: "Köyiçi", kod: "214431", yonAci: 186 });
  assert.deepEqual(fc.features[1].properties, { tur: "metro", ad: "Taksim" });
  assert.equal(fc.features[1].id, 2, "kimlik - 1 = durak dizisindeki sıra");
  const full = buildStopsGeoJson(stops);
  assert.ok(JSON.stringify(fc).length < JSON.stringify(full).length / 1.5, "worker'a giden veri belirgin küçük");
});
