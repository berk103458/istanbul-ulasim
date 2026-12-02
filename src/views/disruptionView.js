import { hizmetGunu } from "../core/time.js";
import { FERRY_CANCELLATIONS_URL, loadDisruptions } from "../engines/disruptionEngine.js";
import { getNightService, NIGHT_SERVICE_LINES } from "../engines/nightService.js";
import { getLang, t } from "../i18n/index.js";
import { esc } from "../ui/html.js";
import { button, chip, emptyState, lineBadge, statusPill } from "../ui/components/index.js";
import { iconSvg } from "../ui/icons.js";

const SOURCES = ["iett", "metro", "tkm"];
const FILTERS = ["all", ...SOURCES];
const NO_RESULTS = { items: [], sources: {} };
// Önem sırası: iptal/kesinti önce, genel duyuru sonda.
const KIND_ORDER = ["cancellation", "interruption", "reroute", "delay", "traffic", "advisory"];
const KIND_PILL = { cancellation: "hata", interruption: "hata", reroute: "uyari", delay: "uyari", traffic: "uyari" };
const kindRank = (kind) => {
  const i = KIND_ORDER.indexOf(kind);
  return i < 0 ? KIND_ORDER.length : i;
};
const severityOf = (kind) => (KIND_PILL[kind] === "hata" ? "high" : KIND_PILL[kind] === "uyari" ? "medium" : "low");

function text(key, vars) {
  return esc(t(`disruption.${key}`, vars));
}

