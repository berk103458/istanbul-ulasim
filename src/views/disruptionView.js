import { hizmetGunu } from "../core/time.js";
import { formatFirstSeen, groupNotices, updateFirstSeen } from "../core/disruptionFormat.js";
import { KV } from "../core/storage.js";
import { FERRY_CANCELLATIONS_URL, loadDisruptions } from "../engines/disruptionEngine.js";
import { getNightService, NIGHT_SERVICE_LINES } from "../engines/nightService.js";
import { getLang, t } from "../i18n/index.js";
import { esc } from "../ui/html.js";
import { button, chip, emptyState, lineBadge, statusPill } from "../ui/components/index.js";
import { iconSvg } from "../ui/icons.js";
import { activeClosures, closureText } from "../../shared/lineClosures.js";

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

/** Kayıt saati ve cihazda ilk görülme zamanı (API tarih vermez; tarih uydurulmaz). */
function timeHTML({ time, firstSeen }) {
  const parts = [
    time && t("disruption.recordedAt", { time }),
    formatFirstSeen(firstSeen) && t("disruption.firstSeen", { at: formatFirstSeen(firstSeen) }),
  ].filter(Boolean);
  return parts.length ? `<span class="disruption-time">${esc(parts.join(" · "))}</span>` : "";
}

function noticeBody({ lineCode, title, message, kind, past, ...rest }, { meta = true } = {}) {
  const heading = title === message || title === lineCode ? "" : title;
  return `${meta ? `<p class="disruption-meta">
      ${lineCode ? lineBadge({ code: lineCode }) : ""}
      ${statusPill({ kind: KIND_PILL[kind] || "bilgi", text: t(`disruption.kind.${kind}`) })}
      ${past ? statusPill({ kind: "eski", text: t("disruption.pastTrip") }) : ""}
    </p>` : ""}
    ${heading && meta ? `<h4>${esc(heading)}</h4>` : ""}
    <p>${esc(message)}</p>
    ${timeHTML(rest)}`;
}

function muteButton(lineCode) {
  if (!lineCode) return "";
  const label = t("disruption.mute", { line: lineCode });
  return `<button type="button" class="btn kucuk disruption-mute" data-duyuru-sessiz="${esc(lineCode)}" aria-label="${esc(label)}">${esc(t("disruption.muteShort"))}</button>`;
}

function renderNotice(item) {
  return `<li class="disruption-card${item.past ? " disruption-past" : ""}" data-disruption-kind="${esc(item.kind)}" data-severity="${severityOf(item.kind)}">
    ${noticeBody(item)}
    ${muteButton(item.lineCode)}
  </li>`;
}

