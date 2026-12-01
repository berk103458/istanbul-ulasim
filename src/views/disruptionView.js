import { hizmetGunu } from "../core/time.js";
import { FERRY_CANCELLATIONS_URL, loadDisruptions } from "../engines/disruptionEngine.js";
import { getNightService, NIGHT_SERVICE_LINES } from "../engines/nightService.js";
import { getLang, t } from "../i18n/index.js";
import { esc } from "../ui/html.js";
import { iconSvg } from "../ui/icons.js";

const SOURCES = ["iett", "metro", "tkm"];
const NO_RESULTS = { items: [], sources: {} };

function text(key, vars) {
  return esc(t(`disruption.${key}`, vars));
}

function officialLink(id, url, label) {
  return `<a class="disruption-link" data-disruption-link="${id}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function renderNotice({ lineCode, title, message, kind }) {
  const heading = [lineCode, title === message || title === lineCode ? null : title].filter(Boolean).join(" · ");
  return `<li class="disruption-card">
    <p class="disruption-kind">${text(`kind.${kind}`)}</p>
    ${heading ? `<h4>${esc(heading)}</h4>` : ""}
    <p>${esc(message)}</p>
  </li>`;
}

function renderResults(result) {
  if (!result) return `<p data-disruption-status>${text("loading")}</p>`;
  const { items, sources } = result;
  const failed = SOURCES.filter((source) => sources[source] !== "ok");
  const names = new Intl.ListFormat(getLang()).format(failed.map((source) => t(`disruption.source.${source}`)));
  const status = failed.length === SOURCES.length
    ? text("unavailable")
    : failed.length
      ? [text("partial", { sources: names }), items.length ? "" : text("availableEmpty")].join(" ").trim()
      : items.length ? text("count", { count: items.length }) : text("empty");
  return `<p class="disruption-status${failed.length ? " disruption-warning" : ""}" data-disruption-status>${status}</p>
    ${SOURCES.map((source) => {
      const notices = items.filter((item) => item.source === source);
      if (!notices.length) return "";
      return `<div class="disruption-source" data-disruption-source="${source}">
        <h3>${text(`source.${source}`)}</h3>
        <ul class="disruption-list">${notices.map(renderNotice).join("")}</ul>
      </div>`;
    }).join("")}`;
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
    const button = `<button type="button" class="btn" data-kesinti-yenile aria-controls="disruptionResults" aria-disabled="${Boolean(pending)}" aria-label="${label}" title="${label}">${iconSvg("refresh", 18)}</button>`;
    return `<section class="disruption-panel" aria-label="${text("title")}" tabindex="-1">
      ${baslikHTML(text("title"), false, button)}
      <div id="disruptionResults" aria-busy="${Boolean(pending)}">
        ${renderResults(result)}
      </div>
      ${officialLink("ferry-cancellations", FERRY_CANCELLATIONS_URL, text("ferryCancellations"))}
      ${renderNightService(now())}
    </section>`;
  }

  return { render, refresh };
}
