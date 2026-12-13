import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  WEATHER_KINDS, WEATHER_LOOK, kindFromWmo, parseOpenMeteo, fetchWeather, weatherMapPalette, weatherIsDark, isLodos,
} from "../../src/core/weather.js";
import {
  kindFromMetar, nearestMetar, combineWeather, fetchMetar, METAR_URL, radarTile, radarFromPixels, applyRadar,
} from "../../src/core/weatherLive.js";
import { weatherOverride, readWeatherPreference, WEATHER_ICON } from "../../src/app/weatherTheme.js";

test("WMO kodu → hava teması", () => {
  const cases = [
    [0, true, "clear"], [1, true, "clear"], [2, true, "cloudy"], [3, true, "cloudy"],
    [0, false, "night"], [3, false, "night"],
    [45, true, "fog"], [48, false, "fog"],
    [51, true, "rain"], [61, true, "rain"], [65, true, "rain"], [80, true, "rain"], [82, false, "rain"], [66, true, "rain"],
    [71, true, "snow"], [75, true, "snow"], [77, true, "snow"], [85, true, "snow"], [86, false, "snow"],
    [95, true, "storm"], [96, true, "storm"], [99, false, "storm"],
  ];
  for (const [code, isDay, kind] of cases) assert.equal(kindFromWmo({ code, isDay }), kind, `WMO ${code} gündüz=${isDay}`);
});

test("kuvvetli rüzgârla yağmur fırtınaya döner; bilinmeyen kod normal temada kalır", () => {
  assert.equal(kindFromWmo({ code: 63, gust: 70 }), "storm");
  assert.equal(kindFromWmo({ code: 63, gust: 30 }), "rain");
  assert.equal(kindFromWmo({ code: 0, gust: 80 }), "clear");
  assert.equal(kindFromWmo({ code: 42 }), null);
  assert.equal(kindFromWmo({ code: undefined }), null);
  assert.equal(isLodos(225, 55), true);
  assert.equal(isLodos(20, 55), false);
});

test("her hava türünün bir görünümü ve hareketli simgesi var", () => {
  for (const kind of WEATHER_KINDS) {
    assert.ok(WEATHER_LOOK[kind], kind);
    assert.ok(WEATHER_ICON[kind]?.includes("currentColor"), kind);
    assert.ok(weatherMapPalette(kind, false)?.land, kind);
    assert.ok(weatherMapPalette(kind, true)?.water, kind);
  }
  assert.equal(weatherMapPalette("bilinmeyen", false), null);
  assert.equal(weatherIsDark("night"), true);
  assert.equal(weatherIsDark("rain", false), true);
  assert.equal(weatherIsDark("clear", true), false);
});

test("Open-Meteo yanıtı ayrıştırılır", () => {
  const data = parseOpenMeteo({ current: { temperature_2m: 8.6, weather_code: 61, is_day: 1, wind_gusts_10m: 20, wind_direction_10m: 90 } });
  assert.deepEqual(data, { kind: "rain", isDay: true, temp: 9, lodos: false, code: 61 });
  assert.equal(parseOpenMeteo({}), null);
});

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test("hava verisi önbelleğe alınır, hata sessizce null döner", async () => {
  const storage = memoryStorage();
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return { ok: true, json: async () => ({ current: { temperature_2m: -1, weather_code: 73, is_day: 1 } }) };
  };
  const a = await fetchWeather({ fetchImpl, storage, now: 1_000 });
  const b = await fetchWeather({ fetchImpl, storage, now: 1_000 + 60_000 });
  assert.equal(a.kind, "snow");
  assert.deepEqual(a, b);
  assert.equal(calls, 1);
  await fetchWeather({ fetchImpl, storage, now: 1_000 + 11 * 60_000 });
  assert.equal(calls, 2, "10 dakikadan eski önbellek yenilenir");

  const failing = await fetchWeather({ fetchImpl: async () => { throw new Error("çevrimdışı"); }, storage: memoryStorage() });
  assert.equal(failing, null);
  const bad = await fetchWeather({ fetchImpl: async () => ({ ok: false }), storage: memoryStorage() });
  assert.equal(bad, null);
});

