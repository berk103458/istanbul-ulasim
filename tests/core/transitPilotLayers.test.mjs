import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  GEOMETRY_ONLY_CAPABILITIES,
  IBB_OPEN_DATA_LICENSE,
  PILOT_LAYER_CATALOG,
  PILOT_MANIFEST_FILE,
  PILOT_SCHEMA_VERSION,
  evaluateGtfsCalendarValidity,
  evaluateSourceAttribution,
  evaluateSourceFreshness,
  guardPilotScheduleOutput,
  inferMaritimeOperatorHint,
  loadOfflinePilotLayer,
  loadOfflinePilotManifest,
  normalizeIbbGeoJson,
  normalizeLineGeometry,
  normalizePointGeometry,
  parseGtfsDate,
  parseSourceTimestamp,
  queryPilotFeaturesInBbox,
  simplifyLatLonLine,
  toGeoJsonFeatureCollection,
  validatePilotLayerBundle,
} from "../../src/core/transitPilotLayers.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..", "..");
const publicDataDir = path.join(rootDir, "public", "data");

const REF_NOW_MS = Date.parse("2026-11-27T18:00:00.000Z");

function createDiskFetcher(dir = publicDataDir) {
  return async (filename) => {
    const filePath = path.join(dir, filename);
    if (!fs.existsSync(filePath)) {
      return { ok: false, status: 404, error: "Not Found" };
    }
    try {
      const text = fs.readFileSync(filePath, "utf8");
      return { ok: true, status: 200, data: JSON.parse(text), rawText: text };
    } catch (err) {
      return { ok: false, status: 500, error: err.message };
    }
  };
}

