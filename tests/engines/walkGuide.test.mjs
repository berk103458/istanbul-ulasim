import assert from "node:assert/strict";
import test from "node:test";
import { aciFarki, okAcisi, seritYonergesi, yonAcisi, yuruyusTarifi, yuruyusYonergesi } from "../../src/engines/walkGuide.js";
import { pusulaYonu } from "../../src/core/heading.js";
import { araDurakliRotalar, rotaBirlestir } from "../../src/views/route/viaSearch.js";
import { createLiveLocation } from "../../src/app/liveLocation.js";
import { createJourneyStrip } from "../../src/app/journeyStrip.js";
import { sokakYollari } from "../../src/views/route/walkPaths.js";
import { JOURNEY_LIVE_STRINGS } from "../../src/i18n/journeyLive.js";

// 41° enlemde ~100 m: kuzeye 0.0009, doğuya 0.00119.
const K = 0.0009;
const D = 0.00119;
const nokta = (k, d) => [41 + k * K, 29 + d * D];

test("yön ve dönüş: kuzeye gidip doğuya dönmek sağ, batıya dönmek soldur", () => {
  assert.equal(Math.round(yonAcisi(nokta(0, 0), nokta(1, 0))), 0);
  assert.equal(Math.round(yonAcisi(nokta(0, 0), nokta(0, 1))), 90);
  assert.equal(aciFarki(350, 10), 20);
  assert.equal(aciFarki(10, 350), -20);
  const sag = yuruyusTarifi([nokta(0, 0), nokta(1, 0), nokta(1, 1)], [{ m: 0, ad: "Birinci Sokak" }, { m: 100, ad: "İkinci Sokak" }]);
  assert.equal(sag.turns.length, 1);
  assert.equal(sag.turns[0].dir, "right");
  assert.equal(sag.turns[0].name, "İkinci Sokak");
  assert.ok(Math.abs(sag.turns[0].m - 100) < 3 && Math.abs(sag.toplam - 200) < 3);
  assert.equal(yuruyusTarifi([nokta(0, 0), nokta(1, 0), nokta(1, -1)]).turns[0].dir, "left");
});

test("düz yol, küçük kırık ve aynı köşenin parçaları fazladan dönüş üretmez", () => {
  assert.deepEqual(yuruyusTarifi([nokta(0, 0), nokta(0.5, 0.02), nokta(1, 0), nokta(2, 0)]).turns, []);
  const yuvarlak = yuruyusTarifi([nokta(0, 0), nokta(1, 0), nokta(1.05, 0.02), nokta(1.07, 0.07), nokta(1.07, 1)]);
  assert.equal(yuvarlak.turns.length, 1);
  assert.equal(yuruyusTarifi([nokta(0, 0)]), null);
  assert.equal(yuruyusTarifi([nokta(0, 0), nokta(0, 0)]), null);
});

test("yönerge: uzaktaki dönüş düz git, yakındaki metre, dibindeki şimdi; her anahtarın TR ve EN metni var", () => {
  const w = (o) => ({ offPath: false, remainingM: 300, turn: null, ...o });
  assert.deepEqual(yuruyusYonergesi(w({ turn: { dir: "left", m: 83 } })), { key: "walk.in.left", vars: { m: 80 } });
  assert.equal(yuruyusYonergesi(w({ turn: { dir: "left", m: 12 } })).key, "walk.now.left");
  assert.deepEqual(yuruyusYonergesi(w({ turn: { dir: "left", m: 400 } })), { key: "walk.straight", vars: { m: 400 } });
  assert.equal(yuruyusYonergesi(w({ remainingM: 40 })).key, "walk.stopAhead");
  assert.equal(yuruyusYonergesi(w({ remainingM: 40 }), false).key, "walk.destAhead");
  assert.equal(yuruyusYonergesi(w({ offPath: true })).key, "walk.offPath");
  for (const dil of ["tr", "en"]) {
    for (const dir of ["left", "right", "slight-left", "slight-right", "sharp-left", "sharp-right", "uturn"]) {
      for (const k of ["in", "now"]) assert.ok(JOURNEY_LIVE_STRINGS[dil][`journey.walk.${k}.${dir}`], `${dil} ${k} ${dir}`);
    }
  }
  assert.deepEqual(Object.keys(JOURNEY_LIVE_STRINGS.tr), Object.keys(JOURNEY_LIVE_STRINGS.en));
});

test("ok: pusula varsa yolun yönüne, yoksa dönüşe bakar", () => {
  const w = { bearing: 90, turn: { dir: "left", m: 50 } };
  assert.equal(okAcisi(w, 90), 0);
  assert.equal(okAcisi(w, 0), 90);
  assert.equal(okAcisi(w, null), -90);
  assert.equal(okAcisi({ bearing: 90, turn: { dir: "left", m: 400 } }, null), 0);
  // Sokak çizgisi ve pusula yoksa yön bilinmez: uydurma ok yok.
  assert.equal(okAcisi({ bearing: 270, exact: false, turn: null }, null), null);
  assert.equal(okAcisi({ bearing: 270, exact: false, turn: null }, 0), -90);
});

