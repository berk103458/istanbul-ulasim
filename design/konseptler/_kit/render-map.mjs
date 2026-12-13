// Tasarım panoları için gerçek sokak verili harita altlıkları (Google Haritalar'a yakın sade stil).
// OpenFreeMap vektör karoları MapLibre ile çizilir, PNG'ye alınır; istasyon/hat koordinatları
// aynı projeksiyonla piksele çevrilip map-real.json'a yazılır.
// Çalıştır (istanbul-ulasim kökünden): node design/konseptler/_kit/render-map.mjs
import { chromium } from "playwright";
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
const GZ1 = JSON.parse(readFileSync(new URL("./gz1-coords.json", import.meta.url), "utf8"));
import { fileURLToPath } from "node:url";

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
const LINES = {
  M4: { color: "#e91e76", pts: ["kadikoyM4", "ayrilik", "acibadem", "unalan", "goztepeM4"] },
  MARMARAY: { color: "#1d4ed8", pts: ["ayrilik", "uskudar", "sirkeci", "yenikapi"] },
  M2: { color: "#009944", pts: ["yenikapi", "vezneciler", "halic", "sishane", "taksim", "osmanbey", "sisli", "gayrettepe", "levent"] },
  T1: { color: "#004f7d", pts: ["sirkeci", "karakoyT1", "tophane", "findikli", "kabatas"] },
  F1: { color: "#7c7358", pts: ["kabatas", "taksim"] },
  VAPUR_KARAKOY: { color: "#0369a1", curve: ["kadikoyIskele", "karakoyIskele", [29.0, 41.003]] },
  VAPUR_EMINONU: { color: "#0369a1", curve: ["kadikoyIskele", "eminonuIskele", [28.997, 40.999]] },
  VAPUR_BESIKTAS: { color: "#0369a1", curve: ["kadikoyIskele", "besiktasIskele", [29.012, 41.02]] },
  BUS_GZ1: { color: "#b45309", pts: GZ1 },
};
// Her kırpım: boyut + merkez + zoom (MapLibre ölçeği).
const CROPS = {
  near: { w: 390, h: 520, bounds: [[29.0175, 40.9855], [29.031, 40.9945]], pad: 24 },
  line: { w: 390, h: 520, bounds: [[29.0225, 40.977], [29.066, 40.996]], pad: 30 },
  city: { w: 390, h: 520, bounds: [[28.95, 40.988], [29.035, 41.079]], pad: { top: 24, bottom: 90, left: 16, right: 40 } },
  desk: { w: 1280, h: 800, bounds: [[28.94, 40.985], [29.06, 41.08]], pad: 40 },
  desknear: { w: 1280, h: 800, bounds: [[29.012, 40.977], [29.068, 41.0]], pad: 40 },
};

