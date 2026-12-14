/**
 * Faz 6B — Canlı Yolculuk & İniş Alarmı Paneli (Bağımsız UI Modülü)
 *
 * - Rota bacaklarını JourneyEngine / Android JourneyTracker sözleşmesine saf biçimde dönüştürür.
 * - Bridge.startJourney yalnızca görünür kullanıcı eylemiyle çağrılır.
 * - Bridge.onJourneyState, Bridge.getJourneyState ve Bridge.cancelJourney ile güncel durum,
 *   uygulamaya geri dönüş (resume) ve çift başlatma/iptal yarış durumlarını yönetir.
 * - Native Android servisinin ürettiği alarm bildirimini tekrar üretmez (yalnızca durum gösterir).
 */
import { Bridge } from "../core/bridge.js";
import { Core } from "../core/geo.js";
import { getLang as defaultGetLang, hasKey, t } from "../i18n/index.js";
import { iconSvg } from "./icons.js";
import { announcedLiveRegions, muteRepeatedLiveRegions } from "./liveRegions.js";
import { esc as escHtml, raw } from "./html.js";
import { button, chip, lineBadge, skeleton, statusPill } from "./components/index.js";

export const VALID_ALERT_STOPS = Object.freeze([1, 2]);

const TRANSIT_MODES = new Set([
  "otobus",
  "mb",
  "metro",
  "marmaray",
  "tram",
  "fun",
  "tf",
  "vapur",
]);



function normalizeLang(lang) {
  return lang === "en" ? "en" : "tr";
}


/**
 * Resolve a localized journey panel message in TR or EN.
 * @param {string} key
 * @param {Record<string, string|number>} [vars]
 * @param {"tr"|"en"} [lang]
 * @returns {string}
 */
export function getJourneyMessage(key, vars, lang = defaultGetLang()) {
  return t(`journey.${key}`, vars, normalizeLang(lang));
}

/**
 * Translate a native Android or local validation error reason into user-facing text.
 * @param {string|null|undefined} reason
 * @param {"tr"|"en"} [lang]
 * @returns {string}
 */
export function describeJourneyError(reason, lang = defaultGetLang()) {
  const code = normalizeLang(lang);
  if (reason && hasKey(`journey.error.${reason}`)) return t(`journey.error.${reason}`, null, code);
  return t("journey.error.unknown", null, code);
}

/** Bacak türü etiketi (bilinmeyen türler "Toplu Taşıma"). */
function modeLabel(mode, code) {
  return hasKey(`journey.mode.${mode}`) ? t(`journey.mode.${mode}`, null, code) : t("journey.mode.transit", null, code);
}

function isValidCoord(lat, lon) {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  );
}

function toStopObject(raw, fallbackName = null, fallbackId = null) {
  if (!raw || typeof raw !== "object") return null;
  const lat = raw.lat;
  const lon = raw.lon;
  if (!isValidCoord(lat, lon)) return null;
  const rawName = raw.name ?? raw.ad ?? fallbackName;
  const name = rawName != null && String(rawName).trim() ? String(rawName).trim() : null;
  const rawId = raw.id ?? raw.kod ?? raw.istId ?? fallbackId;
  const id = rawId != null && String(rawId).trim() ? String(rawId).trim() : null;
  return { lat, lon, id, name };
}

function extractLegStops(leg) {
  // 1. Pre-normalized or explicit stop arrays (`stops` or `duraklar`)
  const explicit = Array.isArray(leg.stops) ? leg.stops : Array.isArray(leg.duraklar) ? leg.duraklar : null;
  if (explicit) {
    if (explicit.length < 2) return { ok: false, reason: "invalid-leg-stops" };
    const stops = [];
    for (const item of explicit) {
      const s = toStopObject(item);
      if (!s) return { ok: false, reason: "missing-stop-coordinates" };
      stops.push(s);
    }
    return { ok: true, stops, source: "explicit" };
  }

  // 2. Walk leg: start and end endpoints
  if (leg.tur === "yuru" || leg.kind === "walk") {
    const from = toStopObject(leg.from);
    const to = toStopObject(leg.to);
    if (from && to) return { ok: true, stops: [from, to], source: "endpoints" };
    if (Array.isArray(leg.yol) && leg.yol.length >= 2) {
      const first = leg.yol[0];
      const last = leg.yol[leg.yol.length - 1];
      if (Array.isArray(first) && Array.isArray(last) && isValidCoord(first[0], first[1]) && isValidCoord(last[0], last[1])) {
        return {
          ok: true,
          stops: [
            { lat: first[0], lon: first[1], id: null, name: leg.from?.ad ? String(leg.from.ad).trim() : null },
            { lat: last[0], lon: last[1], id: null, name: leg.to?.ad ? String(leg.to.ad).trim() : null },
          ],
          source: "endpoints",
        };
      }
    }
    return { ok: false, reason: "invalid-leg-stops" };
  }

  // 3. Router graph leg (`Plan.duzenle` populates matching `yol` and `durakAdlari`)
  if (Array.isArray(leg.yol) && Array.isArray(leg.durakAdlari) && leg.yol.length >= 2 && leg.yol.length === leg.durakAdlari.length) {
    const stops = [];
    const lastIdx = leg.yol.length - 1;
    for (let idx = 0; idx < leg.yol.length; idx++) {
      const pt = leg.yol[idx];
      if (!Array.isArray(pt) || !isValidCoord(pt[0], pt[1])) {
        return { ok: false, reason: "missing-stop-coordinates" };
      }
      const fallbackId =
        leg.durakKodlari?.[idx] ??
        (idx === 0 ? leg.from?.kod ?? leg.from?.istId ?? null : idx === lastIdx ? leg.to?.kod ?? leg.to?.istId ?? null : null);
      const rawName = leg.durakAdlari[idx] ?? (idx === 0 ? leg.from?.ad : idx === lastIdx ? leg.to?.ad : null);
      stops.push({
        lat: pt[0],
        lon: pt[1],
        id: fallbackId != null && String(fallbackId).trim() ? String(fallbackId).trim() : null,
        name: rawName != null && String(rawName).trim() ? String(rawName).trim() : null,
      });
    }
    return { ok: true, stops, source: "graph-stops" };
  }

  // 4. Transit leg with only `from` and `to`: only safe when there are no intermediate stops
  const declaredStops = Number(leg.durakSayisi);
  const hasIntermediate =
    (Number.isFinite(declaredStops) && declaredStops > 1) ||
    (Array.isArray(leg.araDuraklar) && leg.araDuraklar.length > 0);
  if (hasIntermediate) {
    return { ok: false, reason: "missing-stop-coordinates" };
  }

  const from = toStopObject(leg.from);
  const to = toStopObject(leg.to);
  if (!from || !to) return { ok: false, reason: "missing-stop-coordinates" };
  return { ok: true, stops: [from, to], source: "endpoints" };
}

