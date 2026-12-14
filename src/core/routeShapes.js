/**
 * Hatların gerçek güzergâh geometrisi (kuş uçuşu durak-durak çizgi yerine yol/ray üzerinden).
 *
 * Veri, `scripts/build-route-shapes.mjs` ile İBB Açık Veri'den üretilir ve uygulamaya gömülüdür:
 * - `data/iett-guzergah.json`: { [hatKodu]: { G?: polyline, D?: polyline } } (İETT Hat Güzergâhları)
 * - `data/rayli-ag.json`: { lines: [{ c: hatKodu, p: polyline }] } (Raylı Sistem Hatları Vektör Verisi)
 *
 * Polyline, Google kodlu polyline biçimindedir (1e-5 hassasiyet, ~1 m).
 * Modül saftır; yalnız `load*` fonksiyonları `fetch` kullanır.
 */

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;

/** İki [lat, lon] arası metre (haversine). */
export function metre(a, b) {
  const la = rad(b[0] - a[0]);
  const lo = rad(b[1] - a[1]);
  const h = Math.sin(la / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(lo / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// ---------------- Kodlu polyline ----------------

export function encodePolyline(points) {
  let out = "";
  let pLat = 0;
  let pLon = 0;
  const enc = (v) => {
    v = v < 0 ? ~(v << 1) : v << 1;
    let s = "";
    while (v >= 0x20) {
      s += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    return s + String.fromCharCode(v + 63);
  };
  for (const [lat, lon] of points) {
    const la = Math.round(lat * 1e5);
    const lo = Math.round(lon * 1e5);
    out += enc(la - pLat) + enc(lo - pLon);
    pLat = la;
    pLon = lo;
  }
  return out;
}

export function decodePolyline(str) {
  const pts = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  const s = String(str || "");
  const next = () => {
    let result = 0;
    let shift = 0;
    let b;
    do {
      b = s.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && i < s.length + 1);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < s.length) {
    lat += next();
    lon += next();
    pts.push([lat / 1e5, lon / 1e5]);
  }
  return pts;
}

// ---------------- Sadeleştirme (Douglas-Peucker, metre) ----------------

function noktaDogruMesafe(p, a, b) {
  // Küçük alanlarda düzlem yaklaşımı yeterli.
  const kx = Math.cos(rad(p[0])) * 111320;
  const ky = 110540;
  const ax = a[1] * kx, ay = a[0] * ky;
  const bx = b[1] * kx, by = b[0] * ky;
  const px = p[1] * kx, py = p[0] * ky;
  const dx = bx - ax, dy = by - ay;
  const L = dx * dx + dy * dy;
  let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function simplify(points, tolM = 5) {
  if (points.length <= 2) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let max = 0;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = noktaDogruMesafe(points[i], points[s], points[e]);
      if (d > max) { max = d; idx = i; }
    }
    if (idx > 0 && max > tolM) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// ---------------- Çizgi üzerinde izdüşüm / kesit ----------------

/** Noktanın çizgiye en yakın izdüşümü: { i: segment başı, t: 0..1, d: metre, s: baştan metre }. */
export function project(line, p, from = 0, maxD = Infinity) {
  let best = { i: 0, t: 0, d: Infinity, s: 0 };
  let acc = 0;
  for (let i = 0; i < line.length - 1; i++) {
    if (i < from) {
      acc += metre(line[i], line[i + 1]);
      continue;
    }
    const a = line[i];
    const b = line[i + 1];
    const seg = metre(a, b);
    const kx = Math.cos(rad(p[0])) * 111320;
    const ky = 110540;
    const dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky;
    const L = dx * dx + dy * dy;
    let t = L ? (((p[1] - a[1]) * kx) * dx + ((p[0] - a[0]) * ky) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const d = metre(p, q);
    if (d < best.d) best = { i, t, d, s: acc + seg * t };
    // Sıralı arama: yeterince yakın ilk eşleşmeden sonra uzaklaşınca dur (ring hatlarda geri sarmasın).
    else if (maxD < Infinity && best.d <= maxD && d > best.d + 400) break;
    acc += seg;
  }
  return best;
}

function pointAt(line, pr) {
  const a = line[pr.i];
  const b = line[pr.i + 1] || a;
  return [a[0] + (b[0] - a[0]) * pr.t, a[1] + (b[1] - a[1]) * pr.t];
}

/** İzdüşüm noktasından çizgi boyunca `m` metre ileri giden nokta ([lat, lon]). */
export function ileriYolda(line, pr, m) {
  let p = pointAt(line, pr);
  let kalan = Math.max(0, m);
  for (let i = pr.i + 1; i < line.length; i++) {
    const d = metre(p, line[i]);
    if (d >= kalan) {
      const t = d ? kalan / d : 0;
      return [p[0] + (line[i][0] - p[0]) * t, p[1] + (line[i][1] - p[1]) * t];
    }
    kalan -= d;
    p = line[i];
  }
  return p;
}

/** Çizginin `from` ile `to` noktalarının izdüşümleri arasındaki parçası (ileri yönde). */
export function sliceBetween(line, from, to) {
  if (!line || line.length < 2) return null;
  const a = project(line, from);
  const b = project(line, to);
  if (b.s < a.s) return null;
  const out = [pointAt(line, a)];
  for (let i = a.i + 1; i <= b.i; i++) out.push(line[i]);
  out.push(pointAt(line, b));
  return out;
}

/**
 * Nokta dizisini aralık yollarıyla birleştirir. Yolu bulunan aralıkta durak/istasyon noktası
 * çizgiye eklenmez (çoğu zaman yolun birkaç on metre yanındadır, çizgide çentik yapar);
 * yalnız yolu olmayan (düz kalan) aralıkların uçları eklenir.
 * @param {[number, number][]} pts
 * @param {(k: number) => [number, number][]|null} seg k→k+1 aralığının yolu
 */
export function zincirle(pts, seg) {
  const yollar = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const y = seg(k);
    yollar.push(y?.length ? y : null);
  }
  const out = [];
  const son = pts.length - 1;
  for (let k = 0; k <= son; k++) {
    const once = k > 0 ? yollar[k - 1] : null;
    const sonra = k < son ? yollar[k] : null;
    if (once) out.push(...once);
    if ((k > 0 && !once) || (k < son && !sonra) || (!once && !sonra)) out.push(pts[k]);
  }
  return out;
}

/** Yol üzerinde baştan f (0..1) oranındaki nokta ve o noktadaki ilerleme yönü (derece, kuzey=0). */
export function noktaYolda(path, f) {
  if (!path?.length) return null;
  if (path.length === 1) return { ll: path[0], aci: null };
  const parca = [];
  let top = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const m = metre(path[i], path[i + 1]);
    parca.push(m);
    top += m;
  }
  let hedef = Math.max(0, Math.min(1, f)) * top;
  let i = 0;
  while (i < parca.length - 1 && hedef > parca[i]) {
    hedef -= parca[i];
    i++;
  }
  const a = path[i];
  const b = path[i + 1];
  const t = parca[i] ? Math.min(1, hedef / parca[i]) : 0;
  const ll = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  const aci = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  return { ll, aci };
}

/**
 * Durak dizisini güzergâh çizgisine oturtur: her ardışık durak çifti çizgi üzerinde ileri yönde
 * birleştirilir; çizgiden uzak (>maxSapma) ya da geri giden çiftlerde düz çizgiye düşülür.
 * @returns {[number, number][]} [lat, lon] listesi
 */
export function followShape(line, stops, { maxSapma = 150 } = {}) {
  const pts = stops.map((s) => (Array.isArray(s) ? s : [s.lat, s.lon]));
  if (!line || line.length < 2 || pts.length < 2) return pts;
  // Duraklar sırayla, bir öncekinin izdüşümünden ileride aranır; bulunamazsa tüm çizgide.
  const prs = [];
  let from = 0;
  for (const p of pts) {
    let pr = project(line, p, from, maxSapma);
    if (pr.d > maxSapma) pr = project(line, p);
    else from = pr.i;
    prs.push(pr);
  }
  return zincirle(pts, (k) => {
    const a = prs[k];
    const b = prs[k + 1];
    const duz = metre(pts[k], pts[k + 1]);
    if (!(a.d <= maxSapma && b.d <= maxSapma && b.s >= a.s && b.s - a.s <= duz * 3 + 500)) return null;
    const yol = [pointAt(line, a)];
    for (let i = a.i + 1; i <= b.i; i++) yol.push(line[i]);
    yol.push(pointAt(line, b));
    return yol;
  });
}

// ---------------- Raylı ağ: ray üzerinden en kısa yol ----------------

const anahtar = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;

/** `rayli-ag.json` → yönsüz grafik (köşeler, komşuluk, ızgara dizini). */
export function buildRailGraph(data) {
  const id = new Map();
  const v = [];
  const adj = [];

  const node = (p) => {
    const k = anahtar(p);
    let n = id.get(k);
    if (n === undefined) {
      n = v.length;
      id.set(k, n);
      v.push(p);
      adj.push([]);
    }
    return n;
  };
  for (const ln of data?.lines || []) {
    const pts = decodePolyline(ln.p);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = node(pts[i]);
      const b = node(pts[i + 1]);
      if (a === b) continue;
      const w = metre(pts[i], pts[i + 1]);
      adj[a].push([b, w, ln.c]);
      adj[b].push([a, w, ln.c]);
    }
  }
  // Izgara (~250 m hücre): yakın köşe araması.
  const grid = new Map();
  const hucre = (p) => `${Math.floor(p[0] / 0.00225)},${Math.floor(p[1] / 0.003)}`;
  v.forEach((p, i) => {
    const h = hucre(p);
    if (!grid.has(h)) grid.set(h, []);
    grid.get(h).push(i);
  });

  return { v, adj, grid };
}

function yakinKoseler(g, p, maxM, hat = "") {
  const gy = Math.floor(p[0] / 0.00225);
  const gx = Math.floor(p[1] / 0.003);
  // Hücre ~250 m; arama yarıçapı maxM'yi kapsayacak kadar hücre.
  const r = Math.max(1, Math.ceil(maxM / 240));
  const out = [];
  for (let y = gy - r; y <= gy + r; y++) {
    for (let x = gx - r; x <= gx + r; x++) {
      for (const i of g.grid.get(`${y},${x}`) || []) {
        const d = metre(p, g.v[i]);
        if (d <= maxM) out.push([i, d]);
      }
    }
  }
  out.sort((a, b) => a[1] - b[1]);
  // Aynı hattın rayları ayrıca aday: yakında başka hattın rayı olsa da doğru hatta oturulur.
  const ayni = hat ? out.filter(([i]) => g.adj[i].some((e) => e[2] === hat)).slice(0, 12) : [];
  return [...new Map([...out.slice(0, 12), ...ayni].map((x) => [x[0], x])).values()];
}

/** İki nokta arası ray üzerinden yol; hat kodu verilirse o hattın rayları tercih edilir. */
export function railPath(g, from, to, { hat = "", maxSnap = 400 } = {}) {
  if (!g?.v?.length) return null;
  const A = yakinKoseler(g, from, maxSnap, hat);
  const B = yakinKoseler(g, to, maxSnap, hat);
  if (!A.length || !B.length) return null;
  const duz = metre(from, to);
  const sinir = duz * 2.2 + 800;
  const hedef = new Map(B.map(([i, d]) => [i, d]));
  const dist = new Map();
  const prev = new Map();
  // Küçük ikili yığın
  const heap = [];
  const push = (n, d) => {
    heap.push([d, n]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  for (const [i, d] of A) {
    const c = d * 2;
    if (!dist.has(i) || c < dist.get(i)) {
      dist.set(i, c);
      push(i, c);
    }
  }
  let best = null;
  let bestCost = Infinity;
  while (heap.length) {
    const [d, n] = pop();
    if (d > dist.get(n)) continue;
    if (d > bestCost || d > sinir * 1.5) break;
    if (hedef.has(n)) {
      const c = d + hedef.get(n) * 2;
      if (c < bestCost) { bestCost = c; best = n; }
    }
    for (const [m, w, c] of g.adj[n]) {
      const nd = d + w * (hat && c && c !== hat ? 1.6 : 1);
      if (nd < (dist.get(m) ?? Infinity)) {
        dist.set(m, nd);
        prev.set(m, n);
        push(m, nd);
      }
    }
  }
  if (best === null) return null;
  const path = [];
  for (let n = best; n !== undefined; n = prev.get(n)) path.push(g.v[n]);
  path.reverse();
  let len = 0;
  for (let i = 0; i < path.length - 1; i++) len += metre(path[i], path[i + 1]);
  if (len > sinir) return null;
  return path;
}

/** İstasyon dizisini ray üzerinden çizer; bulunamayan aralık düz kalır. */
export function railLine(g, stations, opts = {}) {
  const pts = stations.map((s) => (Array.isArray(s) ? s : [s.lat, s.lon]));
  if (!g || pts.length < 2) return pts;
  return zincirle(pts, (k) => railPath(g, pts[k], pts[k + 1], opts));
}

// ---------------- Yükleme (uygulama içi statik veri) ----------------

let busP = null;
let railP = null;
const busCache = new Map();
const railCache = new Map();

function getJson(rel) {
  if (typeof fetch !== "function") return Promise.resolve(null);
  return fetch("./data/" + rel)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
}

export function loadBusShapes() {
  busP ||= getJson("iett-guzergah.json");
  return busP;
}

export function loadRailGraph() {
  railP ||= getJson("rayli-ag.json").then((d) => (d ? buildRailGraph(d) : null));
  return railP;
}

let seaP = null;
/** Deniz ağı (İBB deniz ulaşım hatları; scripts/build-sea-graph.mjs). */
export function loadSeaGraph() {
  seaP ||= getJson("deniz-ag.json").then((d) => (d ? buildRailGraph(d) : null));
  return seaP;
}

/**
 * İki iskele arası denizden giden yol. İskele koordinatı rotanın ucundan uzak olabilir (bazı
 * iskeleler kayıtta kara tarafında); yol iskeleye yalnız yakınsa (≤300 m) uzatılır, yoksa
 * denizdeki en yakın noktada başlar/biter — karadan düz çizgi çekilmez.
 */
export function seaPath(g, from, to) {
  const yol = railPath(g, from, to, { maxSnap: 1500 });
  if (!yol) return null;
  const bas = metre(from, yol[0]) <= 300 ? [from] : [];
  const son = metre(to, yol[yol.length - 1]) <= 300 ? [to] : [];
  return [...bas, ...yol, ...son];
}

/** Hat + yön için çözülmüş güzergâh ([lat, lon][]) ya da null. */
export async function busShape(hat, yon) {
  const k = `${hat}|${yon}`;
  if (busCache.has(k)) return busCache.get(k);
  const all = await loadBusShapes();
  const enc = all?.[hat]?.[yon];
  const line = enc ? decodePolyline(enc) : null;
  busCache.set(k, line);
  return line;
}

/** Durak listesini hattın gerçek güzergâhına oturtur (veri yoksa durak-durak). */
export async function busRouteLatLngs(hat, yon, stops) {
  const line = await busShape(hat, yon).catch(() => null);
  return followShape(line, stops);
}

const RAYLI_TUR = new Set(["metro", "tram", "tramvay", "marmaray", "funikuler", "teleferik", "rayli"]);

/**
 * Rota bacağının çizim geometrisi: yerel planlayıcının otobüs/metrobüs/raylı bacakları gerçek
 * yola oturtulur. Transitous bacakları (kendi geometrisiyle gelir), yürüyüş ve vapur aynen kalır.
 */
export async function legLatLngs(b) {
  const yol = b?.yol || (b?.from && b?.to ? [[b.from.lat, b.from.lon], [b.to.lat, b.to.lon]] : []);
  if (!b || b.desen == null || yol.length < 2) return yol;
  try {
    if (b.tur === "mb") return await railRouteLatLngs(yol, "MB");
    if (b.tur === "otobus" && b.hat && /^[GD]$/.test(b.yon || "")) return await busRouteLatLngs(b.hat, b.yon, yol);
    if (RAYLI_TUR.has(b.tur)) return await railRouteLatLngs(yol, b.hat || "");
  } catch {
    /* geometri yoksa durak-durak */
  }
  return yol;
}

/** Noktanın hattın rayı üzerindeki karşılığı (≤300 m, aynı hat öncelikli); yoksa nokta. */
export function raydaNokta(g, p, hat = "", maxM = 300) {
  if (!g) return p;
  const aday = yakinKoseler(g, p, maxM, hat);
  const ayni = hat ? aday.find(([i]) => g.adj[i].some((e) => e[2] === hat)) : null;
  const sec = ayni || aday[0];
  return sec ? g.v[sec[0]] : p;
}

/** İstasyon noktalarını haritada hattın rayının üstüne oturtur (≤300 m); uzaksa yerinde bırakır. */
export async function railStationPoints(stations, hat = "") {
  const pts = stations.map((s) => (Array.isArray(s) ? s : [s.lat, s.lon]));
  const g = await loadRailGraph().catch(() => null);
  return g ? pts.map((p) => raydaNokta(g, p, hat)) : pts;
}

/** İstasyon listesini ray üzerinden çizer (veri yoksa istasyon-istasyon). */
export async function railRouteLatLngs(stations, hat = "") {
  const pts = stations.map((s) => (Array.isArray(s) ? s : [s.lat, s.lon]));
  const k = hat + "|" + pts.map(anahtar).join(";");
  if (railCache.has(k)) return railCache.get(k);
  const g = await loadRailGraph().catch(() => null);
  const out = g ? railLine(g, pts, { hat }) : pts;
  railCache.set(k, out);
  return out;
}
