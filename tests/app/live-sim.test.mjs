import test from "node:test";
import assert from "node:assert/strict";
import {
  kalktiMi, seferAdaylari, yaklasanSimule, adaySimule, aralik, duyuruEtkisi, bacakHizi, SIM_MAX_YAS_DK,
} from "../../src/engines/liveSim.js";
import { seferAyristir } from "../../src/core/api.js";
import { describeEtaTrust } from "../../src/ui/etaIndicators.js";

// Doğu-batı düz hat: 12 durak, ~505 m arayla.
const liste = Array.from({ length: 12 }, (_, i) => ({ kod: String(i), ad: `D${i}`, lat: 41.0, lon: 29.0 + i * 0.006 }));
const NOW = Date.UTC(2026, 11, 14, 17, 20); // yalnız ms aritmetiği için
const SIMDI = 20 * 60 + 20; // 20:20
const hizFn = (_a, _b, gozlenen) => bacakHizi({ gozlenen, tipik: 18 });
const sim = (adaylar, hedefIndex = 8, nowMs = NOW) =>
  yaklasanSimule({ liste, adaylar, hedefIndex, nowMs, hizFn, yon: "G" });

test("sefer başında bekleyen araç kalkmış sayılmaz; hat ortasındaki araç kalkmıştır", () => {
  assert.equal(kalktiMi(liste, { lat: 41.0, lon: 29.0005 }, { hizKmSa: 0 }).kalkti, false);
  assert.equal(kalktiMi(liste, { lat: 41.0, lon: 29.0005 }, { hizKmSa: null }).neden, "sefer-basi");
  assert.equal(kalktiMi(liste, liste[5], { hizKmSa: 0 }).kalkti, true, "ara durakta duran araç seferdedir");
  assert.equal(kalktiMi(liste, liste[11], {}).neden, "sefer-sonu");
});

test("20:30 kalkışlı sefer 20:20'de yolda gösterilmez: yalnız tarife (kalkış + yol süresi)", () => {
  const bekleyen = { kapino: "A-1", gercek: { lat: 41.0, lon: 29.0003, ms: NOW - 60e3 }, hiz: 0 };
  const adaylar = seferAdaylari({
    liste, araclar: [bekleyen], kalkislarDk: [20 * 60 + 30], simdiDk: SIMDI, nowMs: NOW, sonBasariMs: NOW - 60e3, tipikHiz: 18,
  });
  assert.equal(adaylar.length, 1);
  assert.equal(adaylar[0].tur, "plan");
  assert.equal(adaylar[0].kapino, "A-1", "bekleyen araç o seferi yapacak");
  const [x] = sim(adaylar);
  assert.equal(x.scheduled, true);
  assert.notEqual(x.t.durumKod, "SIMULATED");
  assert.ok(x.t.dakika >= 10, `kalkıştan önce varamaz: ${x.t.dakika}`);
  const st = adaySimule(liste, adaylar[0], { nowMs: NOW, hizFn });
  assert.equal(st.bekliyor, true, "kalkış saatinden önce ilerletilmez");
});

test("kalkış saati geçti ve veri hâlâ yoksa sefer o saatte kalkmış sayılıp trafikle ilerletilir", () => {
  const sonra = NOW + 15 * 60e3; // 20:35
  const adaylar = seferAdaylari({
    liste, araclar: [], kalkislarDk: [20 * 60 + 30], simdiDk: SIMDI + 15, nowMs: sonra, sonBasariMs: NOW - 60e3, tipikHiz: 18,
  });
  const [x] = sim(adaylar, 8, sonra);
  assert.equal(x.t.durumKod, "SIMULATED");
  assert.equal(x.t.kaynak, "plan");
  assert.equal(x.t.sonGuncellemeSn, null, "planlı seferde GPS yaşı yok");
  assert.ok(x.bus.simKonum.lon > liste[0].lon, "ilk duraktan ayrılmış");
  // Trafik yavaşsa (koridor 10 km/sa) aynı sefer daha geç gelir.
  const yavas = yaklasanSimule({
    liste, adaylar, hedefIndex: 8, nowMs: sonra, yon: "G",
    hizFn: (_a, _b, g) => bacakHizi({ gozlenen: g, tipik: 18, koridor: 10 }),
  })[0];
  assert.ok(yavas.t.dakika > x.t.dakika, `trafik etkisi: ${yavas.t.dakika} > ${x.t.dakika}`);
});

