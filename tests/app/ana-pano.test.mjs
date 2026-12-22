// Ana kalkış panosu, Boğaz listesi, tek arama sıralaması ve durak yön sekmeleri.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { aramaSirala } from "../../src/app/homeSearch.js";
import { varisKaydet, varisSatirlari } from "../../src/core/arrivalCache.js";
import { gelecekSaatler } from "../../src/core/time.js";
import { getLang, setLang } from "../../src/i18n/index.js";
import { SATIR_SINIRI, panoBasHTML, panoHTML, panoSatiriHTML, yakinSatirlar } from "../../src/views/ana/pano.js";
import { distanceWalkText, nearbyEtaHTML } from "../../src/views/nearbyView.js";
import { bogazDuraklari, tabloUclari, vapurKalkislari } from "../../src/views/ana/bogaz.js";
import { yonSatiriHTML, yonSekmeleriHTML } from "../../src/views/stopDetail/yonSekmeleri.js";

const paket = JSON.parse(readFileSync(new URL("../../public/data/vapur.json", import.meta.url), "utf8"));

function turkce(t) {
  const once = getLang();
  t.after(() => setLang(once));
  setLang("tr");
}

/** Çarşamba 12:00 (İstanbul). */
const CARSAMBA = Date.parse("2026-11-25T12:00:00+03:00");

test("hat ve yön başına en çok iki kalkış; geçmiş kalkış ve aynı aracın tarife satırı yazılmaz", () => {
  const now = 1_000_000_000;
  const stop = { tur: "otobus", kod: "pano-1", ad: "Örnek" };
  varisKaydet(stop, [
    { hat: "14ES", hedef: "Kadıköy", dk: 4, kaynak: "canli", veriMs: now },
    { hat: "14ES", hedef: "Kadıköy", dk: 5, kaynak: "tarife" },
    { hat: "14ES", hedef: "Kadıköy", dk: 16, kaynak: "tarife" },
    { hat: "14ES", hedef: "Kadıköy", dk: 28, kaynak: "tarife" },
    { hat: "14ES", hedef: "Sarıgazi", dk: 9, kaynak: "tarife" },
    { hat: "16D", hedef: "Pendik", dk: 1, kaynak: "tarife" },
  ], now);
  const satirlar = varisSatirlari(stop, now);
  const kadikoy = satirlar.find((s) => s.hat === "14ES" && s.hedef === "Kadıköy");
  assert.deepEqual(kadikoy.kalkis, [{ dk: 4, kaynak: "canli" }, { dk: 16, kaynak: "tarife" }]);
  assert.ok(satirlar.some((s) => s.hedef === "Sarıgazi"), "karşı yön ayrı satır");
  // Üç dakika sonra: 1 dakikalık kalkış geçti, sıradaki sayılmaz.
  const sonra = varisSatirlari(stop, now + 3 * 60_000);
  assert.equal(sonra.some((s) => s.hat === "16D"), false);
  assert.equal(sonra.find((s) => s.hedef === "Kadıköy").kalkis[0].dk, 1);
  assert.deepEqual(varisSatirlari({ kod: "hiç-yok" }), []);
});

