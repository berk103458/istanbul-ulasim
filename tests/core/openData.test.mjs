import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  IBB_OPEN_DATA_LICENSE,
  parseCoordinate,
  isCoarseCoordinatePair,
  isValidIstanbulCoord,
  evaluateFreshness,
  parseCsv,
  mergeDolumSources,
  normalizeWifiRecords,
  validateDolumDataset,
  validateWifiDataset,
  queryNearbyPoints,
  createOpenDataClient,
} from "../../src/core/openData.js";
import {
  buildDolumData,
  buildWifiData,
  buildTarifeData,
  buildSeferData,
  writeValidatedArtifacts,
  runStaticDataBuild,
} from "../../scripts/build-static-data.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..", "..");
const NOW = Date.parse("2026-11-27T16:00:00.000Z");

describe("openData — koordinat, CSV ve tazelik yardımcıları", () => {
  test("parseCoordinate: virgül ondalık, boş ve geçersiz değerler", () => {
    assert.equal(parseCoordinate("41,015354"), 41.015354);
    assert.equal(parseCoordinate("28.961898"), 28.961898);
    assert.equal(parseCoordinate(40.99), 40.99);
    assert.ok(Number.isNaN(parseCoordinate("")));
    assert.ok(Number.isNaN(parseCoordinate(null)));
    assert.ok(Number.isNaN(parseCoordinate("abc")));
  });

  test("isCoarseCoordinatePair: kaba yer tutucu koordinatları (41,0 / 29,0) yakalar", () => {
    assert.equal(isCoarseCoordinatePair("41,0", "29,0"), true);
    assert.equal(isCoarseCoordinatePair("41", "29"), true);
    assert.equal(isCoarseCoordinatePair("41.01535", "28.96189"), false);
  });

  test("isValidIstanbulCoord: İstanbul sınır kutusu doğrulaması", () => {
    assert.equal(isValidIstanbulCoord(41.0082, 28.9784), true);
    assert.equal(isValidIstanbulCoord(0, 0), false);
    assert.equal(isValidIstanbulCoord(28.9784, 41.0082), false); // ters lat/lon
    assert.equal(isValidIstanbulCoord(39.92, 32.85), false); // Ankara
  });

  test("evaluateFreshness: taze, eski (stale) ve bilinmeyen tarihler", () => {
    const fresh = evaluateFreshness("2026-03-02T12:43:09Z", { now: NOW, maxAgeDays: 400 });
    assert.equal(fresh.durum, "fresh");
    assert.equal(fresh.bayat, false);
    assert.ok(fresh.yasGun >= 269 && fresh.yasGun <= 271);

    const stale = evaluateFreshness("2023-03-15T21:11:55Z", { now: NOW, maxAgeDays: 365 });
    assert.equal(stale.durum, "stale");
    assert.equal(stale.bayat, true);
    assert.ok(stale.yasGun > 1000);

    const unknown = evaluateFreshness("gecersiz-tarih", { now: NOW, maxAgeDays: 365 });
    assert.equal(unknown.durum, "unknown");
    assert.equal(unknown.yasGun, null);
  });

  test("parseCsv: tırnaklı ve BOM'lu CSV satırlarını ayrıştırır", () => {
    const csv = '\uFEFFlocation_group,location_type,location_code,location,latitude,longitude\n' +
      'Diger,Peron,"IETT Peron, Kadikoy",KADIKÖY,40.99405,29.02445\n' +
      'Mobil,Otobus 4G,IETT-B5135,IETT Otobus,0.0,0.0\n';
    const rows = parseCsv(csv);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].location_code, "IETT Peron, Kadikoy");
    assert.equal(rows[0].location, "KADIKÖY");
  });
});

