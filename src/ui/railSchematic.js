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

function renderFallbackSvg(lang, reason) {
  const title = msg(lang, "fallbackTitle");
  const desc = reason || msg(lang, "fallbackDesc");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 240" role="img" class="rail-schematic-svg rail-schematic-fallback" aria-label="${escHtml(title)}">` +
    `<title>${escHtml(title)}</title><desc>${escHtml(desc)}</desc>` +
    `<rect class="rail-map-bg rail-map-frame" width="640" height="240" rx="12" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="1.5"/>` +
    `<text x="320" y="108" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="16" font-weight="700" class="rail-map-ink" fill="#0f172a">${escHtml(title)}</text>` +
    `<text x="320" y="138" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="13" class="rail-map-muted" fill="#475569">${escHtml(desc)}</text>` +
    `</svg>`
  );
}

/**
 * Render an offline, self-contained, accessible SVG schematic of the Istanbul rail network.
 *
 * @param {object|null|undefined} schematicData
 * @param {{
 *   selectedNodeId?: string|null,
 *   highlightLines?: string[],
 *   visibleGroups?: string[],
 *   showLabels?: boolean,
 *   showWaterways?: boolean,
 *   showInterchangeLinks?: boolean,
 *   showGapBadge?: boolean,
 *   viewBox?: string,
 *   lang?: string,
 *   ariaLabel?: string
 * }} [options]
 * @returns {string}
 */
