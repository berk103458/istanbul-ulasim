/**
 * Gerçek güzergâh geometrisi üretir (İBB Açık Veri, lisans: İBB Açık Veri Lisansı).
 *
 *   node scripts/build-route-shapes.mjs [--iett yerel.geojson] [--rayli yerel.geojson]
 *
 * Çıktılar (public/data):
 * - iett-guzergah.json: her İETT hattı ve yönü (G/D) için bir güzergâh. Yönün durak listesine
 *   (iett-ag.json) en iyi oturan güzergâh seçilir; eşitlikte ana güzergâh (D0) tercih edilir.
 * - rayli-ag.json: işletmedeki raylı sistem hatlarının ray çizgileri (hat kodu etiketli).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { encodePolyline, metre, project, simplify } from "../src/core/routeShapes.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = path.join(root, "public", "data");

const IETT_URL =
  "https://data.ibb.gov.tr/dataset/b48d2095-851c-413c-8d36-87d2310a22b5/resource/4ccb4d29-c2b6-414a-b324-d2c9962b18e2/download/iett-hat-guzergahlar-verisi.geojson";
const RAYLI_URL =
  "https://data.ibb.gov.tr/dataset/8b8603dd-2642-4789-a891-4bb7cb2c94e8/resource/fe4ec165-9d11-4b83-b031-caea3cfaae55/download/rayli_sistem_hat_verisi.geojson";

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
};

async function readGeo(local, url) {
  if (local) return JSON.parse(fs.readFileSync(local, "utf8"));
  const r = await fetch(url, { headers: { "User-Agent": "IstanbulUlasim/2.0 (+https://istanbululasim.org)" } });
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return r.json();
}

const ll = (c) => [c[1], c[0]];

// ---------------- İETT ----------------

/** Durak dizisinin çizgiye sıralı oturma oranı (followShape ile aynı ölçüt) ve ortalama sapma. */
function uyum(line, stops) {
  let from = 0;
  const prs = stops.map((p) => {
    let pr = project(line, p, from, 150);
    if (pr.d > 150) pr = project(line, p);
    else from = pr.i;
    return pr;
  });
  let ok = 0;
  for (let k = 0; k < stops.length - 1; k++) {
    const x = prs[k];
    const y = prs[k + 1];
    if (x.d <= 150 && y.d <= 150 && y.s >= x.s && y.s - x.s <= metre(stops[k], stops[k + 1]) * 3 + 500) ok++;
  }
  const ort = prs.reduce((t, p) => t + Math.min(p.d, 500), 0) / prs.length;
  return { oran: ok / Math.max(1, stops.length - 1), ort };
}

const puan = (u) => (1 - u.oran) * 300 + u.ort;

