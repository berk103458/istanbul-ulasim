import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import { Script } from "node:vm";

const dist = new URL("../../dist/", import.meta.url);
const publicDir = new URL("../../public/", import.meta.url);
const appUrl = new URL("https://smoke.test/");

function readDist(path) {
  return readFileSync(new URL(path, dist), "utf8");
}

function assertDistFile(path) {
  const file = statSync(new URL(path, dist), { throwIfNoEntry: false });
  assert.ok(file?.isFile() && file.size > 0, `dist/${path} must be a non-empty file`);
}

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function attribute(tag, name) {
  const pattern = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const match = tag.match(pattern);
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

function builtHtml() {
  return readDist("index.html").replace(/<!--[\s\S]*?-->/g, "");
}

// Dist-relative path of the module entry script.
function entryScript(html) {
  const tag = html.match(/<script\b[^>]*type=["']module["'][^>]*>/i)?.[0];
  const src = tag && attribute(tag, "src");
  assert.ok(hasText(src), "dist/index.html must load a module entry script");
  return new URL(src, appUrl).pathname.slice(1);
}

// Dist-relative chunks the entry script loads with import(), with their static imports.
function deferredAppChunks() {
  const manifest = JSON.parse(readDist("asset-manifest.json"));
  const entry = Object.values(manifest).find((item) => item.isEntry);
  assert.ok(entry, "asset-manifest.json must describe the entry script");
  const files = new Set();
  const visit = (key) => {
    const item = manifest[key];
    if (!item || item.isEntry || files.has(item.file)) return;
    files.add(item.file);
    (item.imports ?? []).forEach(visit);
  };
  (entry.dynamicImports ?? []).forEach(visit);
  return [...files];
}

function readSwBuild() {
  const source = readDist("sw.js");
  assert.doesNotMatch(source, /__SW_BUILD__/, "the build placeholder must be replaced");
  const match = source.match(/^const BUILD = (\{.*\});$/m);
  assert.ok(match, "dist/sw.js must contain the injected build info");
  return JSON.parse(match[1]);
}

test("dist contains the app shell, icons, _headers, and offline JSON data", () => {
  for (const path of ["index.html", "manifest.webmanifest", "sw.js", "_headers"]) {
    assertDistFile(path);
  }

  const headers = readDist("_headers");
  assert.match(headers, /\/sw\.js[\s\S]*Cache-Control:\s*[^\r\n]*no-cache/i, "_headers must disable cache for /sw.js");
  assert.match(
    headers,
    /\/manifest\.webmanifest[\s\S]*Content-Type:\s*application\/manifest\+json/i,
    "_headers must set application/manifest+json for /manifest.webmanifest"
  );

  for (const [directory, extension] of [["icons", ".png"], ["data", ".json"]]) {
    const assets = readdirSync(new URL(`${directory}/`, publicDir), { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(extension));
    assert.ok(assets.length > 0, `public/${directory} must contain ${extension} assets`);
    for (const asset of assets) {
      assertDistFile(`${directory}/${encodeURIComponent(asset.name)}`);
    }
  }
});

test("dist/index.html declares iOS PWA meta tags, touch icons, theme-color media, and splash screens", () => {
  const html = readDist("index.html").replace(/<!--[\s\S]*?-->/g, "");
  const metas = html.match(/<meta\b[^>]*>/gi) || [];
  const links = html.match(/<link\b[^>]*>/gi) || [];

  const appTitle = metas.find((tag) => attribute(tag, "name") === "apple-mobile-web-app-title");
  assert.ok(hasText(appTitle && attribute(appTitle, "content")), "apple-mobile-web-app-title must be defined");

  const themeMetas = metas.filter((tag) => attribute(tag, "name") === "theme-color");
  assert.ok(
    themeMetas.some((tag) => /prefers-color-scheme:\s*light/i.test(attribute(tag, "media") || "")),
    "theme-color light media meta must exist"
  );
  assert.ok(
    themeMetas.some((tag) => /prefers-color-scheme:\s*dark/i.test(attribute(tag, "media") || "")),
    "theme-color dark media meta must exist"
  );

  const touchIcons = links.filter((tag) => attribute(tag, "rel") === "apple-touch-icon");
  for (const size of ["180x180", "167x167", "152x152"]) {
    const icon = touchIcons.find((tag) => attribute(tag, "sizes") === size);
    assert.ok(icon, `apple-touch-icon sizes=${size} must be declared`);
    const url = new URL(attribute(icon, "href"), appUrl);
    assertDistFile(`.${url.pathname}`);
  }

  const splashes = links.filter((tag) => attribute(tag, "rel") === "apple-touch-startup-image");
  assert.ok(splashes.length >= 10, "iPhone light/dark apple-touch-startup-image links must be declared");
  for (const splash of splashes) {
    assert.ok(hasText(attribute(splash, "media")), "each startup image must define a media query");
    const url = new URL(attribute(splash, "href"), appUrl);
    assertDistFile(`.${url.pathname}`);
  }

  // Maskable 512 icon must include safe-area padding (not byte-identical to icon-512.png)
  const icon512 = readFileSync(new URL("icons/icon-512.png", dist));
  const maskable512 = readFileSync(new URL("icons/icon-maskable-512.png", dist));
  assert.equal(Buffer.compare(icon512, maskable512) !== 0, true, "icon-maskable-512.png must differ from icon-512.png");
});

test("the built manifest has app metadata and packaged 192, 512 and maskable icons", () => {
  const manifest = JSON.parse(readDist("manifest.webmanifest"));
  for (const key of ["name", "start_url", "display"]) {
    assert.ok(hasText(manifest?.[key]), `manifest.${key} must be a non-empty string`);
  }

  assert.ok(Array.isArray(manifest.icons), "manifest.icons must be an array");
  for (const icon of manifest.icons) {
    assert.ok(hasText(icon?.src), "each manifest icon must have a src");
    const url = new URL(icon.src, appUrl);
    assert.equal(url.origin, appUrl.origin, `icon must be packaged locally: ${icon.src}`);
    assertDistFile(`.${url.pathname}`);
  }

  for (const size of ["192x192", "512x512"]) {
    assert.ok(manifest.icons.some((icon) => icon.sizes?.toLowerCase().split(/\s+/).includes(size)),
      `manifest must declare a ${size} icon`);
  }
  assert.ok(manifest.icons.some((icon) => icon.purpose?.split(/\s+/).includes("maskable")),
    "manifest must declare a maskable icon");
});

test("the built service worker parses and registers install, activate and fetch handlers", () => {
  const handlers = new Map();
  const worker = {
    location: new URL("sw.js", appUrl),
    addEventListener(event, handler) {
      handlers.set(event, handler);
    },
  };
  worker.self = worker;

  const script = new Script(readDist("sw.js"), { filename: "dist/sw.js" });
  script.runInNewContext(worker, { timeout: 1000 });

  for (const event of ["install", "activate", "fetch"]) {
    assert.equal(typeof handlers.get(event), "function", `service worker must register ${event}`);
  }
});

test("the built index links the manifest and loads the service worker registration", () => {
  const html = readDist("index.html").replace(/<!--[\s\S]*?-->/g, "");
  const manifestLink = html.match(/<link\b[^>]*>/gi)?.find((tag) =>
    attribute(tag, "rel")?.toLowerCase().split(/\s+/).includes("manifest"));
  const href = manifestLink && attribute(manifestLink, "href");
  assert.ok(hasText(href), "dist/index.html must link the manifest");
  const manifestUrl = new URL(href, appUrl);
  assert.equal(manifestUrl.origin + manifestUrl.pathname, new URL("manifest.webmanifest", appUrl).href);

  // Vite moves the registration into a hashed script loaded by index.html.
  const registration = /\bserviceWorker\s*\.\s*register\s*\(\s*(["'`])(?:\.\/|\/)?sw\.js\1\s*[,)]/;
  for (const [, tag, inlineSource] of html.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi)) {
    const src = attribute(tag, "src");
    const scriptUrl = src && new URL(src, appUrl);
    if (scriptUrl && scriptUrl.origin !== appUrl.origin) continue;
    const source = scriptUrl ? readDist(`.${scriptUrl.pathname}`) : inlineSource;
    if (registration.test(source)) return;
  }
  // The entry script imports the application chunk after the first paint.
  const entry = readDist(entryScript(html));
  for (const path of deferredAppChunks()) {
    if (entry.includes(path.split("/").pop()) && registration.test(readDist(path))) return;
  }
  assert.fail("dist/index.html must load a script that registers sw.js");
});

test("the entry script is a small loader; MapLibre and the app are separate deferred chunks", () => {
  const html = builtHtml();
  const entryPath = entryScript(html);
  assert.ok(statSync(new URL(entryPath, dist)).size < 10_000, "the entry script must stay under 10 kB");

  const deferred = deferredAppChunks();
  assert.ok(deferred.some((path) => /\/maplibre-[\w-]+\.js$/.test(path)), "MapLibre must be its own deferred chunk");
  assert.ok(deferred.some((path) => /\/bootstrap-[\w-]+\.js$/.test(path)), "the application must be a deferred chunk");
  for (const path of deferred) {
    assertDistFile(path);
    assert.ok(!html.includes(path.split("/").pop()), `${path} must not be loaded or preloaded by index.html`);
  }

  for (const name of readdirSync(new URL("assets/", dist))) {
    if (!name.endsWith(".js")) continue;
    const source = readDist(`assets/${name}`);
    assert.doesNotMatch(source, /devDependencies|capacitor:sync:before/, `${name} must not inline package.json`);
    if (name.startsWith("maplibre-")) continue;
    assert.ok(source.length <= 500_000, `${name} must stay under the 500 kB chunk limit`);
  }
});

test("the built service worker carries the package version, a build hash and the current asset list", () => {
  const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  const build = readSwBuild();
  assert.equal(build.appVersion, version);
  assert.ok(build.version.startsWith(`${version}-`), "the cache version must start with the package version");
  assert.match(build.version.slice(version.length + 1), /^[0-9a-f]{8}$/, "the cache version must end with a build hash");

  const shipped = readdirSync(new URL("assets/", dist)).map((name) => `assets/${name}`).sort();
  assert.deepEqual(build.assets, shipped, "BUILD.assets must list exactly the files in dist/assets");
});

test("the service worker precaches everything an offline start and the offline views need", () => {
  const build = readSwBuild();
  const html = builtHtml();
  for (const file of build.precache) {
    assert.ok(build.assets.includes(file), `${file} must be a current asset`);
  }
  const required = [entryScript(html), ...deferredAppChunks()];
  for (const pattern of [/\/railView-/, /\/offlineRailScreen-/, /\/stopModal-/, /\/index-[\w-]+\.css$/]) {
    const file = build.assets.find((name) => pattern.test(name));
    assert.ok(file, `an asset matching ${pattern} must exist`);
    required.push(file);
  }
  for (const file of required) {
    assert.ok(build.precache.includes(file), `${file} must be precached`);
  }
});