test("canlı veri varken görülmemiş geçmiş sefer uydurulmaz; veri kesildikten sonraki kalkış simüle edilir", () => {
  const adaylar = seferAdaylari({
    liste, araclar: [], kalkislarDk: [20 * 60 + 5, 20 * 60 + 15], simdiDk: SIMDI, nowMs: NOW,
    sonBasariMs: NOW - 10 * 60e3, // 20:10'a kadar veri vardı
    tipikHiz: 18,
  });
  assert.deepEqual(adaylar.map((a) => a.kalkisDk), [20 * 60 + 15]);
});

test("kalkmış araç kendi planlı seferini karşılar; aynı sefer ikinci kez simüle edilmez", () => {
  const arac = { kapino: "B-2", gercek: { ...liste[3], ms: NOW - 2 * 60e3 }, hiz: 20 };
  const adaylar = seferAdaylari({
    liste, araclar: [arac], kalkislarDk: [20 * 60 + 10, 20 * 60 + 40], simdiDk: SIMDI, nowMs: NOW, sonBasariMs: NOW - 2 * 60e3, tipikHiz: 18,
  });
  assert.deepEqual(adaylar.map((a) => a.tur), ["arac", "plan"]);
  assert.equal(adaylar[1].kalkisDk, 20 * 60 + 40);
});

test("İETT iptal duyurusu varsa planlı sefer simüle edilmez; gecikme duyurusu süreyi uzatır", () => {
  const iptal = duyuruEtkisi([{ hatKod: "14BK", mesaj: "Hattımızın seferleri bugün yapılamayacaktır." }]);
  assert.equal(iptal.iptal, true);
  const adaylar = seferAdaylari({
    liste, araclar: [], kalkislarDk: [20 * 60 + 25], simdiDk: SIMDI, nowMs: NOW, sonBasariMs: null, tipikHiz: 18, duyuru: iptal,
  });
  assert.equal(adaylar.length, 0);
  assert.equal(duyuruEtkisi([{ hatKod: "14BK", mesaj: "Yoğun trafik nedeniyle gecikmeler yaşanmaktadır." }]).gecikmeDk, 5);
});

test("belirsizlik son veriden geçen süreyle genişler; 45 dk'dan eski veri bırakılır", () => {
  const kisa = aralik(10, 2);
  const uzun = aralik(10, 25);
  assert.ok(uzun.ust - uzun.alt > kisa.ust - kisa.alt);
  const eski = { tur: "arac", kapino: "C", gercek: { ...liste[2], ms: NOW - (SIM_MAX_YAS_DK + 1) * 60e3 }, hiz: 20 };
  assert.equal(adaySimule(liste, eski, { nowMs: NOW, hizFn }), null);
});

test("tahmin canlı görünmez: gri aralık, 'Tahmini' rozeti", () => {
  const arac = { tur: "arac", kapino: "D", gercek: { ...liste[2], ms: NOW - 6 * 60e3 }, hiz: 20 };
  const [x] = sim([arac]);
  const info = describeEtaTrust(x.t);
  assert.equal(info.mode, "simulated");
  assert.equal(info.isLive, false);
  assert.match(info.pillText, /^~\d+–\d+ dk$/);
  assert.equal(info.pillClass, "sure tahmin");
});

test("canlı tarife yanıtı yön ve gün tipine göre ayrıştırılır", () => {
  const out = seferAyristir(JSON.stringify([
    { SYON: "G", SGUNTIPI: "I", DT: "20:30" },
    { SYON: "G", SGUNTIPI: "I", DT: "06:10" },
    { SYON: "G", SGUNTIPI: "I", DT: "20:30" },
    { SYON: "D", SGUNTIPI: "C", DT: "07:00" },
  ]));
  assert.deepEqual(out, { G: { I: ["06:10", "20:30"] }, D: { C: ["07:00"] } });
});
