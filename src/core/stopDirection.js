/**
 * Stop direction extraction, static precomputation, and bilingual formatting.
 *
 * Priority order for bus/metrobus (IETT) stops:
 *  1. Explicit IETT direction field (e.g. SYON / durakYonu / yonAdi) when meaningful
 *  2. Route-sequence consensus across passing lines:
 *     - Dominant terminus (cleaned of terminal suffixes)
 *     - Next major hub stop along the route sequence
 *     - Immediate next stop (also used to disambiguate colliding same-name stops)
 *  3. Compass direction from route geometry bearing (e.g. North / Kuzey)
 *
 * Rail (Metro, Tram, Funicular, Cable Car, Marmaray): terminus or platform pair.
 * Ferry (Vapur): pier label (e.g. "Kadıköy iskelesi" / "Kadıköy pier").
 * Minibus: explicit data only; never fabricates a direction when missing.
 */
import { Core } from "./geo.js";
import { t } from "../i18n/index.js";

export const COMPASS_KEYS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

const TERMINAL_SUFFIX_RE =
  /\s+(SON\s*DURAK|SONDURAK|PERONLAR[Iİ]?(\s*\d+)?|PERON(\s*\d+)?|GARAJ[Iİ]?|HAREKET\s*AM[Iİ]RL[Iİ][GĞ][Iİ])\s*$/i;
const NUMBERED_STREET_RE = /^\d+\.?\s*(SOKAK|SK\.?|CADDE(S[Iİ])?|CAD\.?|CD\.?)\b/i;
// Sokak/cadde/bulvar adı: kullanıcının tanımadığı yerel bir ad; yön etiketi olarak gösterilmez.
const STREET_NAME_RE = /(?:^|\s)(SOKA[KĞ][IıİiI]?|SOK\.?|SK\.?|CADDE(S[IıİiI])?|CAD\.?|CD\.?|BULVAR[IıİiI]?|BLV\.?)$/iu;
const HUB_NAME_RE = /\b(metro|marmaray|metrob[uü]s|aktarma|iskele(s[iı])?|meydan[iı]?|merkez|gar[iı]?)\b/i;
const PIER_OPERATOR_SUFFIX_RE = /\s*(?:ŞH\.?|SH\.?|İDO|IDO|TURYOL|DENTUR|FERİBOT|FERIBOT|VAPUR|\(TARİHİ\)|\(TARIHI\))\s*/gi;

