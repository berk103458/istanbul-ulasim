// Konsept artboard'ları için ortak, illüstratif İstanbul haritası (SVG parçaları) üretir.
// Kıyılar elle yaklaşıklanmıştır; istasyon koordinatları public/data/metro-ag.json'dan.
// Çalıştır: node design/konseptler/_kit/build-map.mjs  → _kit/map-kit.md
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ASIA = [
  [29.11, 40.95], [29.06, 40.95], [29.06, 40.958], [29.04, 40.962], [29.036, 40.968], [29.041, 40.975],
  [29.035, 40.979], [29.026, 40.978], [29.022, 40.982], [29.024, 40.986], [29.0255, 40.9895],
  [29.0225, 40.9915], [29.0195, 40.9935], [29.016, 40.9965], [29.0125, 41.0005], [29.008, 41.003],
  [29.0095, 41.006], [29.006, 41.012], [29.0055, 41.018], [29.009, 41.023], [29.0115, 41.027],
  [29.016, 41.031], [29.023, 41.035], [29.033, 41.04], [29.04, 41.044], [29.0505, 41.05],
  [29.056, 41.06], [29.062, 41.07], [29.065, 41.08], [29.068, 41.095], [29.11, 41.095],
];
const EUROPE = [
  [28.9, 40.995], [28.945, 41.0], [28.952, 41.002], [28.965, 41.002], [28.975, 41.0025], [28.983, 41.0045],
  [28.9855, 41.009], [28.9865, 41.0135], [28.9845, 41.0165], [28.979, 41.017], [28.974, 41.018],
  [28.968, 41.021], [28.96, 41.026], [28.95, 41.0325], [28.94, 41.039], [28.932, 41.0445],
  [28.936, 41.0465], [28.945, 41.0425], [28.955, 41.0365], [28.965, 41.029], [28.972, 41.0238],
  [28.978, 41.0225], [28.985, 41.0255], [28.993, 41.033], [28.9985, 41.038], [29.006, 41.042],
  [29.018, 41.045], [29.027, 41.047], [29.035, 41.056], [29.042, 41.065], [29.044, 41.075],
  [29.05, 41.085], [29.052, 41.095], [28.9, 41.095],
];

// Gerçek istasyon/iskele koordinatları (lon, lat)
const P = {
  kadikoyIskele: [29.0226, 40.9927], kadikoyM4: [29.02201, 40.99066], ayrilik: [29.03015, 41.0002],
  acibadem: [29.0445, 41.00233], unalan: [29.06137, 40.99789], goztepeM4: [29.07045, 40.99393],
  uskudar: [29.01506, 41.02562], sirkeci: [28.97589, 41.01518], yenikapi: [28.95255, 41.00476],
  vezneciler: [28.96071, 41.01147], halic: [28.96642, 41.02244], sishane: [28.97285, 41.0283],
  taksim: [28.98578, 41.0385], osmanbey: [28.98738, 41.05295], sisli: [28.99267, 41.06451],
  gayrettepe: [29.01092, 41.069], levent: [29.01369, 41.07677], karakoyT1: [28.97468, 41.02212],
  tophane: [28.98086, 41.02699], findikli: [28.98944, 41.03146], kabatas: [28.99271, 41.03419],
  karakoyIskele: [28.9765, 41.0215], eminonuIskele: [28.9735, 41.0175], besiktasIskele: [29.0065, 41.041],
  rihtim: [29.0236, 40.9905], altiyol: [29.0282, 40.9886], sogutlucesme: [29.0375, 40.993],
  kiziltoprak: [29.05, 40.9855], goztepe: [29.064, 40.979], moda: [29.0262, 40.9842], user: [29.0262, 40.9878],
};

const ROADS = [
  [[29.0215, 40.9925], [29.0235, 40.9895], [29.0255, 40.9878]],
  [[29.024, 40.9915], [29.03, 40.9922], [29.0375, 40.993], [29.045, 40.9935]],
  [[29.027, 40.989], [29.0285, 40.9865], [29.03, 40.984], [29.0315, 40.981]],
  [[29.0255, 40.9895], [29.026, 40.986], [29.026, 40.983], [29.0255, 40.9805]],
  [[29.027, 40.9905], [29.03, 40.9895], [29.033, 40.988], [29.037, 40.986]],
  [[29.0185, 40.9975], [29.03, 41.001], [29.045, 41.004], [29.06, 41.0035]],
  [[29.0185, 41.001], [29.019, 41.006], [29.02, 41.012]],
  [[29.0375, 40.993], [29.05, 40.9855], [29.064, 40.979], [29.075, 40.975]],
  [[29.031, 40.9955], [29.0305, 41.0], [29.03, 41.008]],
  [[29.028, 40.9815], [29.035, 40.983], [29.042, 40.9845]],
];

