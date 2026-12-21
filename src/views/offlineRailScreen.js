import {
  findSchematicNode,
  getStationGuide,
  renderStationGuideHTML,
  validateMetroNetworkData,
  validateRailExitsData,
  validateRailSchematicData,
} from "../ui/railSchematic.js";
import { istasyonBul } from "../core/stationEntrances.js";
import { lineBadge } from "../ui/components/index.js";
import { iconSvg } from "../ui/icons.js";
import { esc } from "../ui/html.js";

// Ana harita katmanı aynı tembel parçada gelir; çevrimdışı ön belleğe bu parçayla birlikte alınır.
export { createRailOfflineLayer } from "../map/railOfflineLayer.js";

const COPY = {
  tr: {
    title: "Çevrimdışı raylı sistem",
    line: "Hat",
    allLines: "Tüm hatlar",
    station: "İstasyon",
    chooseStation: "İstasyon seçin",
    searchLine: "Hat ara (ör. M5)",
    searchStation: "İstasyon ara",
    noResults: "Sonuç yok",
    guide: "İstasyon rehberi",
    loading: "Yerel raylı sistem verisi yükleniyor…",
    mapUnavailable: "Yerel şema verisi bulunamadı veya okunamadı.",
    exitsUnavailable: "Yerel aktarma ve çıkış rehberi bulunamadı veya okunamadı.",
    metroUnavailable: "Yerel metro envanteri bulunamadı veya okunamadı.",
    stationUnavailable: "İstasyon çevrimdışı şemada bulunamadı.",
    retry: "Tekrar dene",
    selected: (name) => `${name} seçildi. İstasyon rehberi güncellendi.`,
  },
  en: {
    title: "Offline rail network",
    line: "Line",
    allLines: "All lines",
    station: "Station",
    chooseStation: "Choose a station",
    searchLine: "Search lines (e.g. M5)",
    searchStation: "Search stations",
    noResults: "No results",
    guide: "Station guide",
    loading: "Loading local rail data…",
    mapUnavailable: "The local schematic is missing or unreadable.",
    exitsUnavailable: "The local transfer and exit guide is missing or unreadable.",
    metroUnavailable: "The local metro inventory is missing or unreadable.",
    stationUnavailable: "The station was not found on the offline schematic.",
    retry: "Try again",
    selected: (name) => `${name} selected. Station guide updated.`,
  },
};

