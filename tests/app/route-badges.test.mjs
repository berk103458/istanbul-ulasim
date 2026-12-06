// Ekran geri bildirimi Madde 1: rota adımlarında hat rozeti hat sayfasını açar.
import test from "node:test";
import assert from "node:assert/strict";
import { bacakRozet, hatSayfasiVar, zincirHTML } from "../../src/views/route/shared.js";

test("birleşik otobüs rozetinde her hat ayrı data-hat düğmesidir", () => {
  const html = bacakRozet({ tur: "otobus", hat: "18D", ekHat: ["18K"], renk: "#0a56e0" });
  const hatlar = [...html.matchAll(/<button type="button" class="rozet-tikla" data-hat="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(hatlar, ["18D", "18K"]);
  assert.match(html, /aria-label="18K hat bilgisi"/);
  assert.match(html, /<span aria-hidden="true">\/<\/span>/);
});

test("yürüme, vapur, raylı ve Metrobüs rozetleri tıklanamaz kalır", () => {
  for (const b of [
    { tur: "vapur", hat: "Kadıköy-Eminönü" },
    { tur: "metro", hat: "M2" },
    { tur: "marmaray", hat: "Marmaray" },
    { tur: "otobus", hat: "Metrobüs" },
  ]) {
    assert.equal(hatSayfasiVar(b), false, b.hat);
    assert.doesNotMatch(bacakRozet(b), /<button|data-hat/, b.hat);
  }
  const chain = zincirHTML({ bacaklar: [{ tur: "yuru", kalkis: 0, varis: 5 }, { tur: "otobus", hat: "13Y", kalkis: 5, varis: 30 }] });
  assert.equal((chain.match(/data-hat=/g) || []).length, 1);
  assert.match(chain, /data-hat="13Y"/);
});

test("hat kodu kaçışlanır", () => {
  assert.doesNotMatch(bacakRozet({ tur: "otobus", hat: '"><img src=x>' }), /<img/);
});

// Madde 2: adımdaki durak adı haritada gösterilir.
import { bacakDurakKonumu, durakAdiHTML } from "../../src/views/route/shared.js";

test("bacak uçları ve ara duraklar konumla çözülür; konumsuz ad düz metindir", () => {
  const b = {
    from: { ad: "A", lat: 41, lon: 29 },
    to: { ad: "Kelkit Sokak", lat: 41.02, lon: 29.02 },
    araDuraklar: ["B", "C"],
    yol: [[41, 29], [41.005, 29.005], [41.01, 29.01], [41.02, 29.02]],
  };
  assert.deepEqual(bacakDurakKonumu(b, "to"), { ad: "Kelkit Sokak", lat: 41.02, lon: 29.02 });
  assert.deepEqual(bacakDurakKonumu(b, "ara", 1), { ad: "C", lat: 41.01, lon: 29.01 });
  assert.equal(bacakDurakKonumu(b, "ara", 2), null);
  assert.match(durakAdiHTML(b, 3, "to", 0, "Kelkit Sokak", { strong: true }),
    /^<button type="button" class="durak-link u-ink" data-rota-durak="3:to:0" aria-label="Kelkit Sokak durağını haritada göster">Kelkit Sokak<\/button>$/);
  // Yol dizisi durak dizisiyle örtüşmüyorsa (ör. çizgi ara noktaları) ara durak tahmin edilmez.
  const kayik = { ...b, yol: [[41, 29], [41.02, 29.02]] };
  assert.equal(bacakDurakKonumu(kayik, "ara", 0), null);
  assert.equal(durakAdiHTML(kayik, 0, "ara", 0, "B"), "<span>B</span>");
  // Transitous: ara durak konumları ayrı dizide gelir.
  assert.deepEqual(bacakDurakKonumu({ ...kayik, araKonum: [{ lat: 40.99, lon: 28.9 }, {}] }, "ara", 0), { ad: "B", lat: 40.99, lon: 28.9 });
  assert.equal(bacakDurakKonumu({ ...kayik, araKonum: [{ lat: 40.99, lon: 28.9 }, {}] }, "ara", 1), null);
});

// Madde 6: ücret çipleri seçimi kaldırılabilir, ücret özeti gizlenebilir.
import { renderCardTypeSelectorHTML, renderFareDetailCardHTML, renderFareHiddenHTML, renderFareTotalBadgeHTML, summarizeRouteFare } from "../../src/views/route/fare.js";
import { hesaplaRotaUcreti as ucretHesapla } from "../../src/core/fareEngine.js";

const otobusRotasi = { bacaklar: [{ tur: "otobus", hat: "500T", kalkis: 600, varis: 640, iett: true }] };

test("kart tipi seçilmemişse ücret tam tarifeyle hesaplanır ve hiçbir çip basılı değildir", () => {
  const yok = summarizeRouteFare(otobusRotasi, { kartTipi: null });
  const tam = summarizeRouteFare(otobusRotasi, { kartTipi: "tam" });
  assert.equal(yok.selectedCard, null);
  assert.equal(yok.card, "tam");
  assert.equal(yok.verifiedSelectedTL, tam.verifiedSelectedTL);
  assert.equal(tam.selectedCard, "tam");
  const chips = renderCardTypeSelectorHTML(null);
  assert.doesNotMatch(chips, /aria-pressed="true"/);
  assert.equal((chips.match(/aria-pressed="false"/g) || []).length, 4);
  assert.match(renderCardTypeSelectorHTML("ogrenci"), /data-kart-tipi="ogrenci" aria-pressed="true"/);
  assert.doesNotMatch(renderFareDetailCardHTML(yok), /aria-pressed="true"/);
  assert.match(renderFareDetailCardHTML(tam), /data-ucret-gizle/);
});

test("fareEngine null kart tipini tam tarife olarak ele alır", () => {
  const yok = ucretHesapla(otobusRotasi, { kartTipi: null });
  const tam = ucretHesapla(otobusRotasi, { kartTipi: "tam" });
  assert.equal(yok.seciliTL, tam.seciliTL);
  assert.equal(yok.tamTL, tam.tamTL);
});

test("gizli ücret özeti: detayda yalnız göster düğmesi, kartta tek toplam", () => {
  assert.match(renderFareHiddenHTML(), /data-ucret-goster/);
  assert.doesNotMatch(renderFareHiddenHTML(), /data-kart-tipi/);
  const ozet = summarizeRouteFare(otobusRotasi, { kartTipi: null });
  const rozet = renderFareTotalBadgeHTML(ozet);
  if (ozet.isComplete) assert.match(rozet, /Ücret \d+\.\d{2} ₺/);
  assert.equal(renderFareTotalBadgeHTML({ isComplete: false, verifiedSelectedTL: 5 }), "");
});

test("bacakDuraklari: yalnız rotadaki biniş, ara ve iniş durakları sırayla döner", async () => {
  const { bacakDuraklari } = await import("../../src/views/route/shared.js");
  const b = {
    tur: "otobus",
    from: { ad: "A", lat: 41, lon: 29 },
    to: { ad: "C", lat: 41.02, lon: 29.02 },
    araDuraklar: ["B"],
    yol: [[41, 29], [41.01, 29.01], [41.02, 29.02]],
  };
  assert.deepEqual(bacakDuraklari(b).map((d) => d.ad), ["A", "B", "C"]);
  // Konumu bilinmeyen ara durak atlanır; yürüme bacağında durak yoktur.
  assert.deepEqual(bacakDuraklari({ ...b, yol: [[41, 29], [41.02, 29.02]] }).map((d) => d.ad), ["A", "C"]);
  assert.deepEqual(bacakDuraklari({ ...b, tur: "yuru" }), []);
});
