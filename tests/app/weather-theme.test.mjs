import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  WEATHER_KINDS, WEATHER_LOOK, kindFromWmo, parseOpenMeteo, fetchWeather, weatherMapPalette, weatherIsDark, isLodos,
} from "../../src/core/weather.js";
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
  await fetchWeather({ fetchImpl, storage, now: 1_000 + 31 * 60_000 });
  assert.equal(calls, 2);

  const failing = await fetchWeather({ fetchImpl: async () => { throw new Error("çevrimdışı"); }, storage: memoryStorage() });
  assert.equal(failing, null);
  const bad = await fetchWeather({ fetchImpl: async () => ({ ok: false }), storage: memoryStorage() });
  assert.equal(bad, null);
});

test("?weather= test parametresi ve kalıcı ayar", () => {
  assert.equal(weatherOverride("?weather=snow"), "snow");
  assert.equal(weatherOverride("?weather=yok"), null);
  assert.equal(weatherOverride(""), null);
  const storage = memoryStorage();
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
