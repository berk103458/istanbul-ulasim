import packageInfo from "./package.json" with { type: "json" };
import { handleProxyHttpRequest } from "./server/proxyCore.js";
import { handleErrorReport } from "./server/errorReport.js";

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);

    if (pathname === "/api/proxy") {
      return handleProxyHttpRequest(request, {
        edgeCache: globalThis.caches?.default,
        waitUntil: typeof ctx?.waitUntil === "function" ? (promise) => ctx.waitUntil(promise) : undefined,
      });
    }

    if (pathname === "/api/err") return handleErrorReport(request);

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
