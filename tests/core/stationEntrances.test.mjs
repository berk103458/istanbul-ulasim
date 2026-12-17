import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  adSadelestir,
  ayrilmaEki,
  girisVerisiniDerle,
  istasyonBul,
  kapiEtiketi,
  kapiSec,
  rotaKapilari,
} from "../../src/core/stationEntrances.js";

// Kurgusal istasyon: kuzeyde Giriş 1, güneyde Giriş 2, doğuda etiketsiz kapı.
const ist = {
  ad: "Altunizade",
  lat: 41.0215,
  lon: 29.0435,
  g: [
    { lat: 41.0225, lon: 29.0435, ref: "1" },
    { lat: 41.0205, lon: 29.0435, ref: "2" },
    { lat: 41.0215, lon: 29.0452 },
  ],
};
const veri = { istasyonlar: [ist, { ad: "Tek Kapılı", lat: 41.05, lon: 29.05, g: [{ lat: 41.0501, lon: 29.05, ref: "1" }] }] };

test("ayrılma eki okunuşa göre seçilir", () => {
  const beklenen = {
    1: "'den",
    2: "'den",
    3: "'ten",
    4: "'ten",
    5: "'ten",
    6: "'dan",
    7: "'den",
    8: "'den",
    9: "'dan",
    10: "'dan",
    12: "'den",
    40: "'tan",
    60: "'tan",
    70: "'ten",
    A: "'dan",
    B: "'den",
    F: "'den",
    "2A": "'dan",
  };
  for (const [ref, ek] of Object.entries(beklenen)) assert.equal(ayrilmaEki(ref), ek, ref);
  assert.equal(ayrilmaEki("Kuzey"), null);
  assert.equal(ayrilmaEki(""), null);
});

test("kapı etiketi: ref, ad içinden numara, ayırt edici ad; istasyon adı tekrarı yok", () => {
  assert.deepEqual(kapiEtiketi({ ref: "3" }, "Taksim"), { ref: "3" });
  assert.deepEqual(kapiEtiketi({ name: "Giriş 5" }, "Taksim"), { ref: "5" });
  assert.deepEqual(kapiEtiketi({ name: "Temapark İstasyonu Giriş 3" }, "Halkalı"), { ref: "3" });
  assert.deepEqual(kapiEtiketi({ name: "2" }, "Taksim"), { ref: "2" });
  assert.deepEqual(kapiEtiketi({ name: "Üst Geçit Girişi" }, "Bakırköy"), { ad: "Üst Geçit Girişi" });
  assert.equal(kapiEtiketi({ name: "Taksim" }, "Taksim"), null);
  assert.equal(kapiEtiketi({ name: "Taksim Metro İstasyonu" }, "Taksim"), null);
  assert.equal(kapiEtiketi({}, "Taksim"), null);
});

test("ad sadeleştirme Türkçe harf ve ekleri temizler", () => {
  assert.equal(adSadelestir("Altunizade Metro İstasyonu"), "altunizade");
  assert.equal(adSadelestir("Çekmeköy (M5)"), "cekmekoy");
});

test("kapı seçimi hedefe en yakın etiketli kapıyı döner; eksik veride öneri yok", () => {
  assert.equal(kapiSec(ist, { lat: 41.03, lon: 29.0435 }).ref, "1");
  assert.equal(kapiSec(ist, { lat: 41.01, lon: 29.0435 }).ref, "2");
  // Doğudan gelen kullanıcıya en yakın kapı etiketsiz: yanlış kapı göstermek yerine hiç gösterme.
  assert.equal(kapiSec(ist, { lat: 41.0215, lon: 29.06 }), null);
  // Tek kapısı haritalanmış istasyon: diğer kapılar eksik olabilir.
  assert.equal(kapiSec(veri.istasyonlar[1], { lat: 41.06, lon: 29.05 }), null);
  assert.equal(kapiSec(null, { lat: 41, lon: 29 }), null);
});

test("istasyon eşleme ad öncelikli, uzak istasyon eşlenmez", () => {
  assert.equal(istasyonBul(veri, { ad: "Altunizade", lat: 41.0218, lon: 29.044 }), ist);
  assert.equal(istasyonBul(veri, { ad: "Başka", lat: 41.0216, lon: 29.0436 }), ist); // < 150 m
  assert.equal(istasyonBul(veri, { ad: "Başka", lat: 41.025, lon: 29.0435 }), null);
  assert.equal(istasyonBul(veri, { ad: "Altunizade", lat: 41.2, lon: 29.0 }), null);
});

