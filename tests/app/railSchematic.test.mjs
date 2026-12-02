// Faz 6B (B2-Core) — Çevrimdışı raylı ağ şeması, veri şeması bütünlüğü ve eksik rehber testleri (node:test).
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getLang, setLang } from "../../src/i18n/index.js";
import {
  SCHEMA_VERSION,
  RAIL_GROUPS,
  validateMetroNetworkData,
  validateRailSchematicData,
  validateRailExitsData,
  findSchematicNode,
  getStationGuide,
  filterBoardingGuides,
  renderRailSchematicSVG,
  renderStationGuideHTML,
  renderSchematicLegendHTML,
  createSchematicViewport,
  mountRailSchematic,
} from "../../src/ui/railSchematic.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, "../../public/data");

const metroAg = JSON.parse(fs.readFileSync(path.join(dataDir, "metro-ag.json"), "utf8"));
const railSchematic = JSON.parse(fs.readFileSync(path.join(dataDir, "rail-schematic.json"), "utf8"));
const railExits = JSON.parse(fs.readFileSync(path.join(dataDir, "rail-exits.json"), "utf8"));

const REQUIRED_TIER1_HUBS = [
  "yenikapi",
  "sisli-mecidiyekoy",
  "gayrettepe",
  "uskudar",
  "ayrilik-cesmesi",
  "sogutlucesme",
  "sirkeci",
  "kabatas",
  "taksim",
  "levent",
  "zeytinburnu",
  "bakirkoy-incirli",
  "atakoy",
  "bostanci",
  "kozyatagi",
  "altunizade",
  "unalan-uzuncayir",
  "kirazli",
  "mahmutbey",
  "alibeykoy",
  "kagithane",
];