test.describe("GeoJSON geometri normalizasyonu — doğrulanmış İBB şemaları", () => {
  test("deniz hatları ve iskelelerini [lon, lat] -> [lat, lon] çevirir, ek motor/arabalı vapur ve işletmeci ipucunu işler", () => {
    const routeFc = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {
            ISIM_HAT: "Üsküdar-Beşiktaş",
            TUR_HAT: "Özel Motor",
            HAT_ROTA: "Üsküdar-Beşiktaş",
          },
          geometry: {
            type: "LineString",
            coordinates: [
              [29.01379123, 41.02576123],
              [29.00712456, 41.04123456],
            ],
          },
        },
        {
          type: "Feature",
          properties: {
            ISIM_HAT: "Kadıköy-Karaköy-Beşiktaş",
            TUR_HAT: "Şehir Hatları",
            HAT_ROTA: "Kadıköy-Karaköy-Beşiktaş",
          },
          geometry: {
            type: "LineString",
            coordinates: [
              [29.0235, 40.9909],
              [28.9765, 41.0218],
              [29.0068, 41.0419],
            ],
          },
        },
      ],
    };

    const routes = normalizeIbbGeoJson(routeFc, "maritime_route");
    assert.equal(routes.ok, true);
    assert.equal(routes.stats.validCount, 2);
    assert.equal(routes.stats.droppedCount, 0);
    assert.equal(routes.items[0].isSupplementary, true);
    assert.equal(routes.items[1].isSupplementary, false);
    assert.deepEqual(routes.items[0].segments[0][0], [41.02576, 29.01379]);

    const pierFc = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { ISKELE_AD: "Üsküdar Dentur" },
          geometry: { type: "Point", coordinates: [29.01351, 41.02652] },
        },
        {
          type: "Feature",
          properties: { ISKELE_AD: "Sirkeci BUDO" },
          geometry: { type: "Point", coordinates: [28.97701, 41.01552] },
        },
        {
          type: "Feature",
          properties: { ISKELE_AD: "Haliçport İskelesi" },
          geometry: { type: "Point", coordinates: [28.9581, 41.0332] },
        },
      ],
    };

    const piers = normalizeIbbGeoJson(pierFc, "maritime_pier");
    assert.equal(piers.ok, true);
    assert.equal(piers.items[0].operatorHint, "Dentur Avrasya");
    assert.equal(piers.items[0].operatorHintSource, "name_label_heuristic");
    assert.equal(piers.items[1].operatorHint, "BUDO");
    assert.equal(piers.items[2].operatorHint, null);
    assert.equal(inferMaritimeOperatorHint("Kadıköy Balon Turyol"), "Turyol");
  });

  test("minibüs MultiLineString, isimsiz durak, birebir yineleme ve taksi dolmuş HAT_NO alanını normalize eder", () => {
    const mbRoutes = normalizeIbbGeoJson(
      {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {
              HATNO: "A08",
              HAT_ADI: "KÜÇÜKÇEKMECE - SEFAKÖY",
              GUZERGAH: "2.Güzergâh",
            },
            geometry: {
              type: "MultiLineString",
              coordinates: [
                [
                  [28.775, 40.992],
                  [28.795, 41.004],
                ],
                [
                  [28.796, 41.005],
                  [28.812, 41.012],
                ],
              ],
            },
          },
        ],
      },
      "minibus_route"
    );
    assert.equal(mbRoutes.ok, true);
    assert.equal(mbRoutes.items[0].lineCode, "A08");
    assert.equal(mbRoutes.items[0].segments.length, 2);

    const mbStops = normalizeIbbGeoJson(
      {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { DURAK_ADI: "D-100 Karayolu" },
            geometry: { type: "Point", coordinates: [28.851, 41.001] },
          },
          {
            type: "Feature",
            properties: { DURAK_ADI: "D-100 Karayolu" },
            geometry: { type: "Point", coordinates: [28.851, 41.001] },
          },
          {
            type: "Feature",
            properties: { DURAK_ADI: "   " },
            geometry: { type: "Point", coordinates: [28.855, 41.002] },
          },
        ],
      },
      "minibus_stop"
    );
    assert.equal(mbStops.ok, true);
    assert.equal(mbStops.stats.validCount, 2);
    assert.equal(mbStops.stats.duplicateCount, 1);
    assert.equal(mbStops.stats.unnamedCount, 1);
    assert.equal(mbStops.items[1].name, null);
    assert.equal(mbStops.items[1].unnamed, true);

    const tdRoutes = normalizeIbbGeoJson(
      {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {
              HAT_NO: "D41",
              HAT_ADI: "CEVİZLİBAĞ - TOPKAPI - TAKSİM",
              GUZERGAH: "Mevcut Güzergâh",
            },
            geometry: {
              type: "LineString",
              coordinates: [
                [28.915, 41.015],
                [28.985, 41.037],
              ],
            },
          },
        ],
      },
      "taxi_dolmus_route"
    );
    assert.equal(tdRoutes.ok, true);
    assert.equal(tdRoutes.items[0].lineCode, "D41");

    const geojson = toGeoJsonFeatureCollection({ routes: tdRoutes.items, stops: mbStops.items });
    assert.equal(geojson.type, "FeatureCollection");
    assert.equal(geojson.features.length, 3);
    assert.deepEqual(geojson.features[0].geometry.coordinates[0], [28.915, 41.015]);
  });

  test("simplifyLatLonLine uç noktaları korur ve gereksiz ara noktaları ayıklar", () => {
    const line = [
      [41.0, 29.0],
      [41.0005, 29.0], // collinear
      [41.001, 29.0],  // collinear
      [41.002, 29.003], // sharp bend (~250m offset)
      [41.003, 29.0],
    ];
    const simplified = simplifyLatLonLine(line, 15);
    assert.deepEqual(simplified[0], line[0]);
    assert.deepEqual(simplified[simplified.length - 1], line[line.length - 1]);
    assert.ok(simplified.length < line.length);
    assert.ok(simplified.some(([lat, lon]) => lat === 41.002 && lon === 29.003));
  });
});