async function readDataset(fetchImpl, filename, signal) {
  try {
    const response = await fetchImpl(`${import.meta.env?.BASE_URL ?? "./"}data/${filename}.json`, { signal });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/** Türkçe harf duyarsız arama anahtarı: "İSTANBUL", "istanbul", "Istanbul" aynı. */
export function katla(value) {
  return String(value ?? "")
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/\s+/g, " ")
    .trim();
}

/** Hattın istasyon kimlikleri hat sırasıyla (segmentler birleştirilir, tekrarlar atlanır). */
export function lineStationOrder(line) {
  const order = [];
  const seen = new Set();
  for (const segment of line?.segments || []) {
    for (const id of segment) {
      if (!seen.has(id)) {
        seen.add(id);
        order.push(id);
      }
    }
  }
  return order;
}

/**
 * İstasyon seçenekleri: hat seçiliyse yalnız o hattın istasyonları hat sırasıyla, değilse alfabetik.
 * `query` boş değilse Türkçe harf duyarsız "içerir" eşleşmesi (kelime başı eşleşmeler önce).
 */
export function stationOptions(schematic, { lineCode = "", query = "", lang = "tr" } = {}) {
  const byId = new Map(schematic.nodes.map((node) => [node.id, node]));
  let nodes;
  if (lineCode) {
    const line = schematic.lines.find(({ code }) => code === lineCode);
    const ordered = lineStationOrder(line).map((id) => byId.get(id)).filter(Boolean);
    const rest = schematic.nodes.filter((node) => node.lines.includes(lineCode) && !ordered.includes(node));
    nodes = [...ordered, ...rest];
  } else {
    nodes = [...schematic.nodes].sort((a, b) => a.name.localeCompare(b.name, lang) || a.id.localeCompare(b.id));
  }
  const q = katla(query);
  if (!q) return nodes;
  const hits = nodes.filter((node) => katla(node.name).includes(q));
  const starts = hits.filter((node) => katla(node.name).split(/[\s.\-/()]+/).some((word) => word.startsWith(q)));
  return [...starts, ...hits.filter((node) => !starts.includes(node))];
}

let comboSeq = 0;

/**
 * Yazarak aranan seçim kutusu (WAI-ARIA 1.2 combobox + listbox). Seçenekler `items(query)` ile
 * üretilir; odakta tüm liste, yazınca süzülmüş liste. Ok tuşları, Enter, Escape; dokununca seçer.
 */
function combobox({ input, label, list, items, onPick, emptyText, signal }) {
  const id = `rail-combo-${++comboSeq}`;
  list.id = id;
  input.id = `${id}-input`;
  label?.setAttribute("for", input.id);
  input.setAttribute("aria-controls", id);
  let open = false;
  let typed = false;
  let active = -1;
  let current = [];

  function render() {
    current = open ? items(typed ? input.value : "") : [];
    if (active >= current.length) active = current.length - 1;
    list.innerHTML = current.length
      ? current
          .map((item, i) =>
            `<li role="option" id="${id}-${i}" class="rail-combo-option${i === active ? " aktif" : ""}" data-value="${esc(item.value)}" aria-selected="${item.selected ? "true" : "false"}">${item.html}</li>`)
          .join("")
      : `<li class="rail-combo-empty" role="presentation">${esc(emptyText())}</li>`;
    list.hidden = !open;
    input.setAttribute("aria-expanded", open ? "true" : "false");
    if (open && active >= 0) input.setAttribute("aria-activedescendant", `${id}-${active}`);
    else input.removeAttribute("aria-activedescendant");
  }

  function close() {
    if (!open) return;
    open = false;
    typed = false;
    active = -1;
    render();
  }

  function pick(index) {
    const item = current[index];
    if (!item) return;
    open = false;
    typed = false;
    active = -1;
    onPick(item.value);
    render();
  }

  const opts = { signal };
  input.addEventListener("focus", () => {
    open = true;
    typed = false;
    active = -1;
    render();
    input.select?.();
  }, opts);
  input.addEventListener("input", () => {
    open = true;
    typed = true;
    active = 0;
    render();
  }, opts);
  input.addEventListener("keydown", (event) => {
    const key = event.key;
    if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault?.();
      if (!open) {
        open = true;
        render();
      }
      if (!current.length) return;
      active = key === "ArrowDown" ? (active + 1) % current.length : (active <= 0 ? current.length : active) - 1;
      render();
      list.querySelector(`#${id}-${active}`)?.scrollIntoView?.({ block: "nearest" });
    } else if (key === "Enter") {
      if (open && active >= 0) {
        event.preventDefault?.();
        pick(active);
      }
    } else if (key === "Escape") {
      if (open) {
        event.preventDefault?.();
        onPick(null);
        close();
      }
    } else if (key === "Tab") {
      close();
    }
  }, opts);
  input.addEventListener("blur", () => {
    // Dokunma seçimi pointerdown'da odağı korur; burada yalnız dışarı çıkış kapanır.
    close();
    onPick(null);
  }, opts);
  // Seçenek dokunuşu girişin odağını almasın (blur listeyi kapatmadan önce click gelsin).
  list.addEventListener("pointerdown", (event) => event.preventDefault?.(), opts);
  list.addEventListener("mousedown", (event) => event.preventDefault?.(), opts);
  list.addEventListener("click", (event) => {
    const option = event.target?.closest?.("[role=option]");
    if (!option) return;
    pick(Number(option.id.slice(id.length + 1)));
    // Seçim işlendi: klavye kapansın, istasyon rehberi görünsün.
    input.blur?.();
  }, opts);
}