describe("Veri şeması, lisans ve çapraz referans bütünlüğü (public/data)", () => {
  test("yeni çevrimdışı JSON varlıklarının toplam sıkıştırılmamış boyutu 350 KB bütçesinin altındadır", () => {
    const files = ["metro-ag.json", "rail-schematic.json", "rail-exits.json"];
    let totalBytes = 0;
    for (const file of files) {
      const stat = fs.statSync(path.join(dataDir, file));
      assert.ok(stat.size > 1000, `${file} boş olmamalı`);
      totalBytes += stat.size;
    }
    assert.ok(totalBytes < 350 * 1024, `Toplam boyut < 350 KB olmalı (ölçülen: ${totalBytes} bayt)`);
  });

  test("metro-ag.json şeması, API uyumluluğu, resmi lisans ve eksikleri doğrulanır", () => {
    const res = validateMetroNetworkData(metroAg);
    assert.equal(res.ok, true, `metro-ag doğrulama hataları: ${res.errors.join("; ")}`);
    assert.equal(metroAg.schemaVersion, SCHEMA_VERSION);
    assert.equal(res.stats.metroLines, 18);
    assert.equal(res.stats.metroStations, 248);
    assert.equal(res.stats.supplementalLines, 5);
    assert.equal(res.stats.supplementalStations, 71);

    // API.metro.hatlar() & API.metro.istasyonlar() ile birebir alan uyumluluğu
    for (const h of metroAg.hatlar) {
      assert.equal(typeof h.id, "number");
      assert.equal(typeof h.ad, "string");
      assert.equal(typeof h.uzun, "string");
      assert.equal(typeof h.sira, "number");
      assert.match(h.renk, /^rgb\(\d+,\d+,\d+\)$/);
    }
    for (const s of metroAg.istasyonlar) {
      assert.equal(typeof s.id, "number");
      assert.equal(typeof s.ad, "string");
      assert.equal(typeof s.hatId, "number");
      assert.equal(typeof s.hat, "string");
      assert.equal(typeof s.sira, "number");
      assert.ok(Number.isFinite(s.lat) && Number.isFinite(s.lon));
    }

    // Resmi kaynak ve İBB Açık Veri Lisansı atfı
    assert.ok(metroAg.sources.every((src) => src.licenseUrl === "https://data.ibb.gov.tr/license"));
    assert.ok(metroAg.eksikHatlar.some((x) => x.ad === "T2"), "T2 eksikliği açıkça işaretlenmeli");
    assert.ok(metroAg.dataGaps.some((g) => g.code === "offline-timetables-missing"));
    assert.ok(metroAg.dataGaps.some((g) => g.code === "non-metro-istanbul-live-api-missing"));
  });

  test("rail-schematic.json topoloji, çakışmasızlık, telif notu ve aktarma bağlarını doğrular", () => {
    const res = validateRailSchematicData(railSchematic, railExits);
    assert.equal(res.ok, true, `rail-schematic doğrulama hataları: ${res.errors.join("; ")}`);
    assert.equal(res.stats.lines, 24);
    assert.ok(res.stats.nodes >= 250, "tüm faal istasyon düğümleri şemada yer almalı");
    assert.ok(res.stats.minPairDist >= 10, `düğümler üst üste binmemeli (min=${res.stats.minPairDist}px)`);
    assert.match(railSchematic.copyrightNote, /ibb-license/i);
    assert.ok(railSchematic.dataGaps.some((g) => g.code === "metrobus-corridor-interchange-only"));
    assert.ok(railSchematic.dataGaps.some((g) => g.code === "t2-omitted-from-schematic"));

    // M2 Seyrantepe şubesi 2 ayrı segment olarak modellenmeli
    const m2 = railSchematic.lines.find((l) => l.code === "M2");
    assert.ok(m2 && m2.segments.length === 2, "M2 ana hat + Seyrantepe şubesi 2 segment olmalı");

    // Metrobüs kısmi koridor olarak işaretlenmeli
    const mb = railSchematic.lines.find((l) => l.code === "MB");
    assert.equal(mb?.partial, true);
    assert.ok(mb?.strokeDasharray);
  });

  test("rail-exits.json 1. kademe tüm ana düğümleri kapsar ve doğrulanmamış çıkış/vagon uydurmaz", () => {
    const res = validateRailExitsData(railExits, railSchematic, metroAg);
    assert.equal(res.ok, true, `rail-exits doğrulama hataları: ${res.errors.join("; ")}`);
    assert.ok(res.stats.hubs >= 20, "en az 20 ana aktarma düğümü kapsanmalı");
    assert.ok(res.stats.transfers >= 50, "resmi İBB aktarma kayıtları içermeli");

    const hubIds = new Set(railExits.hubs.map((h) => h.hubId));
    for (const requiredId of REQUIRED_TIER1_HUBS) {
      assert.ok(hubIds.has(requiredId), `1. kademe aktarma düğümü eksik: ${requiredId}`);
    }

    // Dürüstlük güvencesi: resmi açık kaynak olmayan çıkış/vagon alanları açıkça missing işaretli
    assert.equal(res.stats.verifiedExitsCount, 0);
    assert.equal(res.stats.verifiedWagonsCount, 0);
    for (const hub of railExits.hubs) {
      assert.equal(hub.exitGuideStatus, "missing");
      assert.equal(hub.wagonGuideStatus, "missing");
      assert.ok(hub.missingFields.includes("exits"));
      assert.ok(hub.missingFields.includes("boardingGuides"));
      assert.ok(hub.transfers.every((tf) => tf.verificationStatus === "official-open-data"));
    }
    assert.ok(railExits.dataGaps.some((g) => g.code === "exit-gates-no-official-open-data"));
    assert.ok(railExits.dataGaps.some((g) => g.code === "boarding-wagon-no-official-open-data"));
  });

  test("şema doğrulayıcıları bozuk, çakışan veya dürüst olmayan veriyi reddeder", () => {
    assert.equal(validateMetroNetworkData(null).ok, false);
    assert.equal(validateMetroNetworkData({ schemaVersion: 99 }).ok, false);

    // Çakışan düğüm tespiti
    const badSchematic = {
      ...railSchematic,
      nodes: [
        { id: "n1", name: "A", x: 100, y: 100, lines: ["M2"] },
        { id: "n2", name: "B", x: 102, y: 101, lines: ["M2"] },
      ],
      lines: [{ id: "M2", code: "M2", color: "#009944", group: "metro", segments: [["n1", "n2"]] }],
      interchanges: [],
    };
    const badSchRes = validateRailSchematicData(badSchematic);
    assert.equal(badSchRes.ok, false);
    assert.ok(badSchRes.errors.some((e) => e.includes("overlap")));

    // Boş çıkış dizisini "verified" gibi gösteren dürüst olmayan hub kaydı reddedilmeli
    const dishonestExits = {
      ...railExits,
      hubs: [
        {
          hubId: "fake",
          name: "Fake Hub",
          schematicNodeId: "node:yenikapi",
          lines: ["M2"],
          transfers: [],
          exits: [],
          exitGuideStatus: "verified",
          boardingGuides: [],
          wagonGuideStatus: "missing",
        },
      ],
    };
    const badExitRes = validateRailExitsData(dishonestExits, railSchematic);
    assert.equal(badExitRes.ok, false);
    assert.ok(badExitRes.errors.some((e) => e.includes("exitGuideStatus='missing'")));

    // Bozuk/birleşik aktarma hat kodu (ör. ham XLSX 'M1Yenikapı') reddedilmeli
    const dirtyTransferExits = {
      ...railExits,
      hubs: [
        {
          hubId: "dirty-code",
          name: "Dirty Hub",
          schematicNodeId: "node:yenikapi",
          lines: ["M1A", "MR"],
          transfers: [
            { fromLine: "M1Yenikapı", toLine: "MR", verificationStatus: "official-open-data" },
          ],
          exits: [],
          exitGuideStatus: "missing",
          boardingGuides: [],
          wagonGuideStatus: "missing",
        },
      ],
    };
    const dirtyTransferRes = validateRailExitsData(dirtyTransferExits, railSchematic);
    assert.equal(dirtyTransferRes.ok, false);
    assert.ok(dirtyTransferRes.errors.some((e) => e.includes("invalid transfer line code")));
  });
});

