/**
 * İstanbul Ulaşım — Çevrimdışı Raylı Ağ Şematiği ve İstasyon Çıkış / Vagon Rehberi Çekirdeği (Faz 6B)
 *
 * Sıfır dış bağımlılıkla:
 * - Çevrimdışı statik JSON veri doğrulama (metro-ag.json, rail-schematic.json, rail-exits.json)
 * - Saf SVG topolojik ağ haritası üretimi
 * - Dokunmatik pinch-zoom / pan / klavye gezinme kontrolcüsü
 * - İstasyon aktarma, donanım, çıkış ve vagon rehberi sorgulama + dürüst eksik-veri sunumu
 */
import { getLang } from "../i18n/index.js";
import { accessibleBadgeStyle } from "../views/a11y.js";
import { esc as escHtml } from "./html.js";

export const SCHEMA_VERSION = 1;
export const RAIL_GROUPS = Object.freeze(["metro", "marmaray", "tram", "fun", "tf", "metrobus"]);
export const VALID_CAR_POSITIONS = Object.freeze(["front", "middle", "rear"]);
export const VALID_TRANSFER_LINE_RE = /^(M\d+[AB]?|T\d+|F\d+|TF\d+|MR|MB|YHT|Vapur|İETT)$/;

const COPY = {
  tr: {
    mapAria: "İstanbul çevrimdışı raylı sistem şematik haritası",
    mapTitle: "İstanbul Raylı Sistem Şematik Ağı",
    mapDesc: "Metro, Marmaray, Tramvay, Füniküler, Teleferik ve Metrobüs ana aktarma koridoru. Ölçeksiz topolojik şemadır.",
    fallbackTitle: "Raylı ağ şeması yüklenemedi",
    fallbackDesc: "Çevrimdışı şema verisi eksik veya geçersiz.",
    notToScale: "Ölçeksiz şematik görünüm",
    interchange: "Aktarma düğümü",
    stationAria: "{name} istasyonu ({lines})",
    stationHubAria: "{name} aktarma düğümü ({lines})",
    zoomIn: "Haritayı yakınlaştır",
    zoomOut: "Haritayı uzaklaştır",
    zoomReset: "Görünümü sıfırla",
    zoomLevel: "Yakınlaştırma %{pct}",
    groupLabels: {
      metro: "Metro",
      marmaray: "Marmaray",
      tram: "Tramvay",
      fun: "Füniküler",
      tf: "Teleferik",
      metrobus: "Metrobüs Koridoru",
    },
    carLabels: {
      front: "Ön vagon",
      middle: "Orta vagon",
      rear: "Arka vagon",
    },
    stateBadges: {
      complete: "Doğrulanmış Rehber",
      partial: "Kısmi Veri (Resmi Aktarma)",
      unverified: "Saha Doğrulaması Bekliyor",
      missing: "Rehber Henüz Eklenmedi",
      osm: "Kapılar: OpenStreetMap",
    },
    guideHeadingTransfers: "Resmi Aktarmalar",
    guideHeadingAmenities: "İstasyon Donanımı (Statik)",
    guideHeadingExits: "Çıkış Kapıları",
    guideHeadingWagons: "Önerilen Vagon Konumu",
    guideHeadingGaps: "Veri Kapsamı ve Eksikler",
    noTransfers: "Bu istasyon için kayıtlı resmi raylı aktarma bulunmuyor.",
    transferDetailsMissing: "Aktarma yürüme süresi ve turnike bilgisi resmi kaynakta yer almıyor.",
    transferWalkMin: "~{n} dk yürüme",
    amenitiesStaticNote: "Statik envanterdir; canlı asansör veya yürüyen merdiven arızası dahil değildir.",
    amenitiesMissingForLines: "Statik donanım bilgisi olmayan hatlar: {lines}",
    amenitiesUnavailable: "Bu istasyon için statik asansör/yürüyen merdiven envanteri resmi kaynakta bulunmuyor.",
    amenityLift: "{n} asansör",
    amenityEscalator: "{n} yürüyen merdiven",
    amenityWc: "WC",
    amenityBaby: "Bebek bakım",
    amenityMasjid: "Mescit",
    amenityLiftsUnknown: "Asansör ve yürüyen merdiven sayısı bilinmiyor",
    osmEntrance: "Giriş {ref}",
    osmUnnumbered: "+{n} numarasız giriş",
    osmEntrancesNote: "Kapı bilgisi: © OpenStreetMap katkıcıları (ODbL). Sahada doğrulanmadı; istasyondaki yönlendirme esastır.",
    wagonNotIndexed: "Vagon rehberi bu istasyon için henüz eklenmedi.",
    exitMissingHub: "Çıkış kapısı ve cadde rehberi bu istasyon için resmi açık veri kaynağında bulunmuyor (saha doğrulaması bekleniyor).",
    wagonMissingHub: "Önerilen vagon konumu (ön/orta/arka) resmi açık veri kaynağında yer almadığı için tahmin gösterilmiyor.",
    stationNotIndexed: "Çıkış ve vagon rehberi bu istasyon için henüz eklenmedi.",
    stationUnknown: "İstasyon çevrimdışı raylı ağ verisinde bulunamadı.",
    unverifiedTag: "Doğrulanmamış",
    verifiedTag: "Doğrulanmış",
    officialSourceTag: "Resmi Açık Veri",
    accessibleExit: "Engelsiz erişim",
    directionPrefix: "Yön:",
    targetPrefix: "Hedef:",
    legendHeading: "Hat Grupları ve Veri Notları",
    partialCorridorTag: "Yalnızca ana aktarma durakları",
    gapMissingExits: "Çıkış kapısı rehberi eksik (resmi açık veri yok).",
    gapMissingWagons: "Önerilen vagon konumu eksik (saha doğrulaması gerekir).",
    gapMissingTransferWalk: "Aktarma yürüme süresi ve ücretli alan içi geçiş bilgisi eksik.",
    gapMissingNonMetroAmenities: "Metro İstanbul dışı hatlarda (Marmaray, M11, T6, Metrobüs) statik asansör envanteri eksik.",
  },
  en: {
    mapAria: "Istanbul offline rail network schematic map",
    mapTitle: "Istanbul Rail System Schematic Network",
    mapDesc: "Metro, Marmaray, Tram, Funicular, Cable Car, and Metrobus main transfer corridor. Topological diagram, not to scale.",
    fallbackTitle: "Rail schematic unavailable",
    fallbackDesc: "Offline schematic dataset is missing or invalid.",
    notToScale: "Topological diagram (not to scale)",
    interchange: "Interchange hub",
    stationAria: "{name} station ({lines})",
    stationHubAria: "{name} interchange hub ({lines})",
    zoomIn: "Zoom in schematic",
    zoomOut: "Zoom out schematic",
    zoomReset: "Reset schematic view",
    zoomLevel: "Zoom {pct}%",
    groupLabels: {
      metro: "Metro",
      marmaray: "Marmaray",
      tram: "Tram",
      fun: "Funicular",
      tf: "Cable Car",
      metrobus: "Metrobus Corridor",
    },
    carLabels: {
      front: "Front car",
      middle: "Middle car",
      rear: "Rear car",
    },
    stateBadges: {
      complete: "Verified Guide",
      partial: "Partial Data (Official Transfers)",
      unverified: "Field Verification Pending",
      missing: "Guide Not Added Yet",
      osm: "Entrances: OpenStreetMap",
    },
    guideHeadingTransfers: "Official Transfers",
    guideHeadingAmenities: "Station Facilities (Static)",
    guideHeadingExits: "Station Exits",
    guideHeadingWagons: "Recommended Boarding Car",
    guideHeadingGaps: "Data Coverage & Known Gaps",
    noTransfers: "No official rail transfers recorded for this station.",
    transferDetailsMissing: "Transfer walking time and turnstile details are not published in official open data.",
    transferWalkMin: "~{n} min walk",
    amenitiesStaticNote: "Static inventory only; live elevator or escalator outages are not included.",
    amenitiesMissingForLines: "Lines without static facility inventory: {lines}",
    amenitiesUnavailable: "Static elevator/escalator inventory is not available from official open data for this station.",
    amenityLift: "{n} lifts",
    amenityEscalator: "{n} escalators",
    amenityWc: "Restroom",
    amenityBaby: "Baby room",
    amenityMasjid: "Prayer room",
    amenityLiftsUnknown: "Elevator and escalator counts unknown",
    osmEntrance: "Entrance {ref}",
    osmUnnumbered: "+{n} unnumbered entrances",
    osmEntrancesNote: "Entrance data: © OpenStreetMap contributors (ODbL). Not verified on site; station signage prevails.",
    wagonNotIndexed: "Boarding car guide not added for this station yet.",
    exitMissingHub: "Exit gate and street guide is not available in official open data for this hub (field verification pending).",
    wagonMissingHub: "Recommended car position (front/middle/rear) is omitted because no official verified source exists.",
    stationNotIndexed: "Exit and boarding car guide has not been added for this station yet.",
    stationUnknown: "Station was not found in the offline rail network dataset.",
    unverifiedTag: "Unverified",
    verifiedTag: "Verified",
    officialSourceTag: "Official Open Data",
    accessibleExit: "Step-free access",
    directionPrefix: "Direction:",
    targetPrefix: "Target:",
    legendHeading: "Line Groups & Data Notes",
    partialCorridorTag: "Major transfer stops only",
    gapMissingExits: "Exit gate guide missing (no official open dataset).",
    gapMissingWagons: "Boarding car guidance missing (field verification required).",
    gapMissingTransferWalk: "Transfer walking time and paid-area status missing.",
    gapMissingNonMetroAmenities: "Static elevator counts unavailable for non-Metro Istanbul lines (Marmaray, M11, T6, Metrobus).",
  },
};