describe("openData — dolum noktası ve İBB Wi-Fi normalizasyonu", () => {
  test("mergeDolumSources: yılları birleştirir, tekilleştirir, kaba ve bozuk kayıtları eler", () => {
    const merged = mergeDolumSources(
      [
        {
          yil: 2023,
          resourceId: "res-2023",
          guncelleme: "2024-03-12T10:00:00Z",
          records: [
            { terminal_id: "1001.0", town_id: "BEYOGLU", latitude: "41.03888", longitude: "28.96190", insert_dt: "2023-05-01" },
            { terminal_id: "1002.0", town_id: "BEYOGLU", latitude: "41,0", longitude: "29,0" }, // kaba
            { terminal_id: "1003.0", town_id: "FATIH", latitude: "28.93", longitude: "41.01" }, // ters/bbox dışı
            { terminal_id: "1004.0", town_id: "KADIKOY", latitude: "NaN", longitude: "29.02" }, // geçersiz
          ],
        },
        {
          yil: 2025,
          resourceId: "res-2025",
          guncelleme: "2026-03-02T12:40:44Z",
          records: [
            {
              terminal_id: "301684",
              terminal_subtype_definition_desc_cd: "BILETMATIK",
              town_id: "BEYOGLU",
              latitude: "41.038878",
              longitude: "28.961898",
              insert_dt: "2025-01-10 15:04:50",
            },
            {
              terminal_id: "301684", // aynı terminal_id tekilleştirilmeli
              terminal_subtype_definition_desc_cd: "BILETMATIK",
              town_id: "BEYOGLU",
              latitude: "41.038878",
              longitude: "28.961898",
            },
          ],
        },
      ],
      { fetchedAt: "2026-11-27T16:00:00.000Z" }
    );

    assert.equal(merged.noktalar.length, 1, "aynı 5-ondalık koordinattaki 2025 + 2023 terminalleri birleşir");
    assert.equal(merged.noktalar[0].tip, "BILETMATIK", "yeni yılın alt tipi korunur");
    assert.equal(merged.noktalar[0].adet, 2, "iki ayrı terminal aynı konumda sayılır");
    assert.equal(merged.noktalar[0].yil, 2025);
    assert.equal(merged.meta.kapsam.yinelenenTerminal, 1);
    assert.equal(merged.meta.kapsam.elenenKabaKoordinat, 1);
    assert.equal(merged.meta.kapsam.elenenBboxDisi, 1);
    assert.equal(merged.meta.kapsam.elenenGecersiz, 1);
    assert.equal(merged.meta.lisans.id, IBB_OPEN_DATA_LICENSE.id);
  });

  test("normalizeWifiRecords: (0,0) mobil kayıtları sabit noktalardan ayırır", () => {
    const res = normalizeWifiRecords(
      [
        { location_group: "Mobil", location_type: "Otobus 4G", location_code: "IETT-B1", location: "IETT", latitude: "0", longitude: "0" },
        { location_group: "Tramvay Istasyonu", location_type: "Tramvay", location_code: "T1-KABATAS", location: "BEYOĞLU", latitude: "41.0342", longitude: "28.9921" },
        { location_group: "Diger", location_type: "Bozuk", location_code: "BAD", location: "X", latitude: "99.0", longitude: "28.9" },
      ],
      { guncellemeTarihi: "2023-03-15T21:11:55Z", fetchedAt: "2026-11-27T16:00:00Z" }
    );

    assert.equal(res.noktalar.length, 1);
    assert.equal(res.noktalar[0].ad, "T1-KABATAS");
    assert.equal(res.meta.kapsam.mobilKoordinatsiz, 1);
    assert.equal(res.meta.kapsam.gecersizKoordinat, 1);
    assert.equal(res.meta.kapsam.sabitKonumlu, 1);
  });

  test("queryNearbyPoints: mesafe sıralaması, yarıçap ve filtre", () => {
    const pts = [
      { id: "far", tip: "BILETMATIK", lat: 41.05, lon: 29.05 },
      { id: "near1", tip: "BILETMATIK", lat: 40.991, lon: 29.024 },
      { id: "near2", tip: "DOLUM_NOKTASI", lat: 40.993, lon: 29.026 },
    ];
    const origin = { lat: 40.9905, lon: 29.0235 };
    const all = queryNearbyPoints(pts, origin, { maxM: 1000 });
    assert.deepEqual(all.map((x) => x.id), ["near1", "near2"]);
    assert.ok(all[0].metre < all[1].metre);

    const onlyBiletmatik = queryNearbyPoints(pts, origin, { maxM: 1000, filter: (p) => p.tip === "BILETMATIK" });
    assert.deepEqual(onlyBiletmatik.map((x) => x.id), ["near1"]);

    assert.deepEqual(queryNearbyPoints(pts, null), []);
  });
});

