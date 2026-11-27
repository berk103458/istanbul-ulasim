import assert from "node:assert/strict";
import test from "node:test";
import { Worker } from "node:worker_threads";
import { Plan } from "../../src/core/router.js";
import { RouteEngine } from "../../src/engines/routeEngine.js";
import { stationAccessibility, vehicleAccessibility } from "../../src/core/accessibilityData.js";

const start = { ad: "Başlangıç", lat: 41.01, lon: 28.93 };
const transfer = { ad: "Aktarma", lat: 41.01, lon: 28.96 };
const end = { ad: "Varış", lat: 41.01, lon: 28.99 };
const departure = 720;
const preferred = { accessible: true };
const fareOptions = { now: Date.parse("2026-11-27T16:00:00Z") };

function railGraph(...lines) {
  return {
    marmaray: false,
    gun: 3,
    saat: departure,
    hatlar: lines.map(([ad], i) => ({ id: i + 1, ad })),
    istasyonlar: lines.flatMap(([, ...stops], i) => stops.map((stop, j) => ({
      ...stop, hatId: i + 1, id: `${i}:${j}`, sira: j + 1,
    }))),
  };
}

test("istasyon altyapısı, araç tasarımı ve veri eksikliği bağımsız değerlendirilir", () => {
  assert.equal(stationAccessibility({ hat: "T4", ad: "CUMHURİYET MAHALLESİ" }, "tram").status, "blocked");
  assert.equal(stationAccessibility({ hat: "T4", ad: "Topkapı" }, "tram").status, "verified");
  assert.equal(stationAccessibility({ hat: "T3", ad: "Moda" }, "tram").status, "blocked");
  assert.equal(stationAccessibility({ ad: "UZUNÇAYIR" }, "mb").status, "blocked");
  assert.equal(stationAccessibility({ ad: "UZUNÇAYIR" }, "otobus").status, "unknown");
  assert.equal(stationAccessibility({ ad: "Zincirlikuyu" }, "mb").status, "verified");
  assert.equal(stationAccessibility({ ad: "Eşleşmeyen durak" }, "mb").status, "unknown");
  assert.equal(stationAccessibility({ hat: "M11", ad: "Göktürk" }, "metro").status, "unknown");
  assert.equal(vehicleAccessibility("tram", "T1").status, "verified");
  assert.equal(vehicleAccessibility("tram", "T4").status, "unknown");
  assert.equal(vehicleAccessibility("mb", "34G").status, "unknown");
});

test("belgeli ulaşım daha hızlı engelli ve bilinmeyen seçeneklerden önce gelir", () => {
  const data = railGraph(["T3", start, end], ["M4", start, end], ["T1", start, end]);
  const ag = Plan.kur(data);
  const normal = Plan.hesapla(ag, start, end, departure);
  assert.equal(normal[0].imza, "T3");
  assert.equal(normal[0].accessibility.status, "blocked");
  const routes = Plan.hesapla(ag, start, end, departure, preferred, 2);
  assert.deepEqual(routes.map((r) => r.imza), ["T1", "M4"]);
  assert.ok(routes[0].varis > routes[1].varis);
  assert.equal(routes[0].accessibility.status, "verified");
  assert.equal(routes[0].accessibility.liveStatus, "unknown");
  assert.equal(routes[0].accessibility.guaranteed, false);
  assert.equal(routes[1].accessibility.status, "unknown");
  assert.equal(Plan.ara(ag, start, end, departure, {
    ...preferred, yasakHat: new Set(["T1"]),
  }).enIyi.imza, "M4");
  assert.deepEqual(Plan.hesapla(ag, start, end, departure, {
    ...preferred, yasakHat: new Set(["T1", "M4"]),
  }), []);
});

test("doğrulanan istasyon ve bilinmeyen araç içeren aktarma bilinmeyen kalır", () => {
  const ag = Plan.kur(railGraph(["T1", start, transfer], ["M4", transfer, end]));
  const { enIyi } = Plan.ara(ag, start, end, departure, preferred);
  assert.equal(enIyi.imza, "T1>M4");
  assert.deepEqual(enIyi.accessibility, {
    status: "unknown", walkingStatus: "unknown", liveStatus: "unknown", guaranteed: false,
  });
  const [first, second] = enIyi.bacaklar.filter((b) => b.tur !== "yuru");
  assert.equal(first.accessibility.vehicle.status, "verified");
  assert.equal(second.accessibility.boarding.status, "verified");
  assert.equal(second.accessibility.vehicle.status, "unknown");
  assert.equal(second.accessibility.alighting.status, "verified");
});

