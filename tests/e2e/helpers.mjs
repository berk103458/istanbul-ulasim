// Shared helpers of the Playwright suites (not a spec).
// - mockNetwork: every /api/* and third-party request is answered here; nothing reaches a live
//   service. Unmatched requests get 503, so the app falls back to the bundled public/data files.
// - openApp: seeds localStorage with literal timestamps, installs a fixed clock and opens the app.
import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";

const dataFile = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), "utf8"));

/** Friday 27 November 2026, 12:00:05 in Istanbul. */
export const FIXED_TIME = "2026-11-27T09:00:05Z";
const FIXED_MS = Date.parse(FIXED_TIME);

export const json = (body, headers = {}) => ({
  status: 200,
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

/** İETT SOAP envelope whose <{method}Result> carries `inner` (JSON text or XML rows). */
export const soapResult = (method, inner) => ({
  status: 200,
  headers: { "content-type": "text/xml; charset=utf-8" },
  body:
    '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>' +
    `<${method}Response xmlns="http://tempuri.org/"><${method}Result>${inner}</${method}Result></${method}Response>` +
    "</soap:Body></soap:Envelope>",
});

const escapeXml = (text) => String(text).replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]);
/** SOAP result holding JSON text (the *_json İETT methods). */
export const soapJson = (method, value) => soapResult(method, escapeXml(JSON.stringify(value)));

/**
 * Routes every request of the context.
 * `handlers` are tried in order with `{ url, upstream, method, soapMethod, body, request }`:
 * `upstream` is the real target (unwrapped from /api/proxy), `soapMethod` the İETT SOAP action,
 * `body` the upstream request body.
 * A handler returns a `route.fulfill` options object, "continue", or undefined to pass.
 * Same-origin static files are served by the preview server; everything else gets 503.
 */
export async function mockNetwork(context, handlers = [], { log } = {}) {
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const sameOrigin = url.protocol.startsWith("http") && url.host === new URL(contextOrigin(context)).host;
    const isApi = sameOrigin && url.pathname.startsWith("/api/");
    // Browser → api.ibb.gov.tr directly (Bridge tries this before the proxy): İBB sends no CORS
    // headers, so the browser rejects it and the app falls back to /api/proxy.
    if (url.hostname === "api.ibb.gov.tr") return route.abort("failed");
    let upstream = url.href;
    let method = request.method();
    let soapMethod = "";
    let body = request.postData() || "";
    if (isApi && url.pathname === "/api/proxy") {
      let envelope = null;
      try {
        envelope = request.postDataJSON();
      } catch {
        // GET form of the proxy: the target is in the query string
      }
      upstream = url.searchParams.get("url") || envelope?.url || "";
      method = envelope?.method || method;
      body = typeof envelope?.body === "string" ? envelope.body : body;
      soapMethod = /tempuri\.org\/([\w]+)/.exec(envelope?.headers?.SOAPAction || "")?.[1] || "";
    }
    const info = { url, upstream, method, soapMethod, body, request };
    for (const handler of handlers) {
      const answer = await handler(info);
      if (answer === "continue") return route.continue();
      if (answer) return route.fulfill(answer);
    }
    if (sameOrigin && !isApi) return route.continue();
    log?.(`${method} ${upstream}${soapMethod ? ` [${soapMethod}]` : ""}`);
    return route.fulfill({ status: 503, contentType: "text/plain", body: "e2e: mocked as unavailable" });
  });
}

/**
 * Metro İstanbul API answered from the bundled public/data/metro-ag.json snapshot, so the Raylı
 * screens show the real network without a live service.
 */
