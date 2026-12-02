import packageInfo from "./package.json" with { type: "json" };
import { handleProxyHttpRequest } from "./server/proxyCore.js";

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);

    if (pathname === "/api/proxy") {
      return handleProxyHttpRequest(request, {
        edgeCache: globalThis.caches?.default,
        waitUntil: typeof ctx?.waitUntil === "function" ? (promise) => ctx.waitUntil(promise) : undefined,
      });
    }

    if (pathname === "/health") {
      return Response.json({
        ok: true,
        service: "istanbul-ulasim",
        version: packageInfo.version,
        runtime: "cloudflare-workers",
      });
    }

    return env.ASSETS.fetch(request);
  },
};
