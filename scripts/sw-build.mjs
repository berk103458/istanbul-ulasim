// Build-time metadata for public/sw.js. Vite copies public/ verbatim, so the build rewrites the
// copied dist/sw.js: the placeholder object is replaced with the real version and asset lists.
import { createHash } from "node:crypto";

const PLACEHOLDER = /\/\*__SW_BUILD__\*\/[\s\S]*?\/\*__SW_BUILD_END__\*\//;

export function injectSwBuild(source, build) {
  if (!PLACEHOLDER.test(source)) {
    throw new Error("sw.js is missing the /*__SW_BUILD__*/ … /*__SW_BUILD_END__*/ placeholder");
  }
  return source.replace(PLACEHOLDER, () => JSON.stringify(build));
}

// The version changes only when the shipped files change, so rebuilding identical sources does
// not make browsers install a "new" service worker.
export function createSwBuild({ appVersion, assets, precache, fingerprint = [] }) {
  const sortedAssets = [...new Set(assets)].sort();
  const sortedPrecache = [...new Set(precache)].sort();
  const hash = createHash("sha256")
    .update(JSON.stringify([appVersion, sortedAssets, sortedPrecache, ...fingerprint]))
    .digest("hex")
    .slice(0, 8);
  return {
    version: `${appVersion}-${hash}`,
    appVersion,
    assets: sortedAssets,
    precache: sortedPrecache,
  };
}

// The chunk that contains a source module (a shared lazy chunk has no facade module id).
export function findChunk(bundle, modulePath) {
  return Object.values(bundle).find((file) =>
    file.type === "chunk" &&
    Object.keys(file.modules).some((id) => id.replaceAll("\\", "/").endsWith(`/${modulePath}`)));
}

// Files needed to start the app and open the given lazy views without a network connection:
// the chunks, everything they import statically, and their CSS/asset references.
export function collectPrecache(bundle, lazyEntries) {
  const chunks = Object.values(bundle).filter((file) => file.type === "chunk");
  const roots = chunks.filter((chunk) => chunk.isEntry);
  for (const entry of lazyEntries) {
    const chunk = findChunk(bundle, entry);
    if (!chunk) throw new Error(`Offline precache entry has no chunk: ${entry}`);
    roots.push(chunk);
  }

  const files = new Set();
  const visit = (chunk) => {
    if (!chunk || files.has(chunk.fileName)) return;
    files.add(chunk.fileName);
    for (const css of chunk.viteMetadata?.importedCss ?? []) files.add(css);
    for (const asset of chunk.viteMetadata?.importedAssets ?? []) files.add(asset);
    for (const imported of chunk.imports) visit(bundle[imported]);
  };
  roots.forEach(visit);
  return [...files];
}