function graphSegmentMinutes(leg, graph, rawStopCount) {
  if (!graph || leg.i == null || leg.j == null || leg.j <= leg.i) return null;
  let timeline = null;
  if (leg.desen != null && leg.tur !== "vapur") {
    timeline = graph.desenler?.[leg.desen]?.t;
  } else if (leg.sefer != null) {
    timeline = graph.seferler?.[leg.sefer]?.t;
  }
  if (!Array.isArray(timeline) || leg.j >= timeline.length) return null;
  const slice = timeline.slice(leg.i, leg.j + 1);
  if (slice.length !== rawStopCount) return null;
  const segs = [];
  for (let k = 0; k < slice.length - 1; k++) {
    const dt = (slice[k + 1] - slice[k]) * 60_000;
    if (!Number.isFinite(dt) || dt <= 0) return null;
    segs.push(dt);
  }
  return segs;
}

function dedupeAdjacentStops(rawStops, rawSegmentDurationsMs) {
  const stops = [rawStops[0]];
  const hasRawDurations =
    Array.isArray(rawSegmentDurationsMs) &&
    rawSegmentDurationsMs.length === rawStops.length - 1 &&
    rawSegmentDurationsMs.every((ms) => typeof ms === "number" && Number.isFinite(ms) && ms > 0);
  const mergedDurations = hasRawDurations ? [] : null;
  let carriedMs = 0;

  for (let idx = 1; idx < rawStops.length; idx++) {
    const prev = stops[stops.length - 1];
    const curr = rawStops[idx];
    const dist = Core.mesafe(prev, curr);
    if (hasRawDurations) carriedMs += rawSegmentDurationsMs[idx - 1];
    if (Number.isFinite(dist) && dist > 0) {
      stops.push(curr);
      if (hasRawDurations) {
        mergedDurations.push(carriedMs);
        carriedMs = 0;
      }
    } else if (curr.name && !prev.name) {
      stops[stops.length - 1] = { ...prev, name: curr.name, id: prev.id ?? curr.id };
    }
  }

  if (hasRawDurations && carriedMs > 0 && mergedDurations.length > 0) {
    mergedDurations[mergedDurations.length - 1] += carriedMs;
  }

  return { stops, segmentDurationsMs: mergedDurations };
}

function resolveSegmentDurations(leg, stops, graphDurationsMs) {
  const segCount = stops.length - 1;
  if (segCount <= 0) return null;

  // Explicit validated durations
  if (
    Array.isArray(leg.segmentDurationsMs) &&
    leg.segmentDurationsMs.length === segCount &&
    leg.segmentDurationsMs.every((ms) => typeof ms === "number" && Number.isFinite(ms) && ms > 0)
  ) {
    return [...leg.segmentDurationsMs];
  }

  const legDurationMs =
    typeof leg.kalkis === "number" &&
    typeof leg.varis === "number" &&
    Number.isFinite(leg.kalkis) &&
    Number.isFinite(leg.varis) &&
    leg.varis > leg.kalkis
      ? (leg.varis - leg.kalkis) * 60_000
      : null;

  // Graph per-segment durations (optionally scaled to refined leg duration)
  if (
    Array.isArray(graphDurationsMs) &&
    graphDurationsMs.length === segCount &&
    graphDurationsMs.every((ms) => Number.isFinite(ms) && ms > 0)
  ) {
    const sum = graphDurationsMs.reduce((acc, ms) => acc + ms, 0);
    if (legDurationMs && sum > 0) {
      const scale = legDurationMs / sum;
      return graphDurationsMs.map((ms) => ms * scale);
    }
    return graphDurationsMs;
  }

  // Fallback: distribute leg duration proportionally by chord distance
  if (legDurationMs && legDurationMs > 0) {
    const lengths = [];
    let totalLength = 0;
    for (let k = 0; k < segCount; k++) {
      const d = Core.mesafe(stops[k], stops[k + 1]);
      if (!Number.isFinite(d) || d <= 0) return null;
      lengths.push(d);
      totalLength += d;
    }
    if (totalLength > 0) {
      return lengths.map((d) => (legDurationMs * d) / totalLength);
    }
  }

  return null;
}

/**
 * Pure converter from app route model (`route.bacaklar`) to JourneyEngine / Android JourneyTracker legs.
 * Never mutates inputs. Validates all coordinates, distinct consecutive stops, and alertStops.
 *
 * @param {object|null|undefined} route
 * @param {{ graph?: object|null, alertStops?: number }} [options]
 * @returns {{
 *   ok: boolean,
 *   reason: string|null,
 *   legs: Array<{ kind: "transit"|"walk", stops: Array<{lat:number, lon:number, id:string|null, name:string|null}>, segmentDurationsMs?: number[] }>,
 *   alertStops: number,
 *   legMeta: Array<{ kind: "transit"|"walk", mode: string, line: string, color: string|null, fromName: string|null, toName: string|null, stopNames: Array<string|null> }>,
 *   hasTiming: boolean
 * }}
 */
export function convertRouteToJourneyLegs(route, { graph = null, alertStops = 1 } = {}) {
  if (alertStops !== 1 && alertStops !== 2) {
    return { ok: false, reason: "invalid-alert-stops", legs: [], alertStops: 1, legMeta: [], hasTiming: false };
  }
  if (!route || typeof route !== "object") {
    return { ok: false, reason: "missing-route", legs: [], alertStops, legMeta: [], hasTiming: false };
  }
  if (route.gecersiz) {
    return { ok: false, reason: "invalid-route", legs: [], alertStops, legMeta: [], hasTiming: false };
  }

  const rawLegs = Array.isArray(route.bacaklar)
    ? route.bacaklar
    : Array.isArray(route.legs)
    ? route.legs
    : null;
  if (!rawLegs || rawLegs.length === 0) {
    return { ok: false, reason: "missing-route", legs: [], alertStops, legMeta: [], hasTiming: false };
  }

  const legs = [];
  const legMeta = [];
  let hasTiming = false;

  for (const rawLeg of rawLegs) {
    if (!rawLeg || typeof rawLeg !== "object") {
      return { ok: false, reason: "invalid-leg-stops", legs: [], alertStops, legMeta: [], hasTiming: false };
    }

    const isWalk = rawLeg.tur === "yuru" || rawLeg.kind === "walk";
    const isTransit = rawLeg.kind === "transit" || TRANSIT_MODES.has(rawLeg.tur);
    if (!isWalk && !isTransit) {
      return { ok: false, reason: "invalid-leg-stops", legs: [], alertStops, legMeta: [], hasTiming: false };
    }

    const extracted = extractLegStops(rawLeg);
    if (!extracted.ok) {
      return { ok: false, reason: extracted.reason, legs: [], alertStops, legMeta: [], hasTiming: false };
    }

    const rawGraphDurations =
      extracted.source === "graph-stops" ? graphSegmentMinutes(rawLeg, graph, extracted.stops.length) : null;
    const { stops, segmentDurationsMs: graphDurations } = dedupeAdjacentStops(
      extracted.stops,
      rawGraphDurations
    );

    if (stops.length < 2) {
      // Degenerate zero-distance walk transfer at the same coordinates can be omitted safely.
      if (isWalk) continue;
      return { ok: false, reason: "invalid-leg-stops", legs: [], alertStops, legMeta: [], hasTiming: false };
    }

    // Final invariant check matching JourneyEngine / JourneyTracker
    for (let k = 0; k < stops.length - 1; k++) {
      const dist = Core.mesafe(stops[k], stops[k + 1]);
      if (!Number.isFinite(dist) || dist <= 0) {
        return { ok: false, reason: "invalid-leg-stops", legs: [], alertStops, legMeta: [], hasTiming: false };
      }
    }

    const segmentDurationsMs = resolveSegmentDurations(rawLeg, stops, graphDurations);
    const normalizedLeg = {
      kind: isWalk ? "walk" : "transit",
      stops,
    };
    if (segmentDurationsMs) {
      normalizedLeg.segmentDurationsMs = segmentDurationsMs;
      hasTiming = true;
    }

    legs.push(normalizedLeg);
    legMeta.push({
      kind: normalizedLeg.kind,
      mode: rawLeg.tur || normalizedLeg.kind,
      line: typeof rawLeg.hat === "string" ? rawLeg.hat.trim() : "",
      color: typeof rawLeg.renk === "string" && rawLeg.renk.trim() ? rawLeg.renk.trim() : null,
      fromName: stops[0].name,
      toName: stops[stops.length - 1].name,
      stopNames: stops.map((s) => s.name),
    });
  }

  if (legs.length === 0) {
    return { ok: false, reason: "invalid-leg-stops", legs: [], alertStops, legMeta: [], hasTiming: false };
  }

  return { ok: true, reason: null, legs, alertStops, legMeta, hasTiming };
}

