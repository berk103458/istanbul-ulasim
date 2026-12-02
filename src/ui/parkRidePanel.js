/**
 * İstanbul Ulaşım — Faz 6C Park Et Devam Et (Park & Ride) Pilot Öneri Bileşeni
 *
 * Sözleşme:
 * - Veri çekirdeği: src/core/parkRide.js (buildParkRideCandidates, PARK_RIDE_MAX_AGE_MS)
 * - Yalnızca doğrulanmış 2 M7 otopark-istasyon eşleşmesini (3401, 3404) pilot olarak sunar.
 * - Doluluk ölçümünün taze / eski / bilinmiyor durumunu tesisin açık / kapalı / bilinmiyor
 *   bilgisinden ayrı gösterir.
 * - Uçtan uca süre, teyitsiz yürüyüş süresi ve basamaksız erişim iddiası üretmez.
 * - Ortak i18n, CSS, harita, rota ekranı ve uygulama kabuğuna dokunmaz;
 *   bağımsız bağlanabilir saf HTML + etkileşimli denetleyici sağlar.
 */
import { buildParkRideCandidates, PARK_RIDE_MAX_AGE_MS } from "../core/parkRide.js";
import pilotData from "../data/parkRidePilot.json" with { type: "json" };
import { getLang, t } from "../i18n/index.js";
import { iconSvg } from "./icons.js";
import { esc as escHtml, html, raw } from "./html.js";
import { button, chip, emptyState, errorState, lineBadge, skeleton, statusPill } from "./components/index.js";

const ISTANBUL_OFFSET_MS = 3 * 60 * 60_000;
const M7_LINE_COLOR = "#ef3e96";

export const PARK_RIDE_FILTERS = Object.freeze(["all", "available"]);

export const PARK_RIDE_PILOT_META = Object.freeze({
  verifiedOn: pilotData.verifiedOn,
  maxAgeMs: PARK_RIDE_MAX_AGE_MS,
  parkIds: Object.freeze(pilotData.parks.map((p) => p.parkId)),
  sources: Object.freeze({ ...pilotData.sources }),
});

const PILOT_EN_WALK_NOTES = Object.freeze({
  3401: "İSPARK reports direct metro access. Metro İstanbul documents an escalator between the two levels. Live operational status of the connection is unknown.",
  3404: "İSPARK reports direct metro access. Metro İstanbul lists the Galeri Caddesi entrance as Entrance 3. The exact entrance number from the parking garage is unverified.",
});

const PILOT_EN_WALK_ENDPOINTS = Object.freeze({
  3401: {
    from: "Giyimkent-Tekstilkent P&R garage level",
    to: "Giyimkent-Tekstilkent M7 west turnstile level",
  },
  3404: {
    from: "Yenimahalle P&R garage, Galeri Caddesi",
    to: "Yenimahalle M7 station entrance",
  },
});

export { PARK_RIDE_STRINGS } from "../i18n/parkRide.js";


export function resolveParkRideLang(lang) {
  if (lang === "en" || lang === "tr") return lang;
  return getLang() === "en" ? "en" : "tr";
}

export function tParkRide(key, vars, lang) {
  return t(key, vars, resolveParkRideLang(lang));
}

function parseJsonPayload(payload) {
  if (typeof payload === "string") {
    try {
      return JSON.parse(payload);
    } catch {
      return null;
    }
  }
  return payload;
}

/**
 * Normalize a raw İSPARK Park list response into raw row objects.
 * Never coerces missing/null numeric fields into synthetic zeros.
 */
export function normalizeParkListPayload(payload) {
  const parsed = parseJsonPayload(payload);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((row) => row && typeof row === "object" && !Array.isArray(row));
}

/**
 * Normalize a raw İSPARK ParkDetay response (1-element array or object) into raw rows.
 * Preserves raw capacity, emptyCapacity, workHours and updateDate for parkRide.js validation.
 */
export function normalizeParkDetailPayload(payload) {
  const parsed = parseJsonPayload(payload);
  if (Array.isArray(parsed)) {
    return parsed.filter((row) => row && typeof row === "object" && !Array.isArray(row));
  }
  if (parsed && typeof parsed === "object") {
    return [parsed];
  }
  return [];
}

/**
 * Fetch the İSPARK Park list and per-park ParkDetay payloads for the curated pilot.
 * Preserves exact listFetchedAtMs only when the Park list succeeds; never fabricates timestamps.
 *
 * @param {{
 *   fetchText: (url: string) => Promise<string|object>,
 *   fetchList?: (url: string) => Promise<{payload: string|object, fetchedAtMs?: number}>,
 *   parkListUrl?: string,
 *   detailUrls?: Array<{ parkId: number, url: string }>,
 *   now?: () => number,
 * }} opts
 */
