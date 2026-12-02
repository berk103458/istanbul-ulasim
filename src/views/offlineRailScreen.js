import {
  findSchematicNode,
  getStationGuide,
  renderStationGuideHTML,
  validateMetroNetworkData,
  validateRailExitsData,
  validateRailSchematicData,
} from "../ui/railSchematic.js";

// Ana harita katmanı aynı tembel parçada gelir; çevrimdışı ön belleğe bu parçayla birlikte alınır.
export { createRailOfflineLayer } from "../map/railOfflineLayer.js";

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
    coverage: "Hatlar ve istasyonlar haritada gösterilir; internet gerekmez. Metrobüste yalnızca ana aktarma ve uç durakları var. T2 kapsam dışındadır.",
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
    coverage: "Lines and stations are shown on the map; no internet needed. Metrobus shows only major transfer stops and termini. T2 is not covered.",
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
        <label><span data-rail-line-label></span><select data-rail-line></select></label>
        <label><span data-rail-station-label></span><select data-rail-station></select></label>
      </div>
      <p class="offline-rail-note" data-rail-coverage></p>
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

  function selectNode(id, { fit = "station", announce = true } = {}) {
    const node = schematic.nodes.find((item) => item.id === id);
    if (!node) return;
    nodeId = node.id;
    unknownStation = false;
    station.value = node.id;
    renderGuide();
    mapLayer?.select({ lineCode, nodeId }, { fit });
    announcement.textContent = announce ? copy.selected(node.name) : "";
  }

  function renderMap({ fit = "line" } = {}) {
    const codes = lineCode ? new Set([lineCode]) : null;
    const nodes = codes ? schematic.nodes.filter((node) => node.lines.some((code) => codes.has(code))) : schematic.nodes;
    if (!nodes.some(({ id }) => id === nodeId)) nodeId = null;

    const sorted = [...nodes].sort((a, b) => a.name.localeCompare(b.name, lang) || a.id.localeCompare(b.id));
    station.replaceChildren(option("", copy.chooseStation), ...sorted.map(({ id, name, lines }) =>
      option(id, `${name} (${lines.join(", ")})`)));
    station.value = nodeId ?? "";
    mapLayer?.select({ lineCode, nodeId }, { fit: nodeId ? "station" : fit });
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
    if (schematic) {
      mapLayer?.show(schematic);
      renderControls();
    } else {
      mapLayer?.clear();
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
    if (station.value) selectNode(station.value);
    else {
      nodeId = null;
      unknownStation = false;
      renderMap({ fit: null });
    }
  }, listeners);
  // Haritada istasyona dokunma: seçim kutusu ve rehber de güncellenir (çift yönlü).
  mapLayer?.onStationTap((id) => {
    if (lifecycle.signal.aborted || !schematic) return;
    if (lineCode && !schematic.nodes.find((node) => node.id === id)?.lines.includes(lineCode)) {
      lineCode = "";
      line.value = "";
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