test("pusula: yatık ve dik telefonda kuzey, doğu", () => {
  assert.equal(Math.round(pusulaYonu(0, 0, 0)), 0);
  assert.equal(Math.round(pusulaYonu(270, 0, 0)), 90);
  assert.equal(Math.round(pusulaYonu(270, 90, 0)), 90);
  assert.equal(Math.round(pusulaYonu(270, 45, 0)), 90);
  assert.equal(pusulaYonu(null, 0, 0), null);
});

test("şerit: yürürken yön, otobüste kalan durak, beklerken dokun", () => {
  const yuru = { status: "active", progress: { legIndex: 0, legKind: "walk", destination: { name: "Köşk" }, walk: { remainingM: 320, doneM: 10, turn: { dir: "right", m: 60 } } } };
  assert.equal(seritYonergesi(yuru).bas.key, "walk.in.right");
  const bin = (o) => seritYonergesi({ boardedLegs: [1], progress: { legIndex: 1, legKind: "transit", destination: { name: "X" }, stopIndex: 2, ...o } }).bas;
  assert.deepEqual(bin({ remainingStops: 3 }), { key: "strip.alightIn", vars: { n: 3 } });
  assert.equal(bin({ remainingStops: 1 }).key, "strip.alightNext");
  assert.equal(seritYonergesi({ boardedLegs: [], progress: { legIndex: 1, legKind: "transit", stopIndex: 0 } }).bas.key, "strip.wait");
  assert.equal(seritYonergesi({}), null);
});

test("ara durak: ikinci parça birincinin varışında başlar, rota birleşir", async () => {
  const yuru = (kalkis, varis) => ({ tur: "yuru", kalkis, varis, from: { ad: "x" }, to: { ad: "y" } });
  const bus = (hat, kalkis, varis) => ({ tur: "otobus", hat, kalkis, varis });
  const cagri = [];
  const parca = async (a, b, t) => {
    cagri.push([a.ad, b.ad, t]);
    return b.ad === "Ara"
      ? [{ imza: "1", kalkis: t, varis: t + 20, sure: 20, aktarma: 0, yurumeM: 100, bacaklar: [bus("A", t, t + 15), yuru(t + 15, t + 20)] }]
      : [{ imza: "2", kalkis: t, varis: t + 30, sure: 30, aktarma: 0, yurumeM: 50, bacaklar: [yuru(t, t + 5), bus("B", t + 5, t + 30)] }];
  };
  const [r] = await araDurakliRotalar({ ad: "Baş" }, { ad: "Ara" }, { ad: "Son" }, 600, parca);
  assert.deepEqual(cagri, [["Baş", "Ara", 600], ["Ara", "Son", 620]]);
  assert.equal(r.varis, 650);
  assert.equal(r.sure, 50);
  assert.equal(r.aktarma, 1);
  assert.equal(r.yurumeM, 150);
  assert.equal(r.bacaklar[1].araVaris, "Ara");
  assert.equal(r.bacaklar[1].to.ad, "Ara");
  assert.deepEqual(await araDurakliRotalar({}, { ad: "Ara" }, {}, 600, async () => []), []);
  const kotu = rotaBirlestir({ ...r, accessibility: { status: "verified" } }, { ...r, accessibility: { status: "blocked" } }, { ad: "Z" });
  assert.equal(kotu.accessibility.status, "blocked");
});

test("sokak çizgisi: bacak başına bir istek, kısa yürüyüşte istek yok, hata rotayı bozmaz", async () => {
  let n = 0;
  const p = (k, d) => ({ lat: nokta(k, d)[0], lon: nokta(k, d)[1] });
  const route = { bacaklar: [{ tur: "yuru", from: p(0, 0), to: p(2, 0) }, { tur: "otobus" }, { tur: "yuru", from: p(0, 0), to: p(0.1, 0) }] };
  const yuru = async () => (n++, { noktalar: [nokta(0, 0), nokta(2, 0)], sokaklar: [] });
  const mesafe = (a, b) => Math.abs(a.lat - b.lat) * 111_000;
  assert.equal(await sokakYollari(route, { yuru, mesafe }), 1);
  assert.equal(await sokakYollari(route, { yuru, mesafe }), 1);
  assert.equal(n, 1);
  assert.equal(await sokakYollari({ bacaklar: [{ tur: "yuru", from: p(0, 0), to: p(2, 0) }] }, { yuru: async () => { throw new Error("ağ"); }, mesafe }), 0);
});