describe("openData — kaynak hatası, eksik, bozuk ve eski veri dayanıklılığı", () => {
  test("eksik veri (null / boş) → status: missing", () => {
    const missing = validateDolumDataset(null, { now: NOW });
    assert.equal(missing.ok, false);
    assert.equal(missing.status, "missing");
    assert.ok(missing.warnings.includes("missing_data"));

    const empty = validateWifiDataset({ meta: {}, noktalar: [] }, { now: NOW });
    assert.equal(empty.ok, false);
    assert.equal(empty.status, "missing");
    assert.ok(empty.warnings.includes("empty_dataset"));
  });

  test("bozuk veri (yanlış tip / şema) → status: corrupt", () => {
    const corrupt = validateDolumDataset({ broken: true }, { now: NOW });
    assert.equal(corrupt.ok, false);
    assert.equal(corrupt.status, "corrupt");
    assert.ok(corrupt.warnings.includes("corrupt_data"));
  });

  test("eski veri (stale) → ok: true, status: stale ve stale_data uyarısı", () => {
    const stale = validateWifiDataset(
      {
        meta: { guncellemeTarihi: "2023-03-15T21:11:55Z", maxYasGun: 365 },
        noktalar: [{ id: "w1", ad: "Test", lat: 41.01, lon: 28.98 }],
      },
      { now: NOW }
    );
    assert.equal(stale.ok, true);
    assert.equal(stale.status, "stale");
    assert.equal(stale.freshness.bayat, true);
    assert.ok(stale.warnings.includes("stale_data"));
  });

  test("createOpenDataClient: kaynak hatasında hata fırlatmaz, KV yedeğine düşer", async () => {
    const kvStore = new Map();
    const kv = {
      get: async (k) => kvStore.get(k) ?? null,
      set: async (k, v) => kvStore.set(k, v),
    };

    // 1) KV boşken kaynak hatası → status: source_error
    const failingClient = createOpenDataClient({
      fetcher: async () => { throw new Error("ECONNREFUSED"); },
      kv,
    });
    const failed = await failingClient.dolumNoktalari({ now: NOW });
    assert.equal(failed.ok, false);
    assert.equal(failed.status, "source_error");
    assert.ok(failed.warnings.includes("source_error"));
    assert.match(failed.error, /ECONNREFUSED/);

    // 2) KV'de geçerli eski kopya varken kaynak hatası → KV fallback
    kvStore.set("opendata.dolum.v1", {
      meta: { guncellemeTarihi: "2026-03-02T12:43:09Z", maxYasGun: 400 },
      noktalar: [{ id: "1", tip: "BILETMATIK", ilce: "FATIH", lat: 41.01, lon: 28.95 }],
    });
    const recovered = await failingClient.dolumNoktalari({ force: true, now: NOW });
    assert.equal(recovered.ok, true);
    assert.equal(recovered.noktalar.length, 1);
    assert.ok(recovered.warnings.includes("source_error_kv_fallback"));
  });
});