test("T4 Cumhuriyet istasyonundan geçilebilir, istasyon biniş veya iniş noktası olamaz", () => {
  const blocked = { ...transfer, ad: "Cumhuriyet Mahallesi" };
  const ag = Plan.kur(railGraph(["T4", start, blocked, end]));
  const routes = Plan.hesapla(ag, start, end, departure, preferred);
  assert.equal(routes[0].imza, "T4");
  assert.ok(routes[0].bacaklar.some((b) => b.durakAdlari?.includes(blocked.ad)));
  for (const [from, to] of [[start, blocked], [blocked, end]]) {
    assert.equal(Plan.ara(ag, from, to, departure).enIyi.accessibility.status, "blocked");
    assert.equal(Plan.ara(ag, from, to, departure, preferred).enIyi.imza, "yuru");
    assert.deepEqual(Plan.direkler(ag, from, to, departure, preferred), []);
  }
});

test("yalnız yürüme için basamaksız güzergâh kanıtı bulunmaz", () => {
  const ag = Plan.kur({});
  const [route] = Plan.hesapla(ag, start, transfer, departure, preferred);
  assert.equal(route.imza, "yuru");
  assert.deepEqual(route.accessibility, {
    status: "unknown", walkingStatus: "unknown", liveStatus: "unknown", guaranteed: false,
  });
});

test("tercih biniş ve aktarma ücretlerini, abonmanı ve ücret puanını korur", () => {
  const ag = Plan.kur(railGraph(["T1", start, transfer], ["T5", transfer, end]));
  const normal = Plan.ara(ag, start, end, departure).enIyi;
  const access = Plan.ara(ag, start, end, departure, preferred).enIyi;
  assert.equal(access.imza, "T1>T5");
  assert.equal(access.accessibility.status, "verified");
  assert.equal(access.accessibility.walkingStatus, "unknown");
  const fare = Plan.ucretHesapla(access, fareOptions);
  assert.equal(fare.tamTL, 80.60);
  assert.deepEqual(fare, Plan.ucretHesapla(normal, fareOptions));
  assert.equal(Plan.puanla(access, "cheapest"), Plan.puanla(normal, "cheapest"));
});

test("her iki Metrobüs grafik biçiminde durak engeli ve çıkış iadesi korunur", () => {
  const stops = [
    { ...start, kod: "MB1", ad: "Zincirlikuyu" },
    { ...transfer, kod: "MB2", ad: "Altunizade" },
    { ...end, kod: "MB3", ad: "Fikirtepe" },
  ];
  const inputs = [
    { metrobus: { G: stops } },
    { otobus: {
      hatlar: [{ kod: "34G", mb: true, yon: { G: stops.map((d) => d.kod) } }],
      duraklar: Object.fromEntries(stops.map((d) => [d.kod, [d.lat, d.lon, d.ad]])),
    } },
  ];
  for (const input of inputs) {
    const ag = Plan.kur({ ...input, marmaray: false, gun: 3, saat: departure });
    const [route] = Plan.hesapla(ag, start, end, departure, preferred);
    assert.equal(route.accessibility.status, "unknown");
    const leg = route.bacaklar.find((b) => b.tur === "mb");
    assert.equal(leg.accessibility.boarding.status, "verified");
    assert.equal(leg.accessibility.alighting.status, "verified");
    assert.equal(leg.durakSayisi, 2);
    assert.deepEqual(Plan.direkler(ag, start, transfer, departure, preferred), []);
    const fare = Plan.ucretHesapla(route, fareOptions);
    assert.equal(fare.tamTL, 39.57);
    const [normal] = Plan.hesapla(ag, start, end, departure);
    assert.deepEqual(fare, Plan.ucretHesapla(normal, fareOptions));
  }
});

test("rota worker'ı ve ana iş parçacığı aynı seçenekleri ve erişim kanıtını döndürür", { timeout: 10000 }, async (t) => {
  const workerModule = new URL("../../src/workers/router.worker.js", import.meta.url).href;
  const worker = new Worker(`
    const { parentPort } = require("node:worker_threads");
    globalThis.self = { postMessage: (data) => parentPort.postMessage(data) };
    import(${JSON.stringify(workerModule)}).then(() => {
      parentPort.on("message", (data) => self.onmessage({ data }));
    });
  `, { eval: true });
  t.after(() => worker.terminate());
  let seq = 0;
  const call = (type, payload) => new Promise((resolve, reject) => {
    worker.once("message", (reply) => {
      worker.off("error", reject);
      resolve(reply);
    });
    worker.once("error", reject);
    worker.postMessage({ id: ++seq, type, payload });
  });
  const data = railGraph(["T3", start, end], ["T1", start, transfer], ["T5", transfer, end], ["M4", start, end]);
  const init = await call("INIT_GRAPH", data);
  assert.equal(init.ok, true);
  await RouteEngine.initGraph(data);
  for (const opt of [{}, preferred, { ...preferred, yasakHat: new Set(["T5"]) }]) {
    const result = await call("COMPUTE", { a: start, b: end, t0: departure, opt, adet: 2 });
    assert.equal(result.ok, true, result.error);
    const fallback = await RouteEngine.compute(start, end, departure, opt, 2);
    assert.ok(result.sonuc.length > 0);
    assert.deepEqual(result.sonuc, fallback.sonuc);
  }
});
