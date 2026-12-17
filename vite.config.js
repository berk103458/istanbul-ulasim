import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { collectPrecache, createSwBuild, injectSwBuild } from "./scripts/sw-build.mjs";
import { legalGuardPlugin } from "./scripts/legal-guard.mjs";

const packageJsonPath = fileURLToPath(new URL("./package.json", import.meta.url));
const appPackage = JSON.parse(readFileSync(packageJsonPath, "utf8"));

// Lazily loaded modules that must work offline: the application itself (imported by
// src/main.js after the first paint) and the offline rail views. The settings dialog
// (stopModal) is needed to switch languages during an offline session.
const OFFLINE_ENTRIES = [
  "src/app/bootstrap.js",
  "src/views/railView.js",
  "src/views/offlineRailScreen.js",
  "src/views/stopModal.js",
  // BeMu introsu yalnız yerel uygulamada oynar; giriş betiğinin her dinamik parçası önbellekte olsun
  // kuralı gereği burada (12 kB, yazı tipleri içinde).
  "src/app/bemuIntro.js",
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
    // Türkiye'deki proxy (İBB yurt dışı bağlantıları kabul etmiyor). Boş bırakılırsa yalnız
    // Cloudflare proxy'si (./api/proxy) kullanılır. Gizli bilgi değildir.
    __TR_PROXY_BASE__: JSON.stringify(process.env.VITE_TR_PROXY_BASE ?? "https://135-126-16-213.sslip.io"),
  },
  // legalGuardPlugin: dist/'te [DOLDURULACAK] kalan hukuk sayfası varsa uyarır; üretim derlemesinde durur.
  plugins: [appPackageInfo(), serviceWorkerBuildInfo(), legalGuardPlugin()],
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
    // further; it is loaded after the first paint. Every other chunk stays under 500 kB.
    chunkSizeWarningLimit: 1150,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/maplibre-gl/")) return "maplibre";
          // Çeviri tabloları saf veri: ayrı parça bootstrap'i 500 kB sınırının altında tutar
          // (sınırın 183 karakter altındaydı). Dinamik import içermediği için Vite'ın preload
          // yardımcısı buraya taşınmaz, giriş betiği de bu parçayı yüklemez.
          if (id.replaceAll("\\", "/").includes("/src/i18n/")) return "i18n";
          return undefined;
        },
      },
    },
  },
});