function formatDistance(meters) {
  if (typeof meters !== "number" || !Number.isFinite(meters) || meters < 0) return "–";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatGpsAge(ageMs, lang) {
  if (typeof ageMs !== "number" || !Number.isFinite(ageMs) || ageMs < 0) return null;
  const sec = Math.round(ageMs / 1000);
  if (sec < 60) return getJourneyMessage("secAgo", { n: sec }, lang);
  return getJourneyMessage("minAgo", { n: Math.round(sec / 60) }, lang);
}

function formatRemainingStops(count, lang) {
  if (typeof count !== "number" || !Number.isFinite(count) || count < 0) return "–";
  const n = Math.max(0, Math.round(count));
  if (normalizeLang(lang) === "en") {
    return n === 1
      ? getJourneyMessage("remainingStopsOne", { n }, lang)
      : getJourneyMessage("remainingStopsMany", { n }, lang);
  }
  return getJourneyMessage("remainingStopsVal", { n }, lang);
}

/**
 * Bacak içindeki ilerleme yüzdesi: yalnız gerçek veriden (kalan durak / bacağın durak aralığı).
 * Bilinmiyorsa null; çubuk o zaman hiç çizilmez.
 */
function legProgressPct(remainingStops, stopNames) {
  const spans = Array.isArray(stopNames) ? stopNames.length - 1 : 0;
  if (spans < 1 || typeof remainingStops !== "number" || !Number.isFinite(remainingStops) || remainingStops < 0) return null;
  const done = Math.min(1, Math.max(0, 1 - remainingStops / spans));
  return Math.round(done * 100);
}

function resolveAlarmToShow(bridgeState) {
  if (!bridgeState) return null;
  if (bridgeState.alarm && typeof bridgeState.alarm === "object") {
    return bridgeState.alarm;
  }
  const last = bridgeState.lastAlarm;
  if (!last || typeof last !== "object") return null;
  if (bridgeState.status === "completed") return last;
  if (bridgeState.status === "active") {
    const curLeg = bridgeState.progress?.legIndex;
    if (curLeg == null || last.legIndex == null || last.legIndex === curLeg) {
      return last;
    }
  }
  return null;
}

/**
 * Pure view-model builder for the journey panel.
 * @param {object} input
 */
export function createJourneyPanelModel({
  state,
  validation,
  alertStops = 1,
  pendingAction = null,
  hydrated = true,
  legMeta = null,
  localError = null,
  lang = defaultGetLang(),
} = {}) {
  const code = normalizeLang(lang);
  const bridgeState = state || {
    status: "idle",
    reason: null,
    gpsStatus: null,
    gpsAgeMs: null,
    progress: null,
    alarm: null,
    lastAlarm: null,
  };

  const status = pendingAction === "starting" ? "starting" : bridgeState.status || "idle";
  const isUnsupported = bridgeState.status === "unsupported";
  const isActive = bridgeState.status === "active";
  const isStarting = pendingAction === "starting";
  const isCancelling = pendingAction === "cancelling";

  let statusLabel = getJourneyMessage("statusIdle", null, code);
  let statusTone = "muted";
  if (isUnsupported) {
    statusLabel = getJourneyMessage("statusUnsupported", null, code);
    statusTone = "muted";
  } else if (isStarting) {
    statusLabel = getJourneyMessage("statusStarting", null, code);
    statusTone = "info";
  } else if (isActive) {
    statusLabel = getJourneyMessage("statusActive", null, code);
    statusTone = "good";
  } else if (status === "completed") {
    statusLabel = getJourneyMessage("statusCompleted", null, code);
    statusTone = "good";
  } else if (status === "cancelled") {
    statusLabel = getJourneyMessage("statusCancelled", null, code);
    statusTone = "muted";
  } else if (status === "failed") {
    const runtimeStop = bridgeState.reason === "tracking-stopped" || bridgeState.reason === "location-disabled";
    statusLabel = getJourneyMessage(runtimeStop ? "statusStopped" : "statusFailed", null, code);
    statusTone = "error";
  }

  // Progress details when active
  let progressView = null;
  if (isActive && bridgeState.progress) {
    const p = bridgeState.progress;
    const legIndex = Number.isInteger(p.legIndex) ? p.legIndex : 0;
    const meta = Array.isArray(legMeta) ? legMeta[legIndex] || null : null;
    const totalLegs = Array.isArray(legMeta) && legMeta.length > 0 ? legMeta.length : null;
    const legLine = meta && meta.line && meta.mode !== "vapur" ? meta.line : "";
    const legModeText = meta ? modeLabel(meta.mode, code) : modeLabel(p.legKind, code);
    const legModeLabel = legLine ? `${legModeText} ${legLine}` : legModeText;
    const legCounter = totalLegs
      ? getJourneyMessage("legProgress", { current: legIndex + 1, total: totalLegs }, code)
      : getJourneyMessage("legCurrent", { current: legIndex + 1 }, code);

    const ageText = formatGpsAge(bridgeState.gpsAgeMs, code);
    const gpsAgeLabel = ageText ? getJourneyMessage("gpsAge", { age: ageText }, code) : null;

    let sourceBadge;
    let sourceTone;
    let progressNote = "";

    if (p.source === "gps") {
      sourceBadge = getJourneyMessage("gpsLive", null, code);
      sourceTone = "good";
    } else if (p.source === "estimated") {
      sourceBadge = getJourneyMessage("gpsEstimated", null, code);
      sourceTone = "estimated";
      progressNote = getJourneyMessage("estimatedNote", { age: ageText || "–" }, code);
    } else if (bridgeState.gpsStatus === "off-route") {
      sourceBadge = getJourneyMessage("gpsOffRoute", null, code);
      sourceTone = "warn";
      progressNote = getJourneyMessage("offRouteNote", null, code);
    } else if (bridgeState.gpsStatus === "stale") {
      sourceBadge = getJourneyMessage("gpsLost", null, code);
      sourceTone = "warn";
      progressNote = getJourneyMessage("staleNoTimingNote", { age: ageText || "–" }, code);
    } else {
      sourceBadge = getJourneyMessage("gpsWaiting", null, code);
      sourceTone = "info";
      progressNote = getJourneyMessage("waitingFixNote", null, code);
    }

    let confirmedStopText = null;
    if (p.source === "estimated" && Number.isInteger(p.confirmedStopIndex)) {
      const stopName = meta?.stopNames?.[p.confirmedStopIndex];
      confirmedStopText =
        stopName || getJourneyMessage("confirmedStopFallback", { n: p.confirmedStopIndex + 1 }, code);
    }

    progressView = {
      legTitle: `${legCounter} · ${legModeLabel}`,
      legTitleBase: `${legCounter} · ${legModeText}`,
      legLine,
      legColor: meta?.color || null,
      legKind: p.legKind === "walk" ? "walk" : "transit",
      source: p.source || "unavailable",
      sourceBadge,
      sourceTone,
      gpsStatus: bridgeState.gpsStatus || "waiting",
      gpsAgeLabel,
      remainingStopsText: p.remainingStops != null ? formatRemainingStops(p.remainingStops, code) : "–",
      hasRemainingStops: typeof p.remainingStops === "number" && Number.isFinite(p.remainingStops) && p.remainingStops >= 0,
      progressPct: legProgressPct(p.remainingStops, meta?.stopNames),
      remainingDistanceText: p.remainingMeters != null ? formatDistance(p.remainingMeters) : "–",
      nextStopName: p.nextStop?.name || null,
      destinationLabel:
        p.legKind === "walk"
          ? getJourneyMessage("walkTargetLabel", null, code)
          : getJourneyMessage("alightStopLabel", null, code),
      destinationName: p.destination?.name || meta?.toName || getJourneyMessage("unknownStop", null, code),
      confirmedStopText,
      note: progressNote,
    };
  }

  // Yolculuk adımları: her toplu taşıma bacağı için "Bindim" işareti.
  let legSteps = null;
  if (isActive && Array.isArray(legMeta) && legMeta.length) {
    const current = Number.isInteger(bridgeState.progress?.legIndex) ? bridgeState.progress.legIndex : 0;
    const boarded = new Set(Array.isArray(bridgeState.boardedLegs) ? bridgeState.boardedLegs : []);
    legSteps = legMeta
      .map((m, i) => ({ m, i }))
      .filter(({ m }) => m?.kind === "transit")
      .map(({ m, i }) => {
        const line = m.line && m.mode !== "vapur" ? m.line : "";
        const state = i < current ? "done" : boarded.has(i) && i === current ? "boarded" : i === current ? "current" : "pending";
        return {
          legIndex: i,
          line,
          color: m.color || null,
          modeText: modeLabel(m.mode, code),
          fromName: m.fromName || "",
          toName: m.toName || "",
          state,
          canBoard: (state === "current" || state === "pending") && pendingAction === null,
          boarding: pendingAction === "boarding:" + i,
        };
      });
    if (!legSteps.length) legSteps = null;
  }

  // Passive alarm display (native service already posted the system notification)
  const rawAlarm = resolveAlarmToShow(bridgeState);
  let alarmView = null;
  if (rawAlarm) {
    const sourceText =
      rawAlarm.source === "estimated"
        ? getJourneyMessage("alarmSourceEstimated", null, code)
        : getJourneyMessage("alarmSourceGps", null, code);
    const stopName = rawAlarm.destination?.name ? String(rawAlarm.destination.name).trim() : "";
    alarmView = {
      title: getJourneyMessage("alarmTitle", null, code),
      body: stopName
        ? getJourneyMessage("alarmBodyWithStop", { stop: stopName, source: sourceText }, code)
        : getJourneyMessage("alarmBodyGeneric", { source: sourceText }, code),
      source: rawAlarm.source || "gps",
      stopName,
    };
  }

  // Error / status notice
  let notice = null;
  if (isUnsupported) {
    notice = {
      tone: "muted",
      role: "status",
      text: describeJourneyError(bridgeState.reason || "android-journey-unavailable", code),
      reason: bridgeState.reason || "android-journey-unavailable",
    };
  } else if (localError) {
    notice = {
      tone: "error",
      role: "alert",
      text: describeJourneyError(localError, code),
      reason: localError,
    };
  } else if (bridgeState.status === "failed") {
    notice = {
      tone: "error",
      role: "alert",
      text: describeJourneyError(bridgeState.reason, code),
      reason: bridgeState.reason || "unknown",
    };
  } else if (!isActive && !isStarting && validation && !validation.ok) {
    notice = {
      tone: "warn",
      role: "status",
      text: describeJourneyError(validation.reason, code),
      reason: validation.reason,
    };
  } else if (bridgeState.status === "completed") {
    notice = {
      tone: "good",
      role: "status",
      title: getJourneyMessage("completedTitle", null, code),
      text: getJourneyMessage("completedNote", null, code),
      reason: null,
    };
  } else if (bridgeState.status === "cancelled") {
    notice = {
      tone: "muted",
      role: "status",
      text: getJourneyMessage("cancelledNote", null, code),
      reason: null,
    };
  }

  const canConfigure = hydrated && !isUnsupported && !isActive && !isStarting && !isCancelling;
  const canStart = canConfigure && Boolean(validation?.ok);
  const showCancel = isActive || isStarting || isCancelling;
  const canCancel = (isActive || isStarting) && !isCancelling;

  return {
    lang: code,
    hydrated,
    status,
    statusLabel,
    statusTone,
    alertStops: alertStops === 2 ? 2 : 1,
    isUnsupported,
    isActive,
    isStarting,
    isCancelling,
    canConfigure,
    canStart,
    showCancel,
    canCancel,
    progressView,
    legSteps,
    alarmView,
    notice,
  };
}

/** Zil ikonu (FINAL.md: 1.9 px çizgili satır içi SVG). */
const BELL_SVG =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 21a2 2 0 0 0 4 0"/></svg>';

/** Panel durum tonu → ortak statusPill türü ("muted" için nötr .durum-rozet.soluk elle yazılır). */
const TONE_PILL = Object.freeze({ good: "canli", estimated: "eski", warn: "uyari", error: "hata", info: "bilgi" });

function tonePill(tone, text) {
  if (TONE_PILL[tone]) return statusPill({ kind: TONE_PILL[tone], text });
  return `<span class="durum-rozet soluk">${escHtml(text)}</span>`;
}

/**
 * Pure HTML renderer for the journey panel.
 * @param {ReturnType<typeof createJourneyPanelModel>} model
 * @returns {string}
 */
export function renderJourneyPanelHTML(model) {
  const code = model.lang;
  const msg = (key, vars) => getJourneyMessage(key, vars, code);

  // statusPill veri kancası taşımadığı için kancalar boşluksuz bir sarmalayıcıda durur (textContent aynı kalır).
  const badges = [`<span class="jp-badge-slot" data-jp-status-badge>${tonePill(model.statusTone, model.statusLabel)}</span>`];
  if (model.progressView) {
    badges.push(
      `<span class="jp-badge-slot" data-jp-source-badge>${tonePill(model.progressView.sourceTone, model.progressView.sourceBadge)}</span>`
    );
  }

  let bodyHTML = "";

  if (!model.hydrated) {
    bodyHTML += `<div class="jp-loading" role="status" aria-live="polite"><span class="jp-hint">${escHtml(msg("loadingState"))}</span>${skeleton({ cards: 0, rows: 2 })}</div>`;
  } else {
    // Canlı ilerleme: koyu "şimdi" bloğu. Üstte küçük hat rozeti + bacak başlığı, en iri satır
    // iniş durağı, altında "2 durak sonra · 1.3 km" ve (gerçek veriden hesaplanabiliyorsa) ilerleme çubuğu.
    if (model.progressView) {
      const pv = model.progressView;
      const estClass = pv.source === "estimated" ? " jp-progress--estimated" : "";
      const legTitleHTML = pv.legLine
        ? `${lineBadge({ code: pv.legLine, color: pv.legColor })} ${escHtml(pv.legTitleBase)}`
        : `${pv.legKind === "walk" ? iconSvg("walk", 16) : ""}${escHtml(pv.legTitle)}`;
      const stopsHTML = `<span class="jp-metric-value" data-jp-remaining-stops>${escHtml(pv.remainingStopsText)}</span>${
        pv.hasRemainingStops ? ` ${escHtml(msg("stopsAfter"))}` : ""
      }`;
      bodyHTML += `
        <div class="jp-progress${estClass}" data-jp-progress data-source="${escHtml(pv.source)}" data-gps-status="${escHtml(pv.gpsStatus)}">
          <div class="jp-progress-top">
            <span class="jp-leg-title" data-jp-leg-title>${legTitleHTML}</span>
            ${pv.gpsAgeLabel ? `<span class="jp-gps-age" data-jp-gps-age>${escHtml(pv.gpsAgeLabel)}</span>` : ""}
          </div>
          <p class="jp-answer"><span class="jp-answer-pre">${escHtml(pv.destinationLabel)}</span> <span class="jp-answer-stop" data-jp-destination>${escHtml(pv.destinationName)}</span></p>
          <p class="jp-metrics" aria-label="${escHtml(`${msg("remainingStopsLabel")}, ${msg("remainingDistanceLabel")}`)}">
            <span class="jp-metric">${stopsHTML}</span>
            <span class="jp-metric-sep" aria-hidden="true">·</span>
            <span class="jp-metric"><span class="jp-metric-value" data-jp-remaining-distance>${escHtml(pv.remainingDistanceText)}</span></span>
          </p>
          ${pv.progressPct != null ? `<div class="jp-bar" aria-hidden="true"><i style="--jp-pct:${pv.progressPct}%"></i></div>` : ""}
          ${pv.nextStopName || pv.confirmedStopText ? `<div class="jp-stops">
            ${pv.nextStopName ? `<div class="jp-stop-line"><span class="jp-stop-key">${escHtml(msg("nextStopLabel"))}</span><span class="jp-stop-val" data-jp-next-stop>${escHtml(pv.nextStopName)}</span></div>` : ""}
            ${pv.confirmedStopText ? `<div class="jp-stop-line"><span class="jp-stop-key">${escHtml(msg("confirmedStopLabel"))}</span><span class="jp-stop-val" data-jp-confirmed-stop>${escHtml(pv.confirmedStopText)}</span></div>` : ""}
          </div>` : ""}
          ${pv.note ? `<div class="jp-hint" data-jp-progress-note>${escHtml(pv.note)}</div>` : ""}
        </div>`;
    }

    if (model.legSteps) {
      const rows = model.legSteps
        .map((st) => {
          const title = st.line ? `${lineBadge({ code: st.line, color: st.color })} ${escHtml(st.modeText)}` : escHtml(st.modeText);
          let right;
          if (st.state === "done") right = `<span class="jp-step-state jp-step-state--done">${iconSvg("check", 14)} ${escHtml(msg("legDoneLabel"))}</span>`;
          else if (st.state === "boarded") right = `<span class="jp-step-state jp-step-state--boarded">${iconSvg("check", 14)} ${escHtml(msg("boardedLabel"))}</span>`;
          else {
            right = button({
              label: st.boarding ? msg("boardingBtn") : msg("boardBtn"),
              variant: st.state === "current" ? "birincil" : "",
              className: "kucuk jp-board-btn",
              attrs: {
                "data-jp-board": String(st.legIndex),
                "aria-label": msg("boardBtnLabel", { line: st.line || st.modeText }),
                "aria-busy": st.boarding ? "true" : "false",
                disabled: st.canBoard ? null : true,
              },
            });
          }
          return `<li class="jp-step jp-step--${escHtml(st.state)}" data-jp-step="${st.legIndex}">
            <div class="jp-step-main"><div class="jp-step-title">${title}</div>
            <div class="jp-step-route">${escHtml(st.fromName)} → ${escHtml(st.toName)}</div></div>
            <div class="jp-step-side">${right}</div></li>`;
        })
        .join("");
      bodyHTML += `<div class="jp-steps" data-jp-steps>
          <div class="jp-steps-head">${escHtml(msg("stepsTitle"))}</div>
          <ol class="jp-step-list">${rows}</ol>
          <div class="jp-hint">${escHtml(msg("stepsHint"))}</div>
        </div>`;
    }

    if (model.alarmView) {
      bodyHTML += `
        <div class="jp-notice jp-notice--alarm" role="alert" aria-live="assertive" data-jp-alarm>
          ${iconSvg("alert", 16)}
          <div class="jp-notice-body">
            <div class="jp-notice-title">${escHtml(model.alarmView.title)}</div>
            <div>${escHtml(model.alarmView.body)}</div>
          </div>
        </div>`;
    }

    // İniş hatırlatması: "İnmeden önce haber ver" + iki açık seçenek (1 / 2 durak önce).
    if (!model.isUnsupported && !model.isActive) {
      const segment = (value) =>
        chip({
          label: msg(`alertStops${value}`),
          active: model.alertStops === value,
          className: "jp-segment-btn",
          attrs: { "data-jp-alert-stops": String(value), disabled: model.canConfigure ? null : true },
        });
      bodyHTML += `
        <div class="jp-threshold">
          <div class="jp-threshold-row">
            <span class="jp-threshold-icon" aria-hidden="true">${BELL_SVG}</span>
            <span class="jp-threshold-label" id="jp-alert-stops-label">${escHtml(msg("alertStopsLabel"))}</span>
            <div class="jp-segment" role="group" aria-labelledby="jp-alert-stops-label" data-jp-threshold-group>${segment(1)}${segment(2)}</div>
          </div>
          <details class="jp-help" data-jp-alert-help>
            <summary>${escHtml(msg("alertStopsHelp"))}</summary>
            <p class="jp-hint">${escHtml(msg("alertStopsHint"))}</p>
          </details>
        </div>`;
    }

    // Bildirim kutuları elle yazılı kalır: data-jp-notice / data-reason kancaları ve role'e göre
    // değişen aria-live, errorState()/emptyState() ile taşınamıyor.
    if (model.notice) {
      const liveAttr = model.notice.role === "alert" ? "assertive" : "polite";
      const noticeIcon =
        model.notice.tone === "error" || model.notice.tone === "warn"
          ? iconSvg("alert", 16)
          : model.notice.tone === "good"
          ? iconSvg("check", 16)
          : "";
      bodyHTML += `
        <div class="jp-notice jp-notice--${escHtml(model.notice.tone)}" role="${escHtml(model.notice.role)}" aria-live="${liveAttr}" data-jp-notice data-reason="${escHtml(model.notice.reason || "")}">
          ${noticeIcon}
          <div class="jp-notice-body">
            ${model.notice.title ? `<div class="jp-notice-title">${escHtml(model.notice.title)}</div>` : ""}
            <div>${escHtml(model.notice.text)}</div>
          </div>
        </div>`;
    }

    if (!model.isUnsupported) {
      const actionLabel = (icon, text) => raw(`${iconSvg(icon, 16)} <span>${escHtml(text)}</span>`);
      bodyHTML += `<div class="jp-actions">`;
      if (!model.isActive) {
        bodyHTML += button({
          label: actionLabel("konum", model.isStarting ? msg("startingBtn") : msg("startBtn")),
          variant: "birincil",
          className: "jp-btn",
          attrs: {
            "data-jp-action": "start",
            "aria-busy": model.isStarting ? "true" : "false",
            disabled: model.canStart ? null : true,
          },
        });
      }
      if (model.showCancel) {
        bodyHTML += button({
          label: actionLabel("close", model.isCancelling ? msg("cancellingBtn") : msg("cancelBtn")),
          variant: "tehlike",
          className: "jp-btn",
          attrs: {
            "data-jp-action": "cancel",
            "aria-busy": model.isCancelling ? "true" : "false",
            disabled: model.canCancel ? null : true,
          },
        });
      }
      bodyHTML += `</div>`;
    }
  }

  return `
    <section class="jp-panel" data-journey-panel data-status="${escHtml(model.status)}" aria-label="${escHtml(msg("regionLabel"))}">
      <div class="jp-header">
        <h3 class="jp-title">${iconSvg("rota", 16)} <span>${escHtml(msg("title"))}</span></h3>
        <div class="jp-badges">${badges.join("")}</div>
      </div>
      ${bodyHTML}
    </section>`;
}

const DEFAULT_IDLE_STATE = Object.freeze({
  status: "idle",
  reason: null,
  gpsStatus: null,
  gpsAgeMs: null,
  progress: null,
  alarm: null,
  lastAlarm: null,
});

function normalizeBridgeState(raw) {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_IDLE_STATE };
  }
  return {
    journeyId: raw.journeyId ?? null,
    status: typeof raw.status === "string" ? raw.status : "idle",
    reason: raw.reason ?? null,
    gpsStatus: raw.gpsStatus ?? null,
    gpsAgeMs: raw.gpsAgeMs ?? null,
    progress: raw.progress ?? null,
    alarm: raw.alarm ?? null,
    lastAlarm: raw.lastAlarm ?? null,
    boardedLegs: Array.isArray(raw.boardedLegs) ? raw.boardedLegs.filter(Number.isInteger) : [],
  };
}

