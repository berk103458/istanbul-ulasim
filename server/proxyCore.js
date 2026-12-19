import { sharedCache } from "./cacheLayer.js";
import { gateway } from "./apiGateway.js";
import { readEdgeCopy, resolveEdgeCache, writeEdgeCopy } from "./edgeStaleCache.js";
import { IETT_LIVE_STALE_SEC, iettDemandKey, iettLiveBudget, isIettLiveService } from "./iettBudget.js";

// Shared SSRF-safe allowlisted CORS proxy + 2-tier cache + request coalescing + circuit breaker
const ALLOWED_HOSTS = new Set([
  "api.ibb.gov.tr",
  "sehirhatlari.istanbul",
  "www.sehirhatlari.istanbul",
  "tkmservices.ibb.gov.tr",
  "api.transitous.org",
  // Havalimanı canlı hava gözlemi (METAR): hava teması için.
  "aviationweather.gov",
]);

const DEFAULT_UA = "Mozilla/5.0 (Linux; Android 14; Mobile) IstanbulUlasim/5.0 (+https://istanbululasim.org)";
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;

function proxyError(status, error) {
  return {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    text: JSON.stringify({ error }),
  };
}

export function isAllowedUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    // Yalnız varsayılan HTTPS portu: izinli hostlarda port taraması ve düz HTTP'den önbellek zehirlenmesi olmasın.
    if (u.protocol !== "https:" || u.port !== "") return false;
    return ALLOWED_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function getCacheTtlSeconds(url, body = "") {
  const lower = String(url).toLowerCase();
  const bodyStr = String(body || "");
  if (lower.includes("gethatotokonum") || bodyStr.includes("GetHatOtoKonum")) return 5;
  if (lower.includes("getfiloarackonum") || bodyStr.includes("GetFiloAracKonum")) return 6;
  if (lower.includes("segmentdata") || lower.includes("trafficindex") || lower.includes("currentannouncement")) return 30;
  if (lower.includes("getduyurular") || bodyStr.includes("GetDuyurular")) return 180;
  if (lower.includes("ispark/park")) return 120;
  if (lower.includes("sehirhatlari.istanbul")) return 600;
  if (lower.includes("aviationweather.gov")) return 300;
  if (
    lower.includes("gethat_json") ||
    bodyStr.includes("GetHat_json") ||
    lower.includes("durakdetay") ||
    bodyStr.includes("DurakDetay_GYY") ||
    lower.includes("planlanansefersaati") ||
    bodyStr.includes("GetPlanlananSeferSaati") ||
    lower.includes("metroistanbul")
  ) {
    return 600;
  }
  return 0;
}

function isLivePosition(url, body = "") {
  const lower = String(url).toLowerCase();
  const bodyStr = String(body || "");
  return (
    lower.includes("gethatotokonum") ||
    bodyStr.includes("GetHatOtoKonum") ||
    lower.includes("getfiloarackonum") ||
    bodyStr.includes("GetFiloAracKonum")
  );
}

export function getStaleTtlSeconds(url, body = "") {
  if (isIettLiveService(url)) return IETT_LIVE_STALE_SEC;
  return isLivePosition(url, body) ? 120 : 300;
}

/** Kopyanın yaşı (sn); bilinmiyorsa null. */
function copyAgeSec(hit) {
  const at = Number(hit?.value?.fetchedAt);
  return Number.isFinite(at) ? Math.max(0, Math.round((Date.now() - at) / 1000)) : null;
}

// İETT bütçesi yetmediğinde eldeki son kopya; yaşı başlıkta bildirilir.
function budgetStale(hit, retryAfter) {
  const age = copyAgeSec(hit);
  return {
    status: hit.value.status,
    headers: {
      "Content-Type": hit.value.contentType,
      "Cache-Control": "no-store",
      "X-Proxy-Cache": "STALE-BUDGET",
      "X-Proxy-Cache-Layer": cacheLayer(hit),
      ...(age != null ? { "X-Data-Age": String(age) } : {}),
      "Retry-After": String(retryAfter),
    },
    text: hit.value.text,
  };
}

// The per-line live position call (GetHatOtoKonum), polled every few seconds by every open client.
// The whole-fleet call (GetFiloAracKonum) is much larger and rarer and keeps the default handling.
function isLinePosition(url, body = "") {
  return String(url).toLowerCase().includes("gethatotokonum") || String(body || "").includes("GetHatOtoKonum");
}

export const UPSTREAM_TIMEOUT_MS = 25000;
// İETT canlı konum servisi yoğunken 10 sn'yi aşabiliyor; 8 sn'lik sınır isteklerin çoğunu
// "zaman aşımı"na çeviriyordu. Önbellekte kopya varsa yine STALE-FAILOVER döner.
export const LIVE_UPSTREAM_TIMEOUT_MS = 20000;

// Line positions are worthless after a few seconds, so a hanging upstream is cut early and the
// stale copy (or a structured error) reaches the client before its own 12 s timeout.
export function getUpstreamTimeoutMs(url, body = "") {
  return isLinePosition(url, body) ? LIVE_UPSTREAM_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS;
}

