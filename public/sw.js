// Replaced at build time (scripts/sw-build.mjs via vite.config.js) with the package version plus
// a hash of the shipped files, the hashed assets of this build and the offline precache list.
// The unbuilt file keeps a parseable placeholder; such a worker refuses to install.
const BUILD = /*__SW_BUILD__*/{ version: "dev", appVersion: "dev", assets: null, precache: [] }/*__SW_BUILD_END__*/;
const CACHE_VERSION = BUILD.version;
const CACHE_PREFIX = "istanbul-ulasim-";
// The shell cache keeps its name across builds: hashed assets are immutable, so unchanged
// chunks (MapLibre in particular) are not downloaded again after a deploy. Entries of older
// builds are pruned on activate.
const APP_CACHE = `${CACHE_PREFIX}shell-v6`;
const DATA_CACHE = `${CACHE_PREFIX}data-${BUILD.appVersion}`;
const TILE_CACHE = `${CACHE_PREFIX}tiles-v2`;
// Sayfanın kendi harita deposu (src/map/tileStore.js); service worker yalnız silmez.
const MAP_STORE = "ulasim-harita-v1";
const VALID_CACHES = new Set([APP_CACHE, DATA_CACHE, TILE_CACHE, MAP_STORE]);

const TILE_MAX_ENTRIES = 2000;
const TILE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const TILE_TRIM_EVERY = 50;
const TILE_STAMP_HEADER = "x-sw-cached-at";

const NAVIGATION_TIMEOUT_MS = 4000;
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/favicon.png",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
];

const OFFLINE_RAIL_DATA = [
  "./data/metro-ag.json",
  "./data/rail-schematic.json",
  "./data/rail-exits.json",
  "./data/istasyon-girisleri.json",
];

const LIVE_API_HOSTS = [
  "ibb.gov.tr",
  "transitous.org",
  "sehirhatlari.istanbul",
];

const TILE_HOSTS = [
  "basemaps.cartocdn.com",
  "tile.openstreetmap.org",
  "arcgisonline.com",
];

function isApiRequest(url) {
  return (
    url.pathname.startsWith("/api/") ||
    LIVE_API_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
  );
}

function isStaticDataRequest(url) {
  return (
    url.origin === self.location.origin &&
    /\/data\/[^/]+\.json$/i.test(url.pathname)
  );
}