test("hava kullanıcının konumuna göre çekilir; konum değişince önbellek kullanılmaz", async () => {
  const storage = memoryStorage();
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    return { ok: true, json: async () => ({ current: { temperature_2m: 12, weather_code: 3, is_day: 1 } }) };
  };
  await fetchWeather({ fetchImpl, storage, now: 0, point: { lat: 40.98765, lon: 29.02811 } });
  assert.match(urls[0], /latitude=40\.99&longitude=29\.03/, "konum ~1 km'ye yuvarlanır");
  await fetchWeather({ fetchImpl, storage, now: 1000, point: { lat: 40.9881, lon: 29.0279 } });
  assert.equal(urls.length, 1, "aynı bölge önbellekten");
  await fetchWeather({ fetchImpl, storage, now: 2000, point: { lat: 41.1, lon: 29.05 } });
  assert.equal(urls.length, 2, "başka bölge yeniden çekilir");
  assert.match(urls[1], /current=[^&]*precipitation/);
});

test("o an ölçülen yağış, gecikmeli bulut kodunu ezer", () => {
  const base = { temperature_2m: 9, weather_code: 3, is_day: 1, wind_gusts_10m: 20 };
  assert.equal(parseOpenMeteo({ current: { ...base, rain: 0.4 } }).kind, "rain");
  assert.equal(parseOpenMeteo({ current: { ...base, showers: 0.2 } }).kind, "rain");
  assert.equal(parseOpenMeteo({ current: { ...base, precipitation: 0.3 } }).kind, "rain");
  assert.equal(parseOpenMeteo({ current: { ...base, snowfall: 0.5, temperature_2m: -1 } }).kind, "snow");
  assert.equal(parseOpenMeteo({ current: { ...base, rain: 0.05 } }).kind, "cloudy", "iz yağış bulutlu kalır");
  assert.equal(parseOpenMeteo({ current: { ...base, rain: 1, wind_gusts_10m: 70 } }).kind, "storm");
  assert.equal(parseOpenMeteo({ current: { ...base, is_day: 0, rain: 0.5 } }).kind, "rain");
});

test("METAR hava grubu türe çevrilir", () => {
  assert.equal(kindFromMetar("-SHRA"), "rain");
  assert.equal(kindFromMetar("SHRA"), "rain");
  assert.equal(kindFromMetar("-DZ BR"), "rain");
  assert.equal(kindFromMetar("TSRA"), "storm");
  assert.equal(kindFromMetar("-RASN"), "snow");
  assert.equal(kindFromMetar("FG"), "fog");
  assert.equal(kindFromMetar("BR"), null);
  assert.equal(kindFromMetar("VCSH"), null, "civardaki sağanak sayılmaz");
  assert.equal(kindFromMetar(undefined), null);
});

test("canlı gözlem: en yakın taze istasyon modeli ezer", () => {
  const now = 1_800_000_000_000;
  const obs = (icaoId, wxString, ago = 10) => ({ icaoId, wxString, temp: 3, wspd: 10, obsTime: (now - ago * 60_000) / 1000 });
  const list = [obs("LTBA", "-SHRA"), obs("LTFJ", null), obs("LTFM", "SHRA", 200)];
  const bakirkoy = { lat: 40.98, lon: 28.87 };
  assert.equal(nearestMetar(list, bakirkoy, now).icaoId, "LTBA");
  assert.equal(nearestMetar(list, { lat: 41.25, lon: 28.75 }, now)?.icaoId, "LTBA", "eski rapor atlanır");
  assert.equal(nearestMetar(list, { lat: 39.9, lon: 32.85 }, now), null, "uzak istasyon yok");

  const model = { kind: "cloudy", isDay: true, temp: 5, lodos: false, code: 3 };
  const wet = combineWeather(model, nearestMetar(list, bakirkoy, now));
  assert.equal(wet.kind, "rain");
  assert.equal(wet.temp, 3, "ölçülen sıcaklık");
  assert.equal(combineWeather(model, obs("LTFJ", null)).kind, "cloudy", "gözlem olay yok derse model kalır");
  assert.equal(combineWeather({ ...model, kind: "rain" }, obs("LTFJ", "FG")).kind, "rain");
  assert.equal(combineWeather(model, { ...obs("LTBA", "RA"), wgst: 40 }).kind, "storm", "40 kt hamle fırtına");
  assert.deepEqual(combineWeather(model, null), model);
  assert.equal(combineWeather(null, obs("LTBA", "SHRA")).kind, "rain", "model düşse de gözlem yeter");
  assert.equal(combineWeather(null, null), null);
});