export function renderRailSchematicSVG(schematicData, options = {}) {
  const lang = resolveLang(options.lang);
  if (!schematicData || !Array.isArray(schematicData.lines) || !Array.isArray(schematicData.nodes) || !schematicData.lines.length || !schematicData.nodes.length) {
    return renderFallbackSvg(lang);
  }

  const width = Number(schematicData.canvas?.width) || 1600;
  const height = Number(schematicData.canvas?.height) || 980;
  const viewBox = options.viewBox || `0 0 ${width} ${height}`;
  const selectedNodeId = options.selectedNodeId || null;
  const highlightSet = Array.isArray(options.highlightLines) && options.highlightLines.length > 0
    ? new Set(options.highlightLines.map((x) => String(x).toUpperCase()))
    : null;
  const visibleGroups = Array.isArray(options.visibleGroups) && options.visibleGroups.length > 0
    ? new Set(options.visibleGroups)
    : null;

  const showLabels = options.showLabels !== false;
  const showWaterways = options.showWaterways !== false;
  const showInterchangeLinks = options.showInterchangeLinks !== false;
  const showGapBadge = options.showGapBadge !== false;

  const nodeMap = new Map(schematicData.nodes.map((n) => [n.id, n]));
  const visibleLines = schematicData.lines.filter((l) => !visibleGroups || visibleGroups.has(l.group));
  const visibleLineCodes = new Set(visibleLines.map((l) => l.code));

  const title = msg(lang, "mapTitle");
  const desc = msg(lang, "mapDesc");
  const ariaLabel = options.ariaLabel || msg(lang, "mapAria");

  const parts = [];
  // role="group", "img" değil: img alt öğeleri sunumsal yapar ve role="button" istasyon
  // düğümleri yardımcı teknolojilere hiç ulaşmaz.
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${escHtml(viewBox)}" role="group" class="rail-schematic-svg" aria-label="${escHtml(ariaLabel)}" data-schema-version="${escHtml(schematicData.schemaVersion ?? SCHEMA_VERSION)}">`
  );
  parts.push(`<title>${escHtml(title)}</title><desc>${escHtml(desc)}</desc>`);
  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" class="rail-map-bg" fill="#f8fafc" data-layer="backdrop"/>`);

  // Waterways (decorative spatial context: Marmara, Bosphorus, Golden Horn)
  if (showWaterways && Array.isArray(schematicData.waterways) && schematicData.waterways.length > 0) {
    parts.push(`<g data-layer="waterways" aria-hidden="true">`);
    for (const w of schematicData.waterways) {
      if (!w?.d) continue;
      if (w.type === "polygon") {
        parts.push(`<path class="rail-map-water" d="${escHtml(w.d)}" fill="#dbeafe" opacity="0.65"/>`);
      } else {
        parts.push(
          `<path class="rail-map-water-line" d="${escHtml(w.d)}" fill="none" stroke="#bfdbfe" stroke-width="${Number(w.width) || 18}" stroke-linecap="round" stroke-linejoin="round" opacity="0.8"/>`
        );
      }
    }
    parts.push(`</g>`);
  }

  // Corridor interchange connectors
  if (showInterchangeLinks && Array.isArray(schematicData.interchanges) && schematicData.interchanges.length > 0) {
    parts.push(`<g data-layer="interchanges">`);
    for (const xf of schematicData.interchanges) {
      const a = nodeMap.get(xf.from);
      const b = nodeMap.get(xf.to);
      if (!a || !b) continue;
      const aVis = a.lines.some((c) => visibleLineCodes.has(c));
      const bVis = b.lines.some((c) => visibleLineCodes.has(c));
      if (!aVis || !bVis) continue;
      parts.push(
        `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" class="rail-map-link" stroke="#334155" stroke-width="5.5" stroke-linecap="round" opacity="0.45" data-interchange="${escHtml(xf.id)}"><title>${escHtml(xf.label || "")}</title></line>`
      );
      parts.push(
        `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" class="rail-map-link-dash" stroke="#ffffff" stroke-width="2" stroke-dasharray="3 3" stroke-linecap="round"/>`
      );
    }
    parts.push(`</g>`);
  }

  // Rail lines
  parts.push(`<g data-layer="lines">`);
  for (const line of visibleLines) {
    const isHighlighted = !highlightSet || highlightSet.has(String(line.code).toUpperCase());
    const opacity = isHighlighted ? (line.partial ? "0.82" : "0.95") : "0.18";
    const strokeW = Number(line.strokeWidth) || 4;
    const dashAttr = line.strokeDasharray ? ` stroke-dasharray="${escHtml(line.strokeDasharray)}"` : "";
    for (const seg of line.segments || []) {
      const pts = seg
        .map((nid) => nodeMap.get(nid))
        .filter(Boolean)
        .map((n) => `${n.x},${n.y}`);
      if (pts.length < 2) continue;
      parts.push(
        `<polyline points="${pts.join(" ")}" fill="none" stroke="${escHtml(line.color)}" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"${dashAttr} data-line="${escHtml(line.code)}" data-group="${escHtml(line.group)}"/>`
      );
    }
  }
  parts.push(`</g>`);

  // Interactive station nodes
  const visibleNodes = schematicData.nodes.filter((n) => n.lines.some((c) => visibleLineCodes.has(c)));
  const colorByCode = buildLineColorMap(schematicData);

  parts.push(`<g data-layer="stations">`);
  for (const node of visibleNodes) {
    const nodeLines = node.lines.filter((c) => visibleLineCodes.has(c));
    const isSelected = selectedNodeId != null && node.id === selectedNodeId;
    const isHighlighted = !highlightSet || nodeLines.some((c) => highlightSet.has(String(c).toUpperCase()));
    const opacity = isHighlighted || isSelected ? "1" : "0.25";
    const primaryColor = colorByCode.get(nodeLines[0]) || "#334155";
    const aria = msg(lang, node.isInterchange ? "stationHubAria" : "stationAria", {
      name: node.name,
      lines: nodeLines.join(", "),
    });
    const hubAttr = node.exitHubId ? ` data-exit-hub="${escHtml(node.exitHubId)}"` : "";
    const pressedAttr = isSelected ? "true" : "false";

    parts.push(
      `<g class="rail-node${node.isInterchange ? " is-interchange" : ""}${node.isMajorHub ? " is-hub" : ""}${isSelected ? " is-selected" : ""}" data-schematic-node="${escHtml(node.id)}"${hubAttr} role="button" tabindex="0" aria-label="${escHtml(aria)}" aria-pressed="${pressedAttr}" opacity="${opacity}">`
    );
    // Generous transparent hit target for touch accuracy
    parts.push(`<circle cx="${node.x}" cy="${node.y}" r="14" fill="transparent"/>`);
    if (isSelected) {
      parts.push(`<circle cx="${node.x}" cy="${node.y}" r="11" class="rail-map-ring" fill="none" stroke="#0f172a" stroke-width="2.5" stroke-dasharray="3 2"/>`);
    }
    if (node.isInterchange || node.isMajorHub) {
      parts.push(
        `<circle cx="${node.x}" cy="${node.y}" r="${node.isMajorHub ? 6.5 : 5.2}" class="rail-map-dot rail-map-ring" fill="#ffffff" stroke="#0f172a" stroke-width="${node.isMajorHub ? 2.4 : 1.9}"/>`
      );
      if (node.isMajorHub) {
        parts.push(`<circle cx="${node.x}" cy="${node.y}" r="2.4" fill="${escHtml(primaryColor)}"/>`);
      }
    } else {
      parts.push(`<circle cx="${node.x}" cy="${node.y}" r="3.4" class="rail-map-dot" fill="#ffffff" stroke="${escHtml(primaryColor)}" stroke-width="1.8"/>`);
    }
    parts.push(`</g>`);
  }
  parts.push(`</g>`);

  // Labels (major hubs & endpoints prioritized for visual clarity; selected node always labeled)
  if (showLabels) {
    const endpointIds = new Set();
    for (const l of visibleLines) {
      for (const seg of l.segments || []) {
        if (seg.length) {
          endpointIds.add(seg[0]);
          endpointIds.add(seg[seg.length - 1]);
        }
      }
    }
    parts.push(`<g data-layer="labels" aria-hidden="true">`);
    for (const node of visibleNodes) {
      const isSelected = selectedNodeId != null && node.id === selectedNodeId;
      const shouldLabel = node.isMajorHub || node.isInterchange || endpointIds.has(node.id) || isSelected;
      if (!shouldLabel) continue;
      const isHighlighted = !highlightSet || node.lines.some((c) => highlightSet.has(String(c).toUpperCase()));
      const opacity = isHighlighted || isSelected ? "1" : "0.22";
      const fontSize = node.isMajorHub || isSelected ? 11 : 9.5;
      const fontWeight = node.isMajorHub || isSelected ? "700" : "500";
      const dy = node.y < 120 ? 15 : -9;
      parts.push(
        `<text x="${node.x}" y="${node.y + dy}" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="${fontSize}" font-weight="${fontWeight}" class="rail-map-label" fill="#0f172a" stroke="#f8fafc" stroke-width="3" paint-order="stroke" opacity="${opacity}">${escHtml(node.name)}</text>`
      );
    }
    parts.push(`</g>`);
  }

  // Non-scale transparency badge
  if (showGapBadge) {
    const note = msg(lang, "notToScale");
    parts.push(
      `<g data-layer="meta-badge" aria-hidden="true">` +
      `<rect x="16" y="${height - 34}" width="215" height="22" rx="6" class="rail-map-dot rail-map-frame" fill="#ffffff" fill-opacity="0.9" stroke="#cbd5e1" stroke-width="1"/>` +
      `<text x="26" y="${height - 19}" font-family="system-ui,-apple-system,sans-serif" font-size="11" class="rail-map-muted" fill="#475569">${escHtml(note)}</text>` +
      `</g>`
    );
  }

  parts.push(`</svg>`);
  return parts.join("");
}

