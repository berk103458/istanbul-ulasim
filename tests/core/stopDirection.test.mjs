import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { describe } from "node:test";
import { fileURLToPath } from "node:url";

import { Core } from "../../src/core/geo.js";
import {
  computeIettStopDirections,
  decodeCompactDirection,
  formatStopDirection,
  formatStopNameWithDirection,
  inferFerryPierDirection,
  inferMarmarayStationDirection,
  inferMinibusDirection,
  inferRailStationDirection,
  isStreetLikeTarget,
  sanitizeDirection,
} from "../../src/core/stopDirection.js";
import { buildIettStopCatalog, buildStopsGeoJson } from "../../src/core/stopDiscovery.js";
import { getLang, setLang } from "../../src/i18n/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..", "..");
const iettAg = JSON.parse(fs.readFileSync(path.join(root, "public", "data", "iett-ag.json"), "utf8"));
const metroAg = JSON.parse(fs.readFileSync(path.join(root, "public", "data", "metro-ag.json"), "utf8"));

function angleDiff(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

describe("Faz 13 — Durak yön çıkarımı ve statik kapsam", () => {
  test("öncelik sırası: İETT yön alanı > güzergah son/önemli durağı > pusula yönü", (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    setLang("tr");

    const syntheticAg = {
      duraklar: {
        "1001": [41.030, 29.170, "KÖYİÇİ"],
        "1002": [41.031, 29.170, "KÖYİÇİ"],
        "1003": [41.040, 29.170, "ÇAVUŞBAŞI"],
        "1004": [41.020, 29.170, "ÜSKÜDAR"],
        "1005": [41.050, 29.170, "TERMİNAL SON DURAK"],
      },
      hatlar: [
        { kod: "11P", mb: false, yon: { G: ["1003", "1001", "1004"], D: ["1004", "1002", "1003", "1005"] } },
      ],
    };

    // Priority 1: explicit IETT SYON overrides route sequence, while bare "G" is ignored
    const res = computeIettStopDirections(syntheticAg, {
      iettStopYon: { "1001": "ÜSKÜDAR", "1002": "G" },
    });

    const d1 = res.byCode.get("1001");
    assert.equal(d1.yonKaynak, "iett");
    assert.equal(d1.yonHedef, "Üsküdar");
    assert.equal(formatStopDirection(d1), "Üsküdar yönü");

    // Priority 2: route-sequence terminus (bare "G" ignored, "SON DURAK" suffix cleaned)
    const d2 = res.byCode.get("1002");
    assert.equal(d2.yonKaynak, "terminus");
    assert.equal(d2.yonHedef, "Terminal");
    assert.equal(formatStopDirection(d2), "Terminal yönü");

    // Priority 3: terminus-only stop falls back to compass bearing from geometry (northbound)
    const d5 = res.byCode.get("1005");
    assert.equal(d5.yonKaynak, "compass");
    assert.equal(d5.yonTip, "compass");
    assert.equal(d5.yonHedef, "N");
    assert.equal(formatStopDirection(d5), "Kuzey yönü");

    setLang("en");
    assert.equal(formatStopDirection(d1), "Toward Üsküdar");
    assert.equal(formatStopDirection(d5), "Heading North");
  });

  test("statik iett-ag.json ön hesaplı yön verisi taşır ve 13.201 durakta %100 kapsama ulaşır", () => {
    const totalStops = Object.keys(iettAg.duraklar).length;
    const precomputedCount = Object.keys(iettAg.yonler || {}).length;
    assert.ok(totalStops > 13000, "iett-ag.json tüm İETT duraklarını içermeli");
    assert.equal(precomputedCount, totalStops, "her İETT durağı için ön hesaplı yön olmalı");
    assert.equal(iettAg.yonMeta?.coveragePct, 100);

    // Madde 8: sokak/cadde adı olup güzergâh açısı da olmayan etiket gösterilmez (pusulaya
    // çevrilemez). Bu yalnız istisnai duraklarda olur.
    const dropped = Object.values(iettAg.yonler).filter((tuple) => decodeCompactDirection(tuple) === null);
    assert.ok(dropped.every(([label, aci]) => isStreetLikeTarget(label) && aci < 0), JSON.stringify(dropped));
    assert.ok(dropped.length <= totalStops * 0.001);
    const catalog = buildIettStopCatalog(iettAg);
    assert.equal(catalog.stopDirectionsIndex.size, totalStops - dropped.length);
  });

  test("Köyiçi (Çekmeköy) iki yönü (214431 ve 214432) ayırt edilir ve zıt açılara sahiptir", (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));

    const catalog = buildIettStopCatalog(iettAg);
    const s1 = catalog.byCode.get("214431");
    const s2 = catalog.byCode.get("214432");
    assert.ok(s1 && s2, "Çekmeköy Köyiçi iki durağı da katalogda olmalı");
    assert.equal(s1.ad, "Köyiçi");
    assert.equal(s2.ad, "Köyiçi");
    assert.ok(s1.yonHedef && s2.yonHedef, "iki Köyiçi durağının da yön hedefi olmalı");
    assert.notEqual(s1.yonHedef, s2.yonHedef, "aynı adlı iki Köyiçi durağı farklı yön göstermeli");
    assert.ok(Number.isFinite(s1.yonAci) && Number.isFinite(s2.yonAci), "iki durağın da yön açısı olmalı");
    assert.ok(angleDiff(s1.yonAci, s2.yonAci) > 120, `zıt yön açıları beklenir (aldı: ${s1.yonAci}° vs ${s2.yonAci}°)`);

    setLang("tr");
    const lbl1Tr = formatStopNameWithDirection(s1.ad, s1);
    const lbl2Tr = formatStopNameWithDirection(s2.ad, s2);
    assert.match(lbl1Tr, /^Köyiçi · .+ yönü$/);
    assert.match(lbl2Tr, /^Köyiçi · .+ yönü$/);
    assert.notEqual(lbl1Tr, lbl2Tr);

    setLang("en");
    const lbl1En = formatStopNameWithDirection(s1.ad, s1);
    const lbl2En = formatStopNameWithDirection(s2.ad, s2);
    assert.match(lbl1En, /^Köyiçi · Toward .+$/);
    assert.match(lbl2En, /^Köyiçi · Toward .+$/);
    assert.notEqual(lbl1En, lbl2En);
  });

  test("Kadıköy ve Mecidiyeköy gibi yoğun duraklar net ve ayırt edici yönlere sahiptir", (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    setLang("tr");

    const catalog = buildIettStopCatalog(iettAg);

    // Kadıköy yoğun peronları ve karşılıklı duraklar
    const kad1 = catalog.byCode.get("401031");
    const kad2 = catalog.byCode.get("402031");
    const kadIhl1 = catalog.byCode.get("205561");
    const kadIhl2 = catalog.byCode.get("205562");
    assert.ok(kad1?.yonHedef && kad2?.yonHedef);
    assert.notEqual(kad1.yonHedef, kad2.yonHedef);
    assert.equal(formatStopDirection(kad2), "Üsküdar Marmaray yönü");
    assert.equal(formatStopDirection(kadIhl1), "Kadıköy yönü");
    assert.notEqual(kadIhl1.yonHedef, kadIhl2.yonHedef);

    // Mecidiyeköy Metrobüs (900091 Avrupa / Avcılar vs 900092 Anadolu / Söğütlüçeşme) ve otobüs durakları
    const mecMb1 = catalog.byCode.get("900091");
    const mecMb2 = catalog.byCode.get("900092");
    const mecBus1 = catalog.byCode.get("132431");
    const mecBus2 = catalog.byCode.get("309101");
    assert.ok(mecMb1?.yonHedef && mecMb2?.yonHedef);
    assert.notEqual(mecMb1.yonHedef, mecMb2.yonHedef);
    assert.equal(formatStopDirection(mecMb2), "Söğütlüçeşme yönü");
    assert.ok(angleDiff(mecMb1.yonAci, mecMb2.yonAci) > 140);
    assert.ok(mecBus1?.yonHedef && mecBus2?.yonHedef);
    assert.notEqual(mecBus1.yonHedef, mecBus2.yonHedef);
  });

  test("aynı adlı yakın çok yönlü duraklar İstanbul genelinde %99+ oranında ayırt edilir", () => {
    const catalog = buildIettStopCatalog(iettAg);
    const byName = new Map();
    for (const s of catalog.stops) {
      let arr = byName.get(s._norm);
      if (!arr) {
        arr = [];
        byName.set(s._norm, arr);
      }
      arr.push(s);
    }

    let closeGroups = 0;
    let distinctGroups = 0;
    for (const list of byName.values()) {
      if (list.length < 2) continue;
      const close = list.filter((a) => list.some((b) => b.kod !== a.kod && Core.mesafe(a, b) < 250));
      if (close.length < 2) continue;
      closeGroups++;
      const uniq = new Set(close.map((c) => `${c.yonTip}:${c.yonHedef}`));
      if (uniq.size >= 2) distinctGroups++;
    }

    const ratio = distinctGroups / closeGroups;
    assert.ok(closeGroups > 4000, `en az 4000 aynı adlı durak çifti beklenir (bulundu: ${closeGroups})`);
    assert.ok(ratio >= 0.99, `aynı adlı durak çiftleri >= %99 ayırt edilmeli (bulundu: ${(ratio * 100).toFixed(2)}%)`);

    // Ring hattı çakışma çözümü (Tayakadın 109541 vs 109542)
    const t1 = catalog.byCode.get("109541");
    const t2 = catalog.byCode.get("109542");
    assert.ok(t1?.yonHedef && t2?.yonHedef);
    assert.notEqual(t1.yonHedef, t2.yonHedef);
  });

  test("Metro, tramvay, Marmaray ve vapur yön/peron gösterir; minibüste veri yoksa yön uydurulmaz", (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));

    const m2Stations = metroAg.istasyonlar.filter((s) => s.hat === "M2").sort((a, b) => a.sira - b.sira);
    const m2Start = inferRailStationDirection(m2Stations[0], m2Stations);
    const m2Mid = inferRailStationDirection(m2Stations[5], m2Stations);
    assert.equal(m2Start.yonHedef, "Hacıosman");
    assert.ok(Number.isFinite(m2Start.yonAci), "metro uç istasyonu tek yönlü açı taşır");
    assert.equal(m2Mid.yonHedef, "Yenikapı / Hacıosman");
    assert.equal(m2Mid.yonAci, null, "çift yönlü metro istasyonuna tek yönlü ok çizilmez");

    const t1Stations = metroAg.istasyonlar.filter((s) => s.hat === "T1").sort((a, b) => a.sira - b.sira);
    const t1End = inferRailStationDirection(t1Stations[0], t1Stations);
    assert.equal(t1End.yonHedef, "Bağcılar");

    const mrStations = [
      { ad: "Gebze", idx: 0, lat: 40.78425, lon: 29.40956 },
      { ad: "Üsküdar", idx: 1, lat: 41.02576, lon: 29.01379 },
      { ad: "Halkalı", idx: 2, lat: 41.01784, lon: 28.76644 },
    ];
    const mrGebze = inferMarmarayStationDirection(mrStations[0], mrStations);
    const mrUskudar = inferMarmarayStationDirection(mrStations[1], mrStations);
    const mrHalkali = inferMarmarayStationDirection(mrStations[2], mrStations);
    assert.equal(mrGebze.yonHedef, "Halkalı");
    assert.equal(mrHalkali.yonHedef, "Gebze");
    assert.equal(mrUskudar.yonHedef, "Gebze / Halkalı");

    const kadikoyPier = inferFerryPierDirection({ ad: "Kadıköy İDO" });
    const buyukadaPier = inferFerryPierDirection({ ad: "Büyükada ŞH." });
    assert.equal(kadikoyPier.yonTip, "pier");
    assert.equal(kadikoyPier.yonHedef, "Kadıköy");

    // Minibus without direction data -> null & empty string
    const mbEmpty = inferMinibusDirection({ tur: "minibus", stopId: "mb:0", ad: "D-100 Karayolu" });
    assert.equal(mbEmpty, null);
    assert.equal(formatStopDirection(mbEmpty), "");

    setLang("tr");
    assert.equal(formatStopDirection(mrGebze), "Halkalı yönü");
    assert.equal(formatStopDirection(m2Start), "Hacıosman yönü");
    assert.equal(formatStopDirection(kadikoyPier), "Kadıköy iskelesi");
    assert.equal(formatStopDirection(buyukadaPier), "Büyükada iskelesi");

    setLang("en");
    assert.equal(formatStopDirection(mrGebze), "Toward Halkalı");
    assert.equal(formatStopDirection(m2Start), "Toward Hacıosman");
    assert.equal(formatStopDirection(kadikoyPier), "Kadıköy pier");
    assert.equal(formatStopDirection(buyukadaPier), "Büyükada pier");

    // GeoJSON emits yonAci >= 0 for directional bus stops and -1 for minibus stops
    const fc = buildStopsGeoJson([
      { tur: "otobus", kod: "214431", ad: "Köyiçi", lat: 41.03407, lon: 29.17485, yonHedef: "Siteler", yonTip: "target", yonAci: 186 },
      { tur: "minibus", stopId: "mb:0", ad: "D-100", lat: 41.025, lon: 28.465, yonHedef: "", yonTip: "", yonAci: null },
    ]);
    assert.equal(fc.features[0].properties.yonHedef, "Siteler");
    assert.equal(fc.features[0].properties.yonAci, 186);
    assert.equal(fc.features[1].properties.yonHedef, "");
    assert.equal(fc.features[1].properties.yonAci, -1);

    // Compact tuple decode check
    assert.deepEqual(decodeCompactDirection(["Siteler", 186, "m"]), {
      yonHedef: "Siteler",
      yonTip: "target",
      yonAci: 186,
      yonKaynak: "nextMajor",
    });
  });
});

