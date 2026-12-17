// Hava durumuna göre tema: mevcut tema sisteminin ÜSTÜNE bir katman.
// html[data-weather] + html[data-wx] → src/styles/weather.css renkleri, yazıları ve imzaları;
// altlık boyası src/map/basemapStyle.js içinde havaya göre seçilir. Hat renkleri değişmez.
import {
  WEATHER_KINDS, WEATHER_LOOK, WEATHER_LABEL, WEATHER_NOTE, fetchWeather, weatherIsDark, WEATHER_TTL_MS, ISTANBUL_CENTER,
} from "../core/weather.js";
import {
  fetchMetar, nearestMetar, combineWeather, RADAR_INDEX_URL, RADAR_WINDOW, radarTile, radarFromPixels, applyRadar,
} from "../core/weatherLive.js";
import { Bridge, DEFAULT_PROXY_BASE } from "../core/bridge.js";
import { getLang } from "../i18n/index.js";

const PREF_KEY = "havaTema";
const attr = 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';

// Hareketli simgeler: yalnız transform/opacity; hareket azaltmada durağan (weather.css).
export const WEATHER_ICON = {
  clear: `<g class="wxi-rays" ${attr}><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></g><circle cx="12" cy="12" r="4.3" ${attr}/>`,
  cloudy: `<path class="wxi-cloud-back" d="M15.5 9.2a4 4 0 0 1 6 3.6 3 3 0 0 1-1.6 2.6" ${attr} opacity=".55"/><path class="wxi-cloud" d="M6.5 19h9a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 6.5 19Z" ${attr}/>`,
  rain: `<path d="M7 14h10a3.6 3.6 0 0 0 .3-7.2A5 5 0 0 0 7.8 8 3 3 0 0 0 7 14Z" ${attr}/><g class="wxi-drops" ${attr}><path class="d1" d="m9 16.5-.8 2.5"/><path class="d2" d="m12.6 16.5-.8 2.5"/><path class="d3" d="m16.2 16.5-.8 2.5"/></g>`,
  snow: `<g class="wxi-flake" ${attr}><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M10 4.6l2 1.8 2-1.8M10 19.4l2-1.8 2 1.8"/></g>`,
  fog: `<g class="wxi-fog" ${attr}><path class="f1" d="M4 8.5h13"/><path class="f2" d="M7 12.5h13"/><path class="f3" d="M4 16.5h12"/></g>`,
  storm: `<path d="M7 13h10a3.6 3.6 0 0 0 .3-7.2A5 5 0 0 0 7.8 7 3 3 0 0 0 7 13Z" ${attr}/><path class="wxi-bolt" d="m12.6 14.2-2.1 3.9h3l-2.1 3.9" ${attr}/>`,
  night: `<path d="M18.5 14.6A7.2 7.2 0 0 1 9.4 5.5a7.2 7.2 0 1 0 9.1 9.1Z" ${attr}/><path class="wxi-star" d="M17.5 3.5v2.4M16.3 4.7h2.4" ${attr}/>`,
};

// Zorunlu veri atfı (Open-Meteo CC BY 4.0; RainViewer): göstergenin hemen altında, tıklanabilir.
// Bkz. docs/hukuk/03-veri-kaynaklari-ve-atif.md "Uygulama içi zorunlu yerleşim".
export const WEATHER_CREDITS = {
  openMeteo: { href: "https://open-meteo.com/", text: "Weather data by Open-Meteo.com" },
  rainViewer: { href: "https://www.rainviewer.com/", text: "Weather data by RainViewer" },
};

export function weatherCredit(data) {
  const list = [WEATHER_CREDITS.openMeteo];
  if (data?.rainviewer) list.push(WEATHER_CREDITS.rainViewer);
  return `<p class="hava-kaynak">${list
    .map((c) => `<a href="${c.href}" target="_blank" rel="noopener">${c.text}</a>`)
    .join(" · ")}</p>`;
}

// Sabit tasarım varsayılandır; hava teması yalnız Ayarlar'dan açılınca devreye girer.
export function readWeatherPreference(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(PREF_KEY) === "1";
  } catch {
    return false;
  }
}

export function weatherOverride(search = globalThis.location?.search || "") {
  const kind = new URLSearchParams(search).get("weather");
  return WEATHER_KINDS.includes(kind) ? kind : null;
}