// ---------------------------------------------------------------------------
// 4. Station Exit & Wagon Guide HTML Renderer (WCAG AA Badges + Honest Gaps)
// ---------------------------------------------------------------------------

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
  const stateLabel = dict.stateBadges[guide.guideState] || dict.stateBadges.missing;

  let html = `<section class="kart rail-guide-card rail-guide-${escHtml(guide.guideState)}" data-guide-state="${escHtml(guide.guideState)}" data-station-node="${escHtml(guide.node?.id || "")}">`;
  html += `<div class="rail-guide-header"><h3>${escHtml(guide.name)}</h3><span class="durum-rozet ${stateClass}">${escHtml(stateLabel)}</span></div>`;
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
      const chips = [];
      if (Number.isFinite(info.lifts)) chips.push(msg(lang, "amenityLift", { n: info.lifts }));
      if (Number.isFinite(info.escalators)) chips.push(msg(lang, "amenityEscalator", { n: info.escalators }));
      if (info.wc) chips.push(dict.amenityWc);
      if (info.babyRoom) chips.push(dict.amenityBaby);
      if (info.masjid) chips.push(dict.amenityMasjid);
      html += `<li><b>${escHtml(lineCode)}</b>: ${escHtml(chips.join(" · "))}</li>`;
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

  // 3) Station Exits
  html += `<div class="rail-guide-section" data-section="exits" data-status="${escHtml(guide.exitGuideStatus)}"><h4>${escHtml(dict.guideHeadingExits)}</h4>`;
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
  } else {
    const emptyMsg = guide.hub ? dict.exitMissingHub : dict.stationNotIndexed;
    html += `<p class="alt rail-gap-note" data-missing-guide="exits">${escHtml(emptyMsg)}</p>`;
  }
  html += `</div>`;

  // 4) Boarding Car / Wagon Guide
  html += `<div class="rail-guide-section" data-section="wagons" data-status="${escHtml(guide.wagonGuideStatus)}"><h4>${escHtml(dict.guideHeadingWagons)}</h4>`;
  if (guide.boardingGuides.length > 0) {
    html += `<ul class="rail-wagons-list">`;
    for (const bg of guide.boardingGuides) {
      const isVerified = bg.confidence === "verified" || bg.confidence === "field_verified";
      const confBadge = `<span class="durum-rozet ${isVerified ? "iyi" : "uyari"}">${escHtml(isVerified ? dict.verifiedTag : dict.unverifiedTag)}</span>`;
      const carLabel = dict.carLabels[bg.recommendedCar] || dict.unverifiedTag;
      const dirPart = bg.direction ? ` · ${escHtml(dict.directionPrefix)} ${escHtml(bg.direction)}` : "";
      const exitPart = bg.exitLabel ? ` (${escHtml(bg.exitLabel)})` : "";
      html += `<li><b>${escHtml(bg.fromLine)} → ${escHtml(bg.toLine)}</b>: <span class="sure">${escHtml(carLabel)}</span>${dirPart}${exitPart} ${confBadge}</li>`;
    }
    html += `</ul>`;
  } else {
    const emptyMsg = guide.hub ? dict.wagonMissingHub : dict.stationNotIndexed;
    html += `<p class="alt rail-gap-note" data-missing-guide="wagons">${escHtml(emptyMsg)}</p>`;
  }
  html += `</div>`;

  html += `</section>`;
  return html;
}

