import { handleProxyHttpRequest } from "../../server/proxyCore.js";

// The Cache API copy lets a cold isolate serve STALE-FAILOVER for live positions (server/edgeStaleCache.js).
export async function onRequest(context) {
  return handleProxyHttpRequest(context.request, {
    edgeCache: globalThis.caches?.default,
    waitUntil: typeof context.waitUntil === "function" ? (promise) => context.waitUntil(promise) : undefined,
  });
}
