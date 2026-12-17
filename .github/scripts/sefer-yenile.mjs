// public/data/iett-sefer.json'u Türkiye proxy'si üzerinden yeniler (sefer-yenile.yml çağırır).
// İETT yurt dışı IP'lerini engellediği için GitHub runner'ı api.ibb.gov.tr'ye doğrudan gidemez.
// Hata olursa mevcut dosyaya dokunulmaz ve betik 1 ile çıkar.
//
//   TR_PROXY_BASE=https://… node .github/scripts/sefer-yenile.mjs [--limit=3]
//
// --limit yalnız bağlantı denemesi içindir: ilk N hattı çeker, hiçbir şey yazmaz.
/* global process, console, fetch, setTimeout */
import fs from "node:fs";
import path from "node:path";

import { buildSeferData, writeValidatedArtifacts } from "../../scripts/build-static-data.mjs";

const proxy = (process.env.TR_PROXY_BASE || "").replace(/\/+$/, "");
if (!proxy) throw new Error("TR_PROXY_BASE boş.");

// Proxy IP başına dakikada 300 isteğe izin verir (server/apiGateway.js); ~230/dk ile gidilir.
const ARALIK_MS = 260;
let siradaki = 0;
async function siraBekle() {
  const an = Math.max(Date.now(), siradaki);
  siradaki = an + ARALIK_MS;
  await new Promise((r) => setTimeout(r, an - Date.now()));
}

// soap() HTTP durumuna bakmıyor: proxy hatası "seferi yok" sayılmasın diye burada fırlatılır.
async function proxyFetch(url, { method = "GET", headers = {}, body = null, signal } = {}) {
  await siraBekle();
  const res = await fetch(`${proxy}/api/proxy`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, method, headers, body }),
    signal,
  });
  if (!res.ok) throw new Error(`proxy HTTP ${res.status}`);
  return res;
}

const dataDir = path.resolve("public", "data");
const read = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), "utf8"));
const onceki = read("iett-sefer.json").meta.hatSayisi;
let kodlar = [...new Set(read("iett-ag.json").hatlar.map((h) => h.kod))];

const limit = Number(process.argv.find((a) => a.startsWith("--limit="))?.slice(8) || 0);
if (limit) kodlar = kodlar.slice(0, limit);

const payload = await buildSeferData({ fetchImpl: proxyFetch, kodlar, eszamanli: 4 });
const { hatSayisi, hatali } = payload.meta;
console.log(`Sefer: ${hatSayisi}/${kodlar.length} hat, ${hatali.length} hata (önceki dosya: ${onceki} hat)`);

if (limit) process.exit(hatSayisi > 0 ? 0 : 1);

// Yarım çekilmiş veri yayına aday olmasın: önceki dosyanın %98'inden azı gelirse reddet.
const sonuc = writeValidatedArtifacts(dataDir, { "iett-sefer.json": payload }, {
  "iett-sefer.json": (d) => ({
    ok: d.meta.hatSayisi >= onceki * 0.98,
    error: `Sefer verisi eksik (${d.meta.hatSayisi}, önceki ${onceki})`,
  }),
});
if (!sonuc["iett-sefer.json"].written) {
  console.error(sonuc["iett-sefer.json"].error);
  process.exit(1);
}