/**
 * Render an accessible legend & known schematic limitations block.
 * @param {object} schematicData
 * @param {{ activeGroups?: string[], lang?: string }} [options]
 * @returns {string}
 */
export function renderSchematicLegendHTML(schematicData, options = {}) {
  const lang = resolveLang(options.lang);
  const dict = COPY[lang] || COPY.tr;
  const activeSet = Array.isArray(options.activeGroups) && options.activeGroups.length > 0
    ? new Set(options.activeGroups)
    : new Set(RAIL_GROUPS);

  const lines = Array.isArray(schematicData?.lines) ? schematicData.lines : [];
  const counts = {};
  for (const l of lines) counts[l.group] = (counts[l.group] || 0) + 1;

  let html = `<div class="rail-schematic-legend" aria-label="${escHtml(dict.legendHeading)}">`;
  html += `<div class="rail-group-chips" role="group" aria-label="${escHtml(dict.legendHeading)}">`;
  for (const g of RAIL_GROUPS) {
    if (!counts[g]) continue;
    const active = activeSet.has(g);
    html += `<button type="button" class="cip${active ? " aktif" : ""}" data-rail-group="${escHtml(g)}" aria-pressed="${active ? "true" : "false"}">${escHtml(dict.groupLabels[g] || g)} (${counts[g]})</button>`;
  }
  html += `</div>`;

  if (Array.isArray(schematicData?.dataGaps) && schematicData.dataGaps.length > 0) {
    html += `<ul class="rail-schematic-gaps alt">`;
    for (const gap of schematicData.dataGaps) {
      html += `<li data-gap-code="${escHtml(gap.code || "")}">${escHtml(gap.detail || "")}</li>`;
    }
    html += `</ul>`;
  }
  html += `</div>`;
  return html;
}

// ---------------------------------------------------------------------------
// 5. Pan / Zoom Viewport Math & Interactive DOM Controller
// ---------------------------------------------------------------------------

