import assert from "node:assert/strict";
import test from "node:test";

import { Plan } from "../../src/core/router.js";
import { RouteEngine } from "../../src/engines/routeEngine.js";
import {
  createRouteAccessibilityPreference,
  createRouteAccessibilitySummary,
} from "../../src/ui/routeAccessibility.js";

// Small DOM double for the component's DOM construction and change event wiring.
class Element extends EventTarget {
  constructor(tagName) {
    super();
    this.tagName = tagName;
    this.children = [];
    this.textContent = "";
  }

  append(...children) {
    this.children.push(...children);
  }
}

const document = { createElement: (tagName) => new Element(tagName) };
const render = (route, options = {}) => createRouteAccessibilitySummary(route, {
  enabled: true, document, ...options,
});
const text = (node) => [node.textContent, ...node.children.map((child) =>
  typeof child === "string" ? child : text(child))].join(" ").trim();
const summaryLine = (summary) => summary.children[0].textContent;
const walkLine = (summary) => summary.children.at(-2).textContent;
const stageRows = (summary, index = 0) => summary.children[1].children[index].children[0].children
  .map(({ tagName, textContent }) => [tagName, textContent]);
const verified = { status: "verified", source: "https://example.test/access" };
const blocked = { status: "blocked", source: "https://example.test/barrier" };
const tram = {
  tur: "tram", hat: "T1",
  accessibility: { boarding: verified, vehicle: verified, alighting: verified },
};

test("preference uses a native labelled checkbox, starts off, and preserves other search options", () => {
  const changes = [];
  const preference = createRouteAccessibilityPreference({ document, onChange: (value) => changes.push(value) });
  const { element, optionsForSearch, setLanguage } = preference;
  const [input, , caption] = element.children;
  assert.equal(element.tagName, "label");
  assert.equal(input.tagName, "input");
  assert.equal(input.type, "checkbox");
  assert.equal(input.checked, false);
  assert.equal(input.tabIndex, undefined);
  assert.equal(element.lang, "tr");
  assert.equal(caption.textContent, "Basamaksız toplu taşımayı tercih et");
  assert.deepEqual(optionsForSearch(), {});

  const yasakHat = new Set(["T5"]);
  const base = Object.freeze({ accessible: true, yasakHat });
  assert.deepEqual(optionsForSearch(base), { yasakHat });
  input.checked = true;
  input.dispatchEvent(new Event("change"));
  const searchOptions = optionsForSearch({ yasakHat });
  assert.deepEqual(searchOptions, { accessible: true, yasakHat });
  assert.equal(searchOptions.yasakHat, yasakHat);
  setLanguage("en");
  assert.equal(element.lang, "en");
  assert.equal(caption.textContent, "Prefer step-free public transport");
  assert.equal(element.children[0], input);
  assert.equal(input.checked, true);

  input.checked = false;
  input.dispatchEvent(new Event("change"));
  assert.deepEqual(changes, [true, false]);
  assert.deepEqual(optionsForSearch(base), { yasakHat });
  assert.equal(searchOptions.accessible, true);
});

test("disabled searches do not add a summary for legacy or annotated results", () => {
  const legacy = { bacaklar: [{ tur: "otobus", hat: "15" }] };
  const annotated = { bacaklar: [tram] };
  assert.equal(createRouteAccessibilitySummary(legacy), null);
  assert.equal(render(annotated, { enabled: false }), null);
  assert.equal(render(null), null);
  const summary = render(legacy);
  assert.match(summaryLine(summary), /Erişim bilgisi eksik/);
  assert.match(walkLine(summary), /Basamaksız geçiş bilgisi eksik/);
  assert.deepEqual(stageRows(summary).filter(([tag]) => tag === "dd").map(([, value]) => value),
    Array(3).fill("Erişim bilgisi eksik"));
});

