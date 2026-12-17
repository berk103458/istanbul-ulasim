/**
 * Edge copy of the last good upstream answer, kept in the Cloudflare Cache API (`caches.default`).
 *
 * The in-memory LRU in cacheLayer.js lives in one isolate. Pages Functions and Workers start new
 * isolates all the time, each with an empty LRU, so the stale copy needed for STALE-FAILOVER was
 * usually missing in production. The Cache API is shared by every isolate in a data centre and needs
 * no binding or secret. It is best-effort and per data centre: a miss only means "no copy here".
 *
 * Outside Cloudflare (Node server, tests) there is no `caches.default` and `resolveEdgeCache()`
 * returns null, which turns every call here into a no-op.
 */

// Cache API keys must be GET requests with an http(s) URL; this host is never fetched.
const KEY_ORIGIN = "https://proxy-cache.istanbul-ulasim.invalid/v1/";
const STORED_AT = "X-Stored-At";
const FRESH_SEC = "X-Fresh-Sec";
const STALE_SEC = "X-Stale-Sec";
const UPSTREAM_STATUS = "X-Upstream-Status";

export function resolveEdgeCache(candidate) {
  const cache = candidate === undefined ? globalThis.caches?.default : candidate;
  return cache && typeof cache.match === "function" && typeof cache.put === "function" ? cache : null;
}

async function keyRequest(cacheKey) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cacheKey));
  const hash = Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return new Request(KEY_ORIGIN + hash, { method: "GET" });
}

/** Returns `{ value: { status, contentType, text }, stale }` like TwoTierCache.get, or null. */
export async function readEdgeCopy(cache, cacheKey, now = Date.now()) {
  if (!cache) return null;
  try {
    const res = await cache.match(await keyRequest(cacheKey));
    if (!res) return null;
    const storedAt = Number(res.headers.get(STORED_AT));
    const freshSec = Number(res.headers.get(FRESH_SEC));
    const staleSec = Number(res.headers.get(STALE_SEC));
    if (![storedAt, freshSec, staleSec].every(Number.isFinite)) return null;
    const ageMs = now - storedAt;
    if (ageMs < 0 || ageMs > (freshSec + staleSec) * 1000) return null;
    return {
      value: {
        status: Number(res.headers.get(UPSTREAM_STATUS)) || 200,
        contentType: res.headers.get("Content-Type") || "text/plain; charset=utf-8",
        text: await res.text(),
        fetchedAt: storedAt,
      },
      stale: ageMs > freshSec * 1000,
    };
  } catch {
    return null;
  }
}

export async function writeEdgeCopy(cache, cacheKey, value, ttlSec, staleSec, now = Date.now()) {
  if (!cache || ttlSec <= 0) return;
  try {
    // The copy is stored as a plain 200 so the Cache API keeps it; the real status travels in a header.
    await cache.put(await keyRequest(cacheKey), new Response(value.text, {
      status: 200,
      headers: {
        "Content-Type": value.contentType,
        "Cache-Control": `public, max-age=${ttlSec + staleSec}`,
        [STORED_AT]: String(now),
        [FRESH_SEC]: String(ttlSec),
        [STALE_SEC]: String(staleSec),
        [UPSTREAM_STATUS]: String(value.status),
      },
    }));
  } catch {
    // Best-effort: a failed write only means the next cold isolate has no stale copy.
  }
}