function resolveLang(lang) {
  const candidate = lang || (typeof getLang === "function" ? getLang() : "tr");
  return candidate === "en" ? "en" : "tr";
}

function msg(lang, key, params = {}) {
  const dict = COPY[resolveLang(lang)] || COPY.tr;
  let value = dict[key];
  if (typeof value !== "string") return "";
  for (const [k, v] of Object.entries(params)) {
    value = value.replaceAll(`{${k}}`, String(v));
  }
  return value;
}


function normalizeTr(value) {
  return String(value || "")
    .toLocaleLowerCase("tr")
    .replace(/[–—/-]+/g, " ")
    .replace(/[^a-zçğıöşü0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isIsoDateLike(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value);
}

// ---------------------------------------------------------------------------
// 1. Offline Data Schema & Cross-Reference Validators
// ---------------------------------------------------------------------------

/**
 * Validate `public/data/metro-ag.json` structure and integrity.
 * @param {object} data
 */
export function validateMetroNetworkData(data) {
  const errors = [];
  const warnings = [];

  if (!data || typeof data !== "object") {
    return { ok: false, errors: ["metro-ag payload must be an object"], warnings, stats: null };
  }
  if (data.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`metro-ag schemaVersion must be ${SCHEMA_VERSION} (got ${data.schemaVersion})`);
  }
  if (!isIsoDateLike(data.verifiedAt)) errors.push("metro-ag verifiedAt must be an ISO date string");
  if (!Array.isArray(data.sources) || data.sources.length === 0) {
    errors.push("metro-ag sources must be a non-empty array");
  } else {
    for (const s of data.sources) {
      if (!s?.id || !s?.license || !s?.licenseUrl) {
        errors.push(`metro-ag source "${s?.id || "?"}" missing id, license, or licenseUrl`);
      }
    }
  }
  if (!Array.isArray(data.dataGaps) || data.dataGaps.length === 0) {
    warnings.push("metro-ag dataGaps should document known offline limitations");
  }

  const hatlar = Array.isArray(data.hatlar) ? data.hatlar : null;
  const istasyonlar = Array.isArray(data.istasyonlar) ? data.istasyonlar : null;
  const ekHatlar = Array.isArray(data.ekHatlar) ? data.ekHatlar : [];

  if (!hatlar || hatlar.length === 0) errors.push("metro-ag hatlar must be a non-empty array");
  if (!istasyonlar || istasyonlar.length === 0) errors.push("metro-ag istasyonlar must be a non-empty array");

  const lineIds = new Set();
  for (const h of hatlar || []) {
    if (h?.id == null || !h.ad || !h.renk) {
      errors.push(`metro-ag hat missing id/ad/renk: ${JSON.stringify(h)}`);
      continue;
    }
    if (lineIds.has(h.id)) errors.push(`metro-ag duplicate hat id: ${h.id}`);
    lineIds.add(h.id);
  }

  const stationIds = new Set();
  for (const s of istasyonlar || []) {
    if (s?.id == null || !s.ad || !lineIds.has(s.hatId)) {
      errors.push(`metro-ag station invalid or unknown hatId: ${s?.id} (${s?.ad})`);
      continue;
    }
    if (stationIds.has(s.id)) errors.push(`metro-ag duplicate station id: ${s.id}`);
    stationIds.add(s.id);
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon) || s.lat < 40.7 || s.lat > 41.4 || s.lon < 28.4 || s.lon > 29.6) {
      errors.push(`metro-ag station out of Istanbul bounds: ${s.id} (${s.lat}, ${s.lon})`);
    }
  }

  let supplementalStations = 0;
  const ekLineIds = new Set();
  for (const ek of ekHatlar) {
    if (!ek?.id || !ek.ad || !Array.isArray(ek.istasyonlar) || ek.istasyonlar.length === 0) {
      errors.push(`metro-ag ekHat invalid: ${ek?.id || "?"}`);
      continue;
    }
    if (ekLineIds.has(ek.id)) errors.push(`metro-ag duplicate ekHat id: ${ek.id}`);
    ekLineIds.add(ek.id);
    supplementalStations += ek.istasyonlar.length;
    for (const s of ek.istasyonlar) {
      if (!s?.id || !s.ad || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) {
        errors.push(`metro-ag ekHat ${ek.id} station invalid: ${s?.id || "?"}`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      metroLines: hatlar?.length || 0,
      metroStations: istasyonlar?.length || 0,
      supplementalLines: ekHatlar.length,
      supplementalStations,
    },
  };
}

/**
 * Validate `public/data/rail-schematic.json` geometry, topology, and optional cross-references.
 * @param {object} data
 * @param {object} [exitsData]
 */
export function validateRailSchematicData(data, exitsData = null) {
  const errors = [];
  const warnings = [];

  if (!data || typeof data !== "object") {
    return { ok: false, errors: ["rail-schematic payload must be an object"], warnings, stats: null };
  }
  if (data.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`rail-schematic schemaVersion must be ${SCHEMA_VERSION}`);
  }
  if (!isIsoDateLike(data.verifiedAt)) errors.push("rail-schematic verifiedAt must be an ISO date");
  if (!data.copyrightNote || typeof data.copyrightNote !== "string") {
    errors.push("rail-schematic copyrightNote must declare original non-copied schematic provenance");
  }
  if (!Array.isArray(data.sources) || data.sources.length === 0) {
    errors.push("rail-schematic sources must be non-empty");
  }
  if (!Array.isArray(data.dataGaps) || data.dataGaps.length === 0) {
    errors.push("rail-schematic dataGaps must explicitly document schematic omissions/limits");
  }

  const canvas = data.canvas;
  if (!canvas || !Number.isFinite(canvas.width) || !Number.isFinite(canvas.height) || canvas.width <= 0 || canvas.height <= 0) {
    errors.push("rail-schematic canvas width/height must be positive numbers");
  }

  const nodes = Array.isArray(data.nodes) ? data.nodes : [];
  const lines = Array.isArray(data.lines) ? data.lines : [];
  const interchanges = Array.isArray(data.interchanges) ? data.interchanges : [];
  if (nodes.length === 0) errors.push("rail-schematic nodes must be non-empty");
  if (lines.length === 0) errors.push("rail-schematic lines must be non-empty");

  const nodeMap = new Map();
  for (const n of nodes) {
    if (!n?.id || !n.name) {
      errors.push(`rail-schematic node missing id/name`);
      continue;
    }
    if (nodeMap.has(n.id)) errors.push(`rail-schematic duplicate node id: ${n.id}`);
    nodeMap.set(n.id, n);
    if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) {
      errors.push(`rail-schematic node ${n.id} has non-finite coordinates`);
    } else if (canvas && (n.x < 0 || n.x > canvas.width || n.y < 0 || n.y > canvas.height)) {
      errors.push(`rail-schematic node ${n.id} (${n.x}, ${n.y}) outside canvas`);
    }
    if (!Array.isArray(n.lines) || n.lines.length === 0) {
      errors.push(`rail-schematic node ${n.id} must list at least one line`);
    }
  }

  // Check pairwise collisions (< 8px overlap)
  let minPairDist = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
      if (d < minPairDist) minPairDist = d;
      if (d < 8) {
        errors.push(`rail-schematic node overlap (<8px): ${nodes[i].id} & ${nodes[j].id} (${d.toFixed(1)}px)`);
      }
    }
  }

  const lineIds = new Set();
  for (const l of lines) {
    if (!l?.id || !l.code || !l.color || !RAIL_GROUPS.includes(l.group)) {
      errors.push(`rail-schematic line invalid metadata: ${l?.id || "?"}`);
      continue;
    }
    if (lineIds.has(l.id)) errors.push(`rail-schematic duplicate line id: ${l.id}`);
    lineIds.add(l.id);
    if (!Array.isArray(l.segments) || l.segments.length === 0) {
      errors.push(`rail-schematic line ${l.id} must have non-empty segments`);
      continue;
    }
    for (const seg of l.segments) {
      if (!Array.isArray(seg) || seg.length < 2) {
        errors.push(`rail-schematic line ${l.id} segment must contain >= 2 nodes`);
        continue;
      }
      for (const nid of seg) {
        if (!nodeMap.has(nid)) errors.push(`rail-schematic line ${l.id} references unknown node: ${nid}`);
      }
    }
  }

  for (const xf of interchanges) {
    if (!xf?.id || !nodeMap.has(xf.from) || !nodeMap.has(xf.to)) {
      errors.push(`rail-schematic interchange invalid endpoint: ${xf?.id || "?"}`);
    }
  }

  if (exitsData && Array.isArray(exitsData.hubs)) {
    const hubIds = new Set(exitsData.hubs.map((h) => h.hubId));
    for (const n of nodes) {
      if (n.exitHubId && !hubIds.has(n.exitHubId)) {
        errors.push(`rail-schematic node ${n.id} references unknown exitHubId: ${n.exitHubId}`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      lines: lines.length,
      nodes: nodes.length,
      interchanges: interchanges.length,
      minPairDist: Number.isFinite(minPairDist) ? Math.round(minPairDist * 10) / 10 : null,
    },
  };
}

/**
 * Validate `public/data/rail-exits.json` schema, honesty constraints, and cross-references.
 * @param {object} data
 * @param {object} [schematicData]
 * @param {object} [metroData]
 */
export function validateRailExitsData(data, schematicData = null, metroData = null) {
  const errors = [];
  const warnings = [];

  if (!data || typeof data !== "object") {
    return { ok: false, errors: ["rail-exits payload must be an object"], warnings, stats: null };
  }
  if (data.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`rail-exits schemaVersion must be ${SCHEMA_VERSION}`);
  }
  if (!isIsoDateLike(data.verifiedAt)) errors.push("rail-exits verifiedAt must be an ISO date");
  if (!Array.isArray(data.sources) || data.sources.length === 0) {
    errors.push("rail-exits sources must be non-empty");
  }
  if (!Array.isArray(data.dataGaps) || data.dataGaps.length === 0) {
    errors.push("rail-exits dataGaps must explicitly document missing exit/wagon sources");
  }

  const hubs = Array.isArray(data.hubs) ? data.hubs : [];
  if (hubs.length === 0) errors.push("rail-exits hubs must be non-empty");

  const schematicNodeIds = schematicData?.nodes ? new Set(schematicData.nodes.map((n) => n.id)) : null;
  const metroKnownIds = metroData
    ? new Set([
        ...(metroData.istasyonlar || []).map((s) => `metro:${s.id}`),
        ...(metroData.ekHatlar || []).flatMap((l) => (l.istasyonlar || []).map((s) => s.id)),
      ])
    : null;

  const hubIds = new Set();
  let totalTransfers = 0;
  let verifiedExitsCount = 0;
  let verifiedWagonsCount = 0;

  for (const h of hubs) {
    if (!h?.hubId || !h.name || !h.schematicNodeId) {
      errors.push(`rail-exits hub missing hubId/name/schematicNodeId`);
      continue;
    }
    if (hubIds.has(h.hubId)) errors.push(`rail-exits duplicate hubId: ${h.hubId}`);
    hubIds.add(h.hubId);

    if (schematicNodeIds && !schematicNodeIds.has(h.schematicNodeId)) {
      errors.push(`rail-exits hub ${h.hubId} references unknown schematicNodeId: ${h.schematicNodeId}`);
    }
    if (!Array.isArray(h.lines) || h.lines.length === 0) {
      errors.push(`rail-exits hub ${h.hubId} must list lines`);
    }
    if (metroKnownIds && Array.isArray(h.stationIds)) {
      for (const sid of h.stationIds) {
        if (!sid.startsWith("mb:") && !metroKnownIds.has(sid)) {
          errors.push(`rail-exits hub ${h.hubId} references unknown stationId: ${sid}`);
        }
      }
    }

    if (!Array.isArray(h.transfers)) {
      errors.push(`rail-exits hub ${h.hubId} transfers must be an array`);
    } else {
      totalTransfers += h.transfers.length;
      for (const tf of h.transfers) {
        if (!tf?.fromLine || !tf.toLine || !tf.verificationStatus) {
          errors.push(`rail-exits hub ${h.hubId} transfer missing fromLine/toLine/verificationStatus`);
          continue;
        }
        if (!VALID_TRANSFER_LINE_RE.test(String(tf.fromLine)) || !VALID_TRANSFER_LINE_RE.test(String(tf.toLine))) {
          errors.push(`rail-exits hub ${h.hubId} invalid transfer line code: ${tf.fromLine} -> ${tf.toLine}`);
        }
      }
    }

    // Validate exit & wagon entries and enforce honesty markers
    const exits = Array.isArray(h.exits) ? h.exits : [];
    const guides = Array.isArray(h.boardingGuides) ? h.boardingGuides : [];

    if (exits.length === 0 && h.exitGuideStatus !== "missing") {
      errors.push(`rail-exits hub ${h.hubId} has empty exits without exitGuideStatus='missing'`);
    }
    if (guides.length === 0 && h.wagonGuideStatus !== "missing") {
      errors.push(`rail-exits hub ${h.hubId} has empty boardingGuides without wagonGuideStatus='missing'`);
    }

    for (const ex of exits) {
      if (!ex?.label || !ex.confidence) {
        errors.push(`rail-exits hub ${h.hubId} exit missing label or confidence`);
      }
      if (ex?.confidence === "verified" || ex?.confidence === "field_verified") verifiedExitsCount++;
    }
    for (const bg of guides) {
      if (!bg?.fromLine || !bg.toLine || !bg.confidence) {
        errors.push(`rail-exits hub ${h.hubId} boardingGuide missing fromLine/toLine/confidence`);
      }
      if (bg?.recommendedCar != null && !VALID_CAR_POSITIONS.includes(bg.recommendedCar)) {
        errors.push(`rail-exits hub ${h.hubId} invalid recommendedCar: ${bg.recommendedCar}`);
      }
      if (bg?.confidence === "verified" || bg?.confidence === "field_verified") verifiedWagonsCount++;
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      hubs: hubs.length,
      transfers: totalTransfers,
      verifiedExitsCount,
      verifiedWagonsCount,
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Station Lookup & Exit/Wagon Guide Query (Honest Missing/Partial/Complete)
// ---------------------------------------------------------------------------

/**
 * Find a schematic node by nodeId, exitHubId, stationId (e.g. "metro:20", 20, "mr:30"), or Turkish station name.
 * @param {object|null|undefined} schematicData
 * @param {string|number|null|undefined} query
 */
export function findSchematicNode(schematicData, query) {
  const nodes = Array.isArray(schematicData?.nodes) ? schematicData.nodes : [];
  if (query == null || query === "" || nodes.length === 0) return null;

  const raw = String(query).trim();
  // 1) Exact node id or exitHubId
  const exact = nodes.find((n) => n.id === raw || n.exitHubId === raw);
  if (exact) return exact;

  // 2) Exact stationId match (accepts numeric metro id too)
  const metroPrefixed = /^\d+$/.test(raw) ? `metro:${raw}` : raw;
  const byStation = nodes.find(
    (n) => Array.isArray(n.stationIds) && (n.stationIds.includes(raw) || n.stationIds.includes(metroPrefixed))
  );
  if (byStation) return byStation;

  // 3) Normalized Turkish name match
  const normQ = normalizeTr(raw);
  if (!normQ) return null;
  return (
    nodes.find((n) => normalizeTr(n.name) === normQ) ||
    nodes.find((n) => normalizeTr(n.name).includes(normQ)) ||
    null
  );
}

function classifyGuideSection(items, declaredStatus) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return "missing";
  const hasVerified = list.some((x) => x?.confidence === "verified" || x?.confidence === "field_verified");
  if (hasVerified && declaredStatus !== "unverified") return "verified";
  return "unverified";
}

/**
 * Query a station or hub for its offline transfer, facility, exit, and boarding car guide.
 * Never fabricates missing exit gates or wagon positions.
 *
 * @param {string|number} stationOrNodeId
 * @param {{ schematicData?: object, exitsData?: object, metroData?: object, lang?: string }} [ctx]
 */
export function getStationGuide(stationOrNodeId, { schematicData = null, exitsData = null, metroData = null, lang } = {}) {
  const activeLang = resolveLang(lang);
  const node = findSchematicNode(schematicData, stationOrNodeId);
  const hubs = Array.isArray(exitsData?.hubs) ? exitsData.hubs : [];

  const raw = String(stationOrNodeId ?? "").trim();
  const metroPrefixed = /^\d+$/.test(raw) ? `metro:${raw}` : raw;
  const hub =
    hubs.find((h) => h.hubId === raw || h.schematicNodeId === raw || h.relatedNodeIds?.includes(raw)) ||
    (node ? hubs.find((h) => h.hubId === node.exitHubId || h.schematicNodeId === node.id || h.relatedNodeIds?.includes(node.id)) : null) ||
    hubs.find((h) => Array.isArray(h.stationIds) && (h.stationIds.includes(raw) || h.stationIds.includes(metroPrefixed))) ||
    null;

  if (!node && !hub) {
    return {
      found: false,
      query: raw,
      name: raw,
      node: null,
      hub: null,
      lines: [],
      guideState: "missing",
      transfers: [],
      amenities: null,
      exits: [],
      exitGuideStatus: "missing",
      boardingGuides: [],
      wagonGuideStatus: "missing",
      missingFields: ["station", "exits", "boardingGuides"],
      dataGaps: [msg(activeLang, "stationUnknown")],
      verifiedAt: exitsData?.verifiedAt || schematicData?.verifiedAt || null,
    };
  }

  // Fallback station amenities from metroData if hub does not cover this station
  let amenities = hub?.amenities || null;
  if (!amenities && metroData && node && Array.isArray(node.stationIds)) {
    const byLine = {};
    for (const sid of node.stationIds) {
      if (sid.startsWith("metro:")) {
        const mId = Number(sid.slice(6));
        const ms = (metroData.istasyonlar || []).find((s) => s.id === mId);
        if (ms?.detay) {
          byLine[ms.hat] = {
            stationId: ms.id,
            lifts: ms.detay.asansor,
            escalators: ms.detay.yuruyen,
            wc: ms.detay.wc,
            babyRoom: ms.detay.bebek,
            masjid: ms.detay.mescit,
          };
        }
      }
    }
    const lines = node.lines || [];
    const missingLines = lines.filter((l) => !byLine[l]);
    if (Object.keys(byLine).length > 0) {
      amenities = {
        status: missingLines.length > 0 ? "partial" : "official-static",
        sourceId: "metro-istanbul-v2",
        byLine,
        missingLines,
        note: msg(activeLang, "amenitiesStaticNote"),
      };
    }
  }

  const lines = [...new Set([...(hub?.lines || []), ...(node?.lines || [])])];
  const transfers = Array.isArray(hub?.transfers) ? hub.transfers : [];
  const exits = Array.isArray(hub?.exits) ? hub.exits : [];
  const boardingGuides = Array.isArray(hub?.boardingGuides) ? hub.boardingGuides : [];

  const exitGuideStatus = classifyGuideSection(exits, hub?.exitGuideStatus);
  const wagonGuideStatus = classifyGuideSection(boardingGuides, hub?.wagonGuideStatus);

  let guideState;
  if (!hub) {
    guideState = "missing";
  } else if (exitGuideStatus === "verified" && wagonGuideStatus === "verified") {
    guideState = "complete";
  } else if (exitGuideStatus === "unverified" || wagonGuideStatus === "unverified") {
    guideState = "unverified";
  } else {
    guideState = "partial";
  }

  const missingFields = new Set(Array.isArray(hub?.missingFields) ? hub.missingFields : []);
  if (exitGuideStatus === "missing") missingFields.add("exits");
  if (wagonGuideStatus === "missing") missingFields.add("boardingGuides");
  if (transfers.some((tf) => tf.walkingMinutes == null || tf.paidAreaTransfer == null)) {
    missingFields.add("transferWalkingMinutes");
  }
  if (!amenities || (amenities.missingLines && amenities.missingLines.length > 0)) {
    missingFields.add("nonMetroAmenities");
  }

  const dataGaps = [];
  if (!hub) {
    dataGaps.push(msg(activeLang, "stationNotIndexed"));
  } else {
    if (exitGuideStatus === "missing") dataGaps.push(msg(activeLang, "gapMissingExits"));
    if (wagonGuideStatus === "missing") dataGaps.push(msg(activeLang, "gapMissingWagons"));
    if (missingFields.has("transferWalkingMinutes") && transfers.length > 0) {
      dataGaps.push(msg(activeLang, "gapMissingTransferWalk"));
    }
    if (amenities?.missingLines?.length > 0) {
      dataGaps.push(msg(activeLang, "gapMissingNonMetroAmenities"));
    }
  }

  return {
    found: true,
    query: raw,
    name: hub?.name || node?.name || raw,
    node,
    hub,
    lines,
    guideState,
    transfers,
    amenities,
    exits,
    exitGuideStatus,
    boardingGuides,
    wagonGuideStatus,
    missingFields: [...missingFields],
    dataGaps,
    verifiedAt: hub?.verifiedAt || exitsData?.verifiedAt || schematicData?.verifiedAt || null,
  };
}

/**
 * Filter a station guide's boarding car recommendations by source line, target line, and/or travel direction.
 * Returns explicit `status: "missing"` when no matching verified/curated guide exists.
 *
 * @param {ReturnType<typeof getStationGuide>} guide
 * @param {{ fromLine?: string, toLine?: string, direction?: string }} [criteria]
 */
export function filterBoardingGuides(guide, { fromLine, toLine, direction } = {}) {
  const list = Array.isArray(guide?.boardingGuides) ? guide.boardingGuides : [];
  if (list.length === 0) {
    return { status: "missing", matches: [], reason: "no-boarding-guides-for-station" };
  }
  const fLine = fromLine ? String(fromLine).trim().toUpperCase() : null;
  const tLine = toLine ? String(toLine).trim().toUpperCase() : null;
  const dirNorm = direction ? normalizeTr(direction) : null;

  const matches = list.filter((item) => {
    if (fLine && String(item.fromLine || "").toUpperCase() !== fLine) return false;
    if (tLine && String(item.toLine || "").toUpperCase() !== tLine) return false;
    if (dirNorm && item.direction && !normalizeTr(item.direction).includes(dirNorm)) return false;
    return true;
  });

  if (matches.length === 0) {
    return { status: "missing", matches: [], reason: "no-matching-direction-or-line" };
  }
  const allVerified = matches.every((m) => m.confidence === "verified" || m.confidence === "field_verified");
  return { status: allVerified ? "verified" : "unverified", matches, reason: null };
}

// ---------------------------------------------------------------------------
// 3. Pure Offline SVG Schematic Renderer
// ---------------------------------------------------------------------------

function buildLineColorMap(schematicData) {
  const map = new Map();
  for (const l of schematicData?.lines || []) {
    if (l?.code && l.color) map.set(l.code, l.color);
  }
  if (!map.has("M1") && map.has("M1A")) map.set("M1", map.get("M1A"));
  if (!map.has("T2")) map.set("T2", "#b91c1c");
  if (!map.has("Vapur")) map.set("Vapur", "#0284c7");
  if (!map.has("YHT")) map.set("YHT", "#1d4ed8");
  return map;
}

/**
 * Render an accessible station transfer, facility, exit, and boarding car guide card.
 * Explicitly flags missing or unverified exit/wagon data instead of guessing.
 *
 * @param {ReturnType<typeof getStationGuide>} guide
 * @param {{ schematicData?: object, lang?: string }} [options]
 * @returns {string}
 */
export function renderStationGuideHTML(guide, options = {}) {
  const lang = resolveLang(options.lang);
  const dict = COPY[lang] || COPY.tr;

  if (!guide || !guide.found) {
    return (
      `<section class="kart rail-guide-card rail-guide-missing" data-guide-state="missing">` +
      `<div class="bas"><span class="durum-rozet soluk">${escHtml(dict.stateBadges.missing)}</span></div>` +
      `<p class="alt">${escHtml(msg(lang, "stationUnknown"))}</p>` +
      `</section>`
    );
  }

  const colorMap = buildLineColorMap(options.schematicData);
  const lineBadges = (guide.lines || [])
    .map((code) => {
      const bg = colorMap.get(code) || "#334155";
      return `<span class="rozet" style="${accessibleBadgeStyle(bg)}">${escHtml(code)}</span>`;
    })
    .join(" ");

  const stateClass =
    guide.guideState === "complete"
      ? "iyi"
      : guide.guideState === "partial"
      ? "bilgi"
      : guide.guideState === "unverified"
      ? "uyari"
      : "soluk";
  const osmEntrances = Array.isArray(guide.osmEntrances) ? guide.osmEntrances : [];
  // Rehberi olmayan ama OSM kapısı bilinen istasyonda "henüz eklenmedi" rozeti yanıltıcı olur.
  const osmOnly = guide.guideState === "missing" && osmEntrances.length > 0;
  const stateLabel = osmOnly ? dict.stateBadges.osm : dict.stateBadges[guide.guideState] || dict.stateBadges.missing;

  let html = `<section class="kart rail-guide-card rail-guide-${escHtml(guide.guideState)}" data-guide-state="${escHtml(guide.guideState)}" data-station-node="${escHtml(guide.node?.id || "")}">`;
  html += `<div class="rail-guide-header"><h3>${escHtml(guide.name)}</h3><span class="durum-rozet ${osmOnly ? "bilgi" : stateClass}">${escHtml(stateLabel)}</span></div>`;
  if (lineBadges) {
    html += `<div class="rail-guide-lines">${lineBadges}</div>`;
  }

  // 1) Official Transfers
  html += `<div class="rail-guide-section" data-section="transfers"><h4>${escHtml(dict.guideHeadingTransfers)}</h4>`;
  if (guide.transfers.length > 0) {
    html += `<ul class="rail-transfer-list">`;
    for (const tf of guide.transfers) {
      const fromBg = colorMap.get(tf.fromLine) || "#334155";
      const toBg = colorMap.get(tf.toLine) || "#475569";
      const walkText = Number.isFinite(tf.walkingMinutes)
        ? ` · ${escHtml(msg(lang, "transferWalkMin", { n: tf.walkingMinutes }))}`
        : "";
      html += `<li><span class="rozet" style="${accessibleBadgeStyle(fromBg)}">${escHtml(tf.fromLine)}</span> → <span class="rozet" style="${accessibleBadgeStyle(toBg)}">${escHtml(tf.toLine)}</span> <span>${escHtml(tf.toStationName || tf.toLine)}</span>${walkText}</li>`;
    }
    html += `</ul>`;
    if (guide.missingFields.includes("transferWalkingMinutes")) {
      html += `<p class="alt rail-gap-note">${escHtml(dict.transferDetailsMissing)}</p>`;
    }
  } else {
    html += `<p class="alt">${escHtml(dict.noTransfers)}</p>`;
  }
  html += `</div>`;

  // 2) Static Station Amenities (Elevators / Escalators / WC)
  html += `<div class="rail-guide-section" data-section="amenities"><h4>${escHtml(dict.guideHeadingAmenities)}</h4>`;
  const byLineEntries = Object.entries(guide.amenities?.byLine || {});
  if (byLineEntries.length > 0) {
    html += `<ul class="rail-amenities-list">`;
    for (const [lineCode, info] of byLineEntries) {
      const chips = amenityChips(info, lang, dict);
      html += `<li><b>${escHtml(lineCode)}</b>${chips.map((c) => `<span class="durum-rozet ${c.unknown ? "eski" : "soluk"}">${escHtml(c.text)}</span>`).join("")}</li>`;
    }
    html += `</ul>`;
    if (guide.amenities?.missingLines?.length > 0) {
      html += `<p class="alt rail-gap-note">${escHtml(msg(lang, "amenitiesMissingForLines", { lines: guide.amenities.missingLines.join(", ") }))}</p>`;
    }
    html += `<p class="alt rail-static-disclaimer">${escHtml(dict.amenitiesStaticNote)}</p>`;
  } else {
    html += `<p class="alt rail-gap-note">${escHtml(dict.amenitiesUnavailable)}</p>`;
  }
  html += `</div>`;

  // 3) Station Exits — doğrulanmış resmi rehber, yoksa OSM kapıları, yoksa tek satır eksik notu.
  const exitsEmpty = guide.exits.length === 0 && osmEntrances.length === 0;
  const wagonsEmpty = guide.boardingGuides.length === 0;
  if (exitsEmpty && wagonsEmpty) {
    // İki "henüz eklenmedi" bölümü alt alta boş vaat gibi durmasın: tek satır.
    const note = guide.hub ? `${dict.exitMissingHub} ${dict.wagonMissingHub}` : dict.stationNotIndexed;
    html += `<div class="rail-guide-section" data-section="exits" data-status="missing"><p class="alt rail-gap-note" data-missing-guide="exits wagons">${escHtml(note)}</p></div>`;
    html += `</section>`;
    return html;
  }

  html += `<div class="rail-guide-section" data-section="exits" data-status="${escHtml(osmEntrances.length && !guide.exits.length ? "osm" : guide.exitGuideStatus)}"><h4>${escHtml(dict.guideHeadingExits)}</h4>`;
  if (guide.exits.length > 0) {
    html += `<ul class="rail-exits-list">`;
    for (const ex of guide.exits) {
      const isVerified = ex.confidence === "verified" || ex.confidence === "field_verified";
      const confBadge = `<span class="durum-rozet ${isVerified ? "iyi" : "uyari"}">${escHtml(isVerified ? dict.verifiedTag : dict.unverifiedTag)}</span>`;
      const acc = ex.accessible === true ? ` · ${escHtml(dict.accessibleExit)}` : "";
      const landmarks = Array.isArray(ex.landmarks) && ex.landmarks.length > 0 ? ` — ${escHtml(ex.landmarks.join(", "))}` : "";
      const code = ex.code ? `<b>${escHtml(ex.code)}</b> ` : "";
      html += `<li>${code}${escHtml(ex.label)}${landmarks}${acc} ${confBadge}</li>`;
    }
    html += `</ul>`;
  } else if (osmEntrances.length > 0) {
    html += osmEntrancesHTML(osmEntrances, lang, dict);
  } else {
    const emptyMsg = guide.hub ? dict.exitMissingHub : dict.stationNotIndexed;
    html += `<p class="alt rail-gap-note" data-missing-guide="exits">${escHtml(emptyMsg)}</p>`;
  }
  html += `</div>`;

  // 4) Boarding Car / Wagon Guide
  if (wagonsEmpty) {
    const emptyMsg = guide.hub ? dict.wagonMissingHub : dict.wagonNotIndexed;
    html += `<div class="rail-guide-section" data-section="wagons" data-status="missing"><p class="alt rail-gap-note" data-missing-guide="wagons">${escHtml(emptyMsg)}</p></div>`;
  } else {
    html += `<div class="rail-guide-section" data-section="wagons" data-status="${escHtml(guide.wagonGuideStatus)}"><h4>${escHtml(dict.guideHeadingWagons)}</h4>`;
    html += `<ul class="rail-wagons-list">`;
    for (const bg of guide.boardingGuides) {
      const isVerified = bg.confidence === "verified" || bg.confidence === "field_verified";
      const confBadge = `<span class="durum-rozet ${isVerified ? "iyi" : "uyari"}">${escHtml(isVerified ? dict.verifiedTag : dict.unverifiedTag)}</span>`;
      const carLabel = dict.carLabels[bg.recommendedCar] || dict.unverifiedTag;
      const dirPart = bg.direction ? ` · ${escHtml(dict.directionPrefix)} ${escHtml(bg.direction)}` : "";
      const exitPart = bg.exitLabel ? ` (${escHtml(bg.exitLabel)})` : "";
      html += `<li><b>${escHtml(bg.fromLine)} → ${escHtml(bg.toLine)}</b>: <span class="sure">${escHtml(carLabel)}</span>${dirPart}${exitPart} ${confBadge}</li>`;
    }
    html += `</ul></div>`;
  }

  html += `</section>`;
  return html;
}

/**
 * Statik donanım çipleri. Metro İstanbul kaynağı yeni istasyonlarda (ör. M5 Sultanbeyli uzatması,
 * M1B ortak istasyonları) asansör ve yürüyen merdiveni birlikte 0 döndürüyor: bu, ölçülmüş sıfır
 * değil boş kayıttır. İkisi birden 0 ise sayı yazılmaz, "bilinmiyor" denir.
 */
export function amenityChips(info, lang, dict = COPY[resolveLang(lang)] || COPY.tr) {
  const chips = [];
  const lifts = Number.isFinite(info?.lifts) ? info.lifts : null;
  const esc = Number.isFinite(info?.escalators) ? info.escalators : null;
  if ((lifts === 0 && esc === 0) || (lifts === null && esc === null)) {
    chips.push({ text: dict.amenityLiftsUnknown, unknown: true });
  } else {
    if (lifts !== null) chips.push({ text: msg(lang, "amenityLift", { n: lifts }) });
    if (esc !== null) chips.push({ text: msg(lang, "amenityEscalator", { n: esc }) });
  }
  if (info?.wc) chips.push({ text: dict.amenityWc });
  if (info?.babyRoom) chips.push({ text: dict.amenityBaby });
  if (info?.masjid) chips.push({ text: dict.amenityMasjid });
  return chips;
}

/** OSM giriş kapıları: numaralılar sıralı çip, numarasızlar tek sayı; altta ODbL atfı. */
function osmEntrancesHTML(entrances, lang, dict) {
  const etiketli = entrances
    .filter((k) => k.ref || k.ad)
    .sort((a, b) => String(a.ref ?? a.ad).localeCompare(String(b.ref ?? b.ad), lang, { numeric: true }));
  const seen = new Set();
  const chips = [];
  for (const k of etiketli) {
    const text = k.ref ? msg(lang, "osmEntrance", { ref: k.ref }) : k.ad;
    if (seen.has(text)) continue;
    seen.add(text);
    chips.push(`<li><span class="durum-rozet bilgi">${escHtml(text)}</span>${k.asansor ? ` <span class="alt">${escHtml(dict.accessibleExit)}</span>` : ""}</li>`);
  }
  const numarasiz = entrances.length - etiketli.length;
  let html = `<ul class="rail-osm-entrances" data-osm-entrances="${entrances.length}">${chips.join("")}</ul>`;
  if (numarasiz > 0) html += `<p class="alt">${escHtml(msg(lang, "osmUnnumbered", { n: numarasiz }))}</p>`;
  html += `<p class="alt rail-static-disclaimer">${escHtml(dict.osmEntrancesNote)}</p>`;
  return html;
}