describe("Çevrimdışı SVG şematik çizim ve filtreleme (renderRailSchematicSVG)", () => {
  test("tam çevrimdışı şema geçerli, erişilebilir ve tüm hatları içeren SVG üretir", () => {
    const svg = renderRailSchematicSVG(railSchematic, {
      selectedNodeId: "node:yenikapi",
      lang: "tr",
    });
    assert.ok(svg.startsWith("<svg ") && svg.endsWith("</svg>"));
    // Etkileşimli istasyon düğümleri içerdiği için kap "img" değil adlandırılmış bir gruptur.
    assert.match(svg, /^<svg [^>]*role="group"[^>]*aria-label="[^"]+"/);
    assert.doesNotMatch(svg, /role="img"/);
    for (const [node] of svg.matchAll(/<g class="rail-node[^>]*>/g)) {
      assert.match(node, /role="button"/);
      assert.match(node, /tabindex="0"/);
      assert.match(node, /aria-label="[^"]+"/);
      assert.match(node, /aria-pressed="(true|false)"/);
    }
    assert.match(svg, /<title>İstanbul Raylı Sistem Şematik Ağı<\/title>/);
    assert.match(svg, /data-layer="waterways"/);
    assert.match(svg, /data-layer="interchanges"/);
    assert.match(svg, /data-layer="lines"/);
    assert.match(svg, /data-layer="stations"/);
    assert.match(svg, /data-line="M2"/);
    assert.match(svg, /data-line="MR"/);
    assert.match(svg, /data-line="M11"/);
    assert.match(svg, /data-line="MB"/);
    assert.match(svg, /data-schematic-node="node:yenikapi"[^>]*aria-pressed="true"/);
    assert.match(svg, /data-schematic-node="node:taksim"[^>]*aria-pressed="false"/);
    assert.match(svg, /Ölçeksiz şematik görünüm/);
  });

  test("highlightLines ve visibleGroups çizimi beklenen biçimde süzer ve soluklaştırır", () => {
    const highlighted = renderRailSchematicSVG(railSchematic, {
      highlightLines: ["M4"],
      lang: "tr",
    });
    assert.match(highlighted, /opacity="0\.95"[^>]*data-line="M4"/);
    assert.match(highlighted, /opacity="0\.18"[^>]*data-line="M2"/);

    const tramOnly = renderRailSchematicSVG(railSchematic, {
      visibleGroups: ["tram"],
      lang: "tr",
    });
    assert.match(tramOnly, /data-line="T1"/);
    assert.match(tramOnly, /data-line="T5"/);
    assert.doesNotMatch(tramOnly, /data-line="M2"/);
    assert.doesNotMatch(tramOnly, /data-line="MR"/);
  });

  test("eksik veya bozuk şema verisinde çökmeden erişilebilir yedek SVG üretir ve XSS kaçışı uygular", () => {
    const emptyTr = renderRailSchematicSVG(null, { lang: "tr" });
    assert.match(emptyTr, /rail-schematic-fallback/);
    assert.match(emptyTr, /Raylı ağ şeması yüklenemedi/);

    const emptyEn = renderRailSchematicSVG({ lines: [], nodes: [] }, { lang: "en" });
    assert.match(emptyEn, /Rail schematic unavailable/);

    const xssData = {
      schemaVersion: 1,
      canvas: { width: 400, height: 200 },
      lines: [{ id: "X", code: "M2", group: "metro", color: "#009944", segments: [["n1", "n2"]] }],
      nodes: [
        { id: "n1", name: '<script>alert("xss")</script>', x: 80, y: 100, lines: ["M2"], isMajorHub: true },
        { id: "n2", name: "Safe", x: 300, y: 100, lines: ["M2"] },
      ],
    };
    const safeSvg = renderRailSchematicSVG(xssData, { lang: "tr" });
    assert.doesNotMatch(safeSvg, /<script>/);
    assert.match(safeSvg, /&lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt;/);
  });
});

describe("İstasyon bulma ve eksik / kısmi / tam çıkış-vagon rehberi senaryoları", () => {
  test("findSchematicNode düğüm ID, hubId, istasyon ID ve Türkçe ad ile eşleştirir", () => {
    assert.equal(findSchematicNode(railSchematic, "node:yenikapi")?.id, "node:yenikapi");
    assert.equal(findSchematicNode(railSchematic, "gayrettepe")?.id, "node:gayrettepe");
    assert.equal(findSchematicNode(railSchematic, 20)?.id, "node:yenikapi");
    assert.equal(findSchematicNode(railSchematic, "metro:20")?.id, "node:yenikapi");
    assert.equal(findSchematicNode(railSchematic, "mr:28")?.id, "node:uskudar");
    assert.equal(findSchematicNode(railSchematic, "Şişli Mecidiyeköy")?.id, "node:sisli-mecidiyekoy");
    assert.equal(findSchematicNode(railSchematic, "olmayan-istasyon-xyz"), null);
  });

  test("1. kademe ana düğümlerde (Yenikapı, Söğütlüçeşme) resmi aktarma + açık eksik-çıkış/vagon bilgisi gösterilir", (t) => {
    const prev = getLang();
    t.after(() => setLang(prev));
    setLang("tr");

    // Yenikapı: Metro + Marmaray + T6 (kısmi donanım, eksik çıkış/vagon)
    const yk = getStationGuide("yenikapi", {
      schematicData: railSchematic,
      exitsData: railExits,
      metroData: metroAg,
    });
    assert.equal(yk.found, true);
    assert.equal(yk.guideState, "partial");
    assert.equal(yk.exitGuideStatus, "missing");
    assert.equal(yk.wagonGuideStatus, "missing");
    assert.ok(yk.transfers.length >= 4);
    assert.ok(yk.amenities?.byLine?.M2?.lifts >= 1);
    assert.ok(yk.amenities?.missingLines.includes("MR"));

    const ykHtml = renderStationGuideHTML(yk, { schematicData: railSchematic, lang: "tr" });
    assert.match(ykHtml, /data-guide-state="partial"/);
    assert.match(ykHtml, /Kısmi Veri \(Resmi Aktarma\)/);
    assert.match(ykHtml, /data-missing-guide="exits"/);
    assert.match(ykHtml, /data-missing-guide="wagons"/);
    assert.match(ykHtml, /tahmin gösterilmiyor/);
    assert.match(ykHtml, /canlı asansör veya yürüyen merdiven arızası dahil değildir/);
    assert.doesNotMatch(ykHtml, /Ön vagon|Orta vagon|Arka vagon/);

    // Söğütlüçeşme: yalnızca Marmaray + Metrobüs -> Metro İstanbul statik donanımı yok
    const sg = getStationGuide("sogutlucesme", {
      schematicData: railSchematic,
      exitsData: railExits,
      metroData: metroAg,
    });
    assert.equal(sg.found, true);
    assert.equal(sg.amenities?.status, "missing");
    const sgHtml = renderStationGuideHTML(sg, { schematicData: railSchematic, lang: "tr" });
    assert.match(sgHtml, /statik asansör\/yürüyen merdiven envanteri resmi kaynakta bulunmuyor/i);
  });

  test("kapsam dışı ara istasyonlarda (Fıstıkağacı, Suadiye) uydurma veri olmadan 'henüz eklenmedi' gösterilir (TR/EN)", () => {
    // M5 Fıstıkağacı: Metro İstanbul donanımı metro-ag.json'dan gelir ama çıkış/vagon rehberi eksik
    const fistik = getStationGuide("Fıstıkağacı", {
      schematicData: railSchematic,
      exitsData: railExits,
      metroData: metroAg,
      lang: "tr",
    });
    assert.equal(fistik.found, true);
    assert.equal(fistik.hub, null);
    assert.equal(fistik.guideState, "missing");
    assert.ok(fistik.amenities?.byLine?.M5, "Metro İstanbul istasyonu için metro-ag.json statik donanımı yedekten okunmalı");

    const htmlTr = renderStationGuideHTML(fistik, { schematicData: railSchematic, lang: "tr" });
    assert.match(htmlTr, /data-guide-state="missing"/);
    assert.match(htmlTr, /Çıkış ve vagon rehberi bu istasyon için henüz eklenmedi/);

    // Marmaray Suadiye (EN)
    const suadiye = getStationGuide("Suadiye", {
      schematicData: railSchematic,
      exitsData: railExits,
      metroData: metroAg,
      lang: "en",
    });
    assert.equal(suadiye.found, true);
    assert.equal(suadiye.guideState, "missing");
    const htmlEn = renderStationGuideHTML(suadiye, { schematicData: railSchematic, lang: "en" });
    assert.match(htmlEn, /Guide Not Added Yet/);
    assert.match(htmlEn, /Exit and boarding car guide has not been added for this station yet/);

    // Bilinmeyen istasyon
    const unknown = getStationGuide("hayali-istasyon-999", {
      schematicData: railSchematic,
      exitsData: railExits,
      lang: "tr",
    });
    assert.equal(unknown.found, false);
    const unknownHtml = renderStationGuideHTML(unknown, { lang: "tr" });
    assert.match(unknownHtml, /bulunamadı/);
  });

  test("saha doğrulanmış ve doğrulanmamış çıkış/vagon fikstürlerini ayrı rozetlerle ve filtreyle işler", () => {
    const verifiedExitsFixture = {
      schemaVersion: 1,
      verifiedAt: "2026-11-27",
      hubs: [
        {
          hubId: "yenikapi",
          name: "Yenikapı",
          schematicNodeId: "node:yenikapi",
          stationIds: ["metro:20", "mr:30"],
          lines: ["M2", "MR"],
          transfers: [
            {
              fromLine: "M2",
              toLine: "MR",
              toStationName: "Marmaray Yenikapı",
              walkingMinutes: 4,
              paidAreaTransfer: false,
              verificationStatus: "field_verified",
            },
          ],
          exits: [
            {
              id: "ex-1",
              code: "Çıkış 1",
              label: "Aksaray / Mustafa Kemal Paşa Cd.",
              landmarks: ["İDO Yenikapı"],
              accessible: true,
              confidence: "field_verified",
            },
          ],
          exitGuideStatus: "verified",
          boardingGuides: [
            {
              fromLine: "M2",
              direction: "Yenikapı",
              toLine: "MR",
              recommendedCar: "front",
              exitLabel: "Marmaray alt geçidi",
              confidence: "field_verified",
            },
            {
              fromLine: "MR",
              direction: "Halkalı",
              toLine: "M2",
              recommendedCar: "middle",
              confidence: "field_verified",
            },
          ],
          wagonGuideStatus: "verified",
        },
      ],
    };

    const completeGuide = getStationGuide("yenikapi", {
      schematicData: railSchematic,
      exitsData: verifiedExitsFixture,
      lang: "tr",
    });
    assert.equal(completeGuide.guideState, "complete");
    assert.equal(completeGuide.exitGuideStatus, "verified");
    assert.equal(completeGuide.wagonGuideStatus, "verified");

    const filtered = filterBoardingGuides(completeGuide, { fromLine: "M2", toLine: "MR" });
    assert.equal(filtered.status, "verified");
    assert.equal(filtered.matches.length, 1);
    assert.equal(filtered.matches[0].recommendedCar, "front");

    const noMatch = filterBoardingGuides(completeGuide, { fromLine: "M2", toLine: "T6" });
    assert.equal(noMatch.status, "missing");
    assert.equal(noMatch.matches.length, 0);

    const html = renderStationGuideHTML(completeGuide, { schematicData: railSchematic, lang: "tr" });
    assert.match(html, /Doğrulanmış Rehber/);
    assert.match(html, /Çıkış 1/);
    assert.match(html, /Ön vagon/);
    assert.match(html, /Orta vagon/);
    assert.match(html, /~4 dk yürüme/);
    assert.match(html, /Engelsiz erişim/);

    // Doğrulanmamış fikstür uyarısı
    const unverifiedFixture = {
      ...verifiedExitsFixture,
      hubs: [
        {
          ...verifiedExitsFixture.hubs[0],
          exits: [{ id: "ex-u", label: "Kuzey Çıkışı", confidence: "unverified" }],
          exitGuideStatus: "unverified",
          boardingGuides: [
            { fromLine: "M2", toLine: "MR", recommendedCar: "rear", confidence: "unverified" },
          ],
          wagonGuideStatus: "unverified",
        },
      ],
    };
    const unvGuide = getStationGuide("yenikapi", {
      schematicData: railSchematic,
      exitsData: unverifiedFixture,
      lang: "tr",
    });
    assert.equal(unvGuide.guideState, "unverified");
    const unvHtml = renderStationGuideHTML(unvGuide, { schematicData: railSchematic, lang: "tr" });
    assert.match(unvHtml, /Saha Doğrulaması Bekliyor/);
    assert.match(unvHtml, /Doğrulanmamış/);
    assert.match(unvHtml, /Arka vagon/);
  });

  test("renderSchematicLegendHTML tüm aktif hat gruplarını ve bilinen şema eksiklerini basar", () => {
    const html = renderSchematicLegendHTML(railSchematic, { lang: "tr" });
    for (const g of RAIL_GROUPS) {
      assert.match(html, new RegExp(`data-rail-group="${g}"`));
    }
    assert.match(html, /data-gap-code="metrobus-corridor-interchange-only"/);
    assert.match(html, /data-gap-code="t2-omitted-from-schematic"/);
  });
});

describe("Viewport yakınlaştırma/kaydırma ve etkileşimli bağlama (mountRailSchematic)", () => {
  test("createSchematicViewport yakınlaştırma sınırlarını, kaydırmayı ve düğüme odaklanmayı doğru hesaplar", () => {
    const vp = createSchematicViewport(railSchematic.canvas);
    assert.equal(vp.getState().zoom, 1);
    assert.equal(vp.getState().viewBox, "0 0 1600 980");

    const zIn = vp.zoomIn(2);
    assert.equal(zIn.zoom, 2);
    assert.equal(zIn.viewBox, "400 245 800 490");

    // maxZoom (4) üzerine çıkmamalı
    vp.zoomBy(10);
    assert.equal(vp.getState().zoom, 4);

    // minZoom (0.75) altına inmemeli
    vp.zoomBy(0.01);
    assert.equal(vp.getState().zoom, 0.75);

    // Düğüme odaklanma
    const ykNode = findSchematicNode(railSchematic, "node:yenikapi");
    const focused = vp.focusNode(ykNode, 2.5);
    assert.equal(focused.zoom, 2.5);
    assert.ok(Math.abs(focused.cx - ykNode.x) <= 2);

    // Sıfırlama
    const resetState = vp.reset();
    assert.equal(resetState.zoom, 1);
    assert.equal(resetState.viewBox, "0 0 1600 980");
  });

  test("mountRailSchematic araç çubuğu, tıklama/klavye istasyon seçimi, pinch-zoom ve destroy döngüsünü yönetir", () => {
    const listeners = new Map();
    const attrs = { viewBox: "" };
    const readout = { textContent: "" };
    const fakeSvg = {
      setAttribute(k, v) { attrs[k] = v; },
      getBoundingClientRect: () => ({ width: 800, height: 490 }),
    };
    const container = {
      innerHTML: "",
      addEventListener(type, fn) {
        (listeners.get(type) || listeners.set(type, []).get(type)).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type) || [];
        listeners.set(type, list.filter((x) => x !== fn));
      },
      querySelector(sel) {
        if (sel === "svg.rail-schematic-svg") return fakeSvg;
        if (sel === "[data-schematic-zoom-readout]") return readout;
        return null;
      },
    };
    const emit = (type, event) => {
      for (const fn of listeners.get(type) || []) fn(event);
    };

    const selections = [];
    const ctrl = mountRailSchematic(container, railSchematic, {
      exitsData: railExits,
      metroData: metroAg,
      lang: "tr",
      onSelectNode: (node, guide) => selections.push({ node, guide }),
    });

    assert.match(container.innerHTML, /data-schematic-action="zoom-in"/);
    // Faz 3: 44 px dokunma hedefi inline stil yerine u-tap yardımcı sınıfıyla (--tap: 44px).
    assert.match(container.innerHTML, /class="u-tap btn kucuk" data-schematic-action="zoom-in"/);
    const utilCss = fs.readFileSync(new URL("../../src/styles/utilities.css", import.meta.url), "utf8");
    assert.match(utilCss, /\.u-tap \{ min-width: var\(--tap\); min-height: var\(--tap\); \}/);

    // + düğmesi tıklaması
    emit("click", {
      target: {
        closest: (sel) => (sel === "[data-schematic-action]" ? { getAttribute: () => "zoom-in" } : null),
      },
    });
    assert.ok(ctrl.getState().zoom > 1);
    assert.equal(attrs.viewBox, ctrl.getState().viewBox);
    assert.match(readout.textContent, /%130/);

    // Klavye '0' ile sıfırlama
    emit("keydown", { key: "0", preventDefault() {} });
    assert.equal(ctrl.getState().zoom, 1);

    // İki parmaklı pinch-zoom büyütme
    emit("pointerdown", { pointerId: 1, clientX: 100, clientY: 100, target: {} });
    emit("pointerdown", { pointerId: 2, clientX: 200, clientY: 100, target: {} });
    emit("pointermove", { pointerId: 2, clientX: 300, clientY: 100, target: {} });
    assert.ok(ctrl.getState().zoom > 1.5, "pinch büyütme yakınlaştırmayı artırmalı");
    emit("pointerup", { pointerId: 1 });
    emit("pointerup", { pointerId: 2 });

    // Tek parmakla kaydırma sonrası gelen yapay click istasyonu yanlışlıkla seçmemeli
    emit("pointerdown", { pointerId: 3, clientX: 200, clientY: 200, target: {} });
    emit("pointermove", { pointerId: 3, clientX: 240, clientY: 210, target: {} });
    emit("pointerup", { pointerId: 3 });
    emit("click", {
      target: {
        closest: (sel) => (sel === "[data-schematic-node]" ? { getAttribute: () => "node:yenikapi" } : null),
      },
    });
    assert.equal(selections.length, 0, "kaydırma sonrası click yutulmalı");

    // İstasyon tıklaması
    emit("click", {
      target: {
        closest: (sel) => (sel === "[data-schematic-node]" ? { getAttribute: () => "node:yenikapi" } : null),
      },
    });
    assert.equal(selections.length, 1);
    assert.equal(selections[0].node.id, "node:yenikapi");
    assert.equal(selections[0].guide.guideState, "partial");

    // Klavye Enter ile istasyon seçimi
    emit("keydown", {
      key: "Enter",
      preventDefault() {},
      target: {
        closest: (sel) => (sel === "[data-schematic-node]" ? { getAttribute: () => "node:taksim" } : null),
      },
    });
    assert.equal(selections.length, 2);
    assert.equal(selections[1].node.id, "node:taksim");

    // Temiz kapanış
    ctrl.destroy();
    const remainingListeners = [...listeners.values()].reduce((sum, list) => sum + list.length, 0);
    assert.equal(remainingListeners, 0, "destroy tüm olay dinleyicilerini kaldırmalı");
  });
});

describe("Şema renkleri tasarım değişkenlerine bağlanır (Faz 7)", () => {
  test("SVG öğeleri rail-map-* sınıfları taşır ve stil dosyası bunları --rail-map-* ile ezer", () => {
    const svg = renderRailSchematicSVG(railSchematic, { lang: "tr", selectedNodeId: railSchematic.nodes[0].id });
    for (const cls of ["rail-map-bg", "rail-map-dot", "rail-map-ring", "rail-map-label", "rail-map-muted"]) {
      assert.match(svg, new RegExp(`class="[^"]*${cls}`), `${cls} sınıfı eksik`);
    }
    const css = fs.readFileSync(path.resolve(__dirname, "../../src/styles/offlineRailScreen.css"), "utf8");
    const tokens = fs.readFileSync(path.resolve(__dirname, "../../src/styles/tokens.css"), "utf8");
    assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i, "şema stilinde sabit hex renk olmamalı");
    for (const name of ["bg", "ink", "muted", "frame", "node", "link", "water", "water-line"]) {
      assert.match(tokens, new RegExp(`--rail-map-${name}:`));
      assert.match(css, new RegExp(`var\\(--rail-map-${name}\\)`));
    }
  });
});