/**
 * Pure zoom/pan viewport state machine for the SVG schematic viewBox.
 * @param {{ width?: number, height?: number, minZoom?: number, maxZoom?: number }} [canvas]
 * @param {{ zoom?: number, cx?: number, cy?: number }} [initial]
 */
export function createSchematicViewport(canvas = {}, initial = {}) {
  const width = Number(canvas.width) || 1600;
  const height = Number(canvas.height) || 980;
  const minZoom = Number(canvas.minZoom) || 0.75;
  const maxZoom = Number(canvas.maxZoom) || 4;

  const clampZoom = (z) => Math.max(minZoom, Math.min(maxZoom, Number.isFinite(z) ? z : 1));
  const clampCenter = (cx, cy, zoom) => {
    const halfW = width / (2 * zoom);
    const halfH = height / (2 * zoom);
    const minX = Math.min(width / 2, Math.max(0, halfW * 0.25));
    const maxX = Math.max(width / 2, width - minX);
    const minY = Math.min(height / 2, Math.max(0, halfH * 0.25));
    const maxY = Math.max(height / 2, height - minY);
    return {
      cx: Math.max(minX, Math.min(maxX, Number.isFinite(cx) ? cx : width / 2)),
      cy: Math.max(minY, Math.min(maxY, Number.isFinite(cy) ? cy : height / 2)),
    };
  };

  let state = { zoom: 1, cx: width / 2, cy: height / 2 };

  function setTransform({ zoom = state.zoom, cx = state.cx, cy = state.cy } = {}) {
    const z = clampZoom(zoom);
    const clamped = clampCenter(cx, cy, z);
    state = { zoom: Math.round(z * 1000) / 1000, cx: Math.round(clamped.cx * 10) / 10, cy: Math.round(clamped.cy * 10) / 10 };
    return getState();
  }

  setTransform({ zoom: initial.zoom ?? 1, cx: initial.cx ?? width / 2, cy: initial.cy ?? height / 2 });

  function getState() {
    const vw = width / state.zoom;
    const vh = height / state.zoom;
    const vx = state.cx - vw / 2;
    const vy = state.cy - vh / 2;
    return {
      zoom: state.zoom,
      zoomPct: Math.round(state.zoom * 100),
      cx: state.cx,
      cy: state.cy,
      viewBox: `${Math.round(vx * 10) / 10} ${Math.round(vy * 10) / 10} ${Math.round(vw * 10) / 10} ${Math.round(vh * 10) / 10}`,
    };
  }

  function zoomBy(factor, anchorX = state.cx, anchorY = state.cy) {
    const nextZoom = clampZoom(state.zoom * factor);
    const ratio = state.zoom / nextZoom;
    const nextCx = anchorX + (state.cx - anchorX) * ratio;
    const nextCy = anchorY + (state.cy - anchorY) * ratio;
    return setTransform({ zoom: nextZoom, cx: nextCx, cy: nextCy });
  }

  function zoomIn(step = 1.3) {
    return zoomBy(step);
  }

  function zoomOut(step = 1.3) {
    return zoomBy(1 / step);
  }

  function panBy(dxSvg, dySvg) {
    return setTransform({ cx: state.cx - dxSvg, cy: state.cy - dySvg });
  }

  function focusNode(node, targetZoom = Math.max(state.zoom, 2)) {
    if (!node || !Number.isFinite(node.x) || !Number.isFinite(node.y)) return getState();
    return setTransform({ zoom: targetZoom, cx: node.x, cy: node.y });
  }

  function reset() {
    return setTransform({ zoom: 1, cx: width / 2, cy: height / 2 });
  }

  return { getState, setTransform, zoomBy, zoomIn, zoomOut, panBy, focusNode, reset };
}

/**
 * Mount an interactive offline rail schematic with accessible zoom controls,
 * pointer drag/pinch-zoom, keyboard navigation, and station selection callbacks.
 *
 * @param {HTMLElement} container
 * @param {object} schematicData
 * @param {{
 *   exitsData?: object,
 *   metroData?: object,
 *   selectedNodeId?: string|null,
 *   highlightLines?: string[],
 *   visibleGroups?: string[],
 *   lang?: string,
 *   onSelectNode?: (node: object, guide: object) => void,
 *   onViewportChange?: (state: object) => void
 * }} [options]
 */
