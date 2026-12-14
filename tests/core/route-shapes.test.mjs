import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  buildRailGraph, decodePolyline, encodePolyline, followShape, ileriYolda, legLatLngs, metre, noktaYolda, project,
  railLine, railPath, raydaNokta, seaPath, simplify, zincirle,
} from "../../src/core/routeShapes.js";
import { buildRailGeoJSON } from "../../src/map/railOfflineGeo.js";

// Bir köşeyi dönen yol: A (batı) → köşe (kuzey-batı) → B (kuzey-doğu). Kuş uçuşu çizgi köşeyi keser.
const KOSE = [[41.0, 29.0], [41.0, 29.001], [41.0, 29.002], [41.005, 29.002], [41.01, 29.002], [41.01, 29.003], [41.01, 29.004]];

test("kodlu polyline gidiş-dönüş ~1 m hassasiyetle aynı", () => {
  const pts = [[41.01234, 28.98765], [41.0001, 29.1], [40.9, 29.31]];
  const back = decodePolyline(encodePolyline(pts));
  pts.forEach((p, i) => assert.ok(metre(p, back[i]) < 1.5));
});

test("sadeleştirme düz kesimdeki ara noktaları atar, köşeyi tutar", () => {
  const s = simplify(KOSE, 5);
  assert.deepEqual(s[0], KOSE[0]);
  assert.deepEqual(s.at(-1), KOSE.at(-1));
  assert.ok(s.some((p) => p[0] === 41.0 && p[1] === 29.002), "köşe korunur");
  assert.ok(s.length < KOSE.length);
});

test("otobüs durakları güzergâha oturur: çizgi köşeden geçer (kuş uçuşu değil)", () => {
  const duraklar = [{ lat: 41.0, lon: 29.0005 }, { lat: 41.01, lon: 29.0035 }];
  const ll = followShape(KOSE, duraklar);
  assert.ok(ll.some((p) => Math.abs(p[0] - 41.0) < 1e-6 && Math.abs(p[1] - 29.002) < 1e-6), "köşe noktası çizgide");
  assert.deepEqual(ll[0], [41.0, 29.0005]);
  assert.deepEqual(ll.at(-1), [41.01, 29.0035]);
});

test("güzergâhtan uzak durak çifti düz çizgide kalır", () => {
  const ll = followShape(KOSE, [{ lat: 41.05, lon: 29.05 }, { lat: 41.06, lon: 29.06 }]);
  assert.deepEqual(ll, [[41.05, 29.05], [41.06, 29.06]]);
});

test("ray ağında iki istasyon arası yol rayı izler; hat tercihi başka hattın rayına geçmez", () => {
  const g = buildRailGraph({ lines: [
    { c: "M1", p: encodePolyline(KOSE) },
    // Başka hat: A'dan B'ye kısa ama yanlış (çapraz) bağlantı
    { c: "T9", p: encodePolyline([[41.0, 29.0005], [41.0055, 29.0028], [41.01, 29.0035]]) },
  ] });
  const yol = railPath(g, [41.0, 29.0005], [41.01, 29.0035], { hat: "M1" });
  assert.ok(yol && yol.some((p) => p[0] === 41.005 && p[1] === 29.002), "M1 rayından gider");
  assert.equal(railPath(g, [41.0, 29.0005], [41.3, 29.5]), null, "ağdan uzak nokta → null");
  const line = railLine(g, [[41.0, 29.0005], [41.01, 29.0035]], { hat: "M1" });
  assert.ok(line.length > 2);
});

test("şema çiziminde istasyon arası ray yolu kullanılır", () => {
  const schematic = {
    lines: [{ code: "M1", color: "#e00", segments: [["a", "b"]] }],
    nodes: [{ id: "a", name: "A", lat: 41.0, lon: 29.0005, lines: ["M1"] }, { id: "b", name: "B", lat: 41.01, lon: 29.0035, lines: ["M1"] }],
  };
  const duz = buildRailGeoJSON(schematic);
  assert.equal(duz.lines.features[0].geometry.coordinates[0].length, 2);
  // Ray yolu bulunan aralıkta istasyon noktası çizgiye eklenmez (raydan uzaksa çentik yapardı).
  const yollu = buildRailGeoJSON(schematic, {}, () => [[41.0001, 29.0006], [41.005, 29.002], [41.0099, 29.0034]], () => [40.9, 29.9]);
  assert.deepEqual(yollu.lines.features[0].geometry.coordinates[0], [[29.0006, 41.0001], [29.002, 41.005], [29.0034, 41.0099]]);
  assert.deepEqual(yollu.stations.features[0].geometry.coordinates, [29.9, 40.9], "istasyon raya oturtulmuş konumda");
});

