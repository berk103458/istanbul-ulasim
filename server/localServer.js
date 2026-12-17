import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { handleProxyHttpRequest, CORS_HEADERS } from "./proxyCore.js";
import { sharedCache } from "./cacheLayer.js";
import { gateway } from "./apiGateway.js";
import { handleSseConnection, getFleetInBbox } from "./sseHub.js";
import { iettLiveBudget } from "./iettBudget.js";
import { isGoogleMapsConfigured, handleGoogleRoutes, handleGooglePlaces, handleGoogleGeocode } from "./googleMapsProxy.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const { version } = createRequire(import.meta.url)("../package.json");
const DIST_DIR = path.join(root, "dist");
const PUBLIC_DIR = path.join(root, "public");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".json", ".webmanifest", ".svg"]);

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > 2 * 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendCompressed(req, res, status, headers, bodyBuf, ext = ".json") {
  const ae = String(req.headers["accept-encoding"] || "");
  if (COMPRESSIBLE.has(ext) && ae.includes("gzip") && bodyBuf.length > 512) {
    zlib.gzip(bodyBuf, (err, gz) => {
      if (err) {
        res.writeHead(status, headers);
        res.end(bodyBuf);
        return;
      }
      res.writeHead(status, { ...headers, "Content-Encoding": "gzip", Vary: "Accept-Encoding" });
      res.end(gz);
    });
    return;
  }
  res.writeHead(status, headers);
  res.end(bodyBuf);
}

function sendJsonError(res, status, error) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error }));
}

function parseJsonBody(raw) {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return null;
  }
}

/** Caddy X-Forwarded-For'u istemci IP'siyle yazar; zincir varsa yalnız son (güvenilir) halka alınır. */
function clientIp(req) {
  const xff = String(req.headers["x-forwarded-for"] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return xff.at(-1) || req.socket?.remoteAddress || "unknown";
}

function isLoopback(req) {
  const a = req.socket?.remoteAddress || "";
  return !req.headers["x-forwarded-for"] && (a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1");
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      await handleRequest(req, res);
    } catch {
      // Hatalı istek (bozuk URL kodlaması vb.) süreci düşürmesin.
      sendJsonError(res, 400, "invalid_request");
    }
  });
}

async function handleRequest(req, res) {
  const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const ip = clientIp(req);

  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  if (reqUrl.pathname.startsWith("/api/")) {
    const rl = gateway.checkRateLimit(String(ip));
    if (!rl.allowed) {
      res.writeHead(429, {
        ...CORS_HEADERS,
        "Content-Type": "application/json; charset=utf-8",
        "Retry-After": String(rl.retryAfterSec),
      });
      res.end(JSON.stringify({ error: "Rate limit exceeded", retryAfterSec: rl.retryAfterSec }));
      return;
    }
  }

  if (reqUrl.pathname === "/api/stream") {
    return handleSseConnection(req, res, reqUrl, String(ip));
  }

  if (reqUrl.pathname === "/api/fleet") {
    try {
      const bbox = reqUrl.searchParams.get("bbox") || "";
      const buses = await getFleetInBbox(bbox);
      sendCompressed(
        req,
        res,
        200,
        { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=5" },
        Buffer.from(JSON.stringify({ ts: Date.now(), count: buses.length, buses }), "utf8"),
        ".json",
      );
    } catch (e) {
      sendJsonError(res, 502, "upstream_error");
    }
    return;
  }

  if (reqUrl.pathname === "/api/google/routes" && req.method === "POST") {
    const payload = parseJsonBody(await readBody(req).catch(() => "{}"));
    if (!payload) return sendJsonError(res, 400, "invalid_json");
    const out = await handleGoogleRoutes(payload);
    res.writeHead(out.status, { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(out.body));
    return;
  }

  if (reqUrl.pathname === "/api/google/places" && req.method === "POST") {
    const payload = parseJsonBody(await readBody(req).catch(() => "{}"));
    if (!payload) return sendJsonError(res, 400, "invalid_json");
    const out = await handleGooglePlaces(payload);
    res.writeHead(out.status, { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(out.body));
    return;
  }

  if (reqUrl.pathname === "/api/google/geocode" && req.method === "GET") {
    const out = await handleGoogleGeocode(reqUrl.searchParams.get("address") || "");
    res.writeHead(out.status, { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(out.body));
    return;
  }

  if (reqUrl.pathname === "/api/metrics") {
    // İç metrikler (devre kesici durumu, bellek) yalnız sunucunun kendisinden okunur.
    if (!isLoopback(req)) return sendJsonError(res, 404, "not_found");
    const m = { ...gateway.getMetrics(sharedCache.getMetrics()), iettLiveBudget: iettLiveBudget.stats() };
    res.writeHead(200, { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(m));
    return;
  }

  if (reqUrl.pathname === "/api/health" || reqUrl.pathname === "/health") {
    const m = gateway.getMetrics(sharedCache.getMetrics());
    res.writeHead(200, { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        ok: true,
        service: "istanbul-ulasim",
        version,
        googleMapsConfigured: isGoogleMapsConfigured(),
        redis: m.cache.redis,
        providers: m.providers,
        uptimeSec: m.uptimeSec,
      }),
    );
    return;
  }

  if (reqUrl.pathname === "/api/proxy") {
    try {
      const result = await handleProxyHttpRequest({
        method: req.method,
        url: reqUrl.href,
        headers: new Headers(req.headers["content-type"] ? { "Content-Type": req.headers["content-type"] } : {}),
        json: async () => JSON.parse(await readBody(req)),
      });
      sendCompressed(req, res, result.status, Object.fromEntries(result.headers), Buffer.from(await result.arrayBuffer()), ".json");
    } catch (e) {
      res.writeHead(400, { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "invalid_request" }));
    }
    return;
  }

  if (reqUrl.pathname.startsWith("/api/")) return sendJsonError(res, 404, "not_found");

  const baseDir = fs.existsSync(DIST_DIR) ? DIST_DIR : PUBLIC_DIR;
  let relPath = decodeURIComponent(reqUrl.pathname);
  if (relPath === "/") relPath = "/index.html";
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, "");
  let filePath = path.join(baseDir, safePath);

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(baseDir, "index.html");
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME[ext] || "application/octet-stream";
  const cacheHeader =
    safePath.includes("sw.js") || ext === ".html"
      ? "no-cache"
      : safePath.includes("assets")
        ? "public, max-age=31536000, immutable"
        : "public, max-age=3600";

  const buf = fs.readFileSync(filePath);
  sendCompressed(req, res, 200, { "Content-Type": mime, "Cache-Control": cacheHeader }, buf, ext);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4173;
  const server = createServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`Istanbul Ulasim v${version} local server listening on http://127.0.0.1:${port}`);
  });
}