const LINES = {
  M4: { color: "#e91e76", pts: ["kadikoyM4", "ayrilik", "acibadem", "unalan", "goztepeM4"] },
  MARMARAY: { color: "#1d4ed8", pts: ["ayrilik", "uskudar", "sirkeci", "yenikapi"], dashed: true },
  M2: { color: "#009944", pts: ["yenikapi", "vezneciler", "halic", "sishane", "taksim", "osmanbey", "sisli", "gayrettepe", "levent"] },
  T1: { color: "#004f7d", pts: ["sirkeci", "karakoyT1", "tophane", "findikli", "kabatas"] },
  F1: { color: "#7c7358", pts: ["kabatas", "taksim"] },
  VAPUR_KARAKOY: { color: "#0369a1", curve: ["kadikoyIskele", "karakoyIskele", [29.0, 41.003]], dashed: true },
  VAPUR_EMINONU: { color: "#0369a1", curve: ["kadikoyIskele", "eminonuIskele", [28.997, 40.999]], dashed: true },
  VAPUR_BESIKTAS: { color: "#0369a1", curve: ["kadikoyIskele", "besiktasIskele", [29.012, 41.02]], dashed: true },
  BUS_GZ1: { color: "#b45309", pts: ["rihtim", "sogutlucesme", "kiziltoprak", "goztepe"] },
};

const CROPS = {
  near: { w: 390, h: 560, lon: [29.004, 29.05], latC: 40.9895 },
  city: { w: 390, h: 560, lon: [28.94, 29.075], latC: 41.03 },
  desk: { w: 1280, h: 800, lon: [28.925, 29.095], latC: 41.03 },
};

const K = Math.cos((41.02 * Math.PI) / 180);
function projector(c) {
  const s = c.w / ((c.lon[1] - c.lon[0]) * K);
  return ([lon, lat]) => [+((lon - c.lon[0]) * K * s).toFixed(1), +((c.latC - lat) * s + c.h / 2).toFixed(1)];
}
const pt = (k) => (typeof k === "string" ? P[k] : k);

const out = ["# Ortak harita kiti (illüstratif)\n",
  "Kıyılar elle yaklaşıklanmış, istasyon koordinatları gerçektir. Her parça bir `<svg>` içine olduğu gibi yapıştırılır.",
  "Sınıflar: `.sea` (arka plan dikdörtgeni = su), `.land`, `.road`, hat yolları `stroke` rengiyle gelir. Renkleri helmet'te sınıfla ya da doğrudan `fill`/`stroke` vererek değiştirin; HAT RENKLERİNİ DEĞİŞTİRMEYİN.\n"];
const json = {};
for (const [name, c] of Object.entries(CROPS)) {
  const pr = projector(c);
  const poly = (ring) => "M" + ring.map((p) => pr(p).join(",")).join("L") + "Z";
  const line = (ps) => "M" + ps.map((p) => pr(pt(p)).join(",")).join("L");
  const curve = ([a, b, ctl]) => { const [x1, y1] = pr(pt(a)); const [x2, y2] = pr(pt(b)); const [cx, cy] = pr(ctl); return `M${x1},${y1}Q${cx},${cy} ${x2},${y2}`; };
  const land = [poly(ASIA), poly(EUROPE)];
  const roads = ROADS.map(line);
  const lines = Object.fromEntries(Object.entries(LINES).map(([k, v]) => [k, { color: v.color, d: v.curve ? curve(v.curve) : line(v.pts), dashed: !!v.dashed }]));
  const points = Object.fromEntries(Object.keys(P).map((k) => [k, pr(P[k])]));
  json[name] = { w: c.w, h: c.h, land, roads, lines, points };
  out.push(`\n## Kırpım \`${name}\` (${c.w}×${c.h})\n`);
  out.push("```html");
  out.push(`<svg viewBox="0 0 ${c.w} ${c.h}" width="${c.w}" height="${c.h}" aria-hidden="true">`);
  out.push(`<rect class="sea" width="${c.w}" height="${c.h}" fill="#a8cdea"></rect>`);
  for (const d of land) out.push(`<path class="land" d="${d}" fill="#f2efe6"></path>`);
  for (const d of roads) out.push(`<path class="road" d="${d}" fill="none" stroke="#ffffff" stroke-width="${name === "near" ? 5 : 2}" stroke-linecap="round" stroke-linejoin="round"></path>`);
  for (const [k, v] of Object.entries(lines)) out.push(`<path data-line="${k}" d="${v.d}" fill="none" stroke="${v.color}" stroke-width="${name === "desk" ? 5 : 4}"${v.dashed ? ' stroke-dasharray="7 6"' : ""} stroke-linecap="round" stroke-linejoin="round"></path>`);
  out.push("</svg>");
  out.push("```");
  out.push("\nNoktalar (x,y): " + Object.entries(points).map(([k, v]) => `${k}=${v.join(",")}`).join(" · "));
}
const dir = fileURLToPath(new URL(".", import.meta.url));
writeFileSync(dir + "map-kit.md", out.join("\n") + "\n");
writeFileSync(dir + "map-kit.json", JSON.stringify(json));
console.log("ok", Object.keys(json));