export function metroHandlers({ statuses = [] } = {}) {
  const ag = dataFile("metro-ag.json");
  const ok = (Data) => json({ Success: true, Data });
  const lines = ag.hatlar.map((l) => {
    const [Color_R, Color_G, Color_B] = (/rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(l.renk) || [0, 102, 102, 102]).slice(1).map(Number);
    return {
      Id: l.id, Name: l.ad, LongDescription: l.uzun, Order: l.sira, IsActive: true,
      Color: { Color_R, Color_G, Color_B }, FirstTime: l.ilk, LastTime: l.son,
    };
  });
  const stations = ag.istasyonlar.map((s) => ({
    Id: s.id, Name: s.ad, Description: s.ad, LineId: s.hatId, LineName: s.hat, Order: s.sira,
    DetailInfo: { Latitude: s.lat, Longitude: s.lon },
  }));
  return [
    ({ upstream }) => {
      if (!upstream.includes("/MetroIstanbul/api/MetroMobile/V2/")) return undefined;
      if (upstream.endsWith("/GetLines")) return ok(lines);
      if (upstream.endsWith("/GetStations")) return ok(stations);
      if (upstream.endsWith("/GetServiceStatuses")) return ok(statuses);
      if (upstream.includes("/GetDirectionById/")) return ok([{ DirectionId: 1, DirectionName: "Gidiş" }, { DirectionId: 2, DirectionName: "Dönüş" }]);
      if (upstream.endsWith("/GetTimeTable")) return ok([{ LastStation: "Son durak", TimeInfos: { Times: ["12:06", "12:12", "12:18"] } }]);
      return undefined;
    },
  ];
}

const origins = new WeakMap();
function contextOrigin(context) {
  return origins.get(context) || "http://127.0.0.1";
}

/**
 * Seeds storage, mocks the network, fixes the clock and opens the app.
 * `storage` adds `ulasim.<key>` entries ({ t, d } envelopes are written for objects).
 */
export async function openApp(page, options = {}) {
  const {
    gorunum = null, mode = "light", lang = "tr", storage = {}, raw = {}, handlers = [], clock = true, path = "/", log,
    baseURL,
  } = options;
  // Seçim verilmezse eski "theme" kaydı yazılır: açık → İskele Tabelası, koyu → Koyu Peron geçişi sınanır.
  const theme = !gorunum || gorunum === "otomatik" ? (mode === "dark" ? "peron" : "iskele") : gorunum;
  const context = page.context();
  const origin = baseURL || process.env.E2E_BASE_URL || `http://127.0.0.1:${process.env.E2E_PORT || 4319}`;
  origins.set(context, origin);
  await mockNetwork(context, handlers, { log });
  await context.addInitScript(({ entries, raw, t }) => {
    // Only on the first document of the context: reloads must keep what the app stored.
    if (sessionStorage.getItem("e2e.seeded")) return;
    sessionStorage.setItem("e2e.seeded", "1");
    for (const [key, d] of Object.entries(entries)) localStorage.setItem(`ulasim.${key}`, JSON.stringify({ t, d }));
    for (const [key, value] of Object.entries(raw)) localStorage.setItem(key, value);
  }, {
    entries: { ...(gorunum ? { gorunum } : { theme: mode }), ...storage },
    raw: { "ulasim.lang": lang, ...raw },
    t: FIXED_MS,
  });
  if (clock) await page.clock.install({ time: new Date(FIXED_TIME) });
  await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
  await page.goto(origin + path, { waitUntil: "load" });
  await page.locator(`html[data-theme="${theme}"][data-color-mode="${mode}"]`).waitFor({ state: "attached" });
  await settle(page);
  return page;
}

/** Waits until the loading skeletons are replaced by content or an empty/error state. */
export async function settle(page) {
  await page.locator("#icerik > :not(#ilkEkran)").first().waitFor();
  await expect(page.locator("#icerik .skeleton, #altModal:not([hidden]) .skeleton")).toHaveCount(0, { timeout: 30_000 });
}

export async function openTab(page, name) {
  await page.locator(`#sekmeler button[data-sekme="${name}"]`).click();
  await settle(page);
}

/** Boş rota formu ayrı sekme değildir: "Nereye?" aramasındaki "Rota planla" satırından açılır. */
export async function openRoute(page) {
  await page.locator("#homeSearchInput").click();
  await page.locator("#homeSearchResults [data-home-result]").filter({ hasText: /Rota planla|Plan a route/ }).click();
  await page.locator("#yer_nereye").waitFor();
  await settle(page);
}

export async function openLineTab(page, name) {
  await openTab(page, "hatlar");
  await page.locator(`#altSekmeler button[data-sekme="${name}"]`).click();
  await settle(page);
}

/** Collects uncaught page errors; assert `errors` is empty at the end of a spec. */
export function trackPageErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}
