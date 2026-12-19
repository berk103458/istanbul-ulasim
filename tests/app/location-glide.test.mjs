import assert from "node:assert/strict";
import test from "node:test";
import { createPositionFilter } from "../../src/core/positionFilter.js";
import { createGlide } from "../../src/map/glide.js";
import { yolParcasi } from "../../src/engines/walkGuide.js";
import { Core } from "../../src/core/geo.js";
import { createStepDetector } from "../../src/core/steps.js";
import { createLiveLocation } from "../../src/app/liveLocation.js";

const sifir0 = { lat: 41, lon: 29 };

/** 60 Hz ivme kaydı; `ivme(t)` yerçekimine eklenen m/s². */
function adimSay(ivme, saniye) {
  let n = 0;
  const olcum = createStepDetector(() => n++);
  for (let t = 0; t < saniye * 1000; t += 1000 / 60) olcum(9.81 + ivme(t / 1000), t);
  return n;
}

test("adım sayıcı: yürüyüş ritmini sayar; duran telefon, tek sarsıntı ve araç titreşimi adım değildir", () => {
  const yuru = adimSay((t) => 2.2 * Math.sin(2 * Math.PI * 1.8 * t) + 0.5 * Math.sin(2 * Math.PI * 3.6 * t), 20);
  assert.ok(yuru >= 31 && yuru <= 36, `20 sn, 1,8 adım/sn: ${yuru}`);
  // Ekrana bakarak, telefonu yumuşak tutarak yürüyüş.
  const yumusak = adimSay((t) => 0.8 * Math.sin(2 * Math.PI * 1.7 * t) + 0.15 * Math.sin(23 * t), 20);
  assert.ok(yumusak >= 28 && yumusak <= 35, `yumuşak: ${yumusak}`);
  assert.equal(adimSay((t) => 0.15 * Math.sin(40 * t), 20), 0);
  // Ayakta dururken elde düzensiz oynatma.
  const vurus = [1, 1.35, 2.3, 2.65, 3.7, 4.6, 4.95, 6, 7.05, 7.4];
  assert.ok(adimSay((t) => (vurus.some((v) => t > v && t < v + 0.12) ? 4 : 0), 10) <= 1);
  assert.equal(adimSay((t) => (t > 5 && t < 5.2 ? 8 : 0), 10), 0);
  assert.equal(adimSay((t) => 1.5 * Math.sin(2 * Math.PI * 14 * t), 10), 0);
});

function adimOrtami(bakis = 90) {
  const S = { ben: null };
  let t = 0;
  let adim;
  let ver;
  let cizim = 0;
  const harita = {};
  const zoomlar = [];
  const l = createLiveLocation({
    S, mc: { benCiz: () => cizim++, benYon() {}, beniOrtala: (a) => a?.zoom && zoomlar.push(a.zoom), map: { getZoom: () => 16, on: (k, f) => (harita[k] = f) } },
    doc: { hidden: false, addEventListener() {} }, pusula: () => {}, bakis: () => bakis, now: () => t, izinVar: async () => true,
    izle: (f) => ((ver = f), () => {}), adimlar: (f) => ((adim = f), () => (adim = null)),
  });
  return { l, S, zoomlar, adim: () => adim?.(), gps: (p) => ver(p), ileri: (ms) => (t += ms), cizim: () => cizim };
}

test("adımlar: GPS susarken nokta pusula yönünde ilerler, GPS gelince düzelir; araçta ve uzun sessizlikte ilerlemez", async () => {
  const o = adimOrtami(90);
  await o.l.start();
  o.adim();
  assert.equal(o.S.ben, null);
  o.gps({ ...sifir0, acc: 8, hiz: 0 });
  for (let i = 0; i < 10; i++) {
    o.ileri(550);
    o.adim();
  }
  assert.ok(Math.abs(Core.mesafe(sifir0, o.S.ben) - 7) < 0.2);
  assert.ok(o.S.ben.lon > 29 && Math.abs(o.S.ben.lat - 41) < 1e-6, "doğuya");
  o.gps({ lat: 41, lon: 29 + 7 / 83_900, acc: 8, hiz: 12 });
  const once = o.S.ben.lon;
  o.adim();
  assert.equal(o.S.ben.lon, once, "araçta adım yok");
  o.gps({ lat: 41, lon: 29 + 7 / 83_900, acc: 8, hiz: 0 });
  const yer = o.S.ben.lon;
  o.ileri(21_000);
  o.adim();
  assert.equal(o.S.ben.lon, yer, "GPS uzun süre susunca durur");
});

test("takipte yürümeye başlayınca bir kez yakınlaşır; araçta ve takip kapalıyken yakınlaşmaz", async () => {
  const o = adimOrtami(0);
  await o.l.start();
  o.gps({ ...sifir0, acc: 8, hiz: 1.2 });
  assert.deepEqual(o.zoomlar, []);
  o.l.follow(true);
  o.gps({ ...sifir0, acc: 8, hiz: 12 });
  assert.deepEqual(o.zoomlar, []);
  o.gps({ ...sifir0, acc: 8, hiz: 0 });
  o.adim();
  o.adim();
  assert.deepEqual(o.zoomlar, [19.5]);
});