describe("build-static-data.mjs — kaynak hatası, bozuk veri ve atomik yazım koruması", () => {
  test("writeValidatedArtifacts: geçersiz çıktı mevcut geçerli dosyayı ezmez", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ist-ulasim-static-"));
    try {
      const target = path.join(tmpDir, "dolum-noktalari.json");
      const validPayload = {
        meta: { guncellemeTarihi: "2026-03-02T12:43:09Z" },
        noktalar: [{ id: "1", lat: 41.01, lon: 28.96 }],
      };
      fs.writeFileSync(target, JSON.stringify(validPayload), "utf8");

      const res = writeValidatedArtifacts(
        tmpDir,
        { "dolum-noktalari.json": { noktalar: [] } },
        { "dolum-noktalari.json": (d) => validateDolumDataset(d, { now: NOW }) }
      );
      assert.equal(res["dolum-noktalari.json"].written, false);
      const preserved = JSON.parse(fs.readFileSync(target, "utf8"));
      assert.equal(preserved.noktalar.length, 1, "eski geçerli dosya korunmalı");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("runStaticDataBuild: kaynak 503 hatasında mevcut dosyaları korur ve hatayı raporlar", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ist-ulasim-build-"));
    try {
      const existing = { meta: { guncellemeTarihi: "2026-03-02T12:43:09Z" }, noktalar: [{ id: "k", lat: 41.01, lon: 28.96 }] };
      fs.writeFileSync(path.join(tmpDir, "dolum-noktalari.json"), JSON.stringify(existing));

      const mockFetch = async () => new Response("Service Unavailable", { status: 503 });
      const summary = await runStaticDataBuild({
        outDir: tmpDir,
        only: ["dolum", "wifi", "tarife"],
        fetchImpl: mockFetch,
        now: NOW,
      });

      assert.equal(summary.ok, false);
      assert.equal(summary.layers.dolum.status, "source_error");
      assert.equal(summary.layers.wifi.status, "source_error");
      assert.equal(summary.layers.tarife.status, "source_error");
      const after = JSON.parse(fs.readFileSync(path.join(tmpDir, "dolum-noktalari.json"), "utf8"));
      assert.equal(after.noktalar[0].id, "k", "mevcut dosya bozulmamalı");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("buildSeferData: İETT HTTP 429/502 yanıtı 'seferi yok' sayılmaz, hat hatali listesine girer", async () => {
    const soapOk = (json) =>
      new Response(
        `<soap:Envelope><soap:Body><GetPlanlananSeferSaati_jsonResponse><GetPlanlananSeferSaati_jsonResult>${json}</GetPlanlananSeferSaati_jsonResult></GetPlanlananSeferSaati_jsonResponse></soap:Body></soap:Envelope>`,
        { status: 200 }
      );
    let cagri502 = 0;
    const mockFetch = async (_url, init) => {
      const body = String(init?.body || "");
      if (body.includes("<HatKodu>500T</HatKodu>")) return soapOk('[{"SYON":"G","SGUNTIPI":"I","DT":"06:30"}]');
      if (body.includes("<HatKodu>BOS</HatKodu>")) return soapOk("[]");
      if (body.includes("<HatKodu>429H</HatKodu>")) return new Response("Too Many Requests", { status: 429 });
      cagri502++;
      return new Response("Bad Gateway", { status: 502 });
    };
    const out = await buildSeferData({ fetchImpl: mockFetch, now: NOW, kodlar: ["500T", "BOS", "429H", "502H"], eszamanli: 1 });
    assert.deepEqual(out.hatlar["500T"], { G: { I: "390" } });
    assert.equal(out.hatlar.BOS, undefined, "gerçekten seferi olmayan hat atlanır");
    assert.deepEqual(out.meta.hatali.sort(), ["429H", "502H"], "HTTP hatası veren hatlar hatali'ya girmeli");
    assert.equal(cagri502, 3, "HTTP hatasında 3 kez denenmeli");
    assert.equal(out.meta.hatSayisi, 1);
  });

  test("buildDolumData & buildWifiData & buildTarifeData: mock yanıtlarla geçerli/eski katman üretir", async () => {
    const mockFetch = async (url) => {
      if (url.includes("package_show?id=istanbulkart-dolum-merkezi-bilgileri")) {
        return Response.json({
          success: true,
          result: {
            metadata_modified: "2026-03-02T12:43:09Z",
            resources: [
              { id: "r25", name: "2025 Yılı Dolum", datastore_active: true, last_modified: "2026-03-02T12:40:44Z" },
            ],
          },
        });
      }
      if (url.includes("datastore_search?resource_id=r25")) {
        return Response.json({
          success: true,
          result: {
            total: 1,
            records: [
              { terminal_id: "301684", terminal_subtype_definition_desc_cd: "BILETMATIK", town_id: "FATIH", latitude: "41,015354", longitude: "28,93314" },
            ],
          },
        });
      }
      if (url.includes("package_show?id=ibb-wi-fi-lokasyon")) {
        return Response.json({
          success: true,
          result: {
            metadata_modified: "2023-03-16T06:16:07Z",
            resources: [
              { id: "rw", format: "CSV", datastore_active: true, last_modified: "2023-03-15T21:11:55Z", url: "https://data.ibb.gov.tr/wifi.csv" },
            ],
          },
        });
      }
      if (url === "https://data.ibb.gov.tr/wifi.csv") {
        return new Response(
          "location_group,location_type,location_code,location,latitude,longitude\n" +
            "Mobil,Otobus,B1,IETT,0,0\n" +
            "Metrobus Duragi,Durak,MB-SOGUTLU,KADIKÖY,40.9909,29.0376\n",
          { status: 200 }
        );
      }
      if (url.includes("GetTicketPrice/TR")) {
        return Response.json({
          Success: true,
          Error: null,
          Data: [
            { Type: "Anonim İstanbul Kart", TicketPrices: [{ Name: "Tam", Price: "46,20 ₺" }, { Name: "Öğrenci Kartı", Price: "22,55 ₺" }, { Name: "Sosyal", Price: "33,08 ₺" }] },
            { Type: "Mavi İstanbul Kart", TicketPrices: [{ Name: "Tam/180 Geçiş", Price: "3.628 ₺" }, { Name: "Öğrenci/200 Geçiş", Price: "653 ₺" }] },
          ],
        });
      }
      if (url.includes("sehirhatlari.istanbul/tr/ucret-tarifeleri")) {
        return new Response("<html><body>hata</body></html>", { status: 500 });
      }
      return new Response("not found", { status: 404 });
    };

    const dolum = await buildDolumData({ fetchImpl: mockFetch, now: NOW });
    assert.equal(dolum.validation.status, "ok");
    assert.equal(dolum.payload.noktalar.length, 1);

    const wifi = await buildWifiData({ fetchImpl: mockFetch, now: NOW });
    assert.equal(wifi.validation.status, "stale", "2023 Wi-Fi anlık görüntüsü stale işaretlenmeli");
    assert.equal(wifi.payload.noktalar.length, 1);
    assert.equal(wifi.payload.meta.kapsam.mobilKoordinatsiz, 1);

    // Şehir Hatları 500 verse de Metro API çalıştığı için tarife kısmi başarı ile doğrulanır
    const tarife = await buildTarifeData({ fetchImpl: mockFetch, now: NOW });
    assert.equal(tarife.validation.ok, true);
    assert.equal(tarife.payload.standart.tam, 46.2);
    const shReport = tarife.payload.meta.kaynaklar.find((k) => k.id === "sehir-hatlari");
    assert.equal(shReport.erisim, "source_error");
  });
});

describe("public/data — üretilmiş Faz 6A statik dosyalarının doğrulaması", () => {
  test("dolum-noktalari.json geçerli, lisanslı ve İstanbul koordinatlarında", () => {
    const raw = JSON.parse(fs.readFileSync(path.join(root, "public", "data", "dolum-noktalari.json"), "utf8"));
    const check = validateDolumDataset(raw, { now: NOW });
    assert.equal(check.ok, true);
    assert.equal(check.status, "ok");
    assert.ok(check.noktalar.length > 5000);
    assert.equal(raw.meta.lisans.id, "ibb-license");
  });

  test("ibb-wifi.json geçerli şemada, sabit konumlu ve 2023 güncelliği nedeniyle stale işaretli", () => {
    const raw = JSON.parse(fs.readFileSync(path.join(root, "public", "data", "ibb-wifi.json"), "utf8"));
    const check = validateWifiDataset(raw, { now: NOW });
    assert.equal(check.ok, true);
    assert.equal(check.status, "stale");
    assert.ok(check.noktalar.length > 1000);
    assert.ok(raw.meta.kapsam.mobilKoordinatsiz > 3000);
    assert.equal(raw.meta.lisans.id, "ibb-license");
  });
});