export async function fetchParkRidePilotFeed({
  fetchText,
  fetchList = async (url) => ({ payload: await fetchText(url), fetchedAtMs: now() }),
  parkListUrl = pilotData.sources.parkList,
  detailUrls = pilotData.parks.map((p) => ({ parkId: p.parkId, url: p.detailSource })),
  now = () => Date.now(),
} = {}) {
  if (typeof fetchText !== "function") {
    throw new TypeError("fetchText function is required");
  }

  const errors = [];
  let parkRows = [];
  let listFetchedAtMs;

  const [listOutcome, ...detailOutcomes] = await Promise.allSettled([
    fetchList(parkListUrl),
    ...detailUrls.map(({ url }) => fetchText(url)),
  ]);

  if (listOutcome.status === "fulfilled") {
    const { payload, fetchedAtMs } = listOutcome.value;
    const parsed = parseJsonPayload(payload);
    if (Array.isArray(parsed)) {
      parkRows = normalizeParkListPayload(parsed);
      if (Number.isFinite(fetchedAtMs)) listFetchedAtMs = fetchedAtMs;
    } else {
      errors.push({ source: "parkList", message: "Invalid Park list payload" });
    }
  } else {
    errors.push({
      source: "parkList",
      message: listOutcome.reason?.message || String(listOutcome.reason || "Park list fetch failed"),
    });
  }

  const detailRows = [];
  detailOutcomes.forEach((outcome, index) => {
    const target = detailUrls[index];
    if (outcome.status === "fulfilled") {
      const rows = normalizeParkDetailPayload(outcome.value);
      if (rows.length) {
        detailRows.push(...rows);
      } else {
        errors.push({
          source: `parkDetail:${target.parkId}`,
          message: "Empty or invalid ParkDetay payload",
        });
      }
    } else {
      errors.push({
        source: `parkDetail:${target.parkId}`,
        message: outcome.reason?.message || String(outcome.reason || "ParkDetay fetch failed"),
      });
    }
  });

  return { parkRows, detailRows, listFetchedAtMs, errors };
}

function uniqueRowsByParkId(rows) {
  const byId = new Map();
  if (!Array.isArray(rows)) return byId;
  for (const row of rows) {
    if (!Number.isSafeInteger(row?.parkID) || row.parkID <= 0) continue;
    byId.set(row.parkID, byId.has(row.parkID) ? null : row);
  }
  return byId;
}

function withinWorkHours(workHours, nowMs) {
  if (workHours === "24 Saat") return true;
  if (typeof workHours !== "string") return false;
  const match = /^([01]\d|2[0-3]):([0-5]\d)\s*-\s*([01]\d|2[0-3]):([0-5]\d)$/.exec(workHours);
  if (!match) return false;
  const [startHour, startMinute, endHour, endMinute] = match.slice(1).map(Number);
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  const local = new Date(nowMs + ISTANBUL_OFFSET_MS);
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  return start <= end ? minute >= start && minute < end : minute >= start || minute < end;
}

function deriveFacilityStatus(candidate, listRow, detailRow, listIsRecent, nowMs) {
  if (candidate.availability === "closed") return "closed";
  if (listIsRecent && listRow?.isOpen === 0) return "closed";
  if (candidate.availability === "available" || candidate.availability === "full") return "open";
  if (listIsRecent && listRow?.isOpen === 1) {
    const listHoursOk = withinWorkHours(listRow.workHours, nowMs);
    const detailHoursOk =
      !detailRow || detailRow.workHours == null || withinWorkHours(detailRow.workHours, nowMs);
    if (listHoursOk && detailHoursOk) return "open";
    return "unknown";
  }
  if (
    candidate.facilityStatus === "open" ||
    candidate.facilityStatus === "closed" ||
    candidate.facilityStatus === "unknown"
  ) {
    return candidate.facilityStatus;
  }
  return "unknown";
}

function hasListDetailCountMismatch(candidate, listRow, listIsRecent) {
  if (!listIsRecent || !listRow || candidate.occupancy?.status !== "fresh") return false;
  if (listRow.isOpen !== 1) return false;
  return (
    listRow.capacity !== candidate.occupancy.capacity ||
    listRow.emptyCapacity !== candidate.occupancy.emptySpaces
  );
}