function buildIett(geo) {
  const ag = JSON.parse(fs.readFileSync(path.join(dataDir, "iett-ag.json"), "utf8"));
  const stopsOf = new Map();
  for (const h of ag.hatlar || []) {
    for (const [yon, codes] of Object.entries(h.yon || {})) {
      const pts = codes.map((k) => ag.duraklar[k]).filter(Boolean).map((d) => [d[0], d[1]]);
      stopsOf.set(`${h.kod}|${yon}`, pts);
    }
  }
  const groups = new Map();
  for (const f of geo.features || []) {
    const p = f.properties || {};
    if (String(p.DURUM) !== "1" || f.geometry?.type !== "LineString") continue;
    const [hat, yon, varyant] = String(p.GUZERGAH_KODU || "").split("_");
    if (!hat || !/^[GD]$/.test(yon)) continue;
    const k = `${hat}|${yon}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ ana: varyant === "D0", line: f.geometry.coordinates.map(ll) });
  }
  const out = {};
  let secilen = 0;
  let varyantSecildi = 0;
  let birlesik = 0;
  const anahtarlar = new Set([...groups.keys(), ...[...stopsOf.keys()].filter((k) => groups.has(k.split("|")[0] + "|G") || groups.has(k.split("|")[0] + "|D"))]);
  for (const k of anahtarlar) {
    const [hat, yon] = k.split("|");
    const karsiYon = yon === "G" ? "D" : "G";
    const list = groups.get(k) || [];
    const karsi = groups.get(`${hat}|${karsiYon}`) || [];
    const stops = stopsOf.get(k);
    let best;
    if (stops?.length >= 2) {
      // Adaylar: bu yönün güzergâhları; ring durak listeleri için gidiş+dönüş birleşimi;
      // bu yön verisi hiç yoksa karşı yönün güzergâhları.
      const aday = [...list.map((c) => ({ ...c }))];
      const anaBu = list.find((c) => c.ana);
      const anaKarsi = karsi.find((c) => c.ana);
      if (anaBu && anaKarsi) {
        aday.push({ ana: false, birlesik: true, line: [...anaBu.line, ...anaKarsi.line] });
        aday.push({ ana: false, birlesik: true, line: [...anaKarsi.line, ...anaBu.line] });
      }
      if (!list.length) aday.push(...karsi.map((c) => ({ ...c, ana: false })));
      if (!aday.length) continue;
      for (const c of aday) c.sc = puan(uyum(c.line, stops));
      aday.sort((x, y) => x.sc - y.sc);
      const ana = aday.find((c) => c.ana);
      best = ana && ana.sc <= aday[0].sc + 10 ? ana : aday[0];
      // Uyuşmayan durak aralıkları çizimde (followShape) düz kalır.
    } else {
      if (!list.length) continue;
      best = list.find((c) => c.ana) || list.sort((x, y) => y.line.length - x.line.length)[0];
    }
    if (best.birlesik) birlesik++;
    else if (!best.ana) varyantSecildi++;
    (out[hat] ||= {})[yon] = encodePolyline(simplify(best.line, 4));
    secilen++;
  }
  console.log(`  birleşik (ring) güzergâh: ${birlesik}`);
  return { out, secilen, varyantSecildi, hat: Object.keys(out).length };
}

// ---------------- Raylı ----------------

function railCode(name) {
  const s = String(name || "").trim();
  if (/marmaray/i.test(s)) return "MR";
  if (/^Sirkeci\s*-\s*Kazlıçeşme/i.test(s)) return "SK";
  if (/^Cendere/i.test(s)) return "F3";
  const m = s.match(/^(M\d+[AB]?|T\d+|F\d+|TF\d+)\b/);
  return m ? m[1] : "";
}

/** Düz kesimlere ara nokta ekler: istasyon ve kopuk uçlar en yakın ray noktasına oturabilsin. */
function densify(pts, stepM = 50) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = Math.floor(metre(a, b) / stepM);
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1);
      out.push([+(a[0] + (b[0] - a[0]) * t).toFixed(5), +(a[1] + (b[1] - a[1]) * t).toFixed(5)]);
    }
    out.push(b);
  }
  return out;
}

function buildRail(geo, iettGeo) {
  const lines = [];
  // Parça uçlarını diğer parçalara bağlamak için tüm köşeler (yakın uçlar aynı köşeye çekilir).
  const parts = [];
  for (const f of geo.features || []) {
    const p = f.properties || {};
    if (!["Mevcut", "Marmaray"].includes(p.PROJE_ASAMA)) continue;
    const c = railCode(p.PROJE_AD_KISA);
    const g = f.geometry || {};
    const multi = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
    for (const seg of multi) {
      const pts = seg.map(ll).map(([la, lo]) => [+la.toFixed(5), +lo.toFixed(5)]);
      if (pts.length >= 2) parts.push({ c, pts: densify(simplify(pts, 3)) });
    }
  }
  // Metrobüs (MB) yolu: 34'lü hatların ana güzergâhları aynı ağa "MB" koduyla eklenir.
  for (const f of iettGeo?.features || []) {
    const p = f.properties || {};
    if (!/^34[A-ZÇĞİÖŞÜ]*$/.test(p.HAT_KODU || "") || !/_D0$/.test(p.GUZERGAH_KODU || "")) continue;
    if (f.geometry?.type !== "LineString") continue;
    const pts = f.geometry.coordinates.map(ll).map(([la, lo]) => [+la.toFixed(5), +lo.toFixed(5)]);
    if (pts.length >= 2) parts.push({ c: "MB", pts: densify(simplify(pts, 3)) });
  }
  const all = parts.flatMap((x) => x.pts);
  const snap = (p) => {
    let best;
    let bd = 200;
    for (const q of all) {
      if (q === p) continue;
      const d = metre(p, q);
      if (d > 0 && d < bd) { bd = d; best = q; }
    }
    return best;
  };
  let kopru = 0;
  for (const part of parts) {
    const s = part.pts;
    for (const uc of [s[0], s[s.length - 1]]) {
      const q = snap(uc);
      if (q) {
        lines.push({ c: part.c, p: encodePolyline([uc, q]) });
        kopru++;
      }
    }
    lines.push({ c: part.c, p: encodePolyline(s) });
  }
  return { lines, kopru, hat: new Set(parts.map((x) => x.c)).size };
}

const [iettGeo, railGeo] = await Promise.all([readGeo(arg("--iett"), IETT_URL), readGeo(arg("--rayli"), RAYLI_URL)]);
const iett = buildIett(iettGeo);
const rail = buildRail(railGeo, iettGeo);
// Yeni hatların OpenStreetMap'ten (ODbL) eklenen çizgileri (`o: "osm"`), İBB verisinde hat çıkana kadar korunur.
const rayFile = path.join(dataDir, "rayli-ag.json");
const ibbHatlari = new Set(rail.lines.map((l) => l.c));
if (fs.existsSync(rayFile))
  rail.lines.push(...JSON.parse(fs.readFileSync(rayFile, "utf8")).lines.filter((l) => l.o === "osm" && !ibbHatlari.has(l.c)));
const meta = { kaynak: "İBB Açık Veri Portalı", lisans: "İBB Açık Veri Lisansı", uretildi: new Date().toISOString() };
fs.writeFileSync(path.join(dataDir, "iett-guzergah.json"), JSON.stringify({ _meta: meta, ...iett.out }));
const osmVar = rail.lines.some((l) => l.o === "osm");
const rayMeta = osmVar ? { ...meta, osm: "o:\"osm\" çizgileri © OpenStreetMap katkıcıları, ODbL 1.0" } : meta;
fs.writeFileSync(path.join(dataDir, "rayli-ag.json"), JSON.stringify({ _meta: rayMeta, lines: rail.lines }));
const kb = (f) => Math.round(fs.statSync(path.join(dataDir, f)).size / 1024);
console.log(
  `iett-guzergah.json: ${iett.hat} hat, ${iett.secilen} yön (${iett.varyantSecildi} varyant), ${kb("iett-guzergah.json")} KB`
);
console.log(`rayli-ag.json: ${rail.hat} hat, ${rail.lines.length} parça (${rail.kopru} bağlantı), ${kb("rayli-ag.json")} KB`);