// X-Proxy-Cache-Layer tells which copy answered: "memory" (this isolate) or "edge" (Cache API).
const cacheLayer = (hit) => (hit.layer === "edge" ? "edge" : "memory");

function staleFailover(hit) {
  return {
    status: hit.value.status,
    headers: {
      "Content-Type": hit.value.contentType,
      "X-Proxy-Cache": "STALE-FAILOVER",
      "X-Proxy-Cache-Layer": cacheLayer(hit),
    },
    text: hit.value.text,
  };
}

/**
 * `edgeCache` is a Cloudflare Cache API cache (`caches.default`); it defaults to the global one and
 * is skipped where none exists (Node, tests). `waitUntil` lets the edge write outlive the response.
 */
/** Circuit-breaker key: provider plus the upstream path (e.g. "iett:/iett/FiloDurum/SeferGerceklesme.asmx"). */
export function breakerKey(provider, url) {
  try {
    return `${provider}:${new URL(url).pathname}`;
  } catch {
    return provider;
  }
}

export async function handleProxyRequest(
  { url, method = "GET", headers = {}, body = null },
  { edgeCache, waitUntil } = {},
) {
  if (!url || !isAllowedUrl(url)) {
    return proxyError(403, "Forbidden target host");
  }

  const upperMethod = String(method || "GET").toUpperCase();
  if (upperMethod !== "GET" && upperMethod !== "POST") {
    return {
      status: 405,
      headers: { "Content-Type": "application/json; charset=utf-8" },
      text: JSON.stringify({ error: "Method not allowed" }),
    };
  }

  const provider = gateway.detectProvider(url);
  // One breaker per upstream service (provider + path): a slow live-position endpoint must not
  // block stop lists, timetables or announcements of the same provider.
  const breaker = breakerKey(provider, url);
  const safeHeaders = { "User-Agent": DEFAULT_UA };
  if (headers && typeof headers === "object") {
    for (const [k, v] of Object.entries(headers)) {
      const lk = k.toLowerCase();
      if (["content-type", "soapaction", "accept"].includes(lk) && typeof v === "string") {
        safeHeaders[lk] = v;
      }
    }
  }

  // Yanıt biçimini değiştiren başlıklar anahtara girer; aksi hâlde biri farklı Accept/SOAPAction ile
  // ortak önbelleği zehirleyebilir.
  const varyKey = ["accept", "content-type", "soapaction"].map((h) => safeHeaders[h] || "").join("|");
  const cacheKey = `${upperMethod}:${url}:${varyKey}:${body ? String(body) : ""}`;
  // İETT canlı konum servisi saatte en çok 100 istek kabul ediyor (bkz. iettBudget.js): kopya, etkin
  // hat sayısına göre uzayan bir süre taze sayılır, üst servise yalnız bütçe izin verirse gidilir.
  const iettLive = isIettLiveService(url);
  if (iettLive) iettLiveBudget.noteDemand(iettDemandKey(body));
  const ttlSec = iettLive ? iettLiveBudget.intervalSec() : getCacheTtlSeconds(url, body);
  const staleSec = getStaleTtlSeconds(url, body);

  // The edge copy is only kept for line positions: it is the one request polled every few seconds,
  // where a cold isolate without a stale copy turns each upstream hiccup into a user-visible error.
  const edge = ttlSec > 0 && isLinePosition(url, body) ? resolveEdgeCache(edgeCache) : null;

  let hit = ttlSec > 0 ? await sharedCache.getWithRedisFallback(cacheKey, { allowStale: true }) : null;
  if (edge && (!hit || hit.stale)) {
    // This isolate has nothing fresh; another isolate in the same data centre may have.
    const edgeHit = await readEdgeCopy(edge, cacheKey);
    if (edgeHit && (!hit || !edgeHit.stale)) hit = { ...edgeHit, layer: "edge" };
  }
  if (iettLive && hit) {
    // Taze sayılma süresi, kopya yazıldığı andaki değil bugünkü hat sayısına göre belirlenir.
    const age = copyAgeSec(hit);
    if (age != null && age >= ttlSec) hit = { ...hit, stale: true };
  }
  if (hit && !hit.stale) {
    const age = iettLive ? copyAgeSec(hit) : null;
    gateway.recordRequestLatency(0.1, false);
    return {
      status: hit.value.status,
      headers: {
        "Content-Type": hit.value.contentType,
        "Cache-Control": `public, max-age=${ttlSec}, s-maxage=${ttlSec}`,
        "X-Proxy-Cache": "HIT",
        "X-Proxy-Cache-Layer": cacheLayer(hit),
        ...(age != null ? { "X-Data-Age": String(age) } : {}),
      },
      text: hit.value.text,
    };
  }

  if (gateway.isCircuitOpen(breaker)) {
    if (hit) return staleFailover(hit);
    const retryAfter = gateway.getRetryAfterSec(breaker);
    return {
      status: 503,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Retry-After": String(retryAfter),
      },
      text: JSON.stringify({ error: "circuit_open", provider, retryAfter }),
    };
  }

  return gateway.coalesce(cacheKey, async () => {
    // Jeton, birleştirilmiş isteklerin yalnız biri için harcanır.
    if (iettLive && !iettLiveBudget.tryTake()) {
      const retryAfter = Math.max(1, iettLiveBudget.secondsUntilToken());
      if (hit) return budgetStale(hit, retryAfter);
      return {
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8", "Retry-After": String(retryAfter) },
        text: JSON.stringify({ error: "rate_budget", provider, retryAfter }),
      };
    }
    const t0 = performance.now();
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, getUpstreamTimeoutMs(url, body));
    const isProbe = gateway.markProbeStart(breaker);
    try {
      let target = url;
      let options = {
        method: upperMethod,
        headers: safeHeaders,
        body: upperMethod === "POST" && body != null ? String(body) : undefined,
        signal: controller.signal,
        redirect: "manual",
      };
      let res;
      for (let redirects = 0; ; redirects++) {
        res = await fetch(target, options);
        const location = REDIRECT_STATUSES.has(res.status) ? res.headers.get("location") : null;
        if (location === null) break;

        if (res.body) void res.body.cancel().catch(() => {});
        let nextUrl;
        try {
          nextUrl = new URL(location, target).href;
        } catch {
          return proxyError(403, "Invalid redirect target");
        }
        if (!isAllowedUrl(nextUrl)) return proxyError(403, "Forbidden redirect target host");
        if (redirects >= MAX_REDIRECTS) return proxyError(502, "Too many upstream redirects");

        // Preserve fetch's POST-to-GET behavior on 301, 302, and 303.
        if (options.method === "POST" && [301, 302, 303].includes(res.status)) {
          const headers = Object.fromEntries(Object.entries(options.headers)
            .filter(([name]) => name.toLowerCase() !== "content-type"));
          options = { ...options, method: "GET", body: undefined, headers };
        }
        target = nextUrl;
      }
      const text = await res.text();
      const contentType = res.headers.get("content-type") || "text/plain; charset=utf-8";
      const ms = performance.now() - t0;

      if (res.status >= 200 && res.status < 400) {
        gateway.recordSuccess(breaker, ms);
        if (ttlSec > 0) {
          const value = { status: res.status, contentType, text, fetchedAt: Date.now() };
          sharedCache.set(cacheKey, value, ttlSec, staleSec);
          if (edge) {
            const write = writeEdgeCopy(edge, cacheKey, value, ttlSec, staleSec);
            if (typeof waitUntil === "function") waitUntil(write);
            else await write;
          }
        }
      } else {
        // Yalnız servis tarafı arızaları (ağ geçidi/aşırı yük) devre kesiciyi besler. 4xx ve SOAP fault
        // 500'leri isteğin kendisinden kaynaklanır; saldırgan bunlarla devreyi herkese kapatamasın.
        if (res.status >= 502 || res.status === 429) gateway.recordFailure(breaker, ms);
        if (res.status >= 500 && hit) return staleFailover(hit);
      }

      const responseHeaders = {
        "Content-Type": contentType,
        "Cache-Control": ttlSec > 0 ? `public, max-age=${ttlSec}, s-maxage=${ttlSec}` : "no-store",
        "X-Proxy-Cache": "MISS",
      };
      if (res.status === 503) {
        responseHeaders["Retry-After"] = res.headers.get("retry-after") || String(gateway.getRetryAfterSec(breaker));
      }

      return {
        status: res.status,
        headers: responseHeaders,
        text,
      };
    } catch (err) {
      gateway.recordFailure(breaker, performance.now() - t0);
      if (hit) return staleFailover(hit);
      // A generic code only: the raw error text can carry internal host names or stack details.
      const aborted = timedOut || err?.name === "AbortError" || err?.name === "TimeoutError";
      return proxyError(502, aborted ? "upstream_timeout" : "upstream_unreachable");
    } finally {
      if (isProbe) gateway.markProbeEnd(breaker);
      clearTimeout(timer);
    }
  });
}

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, SOAPAction",
};

function proxyResponse({ status, headers, text }, colo = null) {
  return new Response([204, 205, 304].includes(status) ? null : text, {
    status,
    // X-Proxy-Colo: isteği karşılayan Cloudflare veri merkezi (İBB'ye erişim sorunlarının tanısı için).
    headers: {
      ...CORS_HEADERS,
      ...headers,
      // Üst sunucudan gelen HTML bizim kökenimizde çalışmasın (XSS).
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      ...(colo ? { "X-Proxy-Colo": colo } : {}),
    },
  });
}

export async function handleProxyHttpRequest(request, options) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  let payload;
  if (request.method === "GET") {
    const url = new URL(request.url).searchParams.get("url") || "";
    payload = { url, method: "GET" };
  } else if (request.method === "POST") {
    const type = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (type !== "application/json") {
      return proxyResponse(proxyError(400, "Expected application/json content type"));
    }
    payload = await request.json().catch(() => null);
    if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
      return proxyResponse(proxyError(400, "Expected a JSON object"));
    }
  } else {
    return proxyResponse(proxyError(405, "Method not allowed"));
  }

  return proxyResponse(await handleProxyRequest(payload, options), request.cf?.colo || null);
}