function formatIstanbulHHMM(isoString) {
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return "";
  const local = new Date(ms + ISTANBUL_OFFSET_MS);
  const hh = String(local.getUTCHours()).padStart(2, "0");
  const mm = String(local.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function formatOccupancyAge(ageMs, lang) {
  if (!Number.isFinite(ageMs) || ageMs < 0) return "";
  if (ageMs < 60_000) {
    return tParkRide("pr.ageSec", { n: Math.round(ageMs / 1000) }, lang);
  }
  if (ageMs > PARK_RIDE_MAX_AGE_MS && ageMs < PARK_RIDE_MAX_AGE_MS + 60_000) {
    return tParkRide("pr.ageOverMax", null, lang);
  }
  const totalMin = Math.floor(ageMs / 60_000);
  if (totalMin < 60) {
    return tParkRide("pr.ageMin", { n: totalMin }, lang);
  }
  const hours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (remMin === 0 || hours >= 6) {
    return tParkRide("pr.ageHour", { n: hours }, lang);
  }
  return tParkRide("pr.ageHourMin", { h: hours, m: remMin }, lang);
}

function formatStraightLineDistance(meters) {
  if (!Number.isFinite(meters) || meters < 0) return "";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatWorkHours(workHours, lang) {
  if (typeof workHours !== "string" || !workHours.trim()) return "";
  if (workHours === "24 Saat") return tParkRide("pr.hours24", null, lang);
  return workHours.trim();
}

function localizeWalk(parkId, walk, lang) {
  const safeWalk = walk && typeof walk === "object" ? walk : {};
  const activeLang = resolveParkRideLang(lang);
  const enEndpoints = PILOT_EN_WALK_ENDPOINTS[parkId];
  const from = activeLang === "en" && enEndpoints ? enEndpoints.from : safeWalk.from || "";
  const to = activeLang === "en" && enEndpoints ? enEndpoints.to : safeWalk.to || "";
  const note =
    activeLang === "en" && PILOT_EN_WALK_NOTES[parkId] && safeWalk.note
      ? PILOT_EN_WALK_NOTES[parkId]
      : safeWalk.note || "";

  // Strictly preserve null/unverified fields — never fabricate duration or step-free claims.
  const durationSeconds =
    Number.isFinite(safeWalk.durationSeconds) && safeWalk.durationSeconds > 0
      ? safeWalk.durationSeconds
      : null;
  const stepFree = typeof safeWalk.stepFree === "boolean" ? safeWalk.stepFree : null;

  return {
    from,
    to,
    note,
    durationSeconds,
    stepFree,
    sources: Array.isArray(safeWalk.sources) ? safeWalk.sources.slice() : [],
  };
}

/**
 * Build a pure UI view-model from raw İSPARK feeds (via buildParkRideCandidates) or precomputed candidates.
 */
export function buildParkRidePanelModel({
  parkRows = [],
  detailRows = [],
  listFetchedAtMs,
  candidates,
  origin,
  nowMs = Date.now(),
  filter = "all",
  selectedParkId = null,
  expandedParkIds = [],
  loading = false,
  error = "",
  feedErrors = [],
  lang,
} = {}) {
  const activeLang = resolveParkRideLang(lang);
  const activeFilter = PARK_RIDE_FILTERS.includes(filter) ? filter : "all";
  const expandedSet = new Set(Array.isArray(expandedParkIds) ? expandedParkIds : []);

  const rawCandidates = Array.isArray(candidates)
    ? candidates
    : buildParkRideCandidates({ parkRows, detailRows, listFetchedAtMs, origin, nowMs });

  const listById = uniqueRowsByParkId(parkRows);
  const detailById = uniqueRowsByParkId(detailRows);
  const listIsRecent =
    Number.isFinite(listFetchedAtMs) &&
    Number.isFinite(nowMs) &&
    listFetchedAtMs <= nowMs &&
    nowMs - listFetchedAtMs <= PARK_RIDE_MAX_AGE_MS;

  const items = rawCandidates.map((candidate) => {
    const listRow = listById.get(candidate.parkId) ?? null;
    const detailRow = detailById.get(candidate.parkId) ?? null;
    const occupancy = candidate.occupancy && typeof candidate.occupancy === "object"
      ? candidate.occupancy
      : { status: "unknown" };
    const occupancyStatus =
      occupancy.status === "fresh" || occupancy.status === "stale" ? occupancy.status : "unknown";
    const facilityStatus = deriveFacilityStatus(candidate, listRow, detailRow, listIsRecent, nowMs);
    const mismatch = hasListDetailCountMismatch(candidate, listRow, listIsRecent);
    const rawHours = (listIsRecent && listRow?.workHours) || detailRow?.workHours || "";
    const workHoursLabel = formatWorkHours(rawHours, activeLang);

    const measuredAgeLabel =
      occupancyStatus !== "unknown" ? formatOccupancyAge(occupancy.ageMs, activeLang) : "";
    const measuredTimeLabel =
      occupancyStatus !== "unknown" ? formatIstanbulHHMM(occupancy.observedAt) : "";
    const measuredAtText =
      measuredAgeLabel && measuredTimeLabel
        ? tParkRide("pr.measuredAt", { age: measuredAgeLabel, time: measuredTimeLabel }, activeLang)
        : measuredAgeLabel || "";

    let occupancyDetailText;
    if (occupancyStatus === "unknown") {
      occupancyDetailText = tParkRide("pr.spacesUnknown", null, activeLang);
    } else if (occupancyStatus === "stale") {
      occupancyDetailText = tParkRide(
        "pr.spacesStale",
        { empty: occupancy.emptySpaces, cap: occupancy.capacity },
        activeLang
      );
    } else if (candidate.availability === "available") {
      occupancyDetailText = tParkRide(
        "pr.spacesAvailable",
        { empty: occupancy.emptySpaces, cap: occupancy.capacity },
        activeLang
      );
    } else if (candidate.availability === "full") {
      occupancyDetailText = tParkRide("pr.spacesFull", { cap: occupancy.capacity }, activeLang);
    } else if (facilityStatus === "closed") {
      occupancyDetailText = tParkRide(
        "pr.spacesClosedReading",
        { empty: occupancy.emptySpaces, cap: occupancy.capacity },
        activeLang
      );
    } else if (mismatch) {
      occupancyDetailText = tParkRide(
        "pr.spacesMismatch",
        { empty: occupancy.emptySpaces, cap: occupancy.capacity },
        activeLang
      );
    } else {
      occupancyDetailText = tParkRide(
        "pr.spacesUnconfirmed",
        { empty: occupancy.emptySpaces, cap: occupancy.capacity },
        activeLang
      );
    }

    const walk = localizeWalk(candidate.parkId, candidate.walk, activeLang);
    const straightLineText =
      Number.isFinite(candidate.straightLineMeters) && candidate.straightLineMeters >= 0
        ? tParkRide(
            "pr.straightLine",
            { dist: formatStraightLineDistance(candidate.straightLineMeters) },
            activeLang
          )
        : "";

    return {
      parkId: candidate.parkId,
      name: candidate.name,
      location: candidate.location,
      detailSource: candidate.detailSource,
      station: candidate.station,
      availability: candidate.availability,
      facilityStatus,
      facilityLabel: tParkRide(`pr.facility.${facilityStatus}`, null, activeLang),
      facilityHint:
        facilityStatus === "unknown"
          ? tParkRide("pr.facilityUnconfirmedHint", null, activeLang)
          : workHoursLabel
          ? tParkRide("pr.hours", { hours: workHoursLabel }, activeLang)
          : "",
      occupancyStatus,
      occupancyBadgeLabel: tParkRide(`pr.occupancy.${occupancyStatus}`, null, activeLang),
      occupancyDetailText,
      measuredAtText,
      occupancy,
      mismatch,
      straightLineMeters: candidate.straightLineMeters ?? null,
      straightLineText,
      walk,
      selected: selectedParkId === candidate.parkId,
      expanded: expandedSet.has(candidate.parkId),
      raw: candidate,
    };
  });

  const availableCount = items.filter((item) => item.availability === "available").length;
  const visibleItems =
    activeFilter === "available"
      ? items.filter((item) => item.availability === "available")
      : items;

  return {
    lang: activeLang,
    filter: activeFilter,
    loading: Boolean(loading),
    error: error ? String(error) : "",
    feedErrors: Array.isArray(feedErrors) ? feedErrors.slice() : [],
    totalCount: items.length,
    availableCount,
    items,
    visibleItems,
    isEmpty: !loading && visibleItems.length === 0,
    isFilteredEmpty: !loading && activeFilter === "available" && items.length > 0 && visibleItems.length === 0,
    verifiedOn: pilotData.verifiedOn,
    maxAgeMinutes: Math.round(PARK_RIDE_MAX_AGE_MS / 60_000),
  };
}

function facilityBadgeClass(status) {
  if (status === "open") return "durum-rozet iyi";
  if (status === "closed") return "durum-rozet hata";
  return "durum-rozet soluk";
}

function occupancyBadgeClass(status) {
  if (status === "fresh") return "durum-rozet iyi";
  if (status === "stale") return "durum-rozet eski";
  return "durum-rozet soluk";
}

function cardModifierClass(item) {
  const classes = ["pr-card"];
  if (item.selected) classes.push("pr-card-selected");
  if (item.facilityStatus === "closed") classes.push("pr-card-closed");
  else if (item.occupancyStatus === "stale") classes.push("pr-card-stale");
  else if (item.occupancyStatus === "unknown" || item.facilityStatus === "unknown") {
    classes.push("pr-card-uncertain");
  }
  return classes.join(" ");
}

/**
 * Render a single Park & Ride pilot candidate card.
 */
export function renderParkRideCardHTML(item, { lang, idPrefix = "pr" } = {}) {
  const activeLang = resolveParkRideLang(lang);
  const lineCode = item.station?.lineCode || "M7";
  const stationName = item.station?.name || "";
  const detailsId = `${idPrefix}-details-${item.parkId}`;
  const isAvailable = item.availability === "available";
  const isClosed = item.facilityStatus === "closed";

  const walkTimeValue =
    item.walk.durationSeconds != null
      ? tParkRide("pr.walkTimeVerified", { n: Math.max(1, Math.round(item.walk.durationSeconds / 60)) }, activeLang)
      : tParkRide("pr.walkTimeUnverified", null, activeLang);

  const stepFreeValue =
    item.walk.stepFree === true
      ? tParkRide("pr.stepFreeYes", null, activeLang)
      : item.walk.stepFree === false
      ? tParkRide("pr.stepFreeNo", null, activeLang)
      : tParkRide("pr.stepFreeUnverified", null, activeLang);

  const icon = (name, size) => raw(iconSvg(name, size));
  const stationBtnLabel = item.selected
    ? tParkRide("pr.selectStationSelected", { line: lineCode }, activeLang)
    : tParkRide("pr.selectStation", { line: lineCode }, activeLang);

  return `
    <article
      class="${cardModifierClass(item)}"
      role="listitem"
      data-pr-park-id="${escHtml(item.parkId)}"
      data-pr-availability="${escHtml(item.availability)}"
      data-pr-facility="${escHtml(item.facilityStatus)}"
      data-pr-occupancy="${escHtml(item.occupancyStatus)}"
    >
      <div class="pr-card-head">
        <div class="pr-card-title-wrap">
          <div class="pr-card-station-row">
            ${lineBadge({ code: lineCode, color: M7_LINE_COLOR, icon: icon("metro", 13), className: "pr-line-badge" })}
            <span class="pr-station-name">${escHtml(tParkRide("pr.stationPairing", { line: lineCode, station: stationName }, activeLang))}</span>
          </div>
          <h4 class="pr-park-name">${iconSvg("ispark", 15)} <span>${escHtml(item.name)}</span></h4>
        </div>
        ${
          item.straightLineText
            ? `<span class="pr-distance-pill" title="${escHtml(tParkRide("pr.straightLineHint", null, activeLang))}">${escHtml(item.straightLineText)}</span>`
            : ""
        }
      </div>

      <div class="pr-status-grid">
        <div class="pr-status-block" data-pr-facility-block>
          <span class="pr-status-label">${escHtml(tParkRide("pr.facilityLabel", null, activeLang))}</span>
          <div class="pr-status-value-row">
            <span class="${facilityBadgeClass(item.facilityStatus)}" data-pr-facility-badge="${escHtml(item.facilityStatus)}">${escHtml(item.facilityLabel)}</span>
            ${item.facilityHint ? `<span class="pr-status-meta">${escHtml(item.facilityHint)}</span>` : ""}
          </div>
        </div>

        <div class="pr-status-block" data-pr-occupancy-block>
          <span class="pr-status-label">${escHtml(tParkRide("pr.occupancyLabel", null, activeLang))}</span>
          <div class="pr-status-value-row">
            <span class="${occupancyBadgeClass(item.occupancyStatus)}" data-pr-occupancy-badge="${escHtml(item.occupancyStatus)}">${escHtml(item.occupancyBadgeLabel)}</span>
            <span class="pr-occupancy-reading" data-pr-occupancy-detail>${escHtml(item.occupancyDetailText)}</span>
          </div>
          ${item.measuredAtText ? `<div class="pr-measured-at" data-pr-measured-at>${iconSvg("clock", 12)} <span>${escHtml(item.measuredAtText)}</span></div>` : ""}
        </div>
      </div>

      <div class="pr-transfer-box">
        <div class="pr-transfer-path">
          <span class="pr-transfer-label">${escHtml(tParkRide("pr.transferHeading", null, activeLang))}:</span>
          <span>${escHtml(item.walk.from)} → ${escHtml(item.walk.to)}</span>
        </div>
        <div class="pr-disclosure-row">
          <span class="pr-disclosure-item" data-pr-walk-time="${item.walk.durationSeconds == null ? "unverified" : "verified"}">
            ${escHtml(tParkRide("pr.walkTimeLabel", null, activeLang))}: <strong>${escHtml(walkTimeValue)}</strong>
          </span>
          <span class="pr-disclosure-item" data-pr-step-free="${item.walk.stepFree == null ? "unverified" : String(item.walk.stepFree)}">
            ${escHtml(tParkRide("pr.stepFreeLabel", null, activeLang))}: <strong>${escHtml(stepFreeValue)}</strong>
          </span>
        </div>
      </div>

      <div class="pr-actions">
${button({
          label: html`${icon("rota", 14)} ${stationBtnLabel}`,
          size: "kucuk",
          variant: isAvailable || item.selected ? "birincil" : undefined,
          attrs: {
            "data-pr-select-station": item.parkId,
            "aria-pressed": item.selected ? "true" : "false",
            "data-pr-closed-warning": isClosed ? "true" : null,
          },
        })}
        ${button({
          label: html`${icon("ispark", 14)} ${tParkRide("pr.selectPark", null, activeLang)}`,
          size: "kucuk",
          attrs: { "data-pr-focus-park": item.parkId },
        })}
        ${button({
          label: tParkRide(item.expanded ? "pr.detailsHide" : "pr.detailsShow", null, activeLang),
          size: "kucuk",
          className: "hayalet pr-detail-toggle",
          attrs: {
            "data-pr-toggle-details": item.parkId,
            "aria-expanded": item.expanded ? "true" : "false",
            "aria-controls": detailsId,
          },
        })}
      </div>

      <div id="${escHtml(detailsId)}" class="pr-details" data-pr-details="${escHtml(item.parkId)}"${item.expanded ? "" : " hidden"}>
        ${item.walk.note ? `<p class="pr-details-note">${escHtml(item.walk.note)}</p>` : ""}
        <div class="pr-details-sources">
          <span class="pr-details-sources-label">${escHtml(tParkRide("pr.sourcesLabel", null, activeLang))}:</span>
          <span>${escHtml(tParkRide("pr.sourceParkDetay", { id: item.parkId }, activeLang))} · ${escHtml(tParkRide("pr.sourceMetro", { line: lineCode, id: item.station?.stationId ?? "?" }, activeLang))}</span>
        </div>
      </div>
    </article>`;
}

/**
 * Render the complete standalone Park & Ride pilot suggestion panel HTML.
 */
export function renderParkRidePanelHTML(input = {}, opts = {}) {
  const model =
    input && Array.isArray(input.visibleItems) && typeof input.totalCount === "number"
      ? input
      : buildParkRidePanelModel(input);
  const lang = model.lang;
  const idPrefix = opts.idPrefix || "pr";
  const showRefresh = Boolean(opts.showRefresh);
  const liveMessage = opts.liveMessage || "";
  const titleId = `${idPrefix}-panel-title`;

  const refreshButton = () =>
    button({
      label: html`${raw(iconSvg("refresh", 14))} ${tParkRide("pr.refresh", null, lang)}`,
      size: "kucuk",
      attrs: { "data-pr-refresh": true, "aria-label": tParkRide("pr.refreshAria", null, lang) },
    });
  const emptyMessage = (titleKey, bodyKey) =>
    html`<p class="pr-empty-title">${tParkRide(titleKey, null, lang)}</p><p class="pr-empty-body">${tParkRide(bodyKey, null, lang)}</p>`;

  // Akış tümüyle başarısızsa (liste de boşsa) "veri yok" yerine ortak hata durumu gösterilir;
  // kartlar görünürken hata ve kısmi kaynak uyarısı satır içi bildirim olarak kalır.
  const errorText = model.error ? tParkRide("pr.feedError", { msg: model.error }, lang) : "";
  const errorAsState = Boolean(model.error) && !model.loading && model.totalCount === 0;

  let noticeHtml = "";
  if (model.error && !errorAsState) {
    noticeHtml = `<div class="pr-notice hata" role="alert">${iconSvg("alert", 15)} <span>${escHtml(errorText)}</span></div>`;
  } else if (!model.error && model.feedErrors.length > 0) {
    const failed = model.feedErrors.map((e) => e.source).join(", ");
    noticeHtml = `<div class="pr-notice uyari" role="status">${iconSvg("alert", 15)} <span>${escHtml(tParkRide("pr.feedPartialWarn", { failed }, lang))}</span></div>`;
  }

  // emptyState()/skeleton() kanca ve role taşımadığı için data-pr-empty / role="status" sarmalayıcıda durur.
  let bodyHtml = "";
  if (model.loading) {
    bodyHtml = `<div class="pr-loading" role="status"><span class="pr-loading-text">${escHtml(tParkRide("pr.loading", null, lang))}</span>${skeleton({ cards: 2 })}</div>`;
  } else if (errorAsState) {
    bodyHtml = `<div class="pr-state" data-pr-error>${errorState({ message: errorText, actions: showRefresh ? [refreshButton()] : null })}</div>`;
  } else if (model.isFilteredEmpty) {
    bodyHtml = `<div class="pr-state" role="status" data-pr-empty="filtered">${emptyState({
      message: emptyMessage("pr.emptyFilteredTitle", "pr.emptyFilteredBody"),
      actions: [button({ label: tParkRide("pr.showAll", null, lang), size: "kucuk", attrs: { "data-pr-reset-filter": true } })],
    })}</div>`;
  } else if (model.isEmpty) {
    bodyHtml = `<div class="pr-state" role="status" data-pr-empty="none">${emptyState({
      message: emptyMessage("pr.emptyNoneTitle", "pr.emptyNoneBody"),
    })}</div>`;
  } else {
    bodyHtml = `
      <div class="pr-list" role="list" aria-label="${escHtml(tParkRide("pr.listAria", null, lang))}">
        ${model.visibleItems.map((item) => renderParkRideCardHTML(item, { lang, idPrefix })).join("")}
      </div>`;
  }

  const filterChip = (value, labelKey, n) =>
    chip({ label: tParkRide(labelKey, { n }, lang), active: model.filter === value, attrs: { "data-pr-filter": value } });

  return `
    <section class="pr-panel kart" data-park-ride-panel data-pr-lang="${escHtml(lang)}" aria-labelledby="${escHtml(titleId)}">
      <div class="pr-header">
        <div class="pr-header-main">
          <h3 id="${escHtml(titleId)}" class="pr-title">${iconSvg("ispark", 17)} <span>${escHtml(tParkRide("pr.title", null, lang))}</span></h3>
          ${statusPill({ kind: "bilgi", text: tParkRide("pr.pilotBadge", { n: model.totalCount }, lang) })}
        </div>
        ${showRefresh ? refreshButton() : ""}
      </div>

      <p class="pr-scope-note">${escHtml(tParkRide("pr.scopeNote", null, lang))}</p>

      <div class="cip-satir pr-filter-bar" role="group" aria-label="${escHtml(tParkRide("pr.filterAria", null, lang))}">
        ${filterChip("all", "pr.filterAll", model.totalCount)}
        ${filterChip("available", "pr.filterAvailable", model.availableCount)}
      </div>

      ${noticeHtml}
      ${bodyHtml}

      <div class="pr-footer">
        ${escHtml(tParkRide("pr.footer", { date: model.verifiedOn, maxMin: model.maxAgeMinutes }, lang))}
      </div>
      <div class="pr-live-region" role="status" aria-live="polite" data-pr-live-region>${escHtml(liveMessage)}</div>
    </section>`;
}

function buildStationPlace(item) {
  return {
    ad: item.station.name,
    alt: `${item.station.lineCode} · ${item.name}`,
    lat: item.station.location.lat,
    lon: item.station.location.lon,
    provider: item.station.provider,
    lineId: item.station.lineId,
    lineCode: item.station.lineCode,
    stationId: item.station.stationId,
    parkId: item.parkId,
  };
}

function buildParkPlace(item) {
  return {
    ad: item.name,
    alt: `${item.station.lineCode} ${item.station.name}`,
    lat: item.location.lat,
    lon: item.location.lon,
    parkId: item.parkId,
  };
}

/**
 * Create a standalone, route-screen-ready interactive Park & Ride panel controller.
 */
export function createParkRidePanel({
  container = null,
  initialState = {},
  idPrefix = "pr",
  onSelectStation,
  onSelectPark,
  onRefresh,
  onStateChange,
} = {}) {
  let state = {
    parkRows: [],
    detailRows: [],
    listFetchedAtMs: undefined,
    candidates: undefined,
    origin: null,
    nowMs: undefined,
    filter: "all",
    selectedParkId: null,
    expandedParkIds: [],
    loading: false,
    error: "",
    feedErrors: [],
    lang: undefined,
    ...initialState,
  };

  let lastModel = null;
  let liveMessage = "";
  let boundRoot = null;

  function findItem(parkId) {
    const id = Number(parkId);
    return (lastModel?.items || []).find((item) => item.parkId === id) || null;
  }

  function render(patch, { focusSelector } = {}) {
    if (patch && typeof patch === "object") {
      state = { ...state, ...patch };
    }
    const modelInput = {
      ...state,
      nowMs: state.nowMs ?? Date.now(),
    };
    lastModel = buildParkRidePanelModel(modelInput);
    const html = renderParkRidePanelHTML(lastModel, {
      idPrefix,
      showRefresh: typeof onRefresh === "function",
      liveMessage,
    });
    if (boundRoot) {
      const focused = boundRoot.ownerDocument?.activeElement;
      const action = boundRoot.contains?.(focused) && [...focused.attributes]
        .find(({ name }) => name.startsWith("data-pr-"));
      const selector = focusSelector || (action
        ? `[${action.name}="${CSS.escape(action.value)}"]`
        : null);
      boundRoot.innerHTML = html;
      if (selector) boundRoot.querySelector(selector)?.focus?.();
    }
    if (typeof onStateChange === "function") {
      onStateChange({ state: getState(), model: lastModel });
    }
    return { html, model: lastModel };
  }

  function getState() {
    return {
      ...state,
      expandedParkIds: Array.isArray(state.expandedParkIds) ? state.expandedParkIds.slice() : [],
    };
  }

  function setFilter(nextFilter, { restoreFocus = false } = {}) {
    const filter = PARK_RIDE_FILTERS.includes(nextFilter) ? nextFilter : "all";
    state = { ...state, filter };
    const preview = buildParkRidePanelModel({ ...state, nowMs: state.nowMs ?? Date.now() });
    liveMessage = tParkRide("pr.statusFilterChanged", { count: preview.visibleItems.length }, preview.lang);
    return render(null, {
      focusSelector: restoreFocus ? `[data-pr-filter="${filter}"]` : null,
    });
  }

  function toggleDetails(parkId, { restoreFocus = false } = {}) {
    const id = Number(parkId);
    if (!Number.isSafeInteger(id)) return { html: "", model: lastModel };
    const set = new Set(state.expandedParkIds || []);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    state = { ...state, expandedParkIds: [...set] };
    return render(null, {
      focusSelector: restoreFocus ? `[data-pr-toggle-details="${id}"]` : null,
    });
  }

  function selectStation(parkId, { restoreFocus = false } = {}) {
    if (!lastModel) render();
    const item = findItem(parkId);
    if (!item) return null;
    state = { ...state, selectedParkId: item.parkId };
    liveMessage = tParkRide(
      "pr.statusStationSelected",
      { station: item.station.name, line: item.station.lineCode },
      lastModel.lang
    );
    render(null, {
      focusSelector: restoreFocus ? `[data-pr-select-station="${item.parkId}"]` : null,
    });
    const place = buildStationPlace(item);
    if (typeof onSelectStation === "function") {
      onSelectStation(place, item);
    }
    return { place, item };
  }

  function selectPark(parkId) {
    if (!lastModel) render();
    const item = findItem(parkId);
    if (!item) return null;
    liveMessage = tParkRide("pr.statusParkSelected", { park: item.name }, lastModel.lang);
    const liveEl = boundRoot?.querySelector?.("[data-pr-live-region]");
    if (liveEl) liveEl.textContent = liveMessage;
    const place = buildParkPlace(item);
    if (typeof onSelectPark === "function") {
      onSelectPark(place, item);
    }
    return { place, item };
  }

  async function loadFromFeed(feedOptions) {
    render({ loading: true, error: "", feedErrors: [] });
    try {
      const feed = await fetchParkRidePilotFeed(feedOptions);
      return render({
        loading: false,
        candidates: undefined,
        parkRows: feed.parkRows,
        detailRows: feed.detailRows,
        listFetchedAtMs: feed.listFetchedAtMs,
        feedErrors: feed.errors,
        error: "",
      });
    } catch (err) {
      return render({
        loading: false,
        parkRows: [],
        detailRows: [],
        listFetchedAtMs: undefined,
        error: err?.message || String(err),
      });
    }
  }

  function handleActionElement(el, fromKeyboard = false) {
    if (!el || typeof el.closest !== "function") return false;

    const filterBtn = el.closest("[data-pr-filter]");
    if (filterBtn) {
      setFilter(filterBtn.getAttribute("data-pr-filter"), { restoreFocus: fromKeyboard });
      return true;
    }

    const resetBtn = el.closest("[data-pr-reset-filter]");
    if (resetBtn) {
      setFilter("all", { restoreFocus: true });
      return true;
    }

    const toggleBtn = el.closest("[data-pr-toggle-details]");
    if (toggleBtn) {
      toggleDetails(toggleBtn.getAttribute("data-pr-toggle-details"), { restoreFocus: fromKeyboard });
      return true;
    }

    const stationBtn = el.closest("[data-pr-select-station]");
    if (stationBtn) {
      selectStation(stationBtn.getAttribute("data-pr-select-station"), { restoreFocus: fromKeyboard });
      return true;
    }

    const parkBtn = el.closest("[data-pr-focus-park]");
    if (parkBtn) {
      selectPark(parkBtn.getAttribute("data-pr-focus-park"));
      return true;
    }

    const refreshBtn = el.closest("[data-pr-refresh]");
    if (refreshBtn && typeof onRefresh === "function") {
      onRefresh();
      return true;
    }

    return false;
  }

  function onClick(e) {
    handleActionElement(e.target, false);
  }

  function onKeyDown(e) {
    const target = e.target;
    if (!target || typeof target.closest !== "function") return;

    // Arrow/Home/End navigation across filter chips
    const filterBtn = target.closest("[data-pr-filter]");
    if (filterBtn && boundRoot) {
      const chips = [...boundRoot.querySelectorAll("[data-pr-filter]")];
      const idx = chips.indexOf(filterBtn);
      if (idx >= 0 && ["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) {
        e.preventDefault?.();
        let nextIdx = idx;
        if (e.key === "ArrowRight") nextIdx = (idx + 1) % chips.length;
        else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + chips.length) % chips.length;
        else if (e.key === "Home") nextIdx = 0;
        else if (e.key === "End") nextIdx = chips.length - 1;
        chips[nextIdx]?.focus?.();
        return;
      }
    }

    // Escape collapses an open transfer details disclosure and restores focus to its toggle
    if (e.key === "Escape") {
      const detailsBox = target.closest("[data-pr-details]");
      const toggleBtn = target.closest("[data-pr-toggle-details]");
      const parkId =
        detailsBox?.getAttribute("data-pr-details") ||
        (toggleBtn?.getAttribute("aria-expanded") === "true"
          ? toggleBtn.getAttribute("data-pr-toggle-details")
          : null);
      if (parkId != null) {
        e.preventDefault?.();
        toggleDetails(parkId, { restoreFocus: true });
        return;
      }
    }

    // Explicit Enter / Space handling for keyboard activation (consistent across browsers & Node DOM tests)
    if (e.key === "Enter" || e.key === " ") {
      const actionEl = target.closest(
        "[data-pr-filter], [data-pr-reset-filter], [data-pr-toggle-details], [data-pr-select-station], [data-pr-focus-park], [data-pr-refresh]"
      );
      if (actionEl) {
        e.preventDefault?.();
        handleActionElement(actionEl, true);
      }
    }
  }

  function bind(rootEl) {
    destroy();
    if (!rootEl) return;
    boundRoot = rootEl;
    boundRoot.addEventListener("click", onClick);
    boundRoot.addEventListener("keydown", onKeyDown);
  }

  function destroy() {
    if (!boundRoot) return;
    boundRoot.removeEventListener?.("click", onClick);
    boundRoot.removeEventListener?.("keydown", onKeyDown);
    boundRoot = null;
  }

  if (container) {
    bind(container);
  }

  return {
    render,
    getState,
    setFilter,
    toggleDetails,
    selectStation,
    selectPark,
    loadFromFeed,
    bind,
    destroy,
  };
}