const style = {
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: { o: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#f3f3f1" } },
    { id: "landuse", type: "fill", source: "o", "source-layer": "landuse", paint: { "fill-color": ["match", ["get", "class"], ["hospital"], "#fbe9e7", ["school", "university", "college"], "#f1eee6", ["cemetery"], "#dfe9df", "#efefec"] } },
    { id: "landcover", type: "fill", source: "o", "source-layer": "landcover", filter: ["match", ["get", "class"], ["grass", "wood", "farmland"], true, false], paint: { "fill-color": "#cfe8d2" } },
    { id: "park", type: "fill", source: "o", "source-layer": "park", paint: { "fill-color": "#cfe8d2" } },
    { id: "water", type: "fill", source: "o", "source-layer": "water", paint: { "fill-color": "#a9d2f3" } },
    { id: "building", type: "fill", source: "o", "source-layer": "building", minzoom: 14.5, paint: { "fill-color": "#e7e7e4", "fill-outline-color": "#dddddb" } },
    { id: "minor-case", type: "line", source: "o", "source-layer": "transportation", filter: ["match", ["get", "class"], ["minor", "service", "tertiary"], true, false], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#dcdcd8", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.6, 15, 5, 17, 11] } },
    { id: "minor", type: "line", source: "o", "source-layer": "transportation", filter: ["match", ["get", "class"], ["minor", "service", "tertiary"], true, false], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.3, 15, 3.6, 17, 9] } },
    { id: "major-case", type: "line", source: "o", "source-layer": "transportation", filter: ["match", ["get", "class"], ["primary", "secondary", "trunk", "motorway"], true, false], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["match", ["get", "class"], ["motorway", "trunk"], "#e8c46a", "#d6d6d2"], "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 15, 8, 17, 15] } },
    { id: "major", type: "line", source: "o", "source-layer": "transportation", filter: ["match", ["get", "class"], ["primary", "secondary", "trunk", "motorway"], true, false], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["match", ["get", "class"], ["motorway", "trunk"], "#fbdc8a", "#ffffff"], "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 15, 6, 17, 12] } },
    { id: "rail", type: "line", source: "o", "source-layer": "transportation", filter: ["match", ["get", "class"], ["rail", "transit"], true, false], paint: { "line-color": "#c4c4c0", "line-width": 1, "line-dasharray": [3, 2] } },
    { id: "street-label", type: "symbol", source: "o", "source-layer": "transportation_name", minzoom: 14, layout: { "symbol-placement": "line", "text-field": ["coalesce", ["get", "name:tr"], ["get", "name"]], "text-font": ["Noto Sans Regular"], "text-size": 10.5 }, paint: { "text-color": "#6f7276", "text-halo-color": "#ffffff", "text-halo-width": 1.4 } },
    { id: "water-label", type: "symbol", source: "o", "source-layer": "water_name", layout: { "text-field": ["coalesce", ["get", "name:tr"], ["get", "name"]], "text-font": ["Noto Sans Italic"], "text-size": 12, "text-letter-spacing": 0.08 }, paint: { "text-color": "#4a7fae", "text-halo-color": "#a9d2f3", "text-halo-width": 1 } },
    { id: "place-label", type: "symbol", source: "o", "source-layer": "place", filter: ["match", ["get", "class"], ["suburb", "quarter", "neighbourhood", "town", "city"], true, false], layout: { "text-field": ["coalesce", ["get", "name:tr"], ["get", "name"]], "text-font": ["Noto Sans Regular"], "text-size": ["match", ["get", "class"], ["suburb", "town", "city"], 13, 11], "text-max-width": 8 }, paint: { "text-color": "#5d6064", "text-halo-color": "#f3f3f1", "text-halo-width": 1.5 } },
  ],
};

const dir = fileURLToPath(new URL("./maps/", import.meta.url));
mkdirSync(dir, { recursive: true });
const b = await chromium.launch();
const meta = {};
for (const [name, c] of Object.entries(CROPS)) {
  const page = await b.newPage({ viewport: { width: c.w, height: c.h }, deviceScaleFactor: 2 });
  await page.setContent(`<html><head><link rel="stylesheet" href="https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.css">
<script src="https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.js"></script></head>
<body style="margin:0"><div id="m" style="width:${c.w}px;height:${c.h}px"></div></body></html>`);
  const out = await page.evaluate(({ style, c, P, LINES }) => new Promise((res) => {
    const map = new maplibregl.Map({ container: "m", style, bounds: c.bounds, fitBoundsOptions: { padding: c.pad }, attributionControl: false, interactive: false, fadeDuration: 0 });
    map.on("idle", () => {
      const pr = (k) => { const ll = typeof k === "string" ? P[k] : k; const p = map.project(ll); return [+p.x.toFixed(1), +p.y.toFixed(1)]; };
      const points = Object.fromEntries(Object.keys(P).map((k) => [k, pr(k)]));
      const lines = {};
      for (const [k, v] of Object.entries(LINES)) {
        if (v.curve) { const [a, b2, ctl] = v.curve; const A = pr(a), B = pr(b2), C = pr(ctl); lines[k] = { color: v.color, d: `M${A}Q${C} ${B}` }; }
        else lines[k] = { color: v.color, d: "M" + v.pts.map((p) => pr(p).join(",")).join("L") };
      }
      res({ points, lines });
    });
  }), { style, c, P, LINES });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${dir}${name}.png`, type: "png" });
  meta[name] = { w: c.w, h: c.h, image: `maps/${name}.png`, ...out };
  await page.close();
}
await b.close();
writeFileSync(fileURLToPath(new URL("./map-real.json", import.meta.url)), JSON.stringify(meta, null, 1));
console.log("ok", Object.keys(meta));