/**
 * Create a standalone, mountable Live Journey panel controller ready to be plugged into routeView.
 *
 * Bridge.startJourney is ONLY called in response to a visible user activation (click / Enter / Space)
 * on the Start button. Native alarms are never duplicated in JS.
 *
 * @param {object} [options]
 * @param {Element|null} [options.container]
 * @param {object|null} [options.route]
 * @param {object|null} [options.graph]
 * @param {1|2} [options.alertStops=1]
 * @param {object} [options.bridge=Bridge]
 * @param {() => string} [options.getLang]
 * @param {string|null} [options.lang]
 * @param {(state: object, model: object) => void} [options.onStateChange]
 * @param {Document|null} [options.document]
 * @param {Window|null} [options.window]
 * @param {object|null} [options.appPlugin]
 */
export function createJourneyPanel(options = {}) {
  const bridge = options.bridge || Bridge;
  const readLang = typeof options.getLang === "function" ? options.getLang : defaultGetLang;
  const doc = options.document !== undefined ? options.document : typeof document !== "undefined" ? document : null;
  const win = options.window !== undefined ? options.window : typeof window !== "undefined" ? window : null;
  const onStateChange = typeof options.onStateChange === "function" ? options.onStateChange : null;

  let explicitLang = options.lang === "en" || options.lang === "tr" ? options.lang : null;
  let container = null;
  let route = options.route ?? null;
  let graph = options.graph ?? null;
  let alertStops = options.alertStops === 2 ? 2 : 1;
  let validation = convertRouteToJourneyLegs(route, { graph, alertStops });

  let bridgeState = { ...DEFAULT_IDLE_STATE };
  let activeLegMeta = null;
  let localError = null;
  let hydrated = false;
  let pendingAction = null; // null | "starting" | "cancelling"
  let inFlightCancel = null;
  let inFlightSync = null;

  let eventSeq = 0;
  let opSeq = 0;
  let destroyed = false;
  let subscribed = false;

  let journeyListenerHandle = null;
  let appListenerHandle = null;

  const currentLang = () => normalizeLang(explicitLang || readLang());

  function captureFocusDescriptor() {
    const active = doc?.activeElement;
    if (!active || !container || !isDescendant(active, container)) return null;
    if (active.hasAttribute?.("data-jp-alert-stops")) {
      return { kind: "alertStops", value: active.getAttribute("data-jp-alert-stops") };
    }
    if (active.hasAttribute?.("data-jp-action")) {
      return { kind: "action", value: active.getAttribute("data-jp-action") };
    }
    if (active.tagName === "SUMMARY" && active.parentNode?.hasAttribute?.("data-jp-alert-help")) {
      return { kind: "help" };
    }
    return null;
  }

  function isDescendant(node, root) {
    let cur = node;
    while (cur) {
      if (cur === root) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  function restoreFocus(descriptor) {
    if (!descriptor || !container || typeof container.querySelector !== "function") return;
    let target = null;
    if (descriptor.kind === "alertStops") {
      target = container.querySelector(`[data-jp-alert-stops="${descriptor.value}"]`);
    } else if (descriptor.kind === "help") {
      target = container.querySelector("[data-jp-alert-help] > summary");
    } else if (descriptor.kind === "action") {
      target = container.querySelector(`[data-jp-action="${descriptor.value}"]`);
      if (!target || target.disabled) {
        const fallbackAction = descriptor.value === "start" ? "cancel" : "start";
        target = container.querySelector(`[data-jp-action="${fallbackAction}"]`);
      }
    }
    if (target && !target.disabled && typeof target.focus === "function") {
      target.focus();
    }
  }

  function buildModel() {
    return createJourneyPanelModel({
      state: bridgeState,
      validation,
      alertStops,
      pendingAction,
      hydrated,
      legMeta: activeLegMeta,
      localError,
      lang: currentLang(),
    });
  }

  function render() {
    if (destroyed) return null;
    const model = buildModel();
    if (container) {
      const focusDesc = captureFocusDescriptor();
      // Yeniden çizim <details> yardımını kapatmasın: açık durumu taşı.
      const helpOpen = container.querySelector?.("[data-jp-alert-help]")?.open === true;
      // Her konum güncellemesinde baştan çizilir: aynı bildirim/alarm tekrar okunmasın.
      const announced = announcedLiveRegions(container);
      container.innerHTML = renderJourneyPanelHTML(model);
      muteRepeatedLiveRegions(container, announced);
      if (helpOpen) {
        const help = container.querySelector?.("[data-jp-alert-help]");
        if (help) help.open = true;
      }
      restoreFocus(focusDesc);
    }
    if (onStateChange) {
      try {
        onStateChange(bridgeState, model);
      } catch {
        // isolate observer errors
      }
    }
    return model;
  }

  function applyBridgeState(nextRaw, { keepActiveLegMeta = true } = {}) {
    const next = normalizeBridgeState(nextRaw);
    bridgeState = next;
    localError = null;
    if (next.status !== "active" && !keepActiveLegMeta) {
      activeLegMeta = null;
    }
    if (next.status === "idle" || next.status === "unsupported" || next.status === "cancelled" || next.status === "failed") {
      activeLegMeta = null;
    }
    render();
  }

  function handleLiveStateEvent(rawState) {
    if (destroyed) return;
    eventSeq++;
    const next = normalizeBridgeState(rawState);
    if (pendingAction === "starting" && (next.status === "active" || next.status === "failed" || next.status === "cancelled" || next.status === "completed")) {
      pendingAction = null;
    }
    if (pendingAction === "cancelling" && next.status !== "active") {
      pendingAction = null;
    }
    hydrated = true;
    applyBridgeState(next, { keepActiveLegMeta: next.status === "active" || next.status === "completed" });
  }

  async function syncState({ force = false } = {}) {
    if (destroyed) return bridgeState;
    if (!force && pendingAction !== null) return bridgeState;
    if (inFlightSync) return inFlightSync;

    const seqAtStart = eventSeq;
    const opAtStart = opSeq;

    inFlightSync = (async () => {
      try {
        const res = await bridge.getJourneyState();
        if (destroyed) return bridgeState;
        hydrated = true;
        // Never overwrite newer live events or in-flight user actions with a stale snapshot.
        if (eventSeq === seqAtStart && opSeq === opAtStart && pendingAction === null) {
          const next = normalizeBridgeState(res);
          if (next.status === "active" && activeLegMeta && bridgeState.journeyId != null && next.journeyId != null && bridgeState.journeyId !== next.journeyId) {
            activeLegMeta = null;
          }
          applyBridgeState(next, { keepActiveLegMeta: next.status === "active" || next.status === "completed" });
        } else {
          render();
        }
        return bridgeState;
      } catch {
        if (destroyed) return bridgeState;
        hydrated = true;
        render();
        return bridgeState;
      } finally {
        inFlightSync = null;
      }
    })();

    return inFlightSync;
  }

  async function handleStartUserAction(triggerEl) {
    if (destroyed || !hydrated) return;
    if (pendingAction !== null) return;
    if (bridgeState.status === "active" || bridgeState.status === "unsupported") return;
    if (triggerEl && (triggerEl.disabled || triggerEl.isConnected === false)) return;

    // Must only start when the page/app is visible in foreground.
    if (doc?.visibilityState === "hidden") {
      localError = "foreground-required";
      render();
      return;
    }

    validation = convertRouteToJourneyLegs(route, { graph, alertStops });
    if (!validation.ok) {
      localError = validation.reason;
      render();
      return;
    }

    const myOp = ++opSeq;
    const seqBeforeStart = eventSeq;
    const legsToStart = validation.legs;
    const metaForSession = validation.legMeta;
    const stopsCount = validation.alertStops;

    localError = null;
    pendingAction = "starting";
    activeLegMeta = metaForSession;
    render();

    try {
      const res = await bridge.startJourney({ legs: legsToStart, alertStops: stopsCount });
      if (destroyed) return;

      // Another operation (e.g. user clicked Cancel while start was pending) superseded this start.
      if (opSeq !== myOp) return;

      pendingAction = null;
      const next = normalizeBridgeState(res);

      // If live onJourneyState events arrived while startJourney was settling, preserve newer active/terminal
      // live events instead of overwriting with the initial start snapshot, while never swallowing failures.
      if (eventSeq > seqBeforeStart) {
        if (next.status === "failed" || next.status === "unsupported") {
          if (next.reason === "journey-already-active") {
            if (bridgeState.status !== "active") {
              await syncState({ force: true });
            } else {
              render();
            }
            return;
          }
          if (bridgeState.status !== "active") {
            activeLegMeta = null;
            applyBridgeState(next, { keepActiveLegMeta: false });
            return;
          }
        }
        render();
        return;
      }

      if (next.status === "failed" && next.reason === "journey-already-active") {
        activeLegMeta = null;
        applyBridgeState(next, { keepActiveLegMeta: false });
        await syncState({ force: true });
        return;
      }

      if (next.status !== "active") {
        activeLegMeta = null;
      }
      applyBridgeState(next, { keepActiveLegMeta: next.status === "active" });
    } catch {
      if (destroyed || opSeq !== myOp) return;
      pendingAction = null;
      activeLegMeta = null;
      applyBridgeState(
        { ...DEFAULT_IDLE_STATE, status: "failed", reason: "tracking-unavailable" },
        { keepActiveLegMeta: false }
      );
    }
  }

  async function handleCancelUserAction(triggerEl) {
    if (destroyed) return inFlightCancel;
    if (triggerEl && triggerEl.disabled) return inFlightCancel;
    if (inFlightCancel) return inFlightCancel;
    if (bridgeState.status !== "active" && pendingAction !== "starting") return null;

    const myOp = ++opSeq;
    const seqBeforeCancel = eventSeq;
    pendingAction = "cancelling";
    localError = null;
    render();

    inFlightCancel = (async () => {
      try {
        const res = await bridge.cancelJourney();
        if (destroyed) return null;
        if (opSeq !== myOp) return bridgeState;
        pendingAction = null;
        const next = normalizeBridgeState(res);
        // If a live event already delivered a terminal state (e.g. completed or cancelled), preserve it if newer.
        if (eventSeq > seqBeforeCancel && bridgeState.status !== "active") {
          render();
          return bridgeState;
        }
        applyBridgeState(next, { keepActiveLegMeta: next.status === "completed" });
        return bridgeState;
      } catch {
        if (destroyed) return null;
        if (opSeq === myOp) {
          pendingAction = null;
          render();
          await syncState({ force: true });
        }
        return bridgeState;
      } finally {
        inFlightCancel = null;
      }
    })();

    return inFlightCancel;
  }

  /** Kullanıcı bir toplu taşıma bacağına bindiğini işaretler (Android takibi o bacağa geçer). */
  async function handleBoardUserAction(triggerEl) {
    if (destroyed || pendingAction !== null || bridgeState.status !== "active") return;
    if (triggerEl?.disabled) return;
    const legIndex = Number(triggerEl?.getAttribute?.("data-jp-board"));
    if (!Number.isInteger(legIndex) || typeof bridge.boardJourneyLeg !== "function") return;
    pendingAction = "boarding:" + legIndex;
    localError = null;
    render();
    try {
      const res = await bridge.boardJourneyLeg(legIndex);
      if (destroyed) return;
      pendingAction = null;
      const next = normalizeBridgeState(res);
      if (next.status === "failed" && next.reason === "invalid-leg") {
        localError = "invalid-leg";
        render();
        return;
      }
      applyBridgeState(next, { keepActiveLegMeta: true });
    } catch {
      if (destroyed) return;
      pendingAction = null;
      localError = "invalid-leg";
      render();
    }
  }

  function handleSelectAlertStops(value) {
    if (destroyed) return;
    if (pendingAction !== null || bridgeState.status === "active" || bridgeState.status === "unsupported") return;
    const parsed = Number(value);
    if (parsed !== 1 && parsed !== 2) return;
    if (alertStops === parsed) return;
    alertStops = parsed;
    localError = null;
    validation = convertRouteToJourneyLegs(route, { graph, alertStops });
    render();
  }

  function onContainerClick(event) {
    if (destroyed) return;
    const target = event?.target;
    if (!target || typeof target.closest !== "function") return;

    const stopBtn = target.closest("[data-jp-alert-stops]");
    if (stopBtn && isDescendant(stopBtn, container)) {
      handleSelectAlertStops(stopBtn.getAttribute("data-jp-alert-stops"));
      return;
    }

    const boardBtn = target.closest("[data-jp-board]");
    if (boardBtn && isDescendant(boardBtn, container)) {
      void handleBoardUserAction(boardBtn);
      return;
    }

    const actionBtn = target.closest("[data-jp-action]");
    if (!actionBtn || !isDescendant(actionBtn, container)) return;
    const action = actionBtn.getAttribute("data-jp-action");
    if (action === "start") {
      void handleStartUserAction(actionBtn);
    } else if (action === "cancel") {
      void handleCancelUserAction(actionBtn);
    }
  }

  function onContainerKeydown(event) {
    if (destroyed || !event) return;
    const target = event.target;
    if (!target || typeof target.closest !== "function") return;

    const stopBtn = target.closest("[data-jp-alert-stops]");
    if (stopBtn && isDescendant(stopBtn, container)) {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "Home" || event.key === "End") {
        event.preventDefault?.();
        const nextVal =
          event.key === "Home"
            ? 1
            : event.key === "End"
            ? 2
            : stopBtn.getAttribute("data-jp-alert-stops") === "1"
            ? 2
            : 1;
        handleSelectAlertStops(nextVal);
        const nextEl = container?.querySelector?.(`[data-jp-alert-stops="${nextVal}"]`);
        nextEl?.focus?.();
        return;
      }
      if ((event.key === "Enter" || event.key === " ") && !event.repeat) {
        event.preventDefault?.();
        handleSelectAlertStops(stopBtn.getAttribute("data-jp-alert-stops"));
        return;
      }
    }

    const actionBtn = target.closest("[data-jp-action]");
    if (actionBtn && isDescendant(actionBtn, container) && (event.key === "Enter" || event.key === " ") && !event.repeat) {
      event.preventDefault?.();
      const action = actionBtn.getAttribute("data-jp-action");
      if (action === "start") {
        void handleStartUserAction(actionBtn);
      } else if (action === "cancel") {
        void handleCancelUserAction(actionBtn);
      }
    }
  }

  function onVisibilityChange() {
    if (destroyed) return;
    if (doc?.visibilityState === "visible") {
      void syncState();
    }
  }

  function onWindowFocus() {
    if (destroyed) return;
    if (doc?.visibilityState !== "hidden") {
      void syncState();
    }
  }

  function attachContainerListeners(el) {
    el.addEventListener("click", onContainerClick);
    el.addEventListener("keydown", onContainerKeydown);
  }

  function detachContainerListeners(el) {
    el?.removeEventListener?.("click", onContainerClick);
    el?.removeEventListener?.("keydown", onContainerKeydown);
  }

  async function ensureSubscriptions() {
    if (subscribed || destroyed) return;
    subscribed = true;

    doc?.addEventListener?.("visibilitychange", onVisibilityChange);
    win?.addEventListener?.("focus", onWindowFocus);

    const appPlugin = options.appPlugin ?? win?.Capacitor?.Plugins?.App ?? null;
    const bridgeSubPromise = Promise.resolve()
      .then(() => bridge.onJourneyState(handleLiveStateEvent))
      .then((handle) => {
        if (destroyed) {
          void handle?.remove?.();
          return;
        }
        journeyListenerHandle = handle || null;
      })
      .catch(() => {});

    const appSubPromise =
      appPlugin && typeof appPlugin.addListener === "function"
        ? Promise.resolve()
            .then(() =>
              appPlugin.addListener("appStateChange", (info) => {
                if (!destroyed && info?.isActive) {
                  void syncState();
                }
              })
            )
            .then((handle) => {
              if (destroyed) {
                void handle?.remove?.();
                return;
              }
              appListenerHandle = handle || null;
            })
            .catch(() => {})
        : Promise.resolve();

    await Promise.all([bridgeSubPromise, appSubPromise]);
  }

  async function mount(el) {
    if (destroyed) return null;
    const nextContainer = el || null;
    if (container !== nextContainer) {
      detachContainerListeners(container);
      container = nextContainer;
      if (container) {
        attachContainerListeners(container);
      }
    }
    render();
    await ensureSubscriptions();
    if (destroyed) return null;
    await syncState();
    return buildModel();
  }

  function unmount() {
    detachContainerListeners(container);
    container = null;
  }

  function setRoute(nextRoute, { graph: nextGraph = graph } = {}) {
    if (destroyed) return;
    route = nextRoute ?? null;
    graph = nextGraph ?? null;
    localError = null;
    validation = convertRouteToJourneyLegs(route, { graph, alertStops });
    render();
  }

  function setAlertStops(nextStops) {
    handleSelectAlertStops(nextStops);
  }

  function setLang(nextLang) {
    if (destroyed) return;
    explicitLang = nextLang === "en" || nextLang === "tr" ? nextLang : null;
    render();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;

    detachContainerListeners(container);
    if (container) {
      container.innerHTML = "";
      container = null;
    }

    doc?.removeEventListener?.("visibilitychange", onVisibilityChange);
    win?.removeEventListener?.("focus", onWindowFocus);

    const jHandle = journeyListenerHandle;
    journeyListenerHandle = null;
    void jHandle?.remove?.();

    const aHandle = appListenerHandle;
    appListenerHandle = null;
    void aHandle?.remove?.();
  }

  const controller = {
    mount,
    unmount,
    setRoute,
    setAlertStops,
    setLang,
    refresh: () => syncState(),
    render,
    getState: () => ({
      bridgeState: { ...bridgeState },
      validation,
      alertStops,
      pendingAction,
      hydrated,
      destroyed,
    }),
    destroy,
  };

  if (options.container) {
    controller.ready = mount(options.container);
  }

  return controller;
}