function konumOrtami() {
  const olaylar = {};
  const doc = { hidden: false, addEventListener: (k, f) => (olaylar[k] = f) };
  const harita = {};
  const pan = [];
  const S = { ben: null };
  let saat = 0;
  let izlenen = null;
  let durdu = 0;
  const tasinan = [];
  const mc = { benCiz() {}, benYon() {}, beniOrtala: () => pan.push(S.ben.lat), beniTakipEt: () => pan.push(S.ben.lat), map: { on: (k, f) => (harita[k] = f) } };
  const izin = { var: false };
  const l = createLiveLocation({
    S, mc, doc, pusula: () => {}, now: () => saat, izinVar: async () => izin.var, adimlar: () => () => {}, bakis: () => null,
    izle: (f) => ((izlenen = f), () => durdu++), onMoved: (p) => tasinan.push(p),
  });
  return { l, S, izin, doc, olaylar, harita, pan, tasinan, izlenen: () => izlenen, durdu: () => durdu, ileri: (ms) => (saat += ms) };
}

test("canlı konum: izin gelince izler, arka planda durur, dönünce sürer", async () => {
  const o = konumOrtami();
  await o.l.start();
  assert.equal(o.l.isWatching(), false);
  o.harita.locationgranted();
  assert.equal(o.l.isWatching(), true);
  o.izlenen()({ lat: 41, lon: 29, acc: 10 });
  o.ileri(1000);
  o.izlenen()({ lat: 41.0001, lon: 29, acc: 10 });
  assert.ok(o.S.ben.lat > 41.00004 && o.S.ben.lat < 41.0001, "süzülerek ilerler");
  o.doc.hidden = true;
  o.olaylar.visibilitychange();
  assert.equal(o.l.isWatching(), false);
  assert.equal(o.durdu(), 1);
  o.doc.hidden = false;
  o.olaylar.visibilitychange();
  assert.equal(o.l.isWatching(), true);
});

test("canlı konum: izin ayarlardan sonradan verilirse uygulamaya dönünce başlar; araç takibi kamerayı devralır", async () => {
  const o = konumOrtami();
  await o.l.start();
  assert.equal(o.l.isWatching(), false);
  o.izin.var = true;
  o.olaylar.visibilitychange();
  await new Promise((r) => setImmediate(r));
  assert.equal(o.l.isWatching(), true);
  o.l.follow(true);
  o.harita.trackingchange({ active: true });
  assert.equal(o.l.isFollowing(), false);
});

test("canlı konum: kaba ölçüm iyisini ezmez, liste 60 m'de yenilenir, sürükleyince takip biter", async () => {
  const o = konumOrtami();
  await o.l.start();
  o.harita.locationgranted();
  o.ileri(1000);
  o.l.konum({ lat: 41, lon: 29, acc: 10 });
  o.l.konum({ lat: 41.02, lon: 29, acc: 900 });
  assert.equal(o.S.ben.lat, 41);
  assert.equal(o.tasinan.length, 0);
  o.l.follow(true);
  o.ileri(40_000);
  o.l.konum({ lat: 41.001, lon: 29, acc: 10 });
  assert.equal(o.tasinan.length, 1);
  assert.equal(o.pan.length, 2);
  o.harita.dragstart({ originalEvent: { touches: [1, 2] } });
  assert.equal(o.l.isFollowing(), true, "iki parmakla yakınlaştırma takibi bırakmaz");
  o.harita.dragstart({ originalEvent: { touches: [1] } });
  o.ileri(1000);
  o.l.konum({ lat: 41.0011, lon: 29, acc: 10 });
  assert.equal(o.pan.length, 2);
  o.ileri(40_000);
  o.l.konum({ lat: 41.02, lon: 29, acc: 900 });
  assert.equal(o.S.ben.lat, 41.02);
});

test("şerit: yolculuk sürerken görünür, rota ayrıntısında ve bitince gizlenir", async () => {
  const parca = () => ({ textContent: "", hidden: false, style: { setProperty() {} } });
  const ic = { "[data-serit-ok]": parca(), "[data-serit-bas]": parca(), "[data-serit-alt]": parca() };
  const el = { hidden: true, querySelector: (s) => ic[s], addEventListener() {} };
  let tur = "yakin";
  const s = createJourneyStrip({ sayfa: () => ({ tur }), openJourney() {}, doc: { querySelector: () => el } });
  const state = { status: "active", progress: { legIndex: 0, legKind: "walk", destination: { name: "Köşk" }, walk: { remainingM: 320, doneM: 0, bearing: 0, turn: { dir: "left", m: 80 } } } };
  await s.guncelle(state);
  assert.equal(el.hidden, false);
  assert.equal(ic["[data-serit-bas]"].textContent, "80 m sonra sola dön");
  assert.equal(ic["[data-serit-alt]"].textContent, "Köşk · 320 m, ~4 dk");
  tur = "rdetay";
  s.refresh();
  assert.equal(el.hidden, true);
  tur = "yakin";
  await s.guncelle({ status: "completed" });
  assert.equal(el.hidden, true);
});