test.describe("Bozuk geometri dayanıklılığı", () => {
  test("geçersiz FeatureCollection, null/desteklenmeyen geometri, NaN, ters koordinat ve dejenere çizgileri reddeder", () => {
    assert.equal(normalizeIbbGeoJson(null, "maritime_route").ok, false);
    assert.equal(normalizeIbbGeoJson({ type: "Feature" }, "maritime_route").ok, false);
    assert.equal(normalizeIbbGeoJson({ type: "FeatureCollection", features: [] }, "unknown_kind").ok, false);

    const mixedFc = {
      type: "FeatureCollection",
      features: [
        null,
        { type: "Feature", properties: { HATNO: "X1" }, geometry: null },
        {
          type: "Feature",
          properties: { HATNO: "X2" },
          geometry: { type: "Polygon", coordinates: [[[29.0, 41.0], [29.1, 41.0], [29.1, 41.1], [29.0, 41.0]]] },
        },
        {
          type: "Feature",
          properties: { HATNO: "X3" },
          geometry: { type: "LineString", coordinates: [] },
        },
        {
          type: "Feature",
          properties: { HATNO: "X4" },
          geometry: { type: "LineString", coordinates: [[NaN, 41.0], [29.0, Infinity]] },
        },
        {
          // Swapped [lat, lon] passed as GeoJSON [lon, lat] -> outside Istanbul bbox!
          type: "Feature",
          properties: { HATNO: "X5" },
          geometry: { type: "LineString", coordinates: [[41.01, 29.01], [41.02, 29.02]] },
        },
        {
          // Null island
          type: "Feature",
          properties: { HATNO: "X6" },
          geometry: { type: "LineString", coordinates: [[0, 0], [0.01, 0.01]] },
        },
        {
          // Degenerate zero-length line (identical vertices)
          type: "Feature",
          properties: { HATNO: "X7" },
          geometry: { type: "LineString", coordinates: [[29.01, 41.01], [29.01, 41.01]] },
        },
        {
          // Missing required label fields
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: [[29.01, 41.01], [29.02, 41.02]] },
        },
        {
          // Partially corrupt MultiLineString: 1 bad segment + 1 valid segment -> valid segment survives
          type: "Feature",
          properties: { HATNO: "OK1", HAT_ADI: "GEÇERLİ HAT" },
          geometry: {
            type: "MultiLineString",
            coordinates: [
              [[0, 0], [0, 0]],
              [[29.01, 41.01], ["bad", 41.015], [29.02, 41.02]],
            ],
          },
        },
      ],
    };

    const res = normalizeIbbGeoJson(mixedFc, "minibus_route");
    assert.equal(res.ok, true);
    assert.equal(res.stats.rawCount, 10);
    assert.equal(res.stats.validCount, 1);
    assert.equal(res.stats.droppedCount, 9);
    assert.equal(res.stats.droppedSegmentsTotal, 5);
    assert.equal(res.stats.droppedPointsTotal, 9);
    assert.equal(res.items[0].lineCode, "OK1");
    assert.equal(res.items[0].segments.length, 1);
    assert.deepEqual(res.items[0].segments[0], [[41.01, 29.01], [41.02, 29.02]]);
    assert.ok(res.stats.droppedByReason.missing_geometry === 1);
    assert.ok(res.stats.droppedByReason.unsupported_geometry_type === 1);
    assert.ok(res.stats.droppedByReason.out_of_bounds === 2);
    assert.ok(res.stats.droppedByReason.degenerate_line === 1);
    assert.ok(res.stats.droppedByReason.missing_required_properties === 1);
  });

  test("bozuk nokta geometrilerini neden koduyla ayırır", () => {
    assert.equal(normalizePointGeometry(null).reason, "missing_geometry");
    assert.equal(normalizePointGeometry({ type: "LineString", coordinates: [[29, 41], [29.1, 41.1]] }).reason, "unsupported_geometry_type");
    assert.equal(normalizePointGeometry({ type: "Point", coordinates: ["29", 41] }).reason, "invalid_coordinates");
    assert.equal(normalizePointGeometry({ type: "Point", coordinates: [41.02, 29.01] }).reason, "out_of_bounds");
    assert.equal(normalizeLineGeometry({ type: "Point", coordinates: [29.01, 41.02] }).reason, "unsupported_geometry_type");
  });

  test("validatePilotLayerBundle paket içi bozuk geometrileri ayıklar ve tarife/rota bayraklarını kapatır", () => {
    const tampered = {
      schemaVersion: PILOT_SCHEMA_VERSION,
      layerId: "deniz",
      mode: "maritime",
      capabilities: { geometryOnly: false, schedules: true, realtime: true, routing: true },
      source: {
        provider: IBB_OPEN_DATA_LICENSE.provider,
        lastModified: "2026-11-04T11:39:00Z",
        license: IBB_OPEN_DATA_LICENSE,
        attribution: IBB_OPEN_DATA_LICENSE.defaultAttributionTr,
      },
      routes: [
        { id: "bad-1", segments: [[[0, 0], [0, 0]]] },
        { id: "bad-2", segments: "not-an-array" },
        { id: "ok-1", name: "Üsküdar-Beşiktaş", segments: [[[41.02576, 29.01379], [41.0419, 29.0068]]] },
      ],
      stops: [
        [NaN, 29.0, "Bozuk"],
        [29.01, 41.02, "Ters Koordinat"],
        [41.02652, 29.01351, "Üsküdar Dentur", "Dentur Avrasya"],
      ],
    };

    const res = validatePilotLayerBundle(tampered, { nowMs: REF_NOW_MS });
    assert.equal(res.ok, true);
    assert.deepEqual(res.capabilities, GEOMETRY_ONLY_CAPABILITIES);
    assert.equal(res.stats.routeCount, 1);
    assert.equal(res.stats.droppedRoutes, 2);
    assert.equal(res.stats.stopCount, 1);
    assert.equal(res.stats.droppedStops, 2);
    assert.ok(res.warnings.some((w) => w.includes("devre dışı")));
  });
});