function isTileRequest(url) {
  return TILE_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

function isHashedAssetRequest(url) {
  return url.origin === self.location.origin && /\/assets\//.test(url.pathname);
}

function offlineJsonResponse() {
  return new Response(
    JSON.stringify({ ok: false, offline: true, error: "Çevrimdışı modda canlı veriye ulaşılamıyor." }),
    {
      status: 503,
      statusText: "Service Unavailable",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    }
  );
}

function offlineHtmlResponse() {
  const html = `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#0f62fe">
  <title>BeMu İstanbul Ulaşım — Çevrimdışı</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#0c1017;color:#f3f6fc}
    main{max-width:360px;width:100%;padding:24px;border-radius:18px;background:#151b24;border:1px solid rgba(255,255,255,.1);text-align:center}
    h1{margin:0 0 8px;font-size:20px}
    p{margin:0 0 18px;color:#9aa6ba;font-size:14px;line-height:1.5}
    button{min-height:44px;padding:10px 18px;border:0;border-radius:12px;background:#5c9aff;color:#0b111c;font-weight:700;font-size:14px;cursor:pointer}
  </style>
</head>
<body>
  <main>
    <h1>Çevrimdışı Mod</h1>
    <p>İnternet bağlantısı bulunamadı. Bağlantınız geri geldiğinde sayfayı yenileyebilirsiniz.</p>
    <button type="button" onclick="location.reload()">Tekrar Dene</button>
  </main>
</body>
</html>`;
  return new Response(html, {
    status: 503,
    statusText: "Offline",
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function extractShellBundleAssets(htmlText) {
  const found = new Set();
  const re = /(?:src|href)=["'](\.?\/assets\/[^"']+)["']/gi;
  let match;
  while ((match = re.exec(htmlText)) !== null) {
    found.add(match[1]);
  }
  return [...found];
}

// Application chunk, lazy offline views and their imports, listed by the build.
async function precacheBuildAssets(cache) {
  if (!Array.isArray(BUILD.assets)) throw new Error("Service worker build info is missing");
  const missing = [];
  for (const file of BUILD.precache) {
    const url = `./${file}`;
    if (!(await cache.match(url, { ignoreVary: true }))) missing.push(url);
  }
  await cache.addAll(missing);
}

// Cache entries carry their own timestamp because the Cache API does not record one.
function stampTile(response) {
  if (response.type === "opaque") return response;
  const headers = new Headers(response.headers);
  headers.set(TILE_STAMP_HEADER, String(Date.now()));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function isTileExpired(response) {
  const stamp = Number(response.headers.get(TILE_STAMP_HEADER));
  return stamp > 0 && Date.now() - stamp > TILE_MAX_AGE_MS;
}

// cache.keys() is in insertion order, so dropping from the front removes the oldest tiles.
async function trimTileCache({ expire = false } = {}) {
  const cache = await caches.open(TILE_CACHE);
  let keys = await cache.keys();
  if (expire) {
    const kept = [];
    for (const key of keys) {
      const response = await cache.match(key, { ignoreVary: true });
      if (response && isTileExpired(response)) await cache.delete(key);
      else kept.push(key);
    }
    keys = kept;
  }
  const excess = keys.length - TILE_MAX_ENTRIES;
  if (excess > 0) await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
}

let tilePutsUntilTrim = 1;
async function storeTile(cache, request, response) {
  await cache.put(request, stampTile(response));
  if (--tilePutsUntilTrim > 0) return;
  tilePutsUntilTrim = TILE_TRIM_EVERY;
  await trimTileCache();
}

// Drop hashed /assets/ files that the current build no longer ships.
async function pruneStaleAssets() {
  if (!Array.isArray(BUILD.assets)) return;
  const current = new Set(BUILD.assets.map((file) => new URL(`./${file}`, self.location.href).href));
  const cache = await caches.open(APP_CACHE);
  const keys = await cache.keys();
  await Promise.all(
    keys
      .filter((request) => {
        const url = new URL(request.url);
        url.search = "";
        url.hash = "";
        return isHashedAssetRequest(url) && !current.has(url.href);
      })
      .map((request) => cache.delete(request))
  );
}

async function precacheShell() {
  const cache = await caches.open(APP_CACHE);
  const discovered = [];

  try {
    const indexRes = await fetch("./index.html", { cache: "reload" });
    if (indexRes && indexRes.ok) {
      const htmlText = await indexRes.clone().text();
      await Promise.all([
        cache.put("./index.html", indexRes.clone()),
        cache.put("./", indexRes),
      ]);
      discovered.push(...extractShellBundleAssets(htmlText));
    }
  } catch {
    // Fallback to regular cache loop below
  }

  const assetsToCache = [...new Set([...SHELL_ASSETS, ...discovered])];
  await Promise.allSettled(
    assetsToCache.map(async (asset) => {
      if (asset === "./" || asset === "./index.html") {
        const existing = await cache.match(asset);
        if (existing) return;
      }
      const res = await fetch(asset);
      if (res && res.ok) {
        await cache.put(asset, res);
      }
    })
  );
}

self.addEventListener("install", (event) => {
  const railData = caches.open(DATA_CACHE).then((cache) => cache.addAll(OFFLINE_RAIL_DATA));
  const shell = precacheShell().then(() => caches.open(APP_CACHE)).then(precacheBuildAssets);
  event.waitUntil(Promise.all([shell, railData]).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !VALID_CACHES.has(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => pruneStaleAssets().catch(() => {}))
      .then(() => self.clients.claim())
  );
});

// The tile sweep reads every entry, so it must not hold back clients.claim().
self.addEventListener("activate", (event) => {
  event.waitUntil(trimTileCache({ expire: true }).catch(() => {}));
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
  if (event.data?.type === "GET_VERSION") {
    event.ports?.[0]?.postMessage({ version: CACHE_VERSION });
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // 1) Live API / proxy requests: strictly network-only (never cached by SW)
  if (isApiRequest(url)) {
    const accept = request.headers.get("accept") || "";
    if (request.method !== "GET" || accept.includes("text/event-stream")) {
      return;
    }
    event.respondWith(fetch(request).catch(() => offlineJsonResponse()));
    return;
  }

  if (request.method !== "GET") return;

  // 2) Bundled static datasets (public/data/*.json): stale-while-revalidate
  if (isStaticDataRequest(url)) {
    event.respondWith(
      caches.open(DATA_CACHE).then(async (cache) => {
        const cached = await cache.match(request, { ignoreVary: true });
        const networkPromise = fetch(request)
          .then(async (res) => {
            if (res && res.ok) {
              await cache.put(request, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const networkRes = await networkPromise;
        return networkRes || offlineJsonResponse();
      })
    );
    return;
  }

  // 3) Map tiles: cache-first (bounded, refreshed after 7 days) with offline fallback
  if (isTileRequest(url)) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async (cache) => {
        const cached = await cache.match(request, { ignoreVary: true });
        if (cached && !isTileExpired(cached)) return cached;
        try {
          const res = await fetch(request);
          if (res && res.ok) {
            event.waitUntil(storeTile(cache, request, res.clone()).catch(() => {}));
          }
          return res;
        } catch {
          // An expired tile is still better than a hole in the offline map.
          return cached || Response.error();
        }
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // 4) Document navigations: network-first, fallback to cached app shell or offline page
  if (request.mode === "navigate") {
    const cachedShell = async () => {
      const cache = await caches.open(APP_CACHE);
      return (
        (await cache.match(request, { ignoreSearch: true, ignoreVary: true })) ||
        (await cache.match("./index.html", { ignoreVary: true })) ||
        (await cache.match("./", { ignoreVary: true })) ||
        null
      );
    };
    // Yalnız uygulamanın kendisi (kök) kabuk olarak saklanır; /hakkinda/ gibi statik sayfalar
    // index.html'in yerine geçip çevrimdışı açılışı bozmasın.
    const scopePath = new URL(self.registration?.scope || "./", self.location.href).pathname;
    const navPath = new URL(request.url).pathname;
    const uygulamaKoku = navPath === scopePath || navPath === scopePath + "index.html";
    const network = fetch(request).then((res) => {
      if (res && res.ok && uygulamaKoku) {
        const copy = res.clone();
        caches.open(APP_CACHE).then((cache) => {
          cache.put("./index.html", copy.clone());
          cache.put("./", copy);
        });
      }
      return res;
    });
    network.catch(() => {});
    event.respondWith(
      (async () => {
        // Zayıf bağlantıda açılış tarayıcının ağ zaman aşımına takılmasın: 4 sn içinde yanıt yoksa
        // önbellekteki kabuk açılır (ağ yanıtı arka planda önbelleği yine tazeler).
        let timer;
        const timeout = new Promise((resolve) => {
          timer = setTimeout(resolve, NAVIGATION_TIMEOUT_MS, null);
        });
        try {
          const first = await Promise.race([network, timeout]);
          if (first) return first;
          return (await cachedShell()) || (await network);
        } catch {
          return (await cachedShell()) || offlineHtmlResponse();
        } finally {
          clearTimeout(timer);
        }
      })()
    );
    return;
  }

  // 5) Versioned/hashed build assets (/assets/*): cache-first for instant offline startup
  if (isHashedAssetRequest(url)) {
    event.respondWith(
      caches.open(APP_CACHE).then(async (cache) => {
        const cached = await cache.match(request, { ignoreVary: true });
        if (cached) return cached;
        try {
          const res = await fetch(request);
          if (res && res.ok) {
            cache.put(request, res.clone());
          }
          return res;
        } catch {
          return Response.error();
        }
      })
    );
    return;
  }

  // 6) Other same-origin static files (manifest, icons): network-first with cache fallback
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(APP_CACHE).then((cache) => cache.put(request, copy));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: true, ignoreVary: true });
        return cached || Response.error();
      })
  );
});
