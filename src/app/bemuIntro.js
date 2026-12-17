// BeMu Studio açılış animasyonu: Boxquake'teki Flutter introsunun (packages/bemu_intro) canvas portu.
//
// Akış: küpün sol, sağ ve üst yüzü gelip oturur → üstteki devre çizgisi ve halkalar → B ve M yüzlere
// basılır → "BeMu" harfleri yükselir, "STUDIO" açılır, alt yazı belirir → alttaki halkalı çizgi akar.
// Yalnız yerel uygulamada (Capacitor) ve soğuk açılışta bir kez oynar; web sitesinde oynamaz.
// Uygulama arkada yüklenmeye devam eder; dokununca kapanır; hareket azaltmada statik logo.
// Yazı tipleri pakette (src/assets/bemu-*.woff2, yalnız kullanılan harfler); uzaktan çekilmez.

import bitterBold from "../assets/bemu-bitter-720.woff2?url";
import bitterRegular from "../assets/bemu-bitter-420.woff2?url";
import outfitSemi from "../assets/bemu-outfit-600.woff2?url";

export const BEMU = {
  bg: "#FAF5E8",
  top: "#E0A24B",
  left: "#87362F",
  right: "#692A24",
  letter: "#FAF5E8",
  ink: "#2C2A26",
  accent: "#87362F",
  muted: "#6B5A4A",
  line: "#E4D1C6",
  ring: "#D1B1A6",
};

// Flutter sürümü 2600 ms; burada ~2 sn olsun diye zaman çizelgesi 0,8 ile ölçeklenir.
const SPEED = 0.8;
export const INTRO_TOTAL_MS = 2600 * SPEED;
const BEAT = 640;
const STATIC_MS = 700; // hareket azaltmada logonun ekranda kalma süresi
const FADE_MS = 220;

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const easeInCubic = (t) => t ** 3;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 2;
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};
const elasticOut = (t) => {
  if (t <= 0 || t >= 1) return t <= 0 ? 0 : 1;
  const p = 0.4;
  return 2 ** (-10 * t) * Math.sin(((t - p / 4) * (2 * Math.PI)) / p) + 1;
};

// Küp, 512'lik logodaki ölçülerle ön köşe (0,0) kabul edilerek çizilir.
const A = 136;
const B = 78;
const H = 155;
const TOP_FACE = [[0, -2 * B], [-A, -B], [0, 0], [A, -B]];
const LEFT_FACE = [[-A, -B], [0, 0], [0, H], [-A, H - B]];
const RIGHT_FACE = [[0, 0], [A, -B], [A, H - B], [0, H]];