test.describe("Eksik veya eski kaynak ve atıf doğrulaması", () => {
  test("eksik, bilinmeyen, eski ve ileri tarihli kaynakları dürüstçe sınıflandırır", () => {
    const missing = evaluateSourceFreshness(null, { nowMs: REF_NOW_MS });
    assert.equal(missing.status, "missing");
    assert.equal(missing.isFresh, false);
    assert.equal(missing.isUsable, false);

    const unknown = evaluateSourceFreshness(
      { provider: "İBB", license: IBB_OPEN_DATA_LICENSE, attribution: IBB_OPEN_DATA_LICENSE.defaultAttributionTr },
      { nowMs: REF_NOW_MS }
    );
    assert.equal(unknown.status, "unknown");
    assert.equal(unknown.isFresh, false);
    assert.ok(unknown.reasons.includes("missing_last_modified"));

    const invalidDate = evaluateSourceFreshness(
      { provider: "İBB", lastModified: "not-a-date", license: IBB_OPEN_DATA_LICENSE },
      { nowMs: REF_NOW_MS }
    );
    assert.equal(invalidDate.status, "unknown");
    assert.ok(invalidDate.reasons.includes("invalid_last_modified"));

    const stale = evaluateSourceFreshness(
      {
        provider: IBB_OPEN_DATA_LICENSE.provider,
        lastModified: "2026-01-01T00:00:00Z",
        license: IBB_OPEN_DATA_LICENSE,
        attribution: IBB_OPEN_DATA_LICENSE.defaultAttributionTr,
      },
      { nowMs: REF_NOW_MS, staleAfterDays: 90 }
    );
    assert.equal(stale.status, "stale");
    assert.equal(stale.isStale, true);
    assert.equal(stale.isFresh, false);
    assert.ok(stale.ageDays > 300);

    const future = evaluateSourceFreshness(
      {
        provider: IBB_OPEN_DATA_LICENSE.provider,
        lastModified: "2027-01-15T00:00:00Z",
        license: IBB_OPEN_DATA_LICENSE,
      },
      { nowMs: REF_NOW_MS }
    );
    assert.equal(future.status, "invalid");
    assert.equal(future.isUsable, false);
    assert.ok(future.reasons.includes("future_timestamp"));

    const fresh = evaluateSourceFreshness(
      {
        provider: IBB_OPEN_DATA_LICENSE.provider,
        lastModified: "2026-11-04T11:39:00.826429",
        license: IBB_OPEN_DATA_LICENSE,
        attribution: IBB_OPEN_DATA_LICENSE.defaultAttributionTr,
      },
      { nowMs: REF_NOW_MS, staleAfterDays: 90 }
    );
    assert.equal(fresh.status, "fresh");
    assert.equal(fresh.isFresh, true);
    assert.equal(fresh.ageDays, 23);
    assert.equal(fresh.catalogDateReflectsFileUpdateOnly, true);
    assert.ok(parseSourceTimestamp("Wed, 04 Nov 2026 11:39:00 GMT") > 0);
  });

  test("eksik atıf/lisans alanlarını bildirir ve resmi onaylanmama koşulunu korur", () => {
    const incomplete = evaluateSourceAttribution({ provider: "İBB" });
    assert.equal(incomplete.valid, false);
    assert.deepEqual(incomplete.missingFields, ["license", "attribution"]);
    assert.equal(incomplete.nonEndorsement, true);

    const complete = evaluateSourceAttribution({
      provider: IBB_OPEN_DATA_LICENSE.provider,
      license: IBB_OPEN_DATA_LICENSE,
      attribution: IBB_OPEN_DATA_LICENSE.defaultAttributionTr,
    });
    assert.equal(complete.valid, true);
    assert.equal(complete.licenseUrl, "https://data.ibb.gov.tr/license");
    assert.ok(complete.attributionNotice.includes("CC BY 4.0"));
  });

  test("eksik veya erişilemeyen kaynak dosyasını çökmeden raporlar", async () => {
    const notFound = await loadOfflinePilotLayer("deniz", {
      fetcher: async () => ({ ok: false, status: 404, error: "Not Found" }),
      nowMs: REF_NOW_MS,
    });
    assert.equal(notFound.ok, false);
    assert.equal(notFound.status, "missing");
    assert.deepEqual(notFound.routes, []);
    assert.deepEqual(notFound.stops, []);

    const networkErr = await loadOfflinePilotLayer("minibus_hatlar", {
      fetcher: async () => {
        throw new Error("offline");
      },
      nowMs: REF_NOW_MS,
    });
    assert.equal(networkErr.ok, false);
    assert.equal(networkErr.status, "unavailable");

    const unknownLayer = await loadOfflinePilotLayer("olmayan_katman", {
      fetcher: createDiskFetcher(),
    });
    assert.equal(unknownLayer.ok, false);
    assert.equal(unknownLayer.status, "unknown_layer");

    const missingManifest = await loadOfflinePilotManifest({
      fetcher: async () => ({ ok: false, status: 404, error: "Not Found" }),
    });
    assert.equal(missingManifest.ok, false);
    assert.equal(missingManifest.status, "missing");
    assert.equal(missingManifest.gtfsStatus.canProduceSchedules, false);
  });
});

