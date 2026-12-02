import {
  findSchematicNode,
  getStationGuide,
  mountRailSchematic,
  renderStationGuideHTML,
  validateMetroNetworkData,
  validateRailExitsData,
  validateRailSchematicData,
} from "../ui/railSchematic.js";

const COPY = {
  tr: {
    title: "Çevrimdışı raylı sistem",
    line: "Hat",
    allLines: "Tüm hatlar",
    station: "İstasyon",
    chooseStation: "İstasyon seçin",
    guide: "İstasyon rehberi",
    loading: "Yerel raylı sistem verisi yükleniyor…",
    mapUnavailable: "Yerel şema verisi bulunamadı veya okunamadı.",
    exitsUnavailable: "Yerel aktarma ve çıkış rehberi bulunamadı veya okunamadı.",
    metroUnavailable: "Yerel metro envanteri bulunamadı veya okunamadı.",
    stationUnavailable: "İstasyon çevrimdışı şemada bulunamadı.",
    retry: "Tekrar dene",
    coverage: "Şema ölçeksizdir. Metrobüste yalnızca ana aktarma ve uç durakları gösterilir. T2 şema kapsamı dışındadır.",
    selected: (name) => `${name} seçildi. İstasyon rehberi güncellendi.`,
  },
  en: {
    title: "Offline rail network",
    line: "Line",
    allLines: "All lines",
    station: "Station",
    chooseStation: "Choose a station",
    guide: "Station guide",
    loading: "Loading local rail data…",
    mapUnavailable: "The local schematic is missing or unreadable.",
    exitsUnavailable: "The local transfer and exit guide is missing or unreadable.",
    metroUnavailable: "The local metro inventory is missing or unreadable.",
    stationUnavailable: "The station was not found on the offline schematic.",
    retry: "Try again",
    coverage: "The schematic is not to scale. Only major transfer stops and termini are shown for Metrobus. T2 is outside the schematic coverage.",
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
 * ready settles after the initial local load, including when the screen shows an error.
 * The host owns language changes and must call destroy before discarding the screen.
 */
export function mountOfflineRailScreen(container, { lang = "tr", initialStation, fetchImpl = globalThis.fetch } = {}) {
  const doc = container.ownerDocument;
  const root = doc.createElement("section");
  root.className = "offline-rail-screen";
  root.innerHTML = `
    <h2 data-rail-title></h2>
    <p class="alt" role="status" data-rail-status></p>
    <button type="button" class="btn" data-rail-retry hidden></button>
    <div data-rail-content hidden>
      <div class="offline-rail-controls">
        <label><span data-rail-line-label></span><select data-rail-line></select></label>
        <label><span data-rail-station-label></span><select data-rail-station></select></label>
      </div>
      <p class="offline-rail-note" data-rail-coverage></p>
      <div data-rail-map></div>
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
  const mapHost = element("map");
  const guideHost = element("guide");
  const announcement = element("selection");
  const lifecycle = new AbortController();
  let copy;
  let map;
  let schematic;
  let metro;
  let exits;
  let loading = true;
  let lineCode = "";
  let nodeId = null;
  let unknownStation = false;

  function option(value, label) {
    const item = doc.createElement("option");
    item.value = value;
    item.textContent = label;
    return item;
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
    guideHost.innerHTML = renderStationGuideHTML(guide, { schematicData: schematic, lang });
  }

  function updateMapTabStops() {
    // The native picker exposes every visible station without hundreds of map tab stops.
    // tabindex="-1" keeps each role="button" node focusable (screen reader cursor, pointer),
    // so Enter/Space still activate it, without adding it to the Tab order.
    for (const node of mapHost.querySelectorAll("[data-schematic-node]")) node.setAttribute("tabindex", "-1");
  }

  function renderMap() {
    map?.destroy();
    const lines = lineCode ? schematic.lines.filter(({ code }) => code === lineCode) : schematic.lines;
    const codes = new Set(lines.map(({ code }) => code));
    const nodes = schematic.nodes.filter((node) => node.lines.some((code) => codes.has(code)));
    if (!nodes.some(({ id }) => id === nodeId)) nodeId = null;

    const sorted = [...nodes].sort((a, b) => a.name.localeCompare(b.name, lang) || a.id.localeCompare(b.id));
    station.replaceChildren(option("", copy.chooseStation), ...sorted.map(({ id, name, lines }) =>
      option(id, `${name} (${lines.join(", ")})`)));
    station.value = nodeId ?? "";
    map = mountRailSchematic(mapHost, { ...schematic, lines, nodes }, {
      lang,
      selectedNodeId: nodeId,
      onSelectNode(node) {
        nodeId = node.id;
        unknownStation = false;
        station.value = node.id;
        renderGuide();
        updateMapTabStops();
        announcement.textContent = copy.selected(node.name);
      },
    });
    updateMapTabStops();
    renderGuide();
    announcement.textContent = "";
  }

  function renderControls() {
    const lines = [...schematic.lines].sort((a, b) => a.code.localeCompare(b.code, lang, { numeric: true }));
    if (!lines.some(({ code }) => code === lineCode)) lineCode = "";
    line.replaceChildren(option("", copy.allLines), ...lines.map(({ code, name }) =>
      option(code, name ? `${code} · ${name}` : code)));
    line.value = lineCode;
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
    element("coverage").textContent = copy.coverage;
    retry.textContent = copy.retry;
    setStatus();
    if (!loading && schematic) renderControls();
  }

  async function load() {
    loading = true;
    setStatus();
    const signal = AbortSignal.any([lifecycle.signal, AbortSignal.timeout(10_000)]);
    const [localSchematic, localMetro, localExits] = await Promise.all([
      readDataset(fetchImpl, "rail-schematic", signal),
      readDataset(fetchImpl, "metro-ag", signal),
      readDataset(fetchImpl, "rail-exits", signal),
    ]);
    if (lifecycle.signal.aborted) return;

    schematic = checked(localSchematic, validScreenSchematic);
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
    if (schematic) renderControls();
    else {
      map?.destroy();
      map = null;
      mapHost.replaceChildren();
      guideHost.replaceChildren();
    }
  }

  const listeners = { signal: lifecycle.signal };
  line.addEventListener("change", () => {
    lineCode = line.value;
    unknownStation = false;
    renderMap();
  }, listeners);
  station.addEventListener("change", () => {
    if (station.value) map.selectNode(station.value, { focus: true });
    else {
      nodeId = null;
      unknownStation = false;
      renderMap();
    }
  }, listeners);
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
      map?.destroy();
      root.remove();
    },
  };
}