function poly(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

const SERIF = "BemuSerif, Georgia, serif";
const SANS = "BemuSans, system-ui, sans-serif";

/** `ms` anındaki kareyi çizer (ms, Flutter zaman çizelgesindeki değer: 0–2600). */
export function drawIntroFrame(ctx, w, h, ms, safeBottom = 0) {
  const seg = (a, b) => clamp01((ms - a) / (b - a));
  ctx.save();
  ctx.fillStyle = BEMU.bg;
  ctx.fillRect(0, 0, w, h);

  const cube = Math.min(260, Math.max(120, Math.min(w, h) * 0.42));
  const fs = cube * 0.4;
  const total = cube * (1.25 + 0.16 + 0.4 + 0.09 + 0.13 + 0.3);
  const top = (h - total) / 2;

  // ---- küp ----
  ctx.save();
  const k = cube / (2 * A);
  const cy = (-2 * B + H) / 2;
  ctx.translate(w / 2, top + (cube * 1.25) / 2 - cy * k);
  ctx.scale(k, k);

  const land = seg(BEAT, BEAT + 260);
  const squash = land > 0 && land < 1 ? Math.sin(land * Math.PI) * (1 - land) : 0;

  const shK = easeOut(seg(250, 800));
  if (shK > 0) {
    ctx.save();
    const rx = A * (0.6 + 0.5 * shK) * (1 + squash * 0.15) + 14;
    const ry = 17 * shK + 14;
    ctx.translate(0, H + 16);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(107,74,53,${0.16 * shK})`);
    g.addColorStop(0.75, `rgba(107,74,53,${0.1 * shK})`);
    g.addColorStop(1, "rgba(107,74,53,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(0, H);
  ctx.scale(1 + 0.05 * squash, 1 - 0.07 * squash);
  ctx.translate(0, -H);

  const face = (pts, color, a, b, from, rot, drop = false) => {
    const t = seg(a, b);
    if (t <= 0) return;
    const e = drop ? easeInCubic(t) : easeOutBack(t);
    ctx.save();
    ctx.translate(from[0] * (1 - e), from[1] * (1 - e));
    if (rot) ctx.rotate(rot * (1 - e));
    ctx.globalAlpha = easeOut(clamp01(t * 2));
    ctx.fillStyle = color;
    poly(ctx, pts);
    ctx.fill();
    ctx.restore();
  };
  face(LEFT_FACE, BEMU.left, 80, 480, [-150, 60], -0.25);
  face(RIGHT_FACE, BEMU.right, 170, 560, [150, 60], 0.25);
  face(TOP_FACE, BEMU.top, 260, BEAT, [0, -260], 0, true);

  if (ms >= BEAT) {
    // devre: sol halka → V → sağ halka
    const l = [-70, -B];
    const v = [0, -42];
    const r = [70, -B];
    const t = easeInOutCubic(seg(BEAT + 40, BEAT + 420));
    ctx.strokeStyle = BEMU.left;
    ctx.lineWidth = 5.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(l[0], l[1]);
    if (t <= 0.5) {
      const q = t / 0.5;
      ctx.lineTo(l[0] + (v[0] - l[0]) * q, l[1] + (v[1] - l[1]) * q);
    } else {
      const q = (t - 0.5) / 0.5;
      ctx.lineTo(v[0], v[1]);
      ctx.lineTo(v[0] + (r[0] - v[0]) * q, v[1] + (r[1] - v[1]) * q);
    }
    ctx.stroke();
    const ring = (at, start) => {
      const rk = seg(start, start + 320);
      if (rk <= 0) return;
      const e = elasticOut(rk);
      ctx.save();
      ctx.translate(at[0], at[1]);
      ctx.scale(e, e);
      ctx.beginPath();
      ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
      ctx.fillStyle = BEMU.top;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    ring(l, BEAT);
    ring(r, BEAT + 380);

    const letter = (ch, at, dir, start) => {
      const lk = seg(start, start + 300);
      if (lk <= 0) return;
      const e = easeOutBack(lk);
      ctx.save();
      ctx.translate(at[0], at[1]);
      ctx.transform(0.866, 0.5 * dir, 0, 1, 0, 0);
      const sc = 1.6 - 0.6 * e;
      ctx.scale(sc, sc);
      ctx.globalAlpha = easeOut(lk);
      ctx.fillStyle = BEMU.letter;
      ctx.font = `700 118px ${SERIF}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(ch, 0, 8);
      ctx.restore();
    };
    letter("B", [-68, 38], 1, 760);
    letter("M", [68, 36], -1, 860);

    // bitişte yüzlerden geçen ince parlama
    const gk = seg(1500, 2150);
    if (gk > 0 && gk < 1) {
      const x = -A * 1.6 + A * 3.2 * easeInOut(gk);
      ctx.save();
      ctx.beginPath();
      for (const pts of [TOP_FACE, LEFT_FACE, RIGHT_FACE]) {
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
      }
      ctx.clip();
      const g = ctx.createLinearGradient(x - 50, -2 * B, x + 50, H);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.5, "rgba(255,243,220,0.12)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = g;
      ctx.fillRect(-A, -2 * B, 2 * A, 2 * B + H);
      ctx.restore();
    }
  }
  ctx.restore();
  ctx.restore();

  // ---- yazı: "BeMu" + "STUDIO" ----
  const baseY = top + cube * 1.25 + cube * 0.16 + fs * 0.82;
  const sfs = fs * 0.3;
  const tk = easeOutCubic(seg(1250, 1750));
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = `700 ${fs}px ${SERIF}`;
  const letters = ["B", "e", "M", "u"];
  const widths = letters.map((c) => ctx.measureText(c).width);
  const nameW = widths.reduce((a, b) => a + b, 0);
  const spacing = sfs * (0.28 + 0.5 * (1 - tk));
  ctx.font = `600 ${sfs}px ${SANS}`;
  const tag = "STUDIO";
  // Ortalama son düzene göre yapılır: "BeMu" yerinde kalır, yalnız "STUDIO" açılır.
  const tagW = ctx.measureText(tag).width + sfs * 0.28 * tag.length;
  let x = (w - (nameW + fs * 0.14 + tagW)) / 2;
  ctx.font = `700 ${fs}px ${SERIF}`;
  ctx.fillStyle = BEMU.ink;
  letters.forEach((c, i) => {
    const lk = seg(1000 + i * 70, 1450 + i * 70);
    if (lk > 0) {
      ctx.globalAlpha = easeOut(lk);
      ctx.fillText(c, x, baseY + (1 - easeOutBack(lk)) * fs * 0.45);
    }
    x += widths[i];
  });
  x += fs * 0.14;
  if (tk > 0) {
    ctx.globalAlpha = tk;
    ctx.fillStyle = BEMU.accent;
    ctx.font = `600 ${sfs}px ${SANS}`;
    let tx = x - fs * 0.25 * (1 - tk);
    for (const c of tag) {
      ctx.fillText(c, tx, baseY);
      tx += ctx.measureText(c).width + spacing;
    }
  }

  // ---- alt yazı ----
  const sk = easeOutCubic(seg(1450, 1900));
  if (sk > 0) {
    ctx.globalAlpha = sk;
    ctx.fillStyle = BEMU.muted;
    ctx.font = `400 ${cube * 0.13}px ${SERIF}`;
    ctx.textAlign = "center";
    ctx.fillText("uygulamalar · oyunlar", w / 2, baseY + cube * 0.09 + cube * 0.13 + cube * 0.06 * (1 - sk));
  }
  ctx.globalAlpha = 1;

  // ---- alttaki halkalı çizgi ----
  const lt = easeInOutCubic(clamp01((ms - 1150) / 850));
  if (lt > 0) {
    const left = w * 0.08;
    const lw = w * 0.84;
    const y = h - h * 0.1 - safeBottom - 12;
    const r = Math.min(11, Math.max(6, lw / 80));
    const lx = lw * lt;
    ctx.strokeStyle = BEMU.line;
    ctx.lineWidth = r * 0.55;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(left + r, y);
    ctx.lineTo(left + Math.max(r, lx - r), y);
    ctx.stroke();
    for (let i = 0; i < 9; i++) {
      const cx = r + ((lw - 2 * r) * i) / 8;
      const rk = clamp01((lx - cx) / (lw * 0.08));
      if (rk <= 0) continue;
      const rr = Math.max(0, r * easeOutBack(rk));
      ctx.beginPath();
      ctx.arc(left + cx, y, rr, 0, Math.PI * 2);
      ctx.fillStyle = BEMU.bg;
      ctx.fill();
      ctx.lineWidth = r * 0.42;
      ctx.strokeStyle = BEMU.ring;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function loadFonts(doc) {
  if (typeof FontFace !== "function" || !doc.fonts) return Promise.resolve();
  const faces = [
    new FontFace("BemuSerif", `url(${bitterBold}) format("woff2")`, { weight: "700" }),
    new FontFace("BemuSerif", `url(${bitterRegular}) format("woff2")`, { weight: "400" }),
    new FontFace("BemuSans", `url(${outfitSemi}) format("woff2")`, { weight: "600" }),
  ];
  return Promise.all(
    faces.map((f) =>
      f.load().then(
        (loaded) => doc.fonts.add(loaded),
        () => {},
      ),
    ),
  );
}

/** Tam ekran introyu başlatır; bittiğinde (ya da geçilince) kaldırır. Uygulama yüklemesini beklemez. */
export function playIntro({ win = window, onDone } = {}) {
  const doc = win.document;
  const reduce = Boolean(win.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  const root = doc.createElement("div");
  root.id = "bemu-intro";
  root.setAttribute("aria-hidden", "true");
  root.style.cssText =
    `position:fixed;inset:0;z-index:2147483647;background:${BEMU.bg};` +
    `transition:opacity ${FADE_MS}ms ease-out;touch-action:none;cursor:pointer;` +
    "padding-bottom:env(safe-area-inset-bottom,0px);box-sizing:border-box";
  const canvas = doc.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  root.appendChild(canvas);
  (doc.body || doc.documentElement).appendChild(root);
  const ctx = canvas.getContext("2d");
  const safeBottom = parseFloat(win.getComputedStyle(root).paddingBottom) || 0;

  let w = 0;
  let h = 0;
  const resize = () => {
    const dpr = Math.min(3, win.devicePixelRatio || 1);
    w = win.innerWidth;
    h = win.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  win.addEventListener("resize", resize);

  let done = false;
  let start = null;
  const finish = () => {
    if (done) return;
    done = true;
    win.removeEventListener("resize", resize);
    doc.documentElement.classList.remove("bemu-intro-on");
    root.style.pointerEvents = "none";
    root.style.opacity = "0";
    win.setTimeout(() => root.remove(), FADE_MS + 30);
    onDone?.();
  };

  const timeline = (now) => {
    if (reduce) return 2600;
    return Math.min(2600, (now - start) / SPEED);
  };

  // Dokunuş introyu hemen kapatır (uygulama arkada yüklenmeye devam ediyor).
  root.addEventListener("pointerdown", finish);

  const frame = (now) => {
    if (done) return;
    if (start == null) start = now;
    const ms = timeline(now);
    if (ctx) drawIntroFrame(ctx, w, h, ms, safeBottom);
    const over = reduce ? now - start >= STATIC_MS : ms >= 2600;
    if (over) finish();
    else win.requestAnimationFrame(frame);
  };
  // Yazı tipleri pakette; en geç kısa bir beklemeden sonra (yoksa yedek yazı tipiyle) başlar.
  const go = () => win.requestAnimationFrame(frame);
  Promise.race([loadFonts(doc), new Promise((r) => win.setTimeout(r, 150))]).then(go, go);
  return { root, finish };
}