test.describe("Süresi dolmuş GTFS takvim koruması", () => {
  test("31.12.2024 sonlu İBB GTFS takviminden güncel saat ve rota üretimini kesin engeller", () => {
    const expiredCsv = [
      "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date",
      "WD_1,1,1,1,1,1,0,0,20180801,20241231",
      "WE_1,0,0,0,0,0,1,1,20200101,20241231",
    ].join("\n");

    const validity = evaluateGtfsCalendarValidity(expiredCsv, {
      now: new Date(REF_NOW_MS), // 2026-11-27
    });
    assert.equal(validity.valid, false);
    assert.equal(validity.status, "expired");
    assert.equal(validity.expired, true);
    assert.equal(validity.maxEndDate, "2024-12-31");
    assert.ok(validity.expiredDays > 600);
    assert.equal(validity.activeServiceCount, 0);
    assert.equal(validity.canProduceSchedules, false);
    assert.equal(validity.canProduceScheduledRoutes, false);

    const guard = guardPilotScheduleOutput({ capabilities: GEOMETRY_ONLY_CAPABILITIES }, validity);
    assert.equal(guard.allowed, false);
    assert.deepEqual(guard.departures, []);
    assert.deepEqual(guard.routes, []);
    assert.equal(guard.reason, "gtfs_calendar_expired");
  });

  test("eksik veya bozuk GTFS takvimini reddeder; geçerli takvimde bile GeoJSON katmanından tarife sentezlemez", () => {
    assert.equal(parseGtfsDate("20240230"), null);
    assert.equal(evaluateGtfsCalendarValidity("", { now: new Date(REF_NOW_MS) }).status, "missing");
    assert.equal(
      evaluateGtfsCalendarValidity("service_id,start_date,end_date\nS1,bad,date", { now: new Date(REF_NOW_MS) }).status,
      "corrupt"
    );

    const activeCsv = [
      "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date",
      "FRI_SVC,0,0,0,0,1,0,0,20260101,20261231",
    ].join("\n");
    // 2026-11-27 is Friday
    const active = evaluateGtfsCalendarValidity(activeCsv, { now: new Date(REF_NOW_MS) });
    assert.equal(active.valid, true);
    assert.deepEqual(active.activeServiceIds, ["FRI_SVC"]);

    // Exception type 2 removes service on target date
    const removed = evaluateGtfsCalendarValidity(activeCsv, {
      now: new Date(REF_NOW_MS),
      calendarDates: "service_id,date,exception_type\nFRI_SVC,20261127,2",
    });
    assert.equal(removed.valid, false);
    assert.equal(removed.status, "no_service_on_date");

    // Even if a GTFS calendar were active, GeoJSON-only pilot layer MUST NOT produce schedules/routes
    const geoGuard = guardPilotScheduleOutput({ capabilities: GEOMETRY_ONLY_CAPABILITIES }, active);
    assert.equal(geoGuard.allowed, false);
    assert.deepEqual(geoGuard.departures, []);
    assert.deepEqual(geoGuard.routes, []);
    assert.equal(geoGuard.reason, "geojson_geometry_only");
  });
});