test("published, blocked and missing stage evidence remain distinct in a mixed itinerary", () => {
  const summary = render({
    bacaklar: [tram, { tur: "yuru", m: 0 }, {
      tur: "metro", hat: "M4", accessibility: { boarding: verified, alighting: blocked },
    }],
    accessibility: { status: "unknown", walkingStatus: "unknown" },
  });
  assert.equal(summary.lang, "tr");
  assert.equal(summaryLine(summary), "Toplu taşıma erişimi · Bilinen engel var");
  assert.deepEqual(stageRows(summary, 1), [
    ["dt", "Biniş"], ["dd", "Yayımlanmış erişim bilgisi var"],
    ["dt", "Araç"], ["dd", "Erişim bilgisi eksik"],
    ["dt", "İniş"], ["dd", "Bilinen engel var"],
  ]);
  assert.equal(walkLine(summary), "Yaya yolu ve aktarmalar · Basamaksız geçiş bilgisi eksik");
  assert.match(text(summary), /Asansör ve rampaların güncel durumu bilinmiyor/);
});

test("an aggregate label cannot turn missing stages into published evidence or hide a known barrier", () => {
  const route = { bacaklar: [tram, { tur: "otobus", accessibility: { vehicle: { status: "live" } } }] };
  assert.match(summaryLine(render({ ...route, accessibility: { status: "verified" } })), /Erişim bilgisi eksik/);
  assert.match(summaryLine(render({ ...route, accessibility: { status: "blocked" } })), /Bilinen engel var/);
  assert.match(summaryLine(render({ accessibility: { status: "verified" } })), /Erişim bilgisi eksik/);
});

test("walking-only, real walking, and zero-metre endpoints get different summaries where applicable", () => {
  const walkingOnly = render({ bacaklar: [{ tur: "yuru", m: 300 }] }, { lang: "en" });
  assert.equal(walkingOnly.lang, "en");
  assert.match(summaryLine(walkingOnly), /has no public transport legs/);
  assert.match(walkLine(walkingOnly), /Step-free path information incomplete/);

  const accessibility = { status: "verified", walkingStatus: "not_applicable", liveStatus: "verified", guaranteed: true };
  const direct = render({ bacaklar: [{ tur: "yuru", m: 0 }, tram], accessibility }, { lang: "en" });
  assert.match(summaryLine(direct), /Published access information available/);
  assert.match(walkLine(direct), /No walking or transfer leg/);
  assert.match(text(direct), /Current lift and ramp availability is unknown/);
  assert.match(text(direct), /Step-free access for the full route is not guaranteed/);
  assert.deepEqual(stageRows(direct).filter(([tag]) => tag === "dt").map(([, value]) => value),
    ["Boarding", "Vehicle", "Alighting"]);

  for (const legs of [[{ tur: "yuru", m: 100 }, tram], [{ tur: "yuru" }, tram], [tram, tram]]) {
    assert.match(walkLine(render({ bacaklar: legs, accessibility }, { lang: "en" })), /Step-free path information incomplete/);
  }
});

test("the same preference options work with Plan.hesapla and RouteEngine.compute", { timeout: 10000 }, async () => {
  const from = { ad: "Başlangıç", lat: 41.01, lon: 28.93 };
  const to = { ad: "Varış", lat: 41.01, lon: 28.99 };
  const departure = 720;
  const data = {
    marmaray: false, gun: 3, saat: departure,
    hatlar: ["T3", "M4", "T1"].map((ad, i) => ({ ad, id: i + 1 })),
    istasyonlar: [1, 2, 3].flatMap((hatId) => [from, to].map((stop, i) => ({
      ...stop, id: `${hatId}:${i}`, hatId, sira: i + 1,
    }))),
  };
  const ag = Plan.kur(data);
  await RouteEngine.initGraph(data);
  const preference = createRouteAccessibilityPreference({ document });

  for (const enabled of [false, true]) {
    preference.element.children[0].checked = enabled;
    const options = preference.optionsForSearch();
    const routes = Plan.hesapla(ag, from, to, departure, options, 2);
    const engineResult = await RouteEngine.compute(from, to, departure, options, 2);
    assert.deepEqual(engineResult.sonuc, routes);
    assert.equal(routes[0].imza, enabled ? "T1" : "T3");
    const summary = render(routes[0], { enabled: options.accessible });
    if (enabled) assert.match(summaryLine(summary), /Yayımlanmış erişim bilgisi var/);
    else assert.equal(summary, null);
  }
});