// Radar karesindeki konum penceresini okur. Hata/eski kare/desteklenmeyen tarayıcı → null.
let radarIndex = null;
async function readRadar(point) {
  try {
    if (typeof createImageBitmap !== "function") return null;
    const fresh = radarIndex && Date.now() - radarIndex.at < 5 * 60 * 1000;
    if (!fresh) {
      const res = await fetchWithTimeout(RADAR_INDEX_URL);
      radarIndex = { at: Date.now(), json: await res.json() };
    }
    const tile = radarTile(radarIndex.json, point);
    if (!tile) return null;
    const img = await createImageBitmap(await (await fetchWithTimeout(tile.url)).blob());
    const r = RADAR_WINDOW;
    const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(256, 256) : Object.assign(document.createElement("canvas"), { width: 256, height: 256 });
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    img.close?.();
    const x = Math.max(0, Math.min(256 - (2 * r + 1), tile.px - r));
    const y = Math.max(0, Math.min(256 - (2 * r + 1), tile.py - r));
    return radarFromPixels(ctx.getImageData(x, y, 2 * r + 1, 2 * r + 1).data);
  } catch {
    return null;
  }
}

// METAR doğrudan Cloudflare proxy'sinden (Türkiye proxy'sinin izin listesine bağlı kalmasın).
async function viaEdgeProxy({ url, timeoutMs }) {
  const base = Bridge.runtime === "capacitor" ? DEFAULT_PROXY_BASE : "";
  const res = await fetchWithTimeout(`${base}/api/proxy`, timeoutMs, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, method: "GET" }),
  });
  return { status: res.status, text: await res.text() };
}

async function fetchWithTimeout(url, ms = 8000, init = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) throw new Error(String(res.status));
    return res;
  } finally {
    clearTimeout(timer);
  }
}

export function createWeatherTheme({ root = document.documentElement, onChange = () => {}, getLocation = () => null } = {}) {
  let enabled = readWeatherPreference();
  let data = null;
  let timer = null;
  let fx = null;
  const override = weatherOverride();
  const reduce = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");

  const isDark = () => Boolean(enabled && data && weatherIsDark(data.kind, data.isDay));

  function render() {
    const kind = enabled && data ? data.kind : null;
    if (kind) {
      root.dataset.weather = kind;
      root.dataset.wx = WEATHER_LOOK[kind];
    } else {
      delete root.dataset.weather;
      delete root.dataset.wx;
    }
    renderBadge(kind);
    fx?.stop();
    fx = kind ? startEffects(kind, reduce?.matches) : null;
    onChange();
  }

  function renderBadge(kind) {
    const host = document.querySelector(".harita-ust-sol");
    let el = document.querySelector("#havaBilgi");
    if (!kind || !host) {
      el?.remove();
      return;
    }
    if (!el) {
      el = document.createElement("div");
      el.id = "havaBilgi";
      el.className = "hava-bilgi";
      host.prepend(el);
    }
    const lang = getLang() === "en" ? "en" : "tr";
    const label = data.lodos && (kind === "storm" || kind === "rain") ? WEATHER_LABEL[lang].lodos : WEATHER_LABEL[lang][kind];
    const temp = Number.isFinite(data.temp) ? `${data.temp}°` : "";
    const note = WEATHER_NOTE[lang][kind] || "";
    el.dataset.kind = kind;
    el.setAttribute("aria-label", [lang === "en" ? "Weather here" : "Bulunduğun yerde hava", temp, label, note].filter(Boolean).join(", "));
    el.innerHTML =
      `<div class="hava-satir" aria-hidden="true"><svg class="wxi wxi-${kind}" width="22" height="22" viewBox="0 0 24 24">${WEATHER_ICON[kind]}</svg>` +
      (temp ? `<span class="hava-derece">${temp}</span>` : "") +
      `<span class="hava-durum">${label}</span></div>` +
      (note ? `<p class="hava-not" aria-hidden="true">${note}</p>` : "") +
      weatherCredit(data);
  }

  // Otomatik testlerde (e2e, görsel regresyon) canlı hava temayı değiştirmesin; ?weather= yine çalışır.
  const automated = Boolean(globalThis.navigator?.webdriver) && !override;

  async function refresh() {
    if (!enabled || automated) return;
    const here = getLocation();
    const point = here && Number.isFinite(here.lat) && Number.isFinite(here.lon) ? here : ISTANBUL_CENTER;
    lastPoint = point;
    let live = null;
    if (navigator.onLine !== false) {
      // Model + havalimanı canlı gözlemi paralel; biri düşerse diğeriyle devam.
      const [model, metars, radar] = await Promise.all([
        fetchWeather({ point }),
        fetchMetar({ httpImpl: viaEdgeProxy }),
        readRadar(point),
      ]);
      live = applyRadar(combineWeather(model, nearestMetar(metars, point)), radar);
      // RainViewer atfı yalnız radar karesi gerçekten okunduysa gösterilir.
      if (live && radar) live = { ...live, rainviewer: true };
    }
    if (override) {
      data = { kind: override, isDay: override !== "night", temp: live?.temp ?? null, lodos: override === "storm" };
    } else {
      data = live;
    }
    render();
  }

  let lastPoint = null;
  // Konum ~2 km'den fazla değişince hemen yeniden çek (önbellek anahtarı konuma bağlı).
  function locationChanged() {
    const here = getLocation();
    if (!here || !enabled) return;
    if (lastPoint && Math.abs(here.lat - lastPoint.lat) < 0.02 && Math.abs(here.lon - lastPoint.lon) < 0.02) return;
    refresh();
  }

  function schedule() {
    clearInterval(timer);
    timer = enabled ? setInterval(() => { if (!document.hidden) refresh(); }, WEATHER_TTL_MS) : null;
  }

  return {
    isDark,
    locationChanged,
    isEnabled: () => enabled,
    current: () => (enabled ? data : null),
    start() {
      if (override) data = { kind: override, isDay: override !== "night", temp: null, lodos: override === "storm" };
      if (data) render();
      refresh();
      schedule();
      window.addEventListener("online", refresh);
      document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
    },
    setEnabled(next) {
      enabled = Boolean(next);
      try { localStorage.setItem(PREF_KEY, enabled ? "1" : "0"); } catch { /* depolama kapalı */ }
      schedule();
      if (enabled) refresh();
      else render();
    },
  };
}