test.describe("Çevrimdışı paketlenmiş pilot verileri (public/data/pilot-*.json)", () => {
  test("pilot-manifest.json ve tüm çevrimdışı katmanlar bütünlük, tazelik, atıf ve geometri testlerinden geçer", async () => {
    const fetcher = createDiskFetcher();
    const manifestRes = await loadOfflinePilotManifest({ fetcher, nowMs: REF_NOW_MS });

    assert.equal(manifestRes.ok, true);
    assert.equal(manifestRes.status, "ready");
    assert.equal(manifestRes.attribution.valid, true);
    assert.equal(manifestRes.attribution.licenseUrl, "https://data.ibb.gov.tr/license");
    assert.ok(manifestRes.attribution.attributionNotice.includes("CC BY 4.0"));
    assert.equal(manifestRes.gtfsStatus.expired, true);
    assert.equal(manifestRes.gtfsStatus.canProduceSchedules, false);
    assert.equal(manifestRes.gtfsStatus.canProduceScheduledRoutes, false);

    const expectedCounts = {
      deniz: { routes: 67, stops: 98 },
      minibus_hatlar: { routes: 722, stops: 0 },
      minibus_duraklar: { routes: 0, stops: 7916 },
      taksi_dolmus: { routes: 65, stops: 44 },
    };

    for (const [layerId, expected] of Object.entries(expectedCounts)) {
      const manifestEntry = manifestRes.layers[layerId];
      assert.ok(manifestEntry, `${layerId} manifestte bulunmalı`);
      assert.equal(manifestEntry.file, PILOT_LAYER_CATALOG[layerId].file);
      assert.equal(manifestEntry.freshness.status, "fresh");
      assert.equal(manifestEntry.freshness.catalogDateReflectsFileUpdateOnly, true);

      // Verify SHA-256 & byte size on disk
      const rawText = fs.readFileSync(path.join(publicDataDir, manifestEntry.file), "utf8");
      const actualSha = crypto.createHash("sha256").update(rawText).digest("hex");
      assert.equal(actualSha, manifestEntry.sha256, `${layerId} SHA-256 uyumlu olmalı`);
      assert.equal(Buffer.byteLength(rawText, "utf8"), manifestEntry.bytes);

      const loaded = await loadOfflinePilotLayer(layerId, { fetcher, nowMs: REF_NOW_MS });
      assert.equal(loaded.ok, true, `${layerId} doğrulanmalı: ${loaded.errors.join("; ")}`);
      assert.equal(loaded.status, "ready");
      assert.equal(loaded.stats.routeCount, expected.routes);
      assert.equal(loaded.stats.stopCount, expected.stops);
      assert.equal(loaded.stats.droppedRoutes, 0);
      assert.equal(loaded.stats.droppedStops, 0);
      assert.deepEqual(loaded.capabilities, GEOMETRY_ONLY_CAPABILITIES);
      assert.equal(loaded.attribution.valid, true);
      assert.equal(loaded.freshness.isFresh, true);
    }

    // Verify supplementary maritime lines (8 Özel Motor + 1 Arabalı Vapur = 9)
    const deniz = await loadOfflinePilotLayer("deniz", { fetcher, nowMs: REF_NOW_MS });
    assert.equal(deniz.routes.filter((r) => r.isSupplementary).length, 9);
    assert.equal(deniz.routes.filter((r) => r.serviceType === "Özel Motor").length, 8);
    assert.equal(deniz.routes.filter((r) => r.serviceType === "Arabalı Vapur").length, 1);

    // Spatial viewport query around Bosphorus (Kadıköy-Üsküdar-Beşiktaş)
    const bosphorus = queryPilotFeaturesInBbox(deniz, {
      minLat: 40.985,
      maxLat: 41.05,
      minLon: 28.97,
      maxLon: 29.04,
    });
    assert.ok(bosphorus.routes.length > 0 && bosphorus.routes.length < deniz.routes.length);
    assert.ok(bosphorus.stops.length > 0 && bosphorus.stops.length < deniz.stops.length);

    // Same bundled file evaluated 6 months later is honestly marked stale!
    const futureCheckMs = Date.parse("2027-06-01T12:00:00.000Z");
    const staleDeniz = await loadOfflinePilotLayer("deniz", { fetcher, nowMs: futureCheckMs });
    assert.equal(staleDeniz.ok, true);
    assert.equal(staleDeniz.status, "stale");
    assert.equal(staleDeniz.freshness.isStale, true);
  });

  test("varsayılan tarayıcı/PWA fetch yoluyla çevrimdışı statik JSON yükler", async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const filename = String(url).split("/").pop();
      const filePath = path.join(publicDataDir, filename);
      if (!fs.existsSync(filePath)) return new Response("Not Found", { status: 404 });
      return new Response(fs.readFileSync(filePath, "utf8"), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    try {
      const manifest = await loadOfflinePilotManifest({ basePath: "./data/", nowMs: REF_NOW_MS });
      assert.equal(manifest.ok, true);
      assert.equal(manifest.manifest.schemaVersion, PILOT_SCHEMA_VERSION);
      assert.equal(PILOT_MANIFEST_FILE, "pilot-manifest.json");

      const td = await loadOfflinePilotLayer("taksi_dolmus", { basePath: "./data/", nowMs: REF_NOW_MS });
      assert.equal(td.ok, true);
      assert.equal(td.stats.routeCount, 65);
      assert.equal(td.stats.stopCount, 44);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
