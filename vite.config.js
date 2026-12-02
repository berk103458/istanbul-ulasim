import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { collectPrecache, createSwBuild, findChunk, injectSwBuild } from "./scripts/sw-build.mjs";

const packageJsonPath = fileURLToPath(new URL("./package.json", import.meta.url));
const appPackage = JSON.parse(readFileSync(packageJsonPath, "utf8"));

// The application chunk is loaded with import() after the first paint (src/main.js).
const APP_ENTRY = "src/app/bootstrap.js";
// Lazy views that must open offline. The settings dialog (stopModal) is needed to switch
// languages during an offline session.
const OFFLINE_ENTRIES = [
  APP_ENTRY,
  "src/views/railView.js",
  "src/views/offlineRailScreen.js",
  "src/views/stopModal.js",
];

// Modules that import the root package.json only need the version fields. Without this the
// whole file (scripts, dependency list) is inlined into a client chunk.
function appPackageInfo() {
  const virtualId = "\0app-package-info";
  const normalized = packageJsonPath.replaceAll("\\", "/");
  return {
    name: "app-package-info",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!/(^|\/)package\.json$/.test(source) || !importer) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      return resolved?.id.replaceAll("\\", "/") === normalized ? virtualId : null;
    },
    load(id) {
      if (id !== virtualId) return null;
      const { version, appBuild } = appPackage;
      return `export default ${JSON.stringify({ version, appBuild })};`;
    },
  };
}

// Start downloading the deferred application chunk and its static imports (MapLibre) while
// the shell paints; they are evaluated later by the import() in src/main.js.
function preloadAppChunks() {
  return {
    name: "preload-app-chunks",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle }) {
        const root = bundle && findChunk(bundle, APP_ENTRY);
        if (!root) throw new Error(`No chunk was emitted for ${APP_ENTRY}`);
        const files = new Set();
        const visit = (chunk) => {
          if (!chunk || chunk.isEntry || files.has(chunk.fileName)) return;
          files.add(chunk.fileName);
          chunk.imports.forEach((name) => visit(bundle[name]));
        };
        visit(root);
        return [...files]
          .filter((file) => !html.includes(file))
          .map((file) => ({
            tag: "link",
            attrs: { rel: "modulepreload", crossorigin: true, href: `./${file}` },
            injectTo: "head",
          }));
      },
    },
  };
}

// Writes the build version, the list of current hashed assets and the offline precache list
// into the copied dist/sw.js.
function serviceWorkerBuildInfo() {
  return {
    name: "sw-build-info",
    apply: "build",
    writeBundle(options, bundle) {
      const swPath = path.join(options.dir, "sw.js");
      const source = readFileSync(swPath, "utf8");
      const build = createSwBuild({
        appVersion: appPackage.version,
        assets: Object.keys(bundle).filter((file) => file.startsWith("assets/")),
        precache: collectPrecache(bundle, OFFLINE_ENTRIES),
        fingerprint: [source, String(bundle["index.html"]?.source ?? "")],
      });
      writeFileSync(swPath, injectSwBuild(source, build));
    },
  };
}

export default defineConfig({
  base: "./",
  define: {
    __APP_VERSION__: JSON.stringify(appPackage.version),
  },
  plugins: [appPackageInfo(), preloadAppChunks(), serviceWorkerBuildInfo()],
  server: {
    port: 5173,
    proxy: {
      "/api/proxy": {
        target: "http://127.0.0.1:4173",
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    assetsDir: "assets",
    manifest: "asset-manifest.json",
    sourcemap: false,
    minify: "esbuild",
    // MapLibre GL is a single ~1.1 MB library chunk (≈305 kB gzip) that cannot be split
    // further; it is loaded off the critical path. Every other chunk stays under 500 kB.
    chunkSizeWarningLimit: 1150,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/maplibre-gl/")) return "maplibre";
          return undefined;
        },
      },
    },
  },
});