function normText(value) {
  return String(value || "")
    .replace(/İ/g, "i")
    .replace(/I/g, "i")
    .replace(/ı/g, "i")
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function titleCaseDirection(value) {
  return String(value || "")
    .toLocaleLowerCase("tr")
    .replace(/(^|[\s/(.-])([^\s/(.-])/g, (_, a, b) => a + b.toLocaleUpperCase("tr"))
    .replace(/-(İ|I)\b/g, "-i")
    .trim();
}

export function cleanDirectionTarget(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (/^B\.?\s*SONDURAK$/i.test(trimmed)) return "Beylikdüzü";
  if (/^AVCILAR\s+MRK\.?\s*[ÜU]NV\.?\s*KMP\.?$/i.test(trimmed)) return "Avcılar";
  let s = trimmed
    .replace(/\s+YÖNÜ$/i, "")
    .replace(/\s+YONU$/i, "")
    .replace(TERMINAL_SUFFIX_RE, "")
    .replace(/[\s\-–/.,]+$/, "")
    .replace(/\s*-\s*\d+\s*$/, "")
    .replace(/[\s\-–/.,]+$/, "")
    .trim();
  return titleCaseDirection(s || trimmed);
}

export function cleanPierName(raw) {
  let s = String(raw || "")
    .replace(/\b(iskelesi|iskele|pier)\b/gi, " ")
    .replace(PIER_OPERATOR_SUFFIX_RE, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[\s\-–/.,]+$/, "")
    .trim();
  if (!s) s = String(raw || "").trim();
  return titleCaseDirection(s);
}

export function compassKeyFromBearing(bearingDeg) {
  if (!Number.isFinite(bearingDeg)) return "";
  const normDeg = ((bearingDeg % 360) + 360) % 360;
  return COMPASS_KEYS[Math.floor(((normDeg + 22.5) % 360) / 45)];
}

function segmentBearing(a, b) {
  if (!a || !b) return null;
  const latA = Number(a.lat ?? a[0]);
  const lonA = Number(a.lon ?? a[1]);
  const latB = Number(b.lat ?? b[0]);
  const lonB = Number(b.lon ?? b[1]);
  if (![latA, lonA, latB, lonB].every(Number.isFinite)) return null;
  if (Math.abs(latA - latB) < 1e-7 && Math.abs(lonA - lonB) < 1e-7) return null;
  return Core.yonAcisi({ lat: latA, lon: lonA }, { lat: latB, lon: lonB });
}

function circularMeanBearing(bearings) {
  if (!Array.isArray(bearings) || !bearings.length) return null;
  let sinSum = 0;
  let cosSum = 0;
  for (const deg of bearings) {
    if (!Number.isFinite(deg)) continue;
    const r = (deg * Math.PI) / 180;
    sinSum += Math.sin(r);
    cosSum += Math.cos(r);
  }
  if (Math.hypot(sinSum, cosSum) < 1e-6) return null;
  return Math.round(((Math.atan2(sinSum, cosSum) * 180) / Math.PI + 360) % 360) % 360;
}

function isUsableExplicitIettDirection(raw, stopName) {
  const s = String(raw || "").trim();
  if (!s || s.length < 2) return false;
  if (/^(g|d|gidis|gidiş|donus|dönüş|ring|-|—|yok|null|undefined)$/i.test(s)) return false;
  const n = normText(s);
  if (!n || n.length < 2) return false;
  if (stopName && n === normText(stopName)) return false;
  return true;
}

function resolveLineEndpoint(hatAd, firstStopName, lastStopName) {
  if (!hatAd) return null;
  const parts = String(hatAd)
    .split(/\s*-\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;
  const startPart = parts[0];
  const endPart = parts[parts.length - 1];
  const nFirst = normText(firstStopName);
  const nLast = normText(lastStopName);
  const nStart = normText(startPart);
  const nEnd = normText(endPart);
  const firstToken = (n) => n.split(" ")[0] || "";

  const startMatchesFirst =
    nFirst && nStart && (nFirst.includes(firstToken(nStart)) || nStart.includes(firstToken(nFirst)));
  const endMatchesFirst =
    nFirst && nEnd && (nFirst.includes(firstToken(nEnd)) || nEnd.includes(firstToken(nFirst)));
  if (startMatchesFirst && !endMatchesFirst) return endPart;
  if (endMatchesFirst && !startMatchesFirst) return startPart;

  const endMatchesLast =
    nLast && nEnd && (nLast.includes(firstToken(nEnd)) || nEnd.includes(firstToken(nLast)));
  const startMatchesLast =
    nLast && nStart && (nLast.includes(firstToken(nStart)) || nStart.includes(firstToken(nLast)));
  if (endMatchesLast && !startMatchesLast) return endPart;
  if (startMatchesLast && !endMatchesLast) return startPart;

  return null;
}

/**
 * Decode a compact static direction tuple `[hedef, aci, tipCode]` from `iett-ag.json`.
 * Tip codes:
 *  - "i": explicit IETT stop direction field
 *  - "t": dominant route terminus
 *  - "m": next major hub stop along passing routes
 *  - "n": immediate next stop along passing routes
 *  - "c": compass direction from route geometry bearing
 */
/** Yön hedefi bir sokak/cadde adı mı (ör. "Kelkit Sokak", "55. Sokak", "Anadolu Caddesi")? */
export function isStreetLikeTarget(label) {
  const text = String(label || "").trim();
  return Boolean(text) && (NUMBERED_STREET_RE.test(text) || STREET_NAME_RE.test(text));
}

/**
 * Kullanıcıya gösterilecek yön: "bir sonraki durak" adı ve sokak/cadde adları tanınabilir
 * bir yön değildir; bunlar güzergâh açısından pusula yönüne çevrilir (açı yoksa etiket yok).
 * Terminus, ana aktarma, İETT'nin kendi yönü ve pusula olduğu gibi kalır.
 */
export function sanitizeDirection(dir) {
  if (!dir) return null;
  if (dir.yonTip === "compass" || dir.yonKaynak === "iett") return dir;
  if (dir.yonKaynak !== "nextStop" && !isStreetLikeTarget(dir.yonHedef)) return dir;
  if (!Number.isFinite(dir.yonAci)) return null;
  return { ...dir, yonHedef: compassKeyFromBearing(dir.yonAci), yonTip: "compass", yonKaynak: "compass" };
}

export function decodeCompactDirection(tuple) {
  if (!Array.isArray(tuple) || !tuple[0]) return null;
  const tipCode = String(tuple[2] || "t");
  const aci = Number.isFinite(Number(tuple[1])) && Number(tuple[1]) >= 0 ? Math.round(Number(tuple[1])) % 360 : null;
  const yonTip = tipCode === "c" ? "compass" : "target";
  const yonKaynak =
    {
      i: "iett",
      t: "terminus",
      m: "nextMajor",
      n: "nextStop",
      c: "compass",
    }[tipCode] || "terminus";
  return sanitizeDirection({
    yonHedef: String(tuple[0]),
    yonTip,
    yonAci: aci,
    yonKaynak,
  });
}

export function encodeCompactDirection(dir) {
  if (!dir?.yonHedef) return null;
  const tipCode =
    {
      iett: "i",
      terminus: "t",
      nextMajor: "m",
      nextStop: "n",
      compass: "c",
    }[dir.yonKaynak] || (dir.yonTip === "compass" ? "c" : "t");
  const aci = Number.isFinite(dir.yonAci) ? Math.round(((dir.yonAci % 360) + 360) % 360) % 360 : -1;
  return [dir.yonHedef, aci, tipCode];
}

/**
 * Compute stop directions and travel bearings for every IETT stop in `rawAg`.
 *
 * @param {object} rawAg - `{ duraklar: { [kod]: [lat, lon, ad, explicitYon?] }, hatlar: [{ kod, mb, yon: { G, D } }] }`
 * @param {object} [options]
 * @param {Array<{kod: string, ad: string}>} [options.hatlarMeta] - Optional `iett-hatlar.json` list for cleaner terminus labels
 * @param {Record<string, string>|Map<string, string>} [options.iettStopYon] - Optional explicit IETT stop direction map (`SYON`)
 * @returns {{ yonler: Record<string, [string, number, string]>, byCode: Map<string, object>, stats: object }}
 */
export function computeIettStopDirections(rawAg, { hatlarMeta = [], iettStopYon = null } = {}) {
  const yonler = {};
  const byCode = new Map();
  const duraklar = rawAg?.duraklar;
  const hatlar = Array.isArray(rawAg?.hatlar) ? rawAg.hatlar : [];

  if (!duraklar || typeof duraklar !== "object") {
    return {
      yonler,
      byCode,
      stats: { total: 0, resolved: 0, coveragePct: 0, bySource: { iett: 0, terminus: 0, nextMajor: 0, nextStop: 0, compass: 0, none: 0 } },
    };
  }

  const hatMetaMap = new Map();
  for (const h of hatlarMeta || []) {
    if (h?.kod) hatMetaMap.set(String(h.kod), h);
  }

  const getExplicitYon = (kod, tuple) => {
    const fromMap =
      iettStopYon instanceof Map
        ? iettStopYon.get(kod)
        : iettStopYon && typeof iettStopYon === "object"
        ? iettStopYon[kod]
        : null;
    if (fromMap) return fromMap;
    if (Array.isArray(tuple) && tuple.length >= 4 && typeof tuple[3] === "string") return tuple[3];
    return null;
  };

  // 1) Index passing line-directions per stop and line-degree per stop name
  const nameDegree = new Map();
  const stopOccs = new Map();
  for (const h of hatlar) {
    const hatKod = String(h?.kod || "").trim();
    if (!hatKod) continue;
    const seenNames = new Set();
    for (const [yonKey, rawStops] of Object.entries(h.yon || {})) {
      if (!Array.isArray(rawStops) || !rawStops.length) continue;
      for (let i = 0; i < rawStops.length; i++) {
        const kod = String(rawStops[i]);
        const info = duraklar[kod];
        if (info?.[2]) seenNames.add(normText(info[2]));
        let list = stopOccs.get(kod);
        if (!list) {
          list = [];
          stopOccs.set(kod, list);
        }
        list.push({ hat: hatKod, yon: yonKey, idx: i, stops: rawStops });
      }
    }
    for (const nm of seenNames) nameDegree.set(nm, (nameDegree.get(nm) || 0) + 1);
  }

  // 2) Compute primary direction and bearing per stop
  const candidatesByCode = new Map();
  for (const [rawKod, tuple] of Object.entries(duraklar)) {
    if (!Array.isArray(tuple) || tuple.length < 3) continue;
    const kod = String(rawKod);
    const stopName = String(tuple[2] || "");
    const selfNorm = normText(stopName);
    const occs = stopOccs.get(kod) || [];

    const bearings = [];
    const termCounts = new Map();
    const majorCounts = new Map();
    const nextCounts = new Map();
    let departingCount = 0;

    for (const o of occs) {
      const nextKod = o.stops[o.idx + 1] != null ? String(o.stops[o.idx + 1]) : null;
      const prevKod = o.stops[o.idx - 1] != null ? String(o.stops[o.idx - 1]) : null;
      if (nextKod && duraklar[nextKod]) {
        const b = segmentBearing(tuple, duraklar[nextKod]);
        if (b != null) bearings.push(b);
      } else if (prevKod && duraklar[prevKod]) {
        const b = segmentBearing(duraklar[prevKod], tuple);
        if (b != null) bearings.push(b);
      }

      if (o.idx >= o.stops.length - 1) continue;
      departingCount++;

      const firstInfo = duraklar[String(o.stops[0])];
      const lastKod = String(o.stops[o.stops.length - 1]);
      const lastInfo = duraklar[lastKod];
      if (lastInfo && normText(lastInfo[2]) !== selfNorm) {
        let rawTerm = lastInfo[2];
        if (NUMBERED_STREET_RE.test(String(rawTerm || "").trim())) {
          const ep = resolveLineEndpoint(hatMetaMap.get(o.hat)?.ad, firstInfo?.[2], rawTerm);
          if (ep) rawTerm = ep;
        }
        const lbl = cleanDirectionTarget(rawTerm);
        const key = normText(lbl);
        if (key && key !== selfNorm) {
          const cur = termCounts.get(key) || { label: lbl, count: 0, degree: nameDegree.get(normText(lastInfo[2])) || 0 };
          cur.count++;
          termCounts.set(key, cur);
        }
      }

      const nextInfo = nextKod ? duraklar[nextKod] : null;
      if (nextInfo && normText(nextInfo[2]) !== selfNorm) {
        const lbl = cleanDirectionTarget(nextInfo[2]);
        const key = normText(lbl);
        if (key && key !== selfNorm) {
          const cur = nextCounts.get(key) || { label: lbl, count: 0, degree: nameDegree.get(normText(nextInfo[2])) || 0 };
          cur.count++;
          nextCounts.set(key, cur);
        }
      }

      const maxLook = Math.min(o.stops.length - 1, o.idx + 10);
      let bestMajor = null;
      for (let j = o.idx + 1; j <= maxLook; j++) {
        const stInfo = duraklar[String(o.stops[j])];
        if (!stInfo) continue;
        const stNorm = normText(stInfo[2]);
        if (!stNorm || stNorm === selfNorm) continue;
        const deg = nameDegree.get(stNorm) || 0;
        const isHub = HUB_NAME_RE.test(String(stInfo[2] || ""));
        const score = deg + (isHub ? 15 : 0) - (j - o.idx) * 1.5;
        if ((deg >= 10 || isHub) && (!bestMajor || score > bestMajor.score)) {
          bestMajor = { raw: stInfo[2], deg, score };
        }
      }
      if (bestMajor) {
        const lbl = cleanDirectionTarget(bestMajor.raw);
        const key = normText(lbl);
        if (key && key !== selfNorm) {
          const cur = majorCounts.get(key) || { label: lbl, count: 0, degree: bestMajor.deg };
          cur.count++;
          majorCounts.set(key, cur);
        }
      }
    }

    const yonAci = circularMeanBearing(bearings);
    const rankedTerms = [...termCounts.values()].sort((a, b) => b.count - a.count || b.degree - a.degree || a.label.localeCompare(b.label, "tr"));
    const rankedMajors = [...majorCounts.values()].sort((a, b) => b.count - a.count || b.degree - a.degree || a.label.localeCompare(b.label, "tr"));
    const rankedNexts = [...nextCounts.values()].sort((a, b) => b.count - a.count || b.degree - a.degree || a.label.localeCompare(b.label, "tr"));

    candidatesByCode.set(kod, { rankedTerms, rankedMajors, rankedNexts });

    // Priority 1: Explicit IETT direction field
    const explicitRaw = getExplicitYon(kod, tuple);
    if (isUsableExplicitIettDirection(explicitRaw, stopName)) {
      const cleaned = cleanDirectionTarget(explicitRaw);
      if (cleaned) {
        byCode.set(kod, { yonHedef: cleaned, yonTip: "target", yonAci, yonKaynak: "iett" });
        continue;
      }
    }

    // Priority 2: Route-sequence consensus (dominant terminus -> next major hub -> terminus -> immediate next stop)
    // Street-named termini/hubs are not recognisable directions: skip to the next candidate.
    const topTerm = rankedTerms.find((c) => !isStreetLikeTarget(c.label));
    const topMajor = rankedMajors.find((c) => !isStreetLikeTarget(c.label));

    let entry = null;
    if (
      topTerm &&
      departingCount > 0 &&
      (departingCount === 1 ||
        topTerm.count / departingCount >= 0.4 ||
        (topTerm.count >= 3 && topTerm.count / departingCount >= 0.35))
    ) {
      entry = { yonHedef: topTerm.label, yonTip: "target", yonAci, yonKaynak: "terminus" };
    } else if (topMajor && departingCount > 0 && topMajor.count / departingCount >= 0.4) {
      entry = { yonHedef: topMajor.label, yonTip: "target", yonAci, yonKaynak: "nextMajor" };
    } else if (topTerm) {
      entry = { yonHedef: topTerm.label, yonTip: "target", yonAci, yonKaynak: "terminus" };
    } else if (yonAci != null) {
      // Priority 3: Compass direction from route geometry. The immediate next stop (topNext) is
      // never a label: users do not recognise a neighbouring stop's name as a direction.
      entry = { yonHedef: compassKeyFromBearing(yonAci), yonTip: "compass", yonAci, yonKaynak: "compass" };
    }

    entry = sanitizeDirection(entry);
    if (entry) byCode.set(kod, entry);
  }

  // 3) Disambiguation pass: ensure nearby (< 250m) same-name stops receive distinct direction labels
  const byName = new Map();
  for (const [rawKod, tuple] of Object.entries(duraklar)) {
    if (!Array.isArray(tuple) || tuple.length < 3) continue;
    const lat = Number(tuple[0]);
    const lon = Number(tuple[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const key = normText(tuple[2]);
    if (!key) continue;
    let group = byName.get(key);
    if (!group) {
      group = [];
      byName.set(key, group);
    }
    group.push({ kod: String(rawKod), lat, lon });
  }

  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const close = group.filter((a) =>
      group.some((b) => b.kod !== a.kod && Core.mesafe(a, b) < 250)
    );
    if (close.length < 2) continue;

    // Group stops that collided onto the same direction label (skipping explicit IETT labels)
    const collisions = new Map();
    for (const item of close) {
      const dir = byCode.get(item.kod);
      if (!dir || dir.yonKaynak === "iett") continue;
      const tKey = `${dir.yonTip}:${normText(dir.yonHedef)}`;
      let list = collisions.get(tKey);
      if (!list) {
        list = [];
        collisions.set(tKey, list);
      }
      list.push(item);
    }

    for (const colliding of collisions.values()) {
      if (colliding.length < 2) continue;
      // Same-name stops that share a label are told apart by their dominant terminus or next
      // major hub when those differ; otherwise by compass. The next stop's name is never shown.
      for (const key of ["rankedTerms", "rankedMajors"]) {
        const labels = colliding.map((c) => candidatesByCode.get(c.kod)?.[key]?.[0]?.label || "");
        if (!labels.every((l) => l && !isStreetLikeTarget(l)) || new Set(labels.map(normText)).size < colliding.length) continue;
        for (let i = 0; i < colliding.length; i++) {
          const existing = byCode.get(colliding[i].kod);
          byCode.set(colliding[i].kod, {
            ...existing,
            yonHedef: labels[i],
            yonTip: "target",
            yonKaynak: key === "rankedTerms" ? "terminus" : "nextMajor",
          });
        }
        break;
      }
      if (new Set(colliding.map((c) => byCode.get(c.kod)?.yonHedef)).size === colliding.length) continue;

      const bearings = colliding.map((c) => byCode.get(c.kod)?.yonAci);
      if (bearings.every((b) => Number.isFinite(b))) {
        const compassKeys = bearings.map(compassKeyFromBearing);
        if (new Set(compassKeys).size >= 2) {
          for (let i = 0; i < colliding.length; i++) {
            const existing = byCode.get(colliding[i].kod);
            byCode.set(colliding[i].kod, {
              ...existing,
              yonHedef: compassKeys[i],
              yonTip: "compass",
              yonKaynak: "compass",
            });
          }
        }
      }
    }
  }

  // 4) Encode compact map and compute coverage stats
  const bySource = { iett: 0, terminus: 0, nextMajor: 0, nextStop: 0, compass: 0, none: 0 };
  let total = 0;
  let resolved = 0;

  for (const [rawKod, tuple] of Object.entries(duraklar)) {
    if (!Array.isArray(tuple) || tuple.length < 3) continue;
    total++;
    const kod = String(rawKod);
    const dir = byCode.get(kod);
    if (dir?.yonHedef) {
      resolved++;
      bySource[dir.yonKaynak] = (bySource[dir.yonKaynak] || 0) + 1;
      const encoded = encodeCompactDirection(dir);
      if (encoded) yonler[kod] = encoded;
    } else {
      bySource.none++;
    }
  }

  const coveragePct = total > 0 ? Math.round((resolved / total) * 10000) / 100 : 0;
  return {
    yonler,
    byCode,
    stats: { total, resolved, coveragePct, bySource },
  };
}

/**
 * Infer platform/direction info for a rail station (Metro, Tram, Funicular, Cable Car).
 * Terminus stations show single outbound direction + bearing; intermediate stations show both termini.
 */
export function inferRailStationDirection(station, lineStations = []) {
  if (!station) return null;
  const sorted = (lineStations || [])
    .filter((s) => s && (s.hatId === station.hatId || (station.hat && s.hat === station.hat)))
    .slice()
    .sort((a, b) => (Number(a.sira) || 0) - (Number(b.sira) || 0));

  if (sorted.length < 2) return null;
  const idx = sorted.findIndex(
    (s) =>
      (station.id != null && s.id === station.id) ||
      normText(s.ad) === normText(station.ad)
  );
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first?.ad || !last?.ad) return null;

  const firstName = String(first.ad).trim();
  const lastName = String(last.ad).trim();

  if (idx === 0) {
    const next = sorted[1];
    return {
      yonHedef: lastName,
      yonTip: "target",
      yonAci: segmentBearing(first, next),
      yonKaynak: "rail",
    };
  }
  if (idx === sorted.length - 1) {
    const prev = sorted[sorted.length - 2];
    return {
      yonHedef: firstName,
      yonTip: "target",
      yonAci: segmentBearing(last, prev),
      yonKaynak: "rail",
    };
  }

  return {
    yonHedef: `${firstName} / ${lastName}`,
    yonTip: "target",
    yonAci: null, // Bidirectional platform: no single-direction arrow
    yonKaynak: "rail",
  };
}

/**
 * Infer platform/direction info for a Marmaray station (Gebze <-> Halkalı).
 */
export function inferMarmarayStationDirection(station, mrStations = []) {
  if (!station) return null;
  const list = Array.isArray(mrStations) ? mrStations : [];
  if (list.length < 2) {
    return {
      yonHedef: "Gebze / Halkalı",
      yonTip: "target",
      yonAci: null,
      yonKaynak: "rail",
    };
  }
  let idx = Number.isInteger(station.idx) ? station.idx : -1;
  if (idx < 0 || !list[idx]) {
    const nAd = normText(station.ad);
    idx = list.findIndex((s) => normText(s.ad) === nAd);
  }
  const first = list[0];
  const last = list[list.length - 1];
  if (idx === 0) {
    return {
      yonHedef: last.ad,
      yonTip: "target",
      yonAci: segmentBearing(first, list[1]),
      yonKaynak: "rail",
    };
  }
  if (idx === list.length - 1) {
    return {
      yonHedef: first.ad,
      yonTip: "target",
      yonAci: segmentBearing(last, list[list.length - 2]),
      yonKaynak: "rail",
    };
  }
  return {
    yonHedef: `${first.ad} / ${last.ad}`,
    yonTip: "target",
    yonAci: null,
    yonKaynak: "rail",
  };
}

/**
 * Infer pier label for a Vapur / maritime stop (e.g. "Kadıköy iskelesi" / "Kadıköy pier").
 */
export function inferFerryPierDirection(pier) {
  if (!pier?.ad) return null;
  const cleaned = cleanPierName(pier.ad);
  if (!cleaned) return null;
  return {
    yonHedef: cleaned,
    yonTip: "pier",
    yonAci: null,
    yonKaynak: "ferry",
  };
}

/**
 * Minibus direction: return explicit direction ONLY if present in data; never fabricate.
 */
export function inferMinibusDirection(stop) {
  const raw = stop?.yonHedef || stop?.yonAdi || stop?.durakYonu;
  if (!raw || !isUsableExplicitIettDirection(raw, stop?.ad)) return null;
  const cleaned = cleanDirectionTarget(raw);
  if (!cleaned) return null;
  return {
    yonHedef: cleaned,
    yonTip: "target",
    yonAci: Number.isFinite(stop?.yonAci) ? Math.round(stop.yonAci) % 360 : null,
    yonKaynak: "minibus",
  };
}

/**
 * Hedef adının sonundaki "Yönü"/"yönü"/"direction" ekini atar: kaynak "Gebze Yönü" verdiğinde
 * "{hedef} yönü" şablonu "Gebze Yönü yönü" üretiyordu.
 */
export function yonHedefTemizle(hedef) {
  return String(hedef || "")
    .replace(/\s+(y[öo]n[üu]|direction)\s*$/iu, "")
    .replace(/\s+Y[ÖO]N[ÜU]\s*$/u, "")
    .trim();
}

/**
 * Format a stop's direction label in the active UI language (TR or EN).
 * Returns "" when no direction is available (e.g. minibus without direction data).
 */
export function formatStopDirection(stop) {
  if (!stop || typeof stop !== "object") return "";
  const hedef = yonHedefTemizle(stop.yonHedef);
  if (!hedef) return "";
  const tip = stop.yonTip || "target";

  if (tip === "pier") {
    return t("direction.pier", { hedef });
  }
  if (tip === "compass") {
    const dirName = t(`direction.compass.${hedef}`);
    if (!dirName || dirName === `direction.compass.${hedef}`) return "";
    return t("direction.compassLabel", { dir: dirName });
  }
  return t("direction.toward", { hedef });
}

/**
 * Format `"Stop Name · Direction"` when direction is available, else `"Stop Name"`.
 */
export function formatStopNameWithDirection(ad, stop) {
  const name = String(ad || stop?.ad || "").trim();
  const dir = formatStopDirection(stop);
  if (!dir) return name;
  return `${name} · ${dir}`;
}