test("adımlar: telefon yan tutulursa yürüyüş yönü GPS'ten öğrenilir", async () => {
  const o = adimOrtami(90); // telefon doğuya bakıyor, kişi kuzeye yürüyor
  await o.l.start();
  for (let s = 0; s < 20; s++) {
    o.gps({ lat: 41 + (s * 1.3) / 111_195, lon: 29, acc: 6, hiz: 1.3, yon: 0 });
    o.ileri(1000);
  }
  const once = { ...o.S.ben };
  for (let i = 0; i < 4; i++) o.adim();
  assert.ok(o.S.ben.lat - once.lat > 2.6 / 111_195, "kuzeye ilerler");
  assert.ok(Math.abs(o.S.ben.lon - once.lon) < 0.6 / 83_900, "doğuya kaymaz");
});

const sifir = sifir0;
const M = 1 / 111_195;

test("süzgeç: dururken oynamaz, yürürken geride kalmaz, tek sıçramayı yok sayar", () => {
  const f = createPositionFilter();
  f.next({ ...sifir, acc: 10, hiz: 0 }, 0);
  for (let s = 1; s < 30; s++) {
    const p = f.next({ lat: 41 + (s % 2 ? 8 : -8) * M, lon: 29, acc: 12, hiz: 0.1 }, s * 1000);
    assert.equal(Core.mesafe(sifir, p), 0);
  }
  assert.equal(Core.mesafe(sifir, f.next({ lat: 41 + 600 * M, lon: 29, acc: 10, hiz: 0 }, 30_000)), 0);
  const y = createPositionFilter();
  let p;
  for (let s = 0; s <= 60; s++) p = y.next({ lat: 41 + s * 1.3 * M, lon: 29, acc: 8, hiz: 1.3 }, s * 1000);
  assert.ok(Math.abs(Core.mesafe(sifir, p) - 78) < 6);
});

test("süzgeç: telefon hızı hep 0 bildirse de yürüyen noktayı taşır (ev içi, kötü doğruluk)", () => {
  const f = createPositionFilter();
  let p;
  for (let s = 0; s <= 40; s++) p = f.next({ lat: 41 + s * 1.2 * M, lon: 29, acc: 20, hiz: 0 }, s * 1000);
  assert.ok(Core.mesafe(sifir, p) > 30, `48 m yürüyüşte ${Core.mesafe(sifir, p).toFixed(0)} m`);
});

test("süzgeç: uzun aradan sonra (uygulama arka plandaydı) yeni yer hemen kabul edilir", () => {
  const f = createPositionFilter();
  f.next({ ...sifir, acc: 10 }, 0);
  const p = f.next({ lat: 41.05, lon: 29, acc: 10 }, 60_000);
  assert.equal(p.lat, 41.05);
});

test("kayma: nokta ara karelerden geçer, yeni hedef göründüğü yerden sürer, atla doğrudan yerleşir", () => {
  let t = 0;
  const kareler = [];
  const cizilen = [];
  const g = createGlide((p, bitti) => cizilen.push([p[0], bitti]), { raf: (f) => kareler.push(f), now: () => t });
  const oynat = (ms) => {
    t += ms;
    const f = kareler.splice(0);
    assert.ok(f.length <= 1, "aynı anda tek kare döngüsü");
    f.forEach((x) => x());
  };
  assert.equal(g.to([0, 0]), 0);
  t = 1000;
  assert.equal(g.to([10, 0]), 1000);
  // 600 ms alt sınır: adım ve GPS art arda gelse de hız zıplamaz.
  oynat(500);
  assert.equal(g.yer()[0], 5);
  oynat(400);
  assert.equal(g.yer()[0], 9);
  t = 2000;
  g.to([20, 0]);
  oynat(0);
  assert.equal(g.yer()[0], 9);
  oynat(500);
  assert.equal(g.yer()[0], 14.5);
  oynat(500);
  assert.deepEqual(cizilen.at(-1), [20, true]);
  assert.equal(kareler.length, 0);
  g.to([500, 0], { atla: true });
  assert.equal(g.yer()[0], 500);
});

test("yürünen kısım: çizginin başından istenen metreye kadar", () => {
  const yol = [[41, 29], [41 + 100 * M, 29], [41 + 200 * M, 29]];
  assert.deepEqual(yolParcasi(yol, 0), []);
  const p = yolParcasi(yol, 150);
  assert.equal(p.length, 3);
  assert.ok(Math.abs(p[2][0] - (41 + 150 * M)) < 2 * M);
  assert.equal(yolParcasi(yol, 999).length, 3);
});