test("rota bacakları: sokaktan binişte giriş, sokağa inişte çıkış; istasyon içi aktarmada yok", () => {
  const ev = { lat: 41.04, lon: 29.0435 };
  const metro = {
    tur: "metro",
    from: { ad: "Altunizade", lat: 41.0215, lon: 29.0435 },
    to: { ad: "Altunizade", lat: 41.0215, lon: 29.0435 },
  };
  const sonuc = rotaKapilari(
    [{ tur: "yuru", from: ev, to: metro.from }, metro, { tur: "yuru", from: metro.to, to: { lat: 41.0, lon: 29.0435 } }, { tur: "mb" }],
    veri,
  );
  assert.equal(sonuc[1].giris.ref, "1");
  assert.equal(sonuc[1].cikis.ref, "2");

  const aktarma = rotaKapilari(
    [
      { tur: "yuru", from: ev, to: metro.from },
      { ...metro, tur: "marmaray" },
      { tur: "yuru", from: metro.to, to: metro.from, m: 120 },
      metro,
    ],
    veri,
  );
  assert.equal(aktarma[1]?.cikis, undefined);
  assert.equal(aktarma[3]?.giris, undefined);
  assert.equal(aktarma[1].giris.ref, "1");

  assert.deepEqual(rotaKapilari([{ tur: "otobus" }], veri), {});
  assert.deepEqual(rotaKapilari([metro], null), {});
});

test("Overpass derleyici stop_area ilişkisini, yoksa en yakın istasyonu kullanır", () => {
  const el = [
    { type: "node", id: 10, lat: 41.0, lon: 29.0, tags: { railway: "station", name: "A" } },
    { type: "node", id: 11, lat: 41.002, lon: 29.0, tags: { railway: "station", name: "B" } },
    { type: "node", id: 1, lat: 41.0009, lon: 29.0, tags: { railway: "subway_entrance", ref: "1" } },
    { type: "node", id: 2, lat: 41.0001, lon: 29.0, tags: { railway: "subway_entrance", name: "Giriş 2", wheelchair: "yes" } },
    { type: "node", id: 3, lat: 41.1, lon: 29.0, tags: { railway: "subway_entrance" } },
    { type: "node", id: 4, lat: 41.0021, lon: 29.0, tags: { railway: "subway_entrance", name: "Ortak Ad" } },
    { type: "node", id: 5, lat: 41.0022, lon: 29.0, tags: { railway: "subway_entrance", name: "Ortak Ad" } },
    {
      type: "relation",
      id: 99,
      tags: { public_transport: "stop_area" },
      members: [
        { type: "node", ref: 11 },
        { type: "node", ref: 1 },
      ],
    },
  ];
  const v = girisVerisiniDerle(el, { olusturma: "2026-12-17T00:00:00Z" });
  const a = v.istasyonlar.find((s) => s.ad === "A");
  const b = v.istasyonlar.find((s) => s.ad === "B");
  assert.deepEqual(
    a.g.map((k) => k.ref),
    ["2"],
  );
  assert.equal(a.g[0].asansor, true);
  // 1 numaralı kapı A'ya daha yakın ama stop_area onu B'ye bağlıyor.
  assert.deepEqual(
    b.g.map((k) => k.ref || k.ad || null),
    ["1", null, null],
  );
  assert.equal(v.ozet.eslenmeyen, 1);
  assert.match(v.kaynak.lisans, /ODbL/);
  assert.match(v.kaynak.atif, /OpenStreetMap/);
});

test("paketlenen veri dosyası şemaya uyar ve ODbL atfı taşır", () => {
  const v = JSON.parse(fs.readFileSync(new URL("../../public/data/istasyon-girisleri.json", import.meta.url), "utf8"));
  assert.equal(v.schemaVersion, 1);
  assert.match(v.kaynak.lisans, /ODbL/);
  assert.ok(v.istasyonlar.length > 50);
  for (const s of v.istasyonlar) {
    assert.ok(s.ad && Number.isFinite(s.lat) && Number.isFinite(s.lon) && s.g.length > 0);
    for (const k of s.g) assert.ok(Number.isFinite(k.lat) && Number.isFinite(k.lon));
  }
});