/** Aynı hat + tür duyuruları tek kartta; ayrıntı katlanır. */
function renderGroup(group) {
  if (group.items.length === 1) return renderNotice(group.items[0]);
  const [head] = group.items;
  const active = group.items.filter((i) => !i.past).length;
  return `<li class="disruption-card disruption-group${group.past ? " disruption-past" : ""}" data-disruption-kind="${esc(group.kind)}" data-severity="${severityOf(group.kind)}">
    <details>
      <summary>
        <span class="disruption-meta">
          ${group.lineCode ? lineBadge({ code: group.lineCode }) : ""}
          ${statusPill({ kind: KIND_PILL[group.kind] || "bilgi", text: t(`disruption.kind.${group.kind}`) })}
          <span class="disruption-count">${esc(t("disruption.groupCount", { count: group.items.length, active }))}</span>
        </span>
        <span class="disruption-summary-text">${esc(head.message)}</span>
        ${timeHTML(head)}
      </summary>
      <ul class="disruption-list disruption-group-list">${group.items.map((item) =>
        `<li class="disruption-group-item${item.past ? " disruption-past" : ""}">${noticeBody(item, { meta: item.past })}</li>`).join("")}</ul>
    </details>
    ${muteButton(group.lineCode)}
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

function renderResults(result, filter, { now = new Date(), firstSeen = {}, muted = new Set() } = {}) {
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
  let hidden = 0;
  const groups = shown.map((source) => {
    const all = groupNotices(items.filter((item) => item.source === source), { now, firstSeen, kindRank });
    const visible = all.filter((g) => !(g.lineCode && muted.has(g.lineCode)));
    hidden += all.length - visible.length;
    if (!visible.length) return "";
    const active = visible.filter((g) => !g.past);
    const past = visible.filter((g) => g.past);
    return `<div class="disruption-source" data-disruption-source="${source}">
        <h3>${text(`source.${source}`)}</h3>
        ${active.length ? `<ul class="disruption-list">${active.map(renderGroup).join("")}</ul>` : ""}
        ${past.length ? `<details class="disruption-past-list">
          <summary>${text("pastGroup", { count: past.length })}</summary>
          <ul class="disruption-list">${past.map(renderGroup).join("")}</ul>
        </details>` : ""}
      </div>`;
  }).join("");
  const mutedRow = muted.size
    ? `<p class="disruption-muted" data-disruption-muted>${text("mutedCount", { count: hidden, lines: [...muted].join(", ") })}
        <button type="button" class="btn kucuk" data-duyuru-sessiz-temizle>${text("unmuteAll")}</button></p>`
    : "";
  const noMatch = items.length && !groups
    ? emptyState({
        message: t("disruption.filterEmpty"),
        actions: [button({ label: t("disruption.showAll"), size: "kucuk", attrs: { "data-disruption-filter": "all" } })],
      })
    : "";
  return `<p class="disruption-status${failed.length ? " disruption-warning" : ""}" data-disruption-status>${status}</p>
    ${renderFilters(items, filter)}
    ${mutedRow}
    ${groups}${noMatch}`;
}

/**
 * Uzun süreli hat kapanışları (shared/lineClosures.js). Canlı Metro durumu düşse ya da kapanışı
 * artık bildirmese de burada görünür; canlı yüklemeyi beklemez.
 */
function renderClosures(at, list) {
  const closures = activeClosures(at, list);
  if (!closures.length) return "";
  const lang = getLang();
  const day = (iso) => new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  return `<section class="disruption-closures" aria-labelledby="disruptionClosuresTitle" data-disruption-closures>
    <h3 id="disruptionClosuresTitle">${text("closures.title")}</h3>
    <ul class="disruption-list">${closures.map((c) => `<li class="disruption-card" data-disruption-kind="closure" data-severity="high" data-line-closure="${esc(c.hat)}">
      <p class="disruption-meta">
        ${lineBadge({ code: c.hat })}
        ${statusPill({ kind: "hata", text: t("disruption.closures.kind") })}
      </p>
      <p>${esc(closureText(c, lang))}</p>
      <span class="disruption-time">${esc([
        c.bitis
          ? t("disruption.closures.range", { from: day(c.baslangic), to: day(c.bitis) })
          : t("disruption.closures.since", { from: day(c.baslangic) }),
        c.kaynak && t("disruption.closures.source", { source: c.kaynak }),
      ].filter(Boolean).join(" · "))}</span>
    </li>`).join("")}</ul>
  </section>`;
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
 * Sayı 0 ya da bilinmiyorsa rozet gizlenir. Şehirde her gün yüzlerce duyuru olduğundan menüde sayı
 * yazılmaz (hep "99" görünüyordu); küçük nokta gösterilir, sayı düğmenin açıklamasındadır.
 */
export function updateAlertsBadge(count, doc = typeof document !== "undefined" ? document : null) {
  const badge = doc?.querySelector?.("#kesintiRozet");
  if (!badge) return;
  const n = Number.isFinite(count) && count > 0 ? count : 0;
  badge.hidden = n === 0;
  badge.textContent = "";
  const button = badge.closest?.("button");
  if (button) {
    if (n) button.setAttribute("title", t("nav.alertsBadge", { n }));
    else button.removeAttribute("title");
  }
}

const FIRST_SEEN_KEY = "duyuruIlkGorulme";
const MUTED_KEY = "duyuruSessiz";

export function createDisruptionView({ baslikHTML, panelYenile, sayfa }, {
  load = loadDisruptions,
  now = () => new Date(),
  storage = KV,
  closures,
} = {}) {
  let result;
  let pending;
  let filter = "all";
  let firstSeen = {};
  let muted = new Set();
  let mutedLoaded = false;

  async function readStore(key) {
    try {
      return await storage?.get?.(key);
    } catch {
      return null;
    }
  }

  async function remember(items) {
    if (!mutedLoaded) {
      const list = await readStore(MUTED_KEY);
      if (Array.isArray(list)) muted = new Set(list.filter((x) => typeof x === "string"));
      mutedLoaded = true;
    }
    firstSeen = updateFirstSeen(await readStore(FIRST_SEEN_KEY), items, now().getTime());
    try { await storage?.set?.(FIRST_SEEN_KEY, firstSeen); } catch { /* özel mod */ }
  }

  function setMuted(next) {
    muted = next;
    try { void storage?.set?.(MUTED_KEY, [...muted]); } catch { /* özel mod */ }
  }

  function toggleMute(lineCode) {
    if (!lineCode) return;
    const next = new Set(muted);
    if (next.has(lineCode)) next.delete(lineCode);
    else next.add(lineCode);
    setMuted(next);
  }

  function setFilter(next) {
    filter = FILTERS.includes(next) ? next : "all";
  }

  function refresh() {
    if (pending) return pending;
    result = null;
    pending = Promise.resolve().then(load).then(
      async (data) => {
        await remember(data?.items ?? []);
        result = data;
        updateAlertsBadge(data?.items?.length ?? 0);
      },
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
      ${renderClosures(now(), closures)}
      <div id="disruptionResults" aria-busy="${Boolean(pending)}">
        ${renderResults(result, filter, { now: now(), firstSeen, muted })}
      </div>
      ${officialLink("ferry-cancellations", FERRY_CANCELLATIONS_URL, text("ferryCancellations"))}
      ${renderNightService(now())}
    </section>`;
  }

  return {
    render, refresh, setFilter, getFilter: () => filter,
    toggleMute, unmuteAll: () => setMuted(new Set()), isMuted: (line) => muted.has(line),
  };
}
