const COPY = {
  tr: {
    preference: "Basamaksız toplu taşımayı tercih et",
    verified: "Yayımlanmış erişim bilgisi var",
    blocked: "Bilinen engel var",
    unknown: "Erişim bilgisi eksik",
    transit: "Toplu taşıma erişimi",
    noTransit: "Bu rotada toplu taşıma etabı yok",
    transitLeg: "Toplu taşıma etabı",
    boarding: "Biniş",
    vehicle: "Araç",
    alighting: "İniş",
    source: "Kaynak",
    walking: "Yaya yolu ve aktarmalar",
    walkingUnknown: "Basamaksız geçiş bilgisi eksik",
    walkingNotApplicable: "Yaya veya aktarma etabı yok",
    limits: "Asansör ve rampaların güncel durumu bilinmiyor. Rotanın tamamı için basamaksız erişim garantisi yok.",
  },
  en: {
    preference: "Prefer step-free public transport",
    verified: "Published access information available",
    blocked: "Known barrier",
    unknown: "Access information incomplete",
    transit: "Public transport access",
    noTransit: "This route has no public transport legs",
    transitLeg: "Public transport leg",
    boarding: "Boarding",
    vehicle: "Vehicle",
    alighting: "Alighting",
    source: "Source",
    walking: "Walking and transfers",
    walkingUnknown: "Step-free path information incomplete",
    walkingNotApplicable: "No walking or transfer leg",
    limits: "Current lift and ramp availability is unknown. Step-free access for the full route is not guaranteed.",
  },
};

const STAGES = ["boarding", "vehicle", "alighting"];
const language = (lang) => lang === "en" ? "en" : "tr";

export function routeAccessibilityPreferenceLabel(lang) {
  return COPY[language(lang)].preference;
}

/** Create once per planner and remount element after a planner redraw. */
export function createRouteAccessibilityPreference({
  lang = "tr", onChange, document: doc = globalThis.document,
} = {}) {
  const element = doc.createElement("label");
  element.className = "route-accessibility-preference";
  const input = doc.createElement("input");
  input.type = "checkbox";
  input.checked = false;
  const caption = doc.createElement("span");
  element.append(input, " ", caption);

  function setLanguage(nextLang) {
    element.lang = language(nextLang);
    caption.textContent = routeAccessibilityPreferenceLabel(element.lang);
  }
  setLanguage(lang);
  input.addEventListener("change", () => onChange?.(input.checked));

  // Capture these options once per request and use their accessible flag when rendering its results.
  function optionsForSearch(options = {}) {
    const result = { ...options };
    if (input.checked) result.accessible = true;
    else delete result.accessible;
    return result;
  }

  return { element, setLanguage, optionsForSearch };
}

function evidenceStatus(evidence) {
  const status = evidence?.status;
  return status === "verified" || status === "blocked" ? status : "unknown";
}

/** Render the evidence for a completed search. `enabled` is its opt.accessible snapshot. */
export function createRouteAccessibilitySummary(route, {
  enabled = false, compact = false, lang = "tr", document: doc = globalThis.document,
} = {}) {
  if (enabled !== true || !route) return null;

  const legs = Array.isArray(route.bacaklar) ? route.bacaklar : [];
  const transitLegs = legs.filter((leg) => leg?.tur && leg.tur !== "yuru");
  const legStatuses = transitLegs.map((leg) => STAGES.map((stage) => evidenceStatus(leg.accessibility?.[stage])));
  const statuses = legStatuses.flat();
  const summaryStatus = evidenceStatus(route.accessibility);
  const allLegsIdentified = legs.every((leg) => leg?.tur);
  let transitStatus = "unknown";
  if (summaryStatus === "blocked" || statuses.includes("blocked")) {
    transitStatus = "blocked";
  } else if (allLegsIdentified && statuses.length && statuses.every((status) => status === "verified")) {
    transitStatus = "verified";
  }

  const noTransit = legs.length > 0 && allLegsIdentified && transitLegs.length === 0;
  const walkingNotApplicable = route.accessibility?.walkingStatus === "not_applicable"
    && transitLegs.length === 1 && allLegsIdentified
    && legs.filter((leg) => leg.tur === "yuru").every((leg) => leg.m === 0);

  const element = doc.createElement("div");
  element.className = "route-accessibility-summary";
  element.lang = language(lang);
  const copy = COPY[element.lang];
  function appendText(parent, tag, text) {
    const child = doc.createElement(tag);
    child.textContent = text;
    parent.append(child);
    return child;
  }

  appendText(element, "p", `${copy.transit} · ${noTransit ? copy.noTransit : copy[transitStatus]}`);
  if (compact) return element;
  if (transitLegs.length) {
    const list = doc.createElement("ol");
    transitLegs.forEach((leg, index) => {
      const item = appendText(list, "li", leg.hat || copy.transitLeg);
      const stages = doc.createElement("dl");
      STAGES.forEach((stage, i) => {
        appendText(stages, "dt", copy[stage]);
        const description = appendText(stages, "dd", copy[legStatuses[index][i]]);
        const source = leg.accessibility?.[stage]?.source;
        if (typeof source === "string" && source.startsWith("https://")) {
          const link = appendText(description, "a", ` · ${copy.source}`);
          link.href = source;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
        }
      });
      item.append(stages);
    });
    element.append(list);
  }
  appendText(element, "p", `${copy.walking} · ${walkingNotApplicable ? copy.walkingNotApplicable : copy.walkingUnknown}`);
  appendText(element, "p", copy.limits);
  return element;
}