test("Transitous ve yürüyüş bacakları geometrisini korur", async () => {
  const yol = [[41, 29], [41.1, 29.1], [41.2, 29.2]];
  assert.deepEqual(await legLatLngs({ tur: "otobus", hat: "500T", yol }), yol);
  assert.deepEqual(await legLatLngs({ tur: "yuru", desen: 3, yol }), yol);
});

test("üretilen veri dosyaları geçerli ve çözülebilir", () => {
  const bus = JSON.parse(fs.readFileSync("public/data/iett-guzergah.json", "utf8"));
  const rail = JSON.parse(fs.readFileSync("public/data/rayli-ag.json", "utf8"));
  assert.ok(Object.keys(bus).length > 700);
  const s = decodePolyline(bus["500T"].G);
  assert.ok(s.length > 50 && s.every(([la, lo]) => la > 40.7 && la < 41.4 && lo > 28 && lo < 29.9));
  const codes = new Set(rail.lines.map((l) => l.c));
  for (const c of ["M1A", "M2", "M4", "M5", "M11", "T1", "T5", "MR", "MB"]) assert.ok(codes.has(c), c);
});

test("yolu bulunan aralıkta istasyon noktası çizgiye girmez (çentik yok)", () => {
  const pts = [[41.0, 29.0], [41.0, 29.01], [41.0, 29.02]];
  // İstasyon 2 raydan ~200 m kuzeyde; ray yolları güneyden geçiyor.
  pts[1] = [41.002, 29.01];
  const ll = zincirle(pts, (k) => (k === 0 ? [[41.0, 29.0], [41.0, 29.01]] : [[41.0, 29.01], [41.0, 29.02]]));
  assert.ok(!ll.some((p) => p[0] === 41.002), "raydan uzak istasyon noktası çizgide değil");
  // Yolu olmayan aralıkta uçlar eklenir (düz çizgi).
  assert.deepEqual(zincirle(pts, () => null), pts);
});

test("tahmini tren ray yolunda ilerler ve yönü yola göredir", () => {
  const n = noktaYolda(KOSE, 0.5);
  assert.ok(metre(n.ll, [41.005, 29.002]) < 60, "yolun ortası köşeden sonraki kuzey kesimde");
  assert.ok(n.aci < 10 || n.aci > 350, "kuzeye gidiyor");
  assert.equal(noktaYolda(KOSE, 0).ll[1], 29.0);
});

test("otobüs yol boyunca ilerletilir; istasyon raya oturtulur", () => {
  const pr = project(KOSE, [41.0, 29.0019]);
  const q = ileriYolda(KOSE, pr, 200);
  assert.ok(q[0] > 41.0005 && Math.abs(q[1] - 29.002) < 1e-6, "köşeyi dönüp kuzeye gider");
  const g = buildRailGraph({ lines: [{ c: "M1", p: encodePolyline(KOSE) }] });
  assert.deepEqual(raydaNokta(g, [41.005, 29.0035], "M1"), [41.005, 29.002]);
  assert.deepEqual(raydaNokta(g, [41.3, 29.5], "M1"), [41.3, 29.5]);
});

test("vapur deniz ağından gider; kara tarafındaki iskeleye karadan çizgi çekilmez", () => {
  const g = buildRailGraph({ lines: [{ c: "V", p: encodePolyline(KOSE) }] });
  const yakin = seaPath(g, [41.0, 29.0001], [41.01, 29.002]);
  assert.deepEqual(yakin[0], [41.0, 29.0001], "yakın iskeleye kadar uzar");
  // İskele kayıtta ~800 m içeride: yol denizdeki en yakın noktada başlar.
  const uzak = seaPath(g, [40.993, 29.0], [41.01, 29.002]);
  assert.ok(uzak && metre(uzak[0], [40.993, 29.0]) > 300);
  assert.equal(seaPath(g, [40.9, 28.8], [41.01, 29.002]), null);
  const veri = JSON.parse(fs.readFileSync(new URL("../../public/data/deniz-ag.json", import.meta.url), "utf8"));
  assert.ok(veri.lines.length > 60);
});