test("pano satırı canlı ve tarifeyi ayırır; saati bilinmeyen durağa dakika uydurulmaz", (t) => {
  turkce(t);
  const canli = panoSatiriHTML({ hat: "14ES", hedef: "Kadıköy", durak: "Mühürdar", uzak: "120 m", attrs: 'data-yakin-durak="0"', kalkis: [{ dk: 4, kaynak: "canli" }, { dk: 16, kaynak: "tarife" }] });
  assert.match(canli, /pano-sure is-canli/);
  assert.match(canli, /<b>4<\/b><small>dk<\/small>/);
  assert.match(canli, /canli-nokta"><\/i>Canlı/);
  // Ekran okuyucu görünen metnin tamamını okur; aria-label görünen metni ezmez.
  const okunan = canli.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  assert.equal(okunan, "14ES yön Kadıköy Mühürdar 120 m 4 dk Canlı · sonraki 16 tarife", "ikinci kalkışın farklı kaynağı yazılır");
  assert.doesNotMatch(canli, /aria-label/);
  const tarife = panoSatiriHTML({ hat: "16D", hedef: "Pendik", durak: "Mühürdar", attrs: "", kalkis: [{ dk: 7, kaynak: "tarife", tahmini: true }] });
  assert.doesNotMatch(tarife, /is-canli|canli-nokta/);
  assert.match(tarife, /<b>~7<\/b>/);
  const bos = panoSatiriHTML({ hat: "16D", hedef: "", durak: "Mühürdar", attrs: "", kalkis: [] });
  assert.match(bos, /Saatler durak sayfasında/);
  assert.doesNotMatch(bos, /\d+ ?dk|<b>\d/);
  const kacis = panoSatiriHTML({ hat: "<b>", hedef: '"><img>', durak: "x", attrs: "", kalkis: [] });
  assert.doesNotMatch(kacis, /<img>/);
});

test("pano durak kartları sayaç taşır, boş durak kart olmaz; başlık bölge adını söyler", (t) => {
  turkce(t);
  const satir = { hat: "M4", hedef: "Tavşantepe", durak: "Kadıköy", attrs: "", kalkis: [{ dk: 3, kaynak: "tarife" }] };
  const html = panoHTML([{ ad: "Kadıköy", uzak: "150 m", satirlar: [satir] }, { ad: "Boş", uzak: "", satirlar: [] }, { ad: "Rıhtım", uzak: "", satirlar: [satir] }]);
  assert.equal((html.match(/<section class="pano-durakta"/g) || []).length, 2);
  assert.match(html, />1 \/ 2</);
  assert.match(html, />2 \/ 2</);
  assert.equal(SATIR_SINIRI, 3);
  assert.match(panoBasHTML(), /Hat · yön · durak[\s\S]*Sıradaki/);
  assert.match(panoBasHTML({ bolge: "Kadıköy çevresi · konum yok", dugme: { attr: "data-konum-iste", label: "Konumumu kullan" } }), /konum yok[\s\S]*data-konum-iste/);
});

test("Boğaz: paketli tarifeden yalnız önümüzdeki iki saatin kalkışları; Adalar ve geçmiş saat yok", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: CARSAMBA });
  const simdi = 12 * 60;
  const kalkislar = vapurKalkislari(paket, simdi);
  assert.ok(kalkislar.length > 5, "gerçek veriden kalkış çıkar");
  for (const k of kalkislar) {
    assert.ok(k.dk.every((dk) => dk >= simdi && dk <= simdi + 120), `${k.iskele} → ${k.hedef}`);
    assert.ok(k.hedef && k.hedef.toLocaleLowerCase("tr") !== k.iskele.toLocaleLowerCase("tr"));
    assert.equal(paket.hatlar.find((h) => h.url === k.url).grup === "Adalar", false);
  }
  assert.ok(kalkislar.some((k) => /kadık/iu.test(k.iskele)), "Kadıköy iskelesi");
  assert.deepEqual(vapurKalkislari(null, simdi), []);
});

test("Boğaz: tablo uçları başlık sütunundan ya da hat adından", () => {
  assert.deepEqual(
    tabloUclari("KADIKÖY - EMİNÖNÜ", { baslik: "Kadıköy | Kalkış", basliklar: [] }),
    { iskele: "Kadıköy", sutun: 0, hedef: "Eminönü" },
  );
  const ara = tabloUclari("ÜSKÜDAR - EMİNÖNÜ", { baslik: "Eminönü | Kalkış", basliklar: [["Üsküdar", "Eminönü", "Kabataş"], ["Kalkış", "Varış", "Varış"]] });
  assert.equal(ara.sutun, 1);
  assert.equal(ara.hedef, "Kabataş");
});

test("Boğaz: iskeleler yakından uzağa, tarife etiketli; veri düşerse boş liste", async (t) => {
  turkce(t);
  t.mock.timers.enable({ apis: ["Date"], now: CARSAMBA });
  const kadikoy = { lat: 40.9906, lon: 29.0238 };
  const api = {
    vapur: { paket: async () => paket },
    iskeleler: async () => [
      { ad: "Beşiktaş İskelesi", lat: 41.0409, lon: 29.0069, op: "Şehir Hatları" },
      { ad: "Kadıköy İskelesi", lat: 40.9925, lon: 29.0226, op: "Şehir Hatları" },
    ],
    marmaray: { istasyonlar: async () => [], saatler: () => [] },
  };
  const duraklar = await bogazDuraklari(kadikoy, (m) => (m == null ? "" : `${Math.round(m)} m`), { simdi: 12 * 60, api });
  assert.match(duraklar[0].ad, /Kadıköy/);
  assert.ok(duraklar[0].m < 300);
  assert.ok(duraklar.length <= 4);
  for (const d of duraklar) for (const s of d.satirlar) {
    assert.ok(s.kalkis.length >= 1 && s.kalkis.length <= 2);
    assert.ok(s.kalkis.every((k) => k.kaynak === "tarife" && k.dk >= 0 && k.dk <= 120));
  }
  const dusmus = { vapur: { paket: async () => { throw new Error("x"); } }, iskeleler: async () => { throw new Error("x"); }, marmaray: { istasyonlar: async () => { throw new Error("x"); } } };
  assert.deepEqual(await bogazDuraklari(kadikoy, () => "", { simdi: 720, api: dusmus }), []);
});