function checked(data, validate) {
  try {
    return data && validate(data) ? data : null;
  } catch {
    // Some malformed nested values can also make a core validator throw.
    return null;
  }
}

function validScreenSchematic(data) {
  if (!validateRailSchematicData(data).ok) return false;
  const codes = new Set(data.lines.map(({ code }) => code));
  return codes.size === data.lines.length &&
    data.lines.every(({ code }) => typeof code === "string") &&
    data.nodes.every(({ id, name, lines }) =>
      typeof id === "string" && typeof name === "string" && lines.every((code) => codes.has(code)));
}

function verifiedEntries(entries, status) {
  if (status !== "verified" || !Array.isArray(entries)) return [];
  return entries.filter(({ confidence }) => confidence === "verified" || confidence === "field_verified");
}

function verifiedGuideData(data) {
  if (!data) return null;
  return {
    ...data,
    hubs: data.hubs.map((hub) => {
      const exits = verifiedEntries(hub.exits, hub.exitGuideStatus);
      const boardingGuides = verifiedEntries(hub.boardingGuides, hub.wagonGuideStatus)
        .filter(({ recommendedCar }) => recommendedCar != null);
      return {
        ...hub,
        transfers: hub.transfers.filter(({ verificationStatus }) => verificationStatus === "official-open-data"),
        exits,
        boardingGuides,
        exitGuideStatus: exits.length ? "verified" : "missing",
        wagonGuideStatus: boardingGuides.length ? "verified" : "missing",
      };
    }),
  };
}

/**
 * Mount in a dedicated host. Import styles/offlineRailScreen.css at the host's entry point.
 * mapLayer (createRailOfflineLayer) draws lines and stations on the main map; without it the
 * screen still works as a picker + station guide.
 * ready settles after the initial local load, including when the screen shows an error.
 * The host owns language changes and must call destroy before discarding the screen.
 */