// Ekran geri bildirimi Madde 8: yön etiketi komşu durak ya da sokak/cadde adı olmaz.

describe("Madde 8 — tanınmayan yön etiketleri", () => {
  test("sokak/cadde adları tanınır; semt, aktarma ve terminus adları tanınmaz", () => {
    for (const s of ["Kelkit Sokak", "55. Sokak", "Anadolu Caddesi", "Atatürk Bulvarı", "Fesleğen Sk.", "Bağdat Cd."]) {
      assert.equal(isStreetLikeTarget(s), true, s);
    }
    for (const s of ["Kadıköy", "Üsküdar", "Avcılar Metrobüs", "Sokullu", "Caddebostan", "İ.Ü. Cerrahpaşa Avc. Kamp"]) {
      assert.equal(isStreetLikeTarget(s), false, s);
    }
  });

  test("hazır veride sonraki durak ve sokak adları pusula yönüne çevrilir", (t) => {
    const prevLang = getLang();
    t.after(() => setLang(prevLang));
    setLang("tr");
    const next = decodeCompactDirection(["Kelkit Sokak", 10, "n"]);
    assert.equal(next.yonTip, "compass");
    assert.equal(next.yonHedef, "N");
    assert.equal(formatStopDirection(next), "Kuzey yönü");
    assert.equal(decodeCompactDirection(["Anadolu Caddesi", 180, "t"]).yonHedef, "S");
    assert.equal(decodeCompactDirection(["Marmara Caddesi", -1, "m"]), null);
    assert.equal(decodeCompactDirection(["Kadıköy", 90, "t"]).yonHedef, "Kadıköy");
    assert.equal(sanitizeDirection({ yonHedef: "Kelkit Sokak", yonTip: "target", yonKaynak: "iett", yonAci: 0 }).yonHedef, "Kelkit Sokak");

    // Gerçek veri: hiçbir durak etiketi sokak/cadde adı ya da sonraki durak değildir.
    const bad = Object.values(iettAg.yonler).map(decodeCompactDirection)
      .filter((d) => d && d.yonKaynak !== "iett" && (d.yonKaynak === "nextStop" || isStreetLikeTarget(d.yonHedef)));
    assert.deepEqual(bad, []);
  });

  test("aynı adlı yakın iki durak sonraki durak adıyla değil pusula ya da terminusla ayrılır", () => {
    const ag = {
      duraklar: {
        "1": [41.0300, 29.1700, "ÇARŞI"],
        "2": [41.0301, 29.1703, "ÇARŞI"],
        "3": [41.0400, 29.1700, "KELKİT SOKAK"],
        "4": [41.0200, 29.1700, "ERGUVAN SOKAK"],
      },
      hatlar: [{ kod: "X1", mb: false, yon: { G: ["1", "3"], D: ["2", "4"] } }],
    };
    const res = computeIettStopDirections(ag);
    const a = res.byCode.get("1");
    const b = res.byCode.get("2");
    for (const d of [a, b]) {
      assert.ok(d, "etiket var");
      assert.notEqual(d.yonKaynak, "nextStop");
      assert.equal(isStreetLikeTarget(d.yonHedef), false, d.yonHedef);
    }
    assert.notEqual(a.yonHedef, b.yonHedef);
  });
});
