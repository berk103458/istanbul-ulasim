// Deniz ağı: İBB "Deniz Ulaşım Hatları Vektör Verisi" (public/data/pilot-deniz.json içindeki
// rota geometrileri) → public/data/deniz-ag.json. Tahmini vapurlar iskeleler arasında bu ağ
// üzerinden (denizden) yürür. Kullanım: node scripts/build-sea-graph.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encodePolyline, metre, simplify } from "../src/core/routeShapes.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "data");
const deniz = JSON.parse(fs.readFileSync(path.join(dataDir, "pilot-deniz.json"), "utf8"));

function densify(pts, stepM) {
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

const parts = [];
for (const r of deniz.routes || []) {
  for (const seg of r.segments || []) {
    const pts = seg.map(([la, lo]) => [+la.toFixed(5), +lo.toFixed(5)]);
    if (pts.length >= 2) parts.push(densify(simplify(pts, 5), 120));
  }
}
// Parça uçları (iskele yanaşmaları) başka parçaların en yakın köşesine bağlanır; aynı iskeleye
// farklı hatlardan gelen rotalar böylece tek ağ olur.
const lines = [];
let kopru = 0;
parts.forEach((s, pi) => {
  for (const uc of [s[0], s[s.length - 1]]) {
    let best;
    let bd = 500;
    parts.forEach((o, oi) => {
      if (oi === pi) return;
      for (const q of o) {
        const d = metre(uc, q);
        if (d > 0 && d < bd) { bd = d; best = q; }
      }
    });
    if (best) {
      lines.push({ c: "V", p: encodePolyline([uc, best]) });
      kopru++;
    }
  }
  lines.push({ c: "V", p: encodePolyline(s) });
});
const meta = { kaynak: "İBB Açık Veri Portalı — Deniz Ulaşım Hatları Vektör Verisi", lisans: "İBB Açık Veri Lisansı", uretildi: new Date().toISOString() };
fs.writeFileSync(path.join(dataDir, "deniz-ag.json"), JSON.stringify({ _meta: meta, lines }));
const kb = Math.round(fs.statSync(path.join(dataDir, "deniz-ag.json")).size / 1024);
console.log(`deniz-ag.json: ${parts.length} parça, ${kopru} bağlantı, ${kb} KB`);