test("METAR proxy üzerinden çekilir ve 5 dk önbelleğe alınır", async () => {
  const storage = memoryStorage();
  const calls = [];
  const httpImpl = async (req) => { calls.push(req.url); return { status: 200, text: JSON.stringify([{ icaoId: "LTBA" }]) }; };
  assert.deepEqual(await fetchMetar({ httpImpl, storage, now: 0 }), [{ icaoId: "LTBA" }]);
  await fetchMetar({ httpImpl, storage, now: 60_000 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0], METAR_URL);
  assert.equal(await fetchMetar({ httpImpl: async () => ({ status: 502, text: "" }), storage: memoryStorage() }), null);
  assert.equal(await fetchMetar({ httpImpl: async () => { throw new Error("x"); }, storage: memoryStorage() }), null);
});

test("radar karosu ve piksel konumu hesaplanır; eski kare kullanılmaz", () => {
  const now = 1_800_000_000_000;
  const index = { host: "https://tilecache.rainviewer.com", radar: { past: [{ time: now / 1000 - 3600, path: "/v2/radar/eski" }, { time: now / 1000 - 600, path: "/v2/radar/yeni" }] } };
  const t = radarTile(index, { lat: 41.015, lon: 28.979 }, now);
  assert.equal(t.url, "https://tilecache.rainviewer.com/v2/radar/yeni/256/7/74/47/2/0_0.png");
  assert.ok(t.px >= 0 && t.px < 256 && t.py >= 0 && t.py < 256);
  assert.equal(radarTile(index, { lat: 41, lon: 29 }, now + 60 * 60_000), null, "40 dk'dan eski kare");
  assert.equal(radarTile({}, { lat: 41, lon: 29 }, now), null);
});

test("radar pencere pikselleri: opak = yağış, yarı saydam = iz", () => {
  const px = (...alphas) => Uint8ClampedArray.from(alphas.flatMap((a) => [0, 145, 202, a]));
  assert.deepEqual(radarFromPixels(px(0, 0, 0, 0)), { wet: false, trace: false });
  assert.deepEqual(radarFromPixels(px(190, 120, 0, 0)), { wet: false, trace: true });
  assert.deepEqual(radarFromPixels(px(255, 0, 0, 0)), { wet: false, trace: true }, "tek piksel gürültü sayılmaz");
  assert.deepEqual(radarFromPixels(px(255, 255, 255, 0)), { wet: true, trace: true });
});

test("radar en yereldir: yağışı açar ya da kapatır", () => {
  const cloudy = { kind: "cloudy", isDay: true, temp: 5, lodos: false, code: 3 };
  assert.equal(applyRadar(cloudy, { wet: true, trace: true }).kind, "rain");
  assert.equal(applyRadar({ ...cloudy, temp: -1 }, { wet: true, trace: true }).kind, "snow");
  assert.equal(applyRadar({ ...cloudy, kind: "storm" }, { wet: true, trace: true }).kind, "storm");
  assert.equal(applyRadar({ ...cloudy, kind: "rain" }, { wet: false, trace: false }).kind, "cloudy", "uzak istasyonun yağmuru burada yok");
  assert.equal(applyRadar({ ...cloudy, kind: "rain", isDay: false }, { wet: false, trace: false }).kind, "night");
  assert.equal(applyRadar({ ...cloudy, kind: "rain" }, { wet: false, trace: true }).kind, "rain", "zayıf yankıda karar değişmez");
  assert.equal(applyRadar({ ...cloudy, kind: "fog" }, { wet: false, trace: false }).kind, "fog");
  assert.equal(applyRadar(cloudy, null), cloudy);
  assert.equal(applyRadar(null, { wet: true }), null);
});

test("?weather= test parametresi ve kalıcı ayar", () => {
  assert.equal(weatherOverride("?weather=snow"), "snow");
  assert.equal(weatherOverride("?weather=yok"), null);
  assert.equal(weatherOverride(""), null);
  const storage = memoryStorage();
  assert.equal(readWeatherPreference(storage), false, "sabit tasarım varsayılan");
  storage.setItem("havaTema", "1");
  assert.equal(readWeatherPreference(storage), true);
  storage.setItem("havaTema", "0");
  assert.equal(readWeatherPreference(storage), false);
});

test("hava CSS'i hat renklerine dokunmaz ve hareket azaltmayı destekler", () => {
  const css = readFileSync(new URL("../../src/styles/weather.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /--mod-/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  for (const look of new Set(Object.values(WEATHER_LOOK))) assert.match(css, new RegExp(`data-wx="${look}"`));
});