export function mountOfflineRailScreen(container, { lang = "tr", initialStation, fetchImpl = globalThis.fetch, mapLayer = null } = {}) {
  const doc = container.ownerDocument;
  const root = doc.createElement("section");
  root.className = "offline-rail-screen";
  root.innerHTML = `
    <h2 data-rail-title></h2>
    <p class="alt" role="status" data-rail-status></p>
    <button type="button" class="btn" data-rail-retry hidden></button>
    <div data-rail-content hidden>
      <div class="offline-rail-controls">
        <div class="rail-combo">
          <label class="rail-combo-label" data-rail-line-label></label>
          <div class="arama-kutu rail-combo-box">
            <span class="arama-ikon" aria-hidden="true">${iconSvg("metro", 17)}</span>
            <input type="text" class="giris" data-rail-line role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" spellcheck="false">
          </div>
          <ul class="kart rail-combo-list" role="listbox" data-rail-line-list hidden></ul>
        </div>
        <div class="rail-combo">
          <label class="rail-combo-label" data-rail-station-label></label>
          <div class="arama-kutu rail-combo-box">
            <span class="arama-ikon" aria-hidden="true">${iconSvg("search", 17)}</span>
            <input type="text" class="giris" data-rail-station role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" spellcheck="false">
          </div>
          <ul class="kart rail-combo-list" role="listbox" data-rail-station-list hidden></ul>
        </div>
      </div>
      <h3 data-rail-guide-title></h3>
      <div data-rail-guide></div>
      <p class="offline-rail-announcement" role="status" data-rail-selection></p>
    </div>`;
  container.replaceChildren(root);

  const element = (name) => root.querySelector(`[data-rail-${name}]`);
  const status = element("status");
  const retry = element("retry");
  const content = element("content");
  const line = element("line");
  const station = element("station");
  const guideHost = element("guide");
  const announcement = element("selection");
  const lifecycle = new AbortController();
  let copy;
  let schematic;
  let metro;
  let exits;
  let entrances;
  let loading = true;
  let lineCode = "";
  let nodeId = null;
  let unknownStation = false;

  const lineColor = (code) => schematic.lines.find((item) => item.code === code)?.color;
  const badge = (code) => String(lineBadge({ code, color: lineColor(code) }));
  const lineLabel = (code) => {
    const item = schematic.lines.find((l) => l.code === code);
    return item ? (item.name ? `${item.code} · ${item.name}` : item.code) : copy.allLines;
  };

  /** Girişlerin gösterdiği metin ve seçili değer (data-value) durumla eşitlenir. */
  function syncInputs() {
    if (!schematic) return;
    line.value = lineCode ? lineLabel(lineCode) : copy.allLines;
    line.setAttribute("data-value", lineCode);
    const node = nodeId ? schematic.nodes.find((item) => item.id === nodeId) : null;
    station.value = node ? node.name : "";
    station.setAttribute("data-value", nodeId ?? "");
  }

  function lineItems(query) {
    const q = katla(query);
    const lines = [...schematic.lines].sort((a, b) => a.code.localeCompare(b.code, lang, { numeric: true }));
    const all = { value: "", selected: !lineCode, html: `<span class="rail-combo-name">${esc(copy.allLines)}</span>` };
    const matches = lines
      .filter(({ code, name }) => !q || katla(`${code} ${name || ""}`).includes(q))
      .map(({ code, name }) => ({
        value: code,
        selected: code === lineCode,
        html: `${badge(code)}<span class="rail-combo-name">${esc(name || code)}</span>`,
      }));
    return q ? matches : [all, ...matches];
  }

  function stationItems(query) {
    return stationOptions(schematic, { lineCode, query, lang }).map(({ id, name, lines }) => ({
      value: id,
      selected: id === nodeId,
      html: `<span class="rail-combo-name">${esc(name)}</span><span class="rail-combo-lines">${lines.map(badge).join("")}</span>`,
    }));
  }

  function setStatus() {
    status.textContent = loading ? copy.loading : [
      !schematic && copy.mapUnavailable,
      schematic && !exits && copy.exitsUnavailable,
      schematic && !metro && copy.metroUnavailable,
    ].filter(Boolean).join(" ");
    retry.hidden = loading || Boolean(schematic && exits && metro);
    content.hidden = loading || !schematic;
  }

  function renderGuide() {
    if (!nodeId) {
      guideHost.textContent = unknownStation ? copy.stationUnavailable : copy.chooseStation;
      return;
    }
    const guide = getStationGuide(nodeId, { schematicData: schematic, metroData: metro, exitsData: exits, lang });
    const node = guide.node;
    if (node && entrances) {
      // OSM istasyon eşlemesi ad + konumla; raylı ağdaki düğüm adı "Sultanbeyli", OSM'de de aynı.
      const g = istasyonBul(entrances, { ad: node.name, lat: node.lat, lon: node.lon })?.g || [];
      // Hiçbir kapısı numaralı/adlı değilse ("+3 numarasız giriş") liste yol göstermez: eksik say.
      guide.osmEntrances = g.some((k) => k.ref || k.ad) ? g : [];
    }
    guideHost.innerHTML = renderStationGuideHTML(guide, { schematicData: schematic, lang });
  }

  function selectNode(id, { fit = "station", announce = true } = {}) {
    const node = schematic.nodes.find((item) => item.id === id);
    if (!node) return;
    nodeId = node.id;
    unknownStation = false;
    syncInputs();
    renderGuide();
    mapLayer?.select({ lineCode, nodeId }, { fit });
    announcement.textContent = announce ? copy.selected(node.name) : "";
  }

  function renderMap({ fit = "line" } = {}) {
    if (lineCode && !schematic.nodes.find(({ id }) => id === nodeId)?.lines.includes(lineCode)) nodeId = null;
    syncInputs();
    mapLayer?.select({ lineCode, nodeId }, { fit: nodeId ? "station" : fit });
    renderGuide();
    announcement.textContent = "";
  }

  function renderControls() {
    if (!schematic.lines.some(({ code }) => code === lineCode)) lineCode = "";
    line.setAttribute("placeholder", copy.searchLine);
    station.setAttribute("placeholder", copy.searchStation);
    renderMap();
  }

  function setLanguage(language) {
    if (lifecycle.signal.aborted) return;
    const nextLanguage = language === "en" ? "en" : "tr";
    if (copy && lang === nextLanguage) return;
    lang = nextLanguage;
    copy = COPY[lang];
    root.lang = lang;
    element("title").textContent = copy.title;
    element("line-label").textContent = copy.line;
    element("station-label").textContent = copy.station;
    element("guide-title").textContent = copy.guide;
    retry.textContent = copy.retry;
    setStatus();
    if (!loading && schematic) renderControls();
  }

  async function load() {
    loading = true;
    setStatus();
    const signal = AbortSignal.any([lifecycle.signal, AbortSignal.timeout(10_000)]);
    const [localSchematic, localMetro, localExits, localEntrances] = await Promise.all([
      readDataset(fetchImpl, "rail-schematic", signal),
      readDataset(fetchImpl, "metro-ag", signal),
      readDataset(fetchImpl, "rail-exits", signal),
      // İsteğe bağlı OSM kapı verisi: yoksa rehber eski metnini gösterir, hata durumu üretmez.
      readDataset(fetchImpl, "istasyon-girisleri", signal),
    ]);
    if (lifecycle.signal.aborted) return;

    schematic = checked(localSchematic, validScreenSchematic);
    entrances = Array.isArray(localEntrances?.istasyonlar) ? localEntrances : null;
    metro = checked(localMetro, (data) => validateMetroNetworkData(data).ok);
    exits = verifiedGuideData(checked(localExits, (data) =>
      validateRailExitsData(data, schematic, metro).ok && (!schematic || validateRailSchematicData(schematic, data).ok) &&
      data.hubs.every(({ relatedNodeIds, amenities }) =>
        (relatedNodeIds == null || Array.isArray(relatedNodeIds)) &&
        (amenities?.missingLines == null || Array.isArray(amenities.missingLines)) &&
        Object.values(amenities?.byLine ?? {}).every((info) => info && typeof info === "object"))));

    if (schematic && initialStation != null) {
      nodeId = findSchematicNode(schematic, initialStation)?.id ?? null;
      unknownStation = nodeId === null;
      initialStation = null;
    }
    loading = false;
    setStatus();
    if (schematic) {
      mapLayer?.show(schematic);
      renderControls();
    } else {
      mapLayer?.clear();
      guideHost.replaceChildren();
    }
  }

  const listeners = { signal: lifecycle.signal };
  combobox({
    input: line,
    label: element("line-label"),
    list: element("line-list"),
    items: lineItems,
    emptyText: () => copy.noResults,
    signal: lifecycle.signal,
    onPick: (value) => {
      if (value == null) return syncInputs();
      lineCode = value;
      unknownStation = false;
      renderMap();
    },
  });
  combobox({
    input: station,
    label: element("station-label"),
    list: element("station-list"),
    items: stationItems,
    emptyText: () => copy.noResults,
    signal: lifecycle.signal,
    onPick: (value) => {
      if (value == null) return syncInputs();
      selectNode(value);
    },
  });
  // Haritada istasyona dokunma: seçim kutusu ve rehber de güncellenir (çift yönlü).
  mapLayer?.onStationTap((id) => {
    if (lifecycle.signal.aborted || !schematic) return;
    if (lineCode && !schematic.nodes.find((node) => node.id === id)?.lines.includes(lineCode)) {
      lineCode = "";
      renderMap({ fit: null });
    }
    selectNode(id, { fit: null });
  });
  retry.addEventListener("click", async () => {
    const hadFocus = doc.activeElement === retry;
    await load();
    if (hadFocus && !lifecycle.signal.aborted && (doc.activeElement === doc.body || doc.activeElement === retry)) {
      (retry.hidden ? line : retry).focus();
    }
  }, listeners);

  setLanguage(lang);
  return {
    ready: load(),
    setLanguage,
    destroy() {
      lifecycle.abort();
      mapLayer?.destroy();
      root.remove();
    },
  };
}