export function mountRailSchematic(container, schematicData, options = {}) {
  if (!container) throw new Error("mountRailSchematic requires a container element");

  const lang = resolveLang(options.lang);
  const viewport = createSchematicViewport(schematicData?.canvas || {});
  let selectedNodeId = options.selectedNodeId || null;
  let highlightLines = options.highlightLines || [];
  let visibleGroups = options.visibleGroups || [];
  const cleanups = [];

  function addListener(target, type, handler, opts) {
    if (!target || typeof target.addEventListener !== "function") return;
    target.addEventListener(type, handler, opts);
    cleanups.push(() => {
      if (typeof target.removeEventListener === "function") {
        target.removeEventListener(type, handler, opts);
      }
    });
  }

  function updateSvgViewBox() {
    const st = viewport.getState();
    const svg = container.querySelector?.("svg.rail-schematic-svg");
    if (svg && typeof svg.setAttribute === "function") {
      svg.setAttribute("viewBox", st.viewBox);
    }
    const readout = container.querySelector?.("[data-schematic-zoom-readout]");
    if (readout) {
      readout.textContent = msg(lang, "zoomLevel", { pct: st.zoomPct });
    }
    options.onViewportChange?.(st);
    return st;
  }

  function render() {
    const st = viewport.getState();
    const svgHtml = renderRailSchematicSVG(schematicData, {
      selectedNodeId,
      highlightLines,
      visibleGroups,
      viewBox: st.viewBox,
      lang,
    });
    container.innerHTML =
      `<div class="rail-schematic-shell">` +
      `<div class="rail-schematic-toolbar" role="toolbar" aria-label="${escHtml(msg(lang, "mapTitle"))}">` +
      `<button type="button" class="u-tap btn kucuk" data-schematic-action="zoom-in" aria-label="${escHtml(msg(lang, "zoomIn"))}">+</button>` +
      `<button type="button" class="u-tap btn kucuk" data-schematic-action="zoom-out" aria-label="${escHtml(msg(lang, "zoomOut"))}">−</button>` +
      `<button type="button" class="u-tap btn kucuk" data-schematic-action="reset" aria-label="${escHtml(`1:1 ${msg(lang, "zoomReset")}`)}">1:1</button>` +
      `<span class="alt" data-schematic-zoom-readout aria-live="polite">${escHtml(msg(lang, "zoomLevel", { pct: st.zoomPct }))}</span>` +
      `</div>` +
      `<div class="u-touch-none rail-schematic-stage">${svgHtml}</div>` +
      `</div>`;
  }

  function triggerSelect(nodeId) {
    const node = findSchematicNode(schematicData, nodeId);
    if (!node) return null;
    selectedNodeId = node.id;
    render();
    const guide = getStationGuide(node.id, {
      schematicData,
      exitsData: options.exitsData,
      metroData: options.metroData,
      lang,
    });
    options.onSelectNode?.(node, guide);
    return guide;
  }

  // Click delegation (toolbar + station nodes)
  let suppressNextClick = false;
  addListener(container, "click", (e) => {
    const target = e.target;
    const actionBtn = target?.closest?.("[data-schematic-action]");
    if (actionBtn) {
      suppressNextClick = false;
      const action = actionBtn.getAttribute?.("data-schematic-action") || actionBtn.dataset?.schematicAction;
      if (action === "zoom-in") {
        viewport.zoomIn();
        updateSvgViewBox();
      } else if (action === "zoom-out") {
        viewport.zoomOut();
        updateSvgViewBox();
      } else if (action === "reset") {
        viewport.reset();
        updateSvgViewBox();
      }
      return;
    }
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const nodeEl = target?.closest?.("[data-schematic-node]");
    if (nodeEl) {
      const nodeId = nodeEl.getAttribute?.("data-schematic-node") || nodeEl.dataset?.schematicNode;
      if (nodeId) triggerSelect(nodeId);
    }
  });

  // Keyboard support (Enter/Space on station nodes, +/-/0 for zoom)
  addListener(container, "keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      const nodeEl = e.target?.closest?.("[data-schematic-node]");
      if (nodeEl) {
        e.preventDefault?.();
        const nodeId = nodeEl.getAttribute?.("data-schematic-node") || nodeEl.dataset?.schematicNode;
        if (nodeId) triggerSelect(nodeId);
      }
      return;
    }
    if (e.key === "+" || e.key === "=") {
      e.preventDefault?.();
      viewport.zoomIn();
      updateSvgViewBox();
    } else if (e.key === "-") {
      e.preventDefault?.();
      viewport.zoomOut();
      updateSvgViewBox();
    } else if (e.key === "0") {
      e.preventDefault?.();
      viewport.reset();
      updateSvgViewBox();
    }
  });

  // Pointer pan & 2-finger pinch-zoom
  const activePointers = new Map();
  let lastPinchDist = null;
  let lastSingle = null;
  let singleDragDist = 0;

  addListener(container, "pointerdown", (e) => {
    if (e.target?.closest?.("[data-schematic-action]")) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 1) {
      lastSingle = { x: e.clientX, y: e.clientY };
      singleDragDist = 0;
      suppressNextClick = false;
      lastPinchDist = null;
    } else if (activePointers.size === 2) {
      const [a, b] = [...activePointers.values()];
      lastPinchDist = Math.hypot(b.x - a.x, b.y - a.y);
      lastSingle = null;
    }
  });

  addListener(container, "pointermove", (e) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const svg = container.querySelector?.("svg.rail-schematic-svg");
    const rect = svg?.getBoundingClientRect?.() || { width: 800, height: 490 };
    const st = viewport.getState();
    const scaleX = ((schematicData?.canvas?.width || 1600) / st.zoom) / Math.max(1, rect.width);
    const scaleY = ((schematicData?.canvas?.height || 980) / st.zoom) / Math.max(1, rect.height);

    if (activePointers.size === 1 && lastSingle) {
      const rawDx = e.clientX - lastSingle.x;
      const rawDy = e.clientY - lastSingle.y;
      singleDragDist += Math.hypot(rawDx, rawDy);
      const dx = rawDx * scaleX;
      const dy = rawDy * scaleY;
      lastSingle = { x: e.clientX, y: e.clientY };
      if (singleDragDist > 6) suppressNextClick = true;
      if (Math.hypot(dx, dy) > 0.5) {
        viewport.panBy(dx, dy);
        updateSvgViewBox();
      }
    } else if (activePointers.size === 2) {
      const [a, b] = [...activePointers.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      if (lastPinchDist && dist > 0) {
        viewport.zoomBy(dist / lastPinchDist);
        updateSvgViewBox();
      }
      lastPinchDist = dist;
    }
  });

  const endPointer = (e) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) lastPinchDist = null;
    if (activePointers.size === 1) {
      const [rem] = [...activePointers.values()];
      lastSingle = { x: rem.x, y: rem.y };
    } else {
      lastSingle = null;
    }
  };
  addListener(container, "pointerup", endPointer);
  addListener(container, "pointercancel", endPointer);

  // Wheel zoom
  addListener(
    container,
    "wheel",
    (e) => {
      if (!Number.isFinite(e.deltaY)) return;
      e.preventDefault?.();
      viewport.zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15);
      updateSvgViewBox();
    },
    { passive: false }
  );

  render();

  return {
    selectNode(nodeId, { focus = false } = {}) {
      const node = findSchematicNode(schematicData, nodeId);
      if (node && focus) viewport.focusNode(node);
      return triggerSelect(nodeId);
    },
    setHighlightLines(lines) {
      highlightLines = Array.isArray(lines) ? lines : [];
      render();
    },
    setVisibleGroups(groups) {
      visibleGroups = Array.isArray(groups) ? groups : [];
      render();
    },
    zoomIn() {
      viewport.zoomIn();
      return updateSvgViewBox();
    },
    zoomOut() {
      viewport.zoomOut();
      return updateSvgViewBox();
    },
    reset() {
      viewport.reset();
      return updateSvgViewBox();
    },
    getState() {
      return viewport.getState();
    },
    destroy() {
      while (cleanups.length) {
        try {
          cleanups.pop()();
        } catch {
          // ignore teardown errors
        }
      }
      activePointers.clear();
    },
  };
}