function officialLink(id, url, label) {
  return `<a class="disruption-link" data-disruption-link="${id}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function renderNotice({ lineCode, title, message, kind }) {
  const heading = title === message || title === lineCode ? "" : title;
  return `<li class="disruption-card" data-disruption-kind="${esc(kind)}" data-severity="${severityOf(kind)}">
    <p class="disruption-meta">
      ${lineCode ? lineBadge({ code: lineCode }) : ""}
      ${statusPill({ kind: KIND_PILL[kind] || "bilgi", text: t(`disruption.kind.${kind}`) })}
    </p>
    ${heading ? `<h4>${esc(heading)}</h4>` : ""}
    <p>${esc(message)}</p>
  </li>`;
}

function renderFilters(items, filter) {
  if (!items.length) return "";
  const count = (id) => (id === "all" ? items.length : items.filter((item) => item.source === id).length);
  return `<div class="cip-satir disruption-filters" role="group" aria-label="${text("filterAria")}">${FILTERS.map((id) =>
    chip({
      label: `${t(`disruption.filter.${id}`)} (${count(id)})`,
      active: filter === id,
      attrs: { "data-disruption-filter": id },
    })).join("")}</div>`;
}

function renderResults(result, filter) {
  if (!result) return `<p data-disruption-status>${text("loading")}</p>`;
  const { items, sources } = result;
  const failed = SOURCES.filter((source) => sources[source] !== "ok");
  const names = new Intl.ListFormat(getLang()).format(failed.map((source) => t(`disruption.source.${source}`)));
  const status = failed.length === SOURCES.length
    ? text("unavailable")
    : failed.length
      ? [text("partial", { sources: names }), items.length ? "" : text("availableEmpty")].join(" ").trim()
      : items.length ? text("count", { count: items.length }) : text("empty");
  const shown = SOURCES.filter((source) => filter === "all" || filter === source);
  const groups = shown.map((source) => {
    const notices = items
      .filter((item) => item.source === source)
      .map((item, index) => ({ item, index }))
      .sort((a, b) => kindRank(a.item.kind) - kindRank(b.item.kind) || a.index - b.index)
      .map(({ item }) => item);
    if (!notices.length) return "";
    return `<div class="disruption-source" data-disruption-source="${source}">
        <h3>${text(`source.${source}`)}</h3>
        <ul class="disruption-list">${notices.map(renderNotice).join("")}</ul>
      </div>`;
  }).join("");
  const noMatch = items.length && !groups
    ? emptyState({
        message: t("disruption.filterEmpty"),
        actions: [button({ label: t("disruption.showAll"), size: "kucuk", attrs: { "data-disruption-filter": "all" } })],
      })
    : "";
  return `<p class="disruption-status${failed.length ? " disruption-warning" : ""}" data-disruption-status>${status}</p>
    ${renderFilters(items, filter)}
    ${groups}${noMatch}`;
}

function renderNightService(at) {
  // Match the 06:00 Istanbul service-day boundary used by getNightService.
  const day = hizmetGunu(at, 6 * 60);
  if (!day) return "";
  const dateLabel = new Intl.DateTimeFormat(getLang(), {
    dateStyle: "full", timeZone: "UTC",
  }).format(new Date(`${day.tarih}T00:00:00Z`));
  const rules = (operator) => NIGHT_SERVICE_LINES[operator]
    .map((line) => ({ line, rule: getNightService(operator, line, at) }))
    .filter(({ rule }) => rule);
  const metro = rules("metro");
  const buses = rules("iett");
  const ferries = rules("sehirhatlari");
  const excluded = metro.flatMap(({ rule }) => rule.excludedStations);
  const lineList = (entries) => entries.map(({ line }) => line).join(", ");

  return `<section class="disruption-night" aria-labelledby="disruptionNightTitle">
    <h3 id="disruptionNightTitle">${text("night.title")}</h3>
    <p>${text("night.serviceDay", { date: dateLabel })}</p>
    <p>${text("night.timetableNote")}</p>
    <div class="disruption-card">
      <h4>${text("source.metro")}</h4>
      <p>${esc(lineList(metro))} · ${text("night.weekend")}</p>
      <p>${text("night.metroException", { stations: excluded.join(", ") })}</p>
      ${officialLink("metro", metro[0].rule.sourceUrl, text("night.metroLink"))}
    </div>
    <div class="disruption-card">
      <h4>${text("source.iett")}</h4>
      <p>${esc(lineList(buses.filter(({ rule }) => !rule.serviceDays)))}</p>
      <p>${text("night.saturday", { lines: lineList(buses.filter(({ rule }) => rule.serviceDays?.length === 1)) })}</p>
      ${officialLink("iett", buses[0].rule.sourceUrl, text("night.iettLink"))}
    </div>
    <div class="disruption-card">
      <h4>${text("source.sehirhatlari")}</h4>
      ${ferries.length ? ferries.map(({ line, rule }) => `<div>
        ${officialLink(`ferry-${line}`, rule.timetableUrl, text(`night.ferry${line}`))}
        <p>${text(rule.serviceDays.length === 7 ? "night.daily" : "night.weekend")}</p>
      </div>`).join("") + officialLink("ferry-season", ferries[0].rule.sourceUrl, text("night.ferrySeason"))
        : `<p>${text("night.seasonUnknown")}</p>`}
    </div>
  </section>`;
}

/**
 * Alt menüdeki Kesinti rozeti: yalnız zaten yüklenmiş sonuçtan (ek istek yok).
 * Sayı 0 ya da bilinmiyorsa rozet gizlenir.
 */
export function updateAlertsBadge(count, doc = typeof document !== "undefined" ? document : null) {
  const badge = doc?.querySelector?.("#kesintiRozet");
  if (!badge) return;
  const n = Number.isFinite(count) && count > 0 ? Math.min(count, 99) : 0;
  badge.hidden = n === 0;
  badge.textContent = n ? String(n) : "";
  const button = badge.closest?.("button");
  if (button) {
    if (n) button.setAttribute("title", t("nav.alertsBadge", { n }));
    else button.removeAttribute("title");
  }
}

export function createDisruptionView({ baslikHTML, panelYenile, sayfa }, {
  load = loadDisruptions,
  now = () => new Date(),
} = {}) {
  let result;
  let pending;
  let filter = "all";

  function setFilter(next) {
    filter = FILTERS.includes(next) ? next : "all";
  }

  function refresh() {
    if (pending) return pending;
    result = null;
    pending = Promise.resolve().then(load).then(
      (data) => { result = data; updateAlertsBadge(data?.items?.length ?? 0); },
      () => { result = NO_RESULTS; },
    ).finally(() => {
      pending = null;
      if (sayfa().tur === "kesinti") panelYenile();
    });
    return pending;
  }

  function render(_page, pageChanged) {
    if (pageChanged || !result) refresh();
    const label = text("refresh");
    const refreshButton = `<button type="button" class="btn ikon" data-kesinti-yenile aria-controls="disruptionResults" aria-disabled="${Boolean(pending)}" aria-label="${label}" title="${label}">${iconSvg("refresh", 18)}</button>`;
    return `<section class="disruption-panel" aria-label="${text("title")}" tabindex="-1">
      ${baslikHTML(text("title"), false, refreshButton)}
      <div id="disruptionResults" aria-busy="${Boolean(pending)}">
        ${renderResults(result, filter)}
      </div>
      ${officialLink("ferry-cancellations", FERRY_CANCELLATIONS_URL, text("ferryCancellations"))}
      ${renderNightService(now())}
    </section>`;
  }

  return { render, refresh, setFilter, getFilter: () => filter };
}