// ---------------- Harita üstü efektler ----------------
// Yağmur/kar/fırtına: tek canvas, pointer-events:none, en çok 1.5 DPR, sekme gizliyken durur.
// Sis ve bulut: yavaşça kayan katmanlar (yalnız transform). Hareket azaltmada yalnız durağan perde.
function startEffects(kind, reduced) {
  const map = document.querySelector("#harita");
  if (!map) return null;
  const nodes = [];
  const veil = document.createElement("div");
  veil.className = "wx-perde";
  veil.setAttribute("aria-hidden", "true");
  map.append(veil);
  nodes.push(veil);
  if (!reduced && (kind === "fog" || kind === "cloudy")) {
    for (const n of [1, 2]) {
      const drift = document.createElement("div");
      drift.className = `wx-suruklenen wx-${kind} wx-k${n}`;
      drift.setAttribute("aria-hidden", "true");
      map.append(drift);
      nodes.push(drift);
    }
  }
  let raf = 0;
  let onVis = null;
  let onResize = null;
  if (!reduced && (kind === "rain" || kind === "snow" || kind === "storm")) {
    const c = document.createElement("canvas");
    c.className = "wx-gok";
    c.setAttribute("aria-hidden", "true");
    map.append(c);
    nodes.push(c);
    const ctx = c.getContext("2d");
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 1.5);
    const heavy = kind === "storm";
    const snow = kind === "snow";
    let w = 0, h = 0, parts = [];
    const size = () => {
      w = c.clientWidth; h = c.clientHeight;
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      const n = Math.round((snow ? 70 : heavy ? 140 : 95) * Math.min(1, (w * h) / (1200 * 800) + 0.35));
      parts = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, z: 0.4 + Math.random() * 0.6, p: Math.random() * 6.28 }));
    };
    size();
    onResize = size;
    window.addEventListener("resize", onResize);
    const dark = () => document.documentElement.dataset.colorMode === "dark";
    const ang = heavy ? 0.42 : 0.22;
    let last = performance.now();
    const frame = (t) => {
      const dt = Math.min(48, t - last) / 1000;
      last = t;
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (snow) {
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = dark() ? "#ffffff00" : "#7f97a3";
        ctx.lineWidth = 0.6;
        for (const q of parts) {
          q.y += (16 + 24 * q.z) * dt;
          q.p += dt * 0.8;
          q.x += Math.sin(q.p) * 10 * dt * q.z;
          if (q.y > h + 4) { q.y = -4; q.x = Math.random() * w; }
          ctx.globalAlpha = 0.5 + 0.45 * q.z;
          ctx.beginPath();
          ctx.arc(q.x, q.y, 1.1 + 2 * q.z, 0, 6.283);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = dark() ? "#dfe8ec" : "#1c343b";
        ctx.lineWidth = 1.2;
        ctx.lineCap = "round";
        for (const q of parts) {
          const v = (heavy ? 900 : 620) * q.z;
          q.y += v * dt;
          q.x += v * ang * dt;
          if (q.y > h + 20) { q.y = -20; q.x = Math.random() * (w + 120) - 120; }
          const len = (heavy ? 24 : 16) * q.z;
          ctx.globalAlpha = (dark() ? 0.32 : 0.34) * q.z;
          ctx.beginPath();
          ctx.moveTo(q.x, q.y);
          ctx.lineTo(q.x - len * ang, q.y - len);
          ctx.stroke();
        }
      }
      raf = document.hidden ? 0 : requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    onVis = () => {
      if (!document.hidden && !raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", onVis);
  }
  return {
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      if (onVis) document.removeEventListener("visibilitychange", onVis);
      if (onResize) window.removeEventListener("resize", onResize);
      for (const n of nodes) n.remove();
    },
  };
}