test("tek arama: yer, istasyon/iskele, durak, hat; tam yazılan hat kodu en üste çıkar", () => {
  const ogeler = [
    { kind: "stop", tur: "otobus", ad: "Kadıköy" },
    { kind: "line", ad: "500T" },
    { kind: "stop", tur: "vapur", ad: "Kadıköy İskelesi" },
    { kind: "area", ad: "Kadıköy" },
    { kind: "stop", tur: "rayli", ad: "Kadıköy" },
  ];
  assert.deepEqual(aramaSirala(ogeler).map((o) => o.tur || o.kind), ["area", "vapur", "rayli", "otobus", "line"]);
  ogeler[1].exact = true;
  assert.equal(aramaSirala(ogeler)[0].kind, "line");
});

test("yön sekmeleri: iki farklı yönde görünür, seçim yeniden çizimde korunur, tek yönde yok", (t) => {
  turkce(t);
  const govde = { dataset: {} };
  assert.equal(yonSekmeleriHTML(govde, ["Kadıköy", "KADIKÖY"]), "", "büyük/küçük yazım aynı yöndür");
  const raylı = yonSekmeleriHTML(govde, ["Kadıköy", "Tavşantepe"], { tumu: false });
  assert.match(raylı, /data-yon-sec="Kadıköy" aria-pressed="true"/);
  assert.doesNotMatch(raylı, /Tümü/);
  govde.dataset.yon = "Tavşantepe";
  assert.match(yonSekmeleriHTML(govde, ["Kadıköy", "Tavşantepe"], { tumu: false }), /data-yon-sec="Tavşantepe" aria-pressed="true"/);
  assert.match(yonSekmeleriHTML({ dataset: {} }, ["A", "B"]), /data-yon-sec="" aria-pressed="true">Tümü/);
  assert.match(yonSatiriHTML("KADIKÖY", "x"), /data-yon-satir="Kadıköy"/);
});

test("raylı saat listesinde dakikası geçmiş sefer sıradaki sayılmaz", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: CARSAMBA });
  assert.deepEqual(gelecekSaatler(["11:58", "11:59", "12:00", "12:06"]), ["12:00", "12:06"]);
  assert.deepEqual(gelecekSaatler(null), []);
});

test("liste görünümü: aynı hat ve yön yalnız en yakın durakta kalır, karşı yön kalır", () => {
  const satir = (hat, hedef) => ({ hat, hedef });
  const ele = (...d) => yakinSatirlar(d).map((l) => l.map((r) => `${r.hat} ${r.hedef}`));
  assert.deepEqual(
    ele([satir("14ES", "Kadıköy"), satir("16D", "Pendik")], [satir("14ES", "KADIKÖY"), satir("14ES", "Sarıgazi")]),
    [["14ES Kadıköy", "16D Pendik"], ["14ES Sarıgazi"]],
  );
  // En yakın durakta sınıra takılan hat, uzaktaki tekrarı elenince kaybolmaz: boşalan yere gelir.
  const dort = ["1", "2", "3", "4"].map((h) => satir(h, "Kadıköy"));
  assert.deepEqual(ele(dort, [dort[3]]), [["1 Kadıköy", "2 Kadıköy", "3 Kadıköy", "4 Kadıköy"], []]);
  assert.equal(ele(dort)[0].length, SATIR_SINIRI, "tek durakta sınır değişmez");
});

test("uzaklık: 3 km'ye kadar yürüme süresi, üstünde yalnız uzaklık", (t) => {
  turkce(t);
  assert.match(distanceWalkText(2900), /dk yürüme$/);
  assert.match(distanceWalkText(10_900), /^10[.,]9 km$/);
});

test("durak satırı: erken tarife kalkışının ardından canlı araç kendi etiketiyle yazılır", (t) => {
  turkce(t);
  const html = nearbyEtaHTML([{ hat: "14ES", dk: 6, kaynak: "tarife", tahmini: true, yasSn: 0, sonra: { dk: 40, kaynak: "canli", yasSn: 5 } }], 1);
  assert.match(html, /<b>~6<\/b>[\s\S]*tarifeye göre[\s\S]*· 40 dk[\s\S]*canlı/);
  assert.match(html, /aria-label="14ES: 6 dakika, [^"]*; 14ES: 40 dakika, canlı/);
});
