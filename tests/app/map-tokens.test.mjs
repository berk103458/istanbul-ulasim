import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  MAP_ZOOM, MODE_TOKENS, PILOT_LAYER_MIN_ZOOM, PILOT_MODE_TOKENS, fallbackTokens, isPlainColor, mapTokens,
  modeColor, modeColorExpression, modePriorityExpression, pilotModeColor, readCssTokens, toNativeZoom,
} from "../../src/map/mapTokens.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const css = readFileSync(path.join(rootDir, "src/styles/tokens.css"), "utf8");

/** tokens.css içindeki bir seçici bloğundan `--ad: değer` çiftlerini çıkarır. */
function block(startMarker) {
  const start = css.indexOf(startMarker);
  assert.ok(start >= 0, `tokens.css block not found: ${startMarker}`);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  const out = {};
  for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

/** Bir tokenın dosyadaki ilk tanımı (temadan bağımsız sabitler için). */
function firstDefinition(name) {
  const m = css.match(new RegExp(`${name}:\\s*([^;]+);`));
  return m ? m[1].trim() : undefined;
}

function withGlobals(t, globals) {
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
}

test("fallback table mirrors tokens.css for all four theme × mode combinations", () => {
  const themes = {
    "a-light": block(':where(:root, [data-theme="a"]) {'),
    "b-light": block(':where([data-theme="b"]) {'),
    "a-dark": block(':where([data-theme="a"][data-color-mode="dark"]'),
    "b-dark": block(':where([data-theme="b"][data-color-mode="dark"]'),
  };
  for (const [key, tokens] of Object.entries(themes)) {
    const [theme, mode] = key.split("-");
    const fallback = fallbackTokens(theme, mode);
    for (const [name, value] of Object.entries(fallback)) {
      const expected = name in tokens ? tokens[name] : firstDefinition(name);
      assert.equal(value, expected, `${key} ${name}`);
      assert.ok(isPlainColor(value), `${name} must be a plain colour`);
    }
  }
  assert.equal(new Set(Object.keys(themes).map((k) => fallbackTokens(...k.split("-"))["--map-water"])).size, 4);
});

test("every mode token used by the map exists in tokens.css", () => {
  for (const token of [...Object.values(MODE_TOKENS), ...Object.values(PILOT_MODE_TOKENS)]) {
    assert.match(css, new RegExp(`${token}:\\s*#`), token);
  }
});

test("readCssTokens reads computed custom properties and rejects unresolved values", (t) => {
  const values = {
    "--color-accent": "  #123456 ",
    "--map-water": "color-mix(in srgb, #fff, #000)",
    "--mod-otobus": "rgb(1, 2, 3)",
    "--mod-metro": "",
  };
  const root = { tag: "html" };
  const seen = [];
  withGlobals(t, {
    getComputedStyle: (el) => {
      seen.push(el);
      return { getPropertyValue: (name) => values[name] ?? "" };
    },
  });
  const fallback = fallbackTokens("a", "light");
  const out = readCssTokens(Object.keys(values), { root, fallback });
  assert.equal(seen[0], root);
  assert.equal(out["--color-accent"], "#123456", "trimmed computed value wins");
  assert.equal(out["--mod-otobus"], "rgb(1, 2, 3)");
  assert.equal(out["--map-water"], fallback["--map-water"], "color-mix() is not MapLibre-safe → fallback");
  assert.equal(out["--mod-metro"], fallback["--mod-metro"], "empty → fallback");

  const tokens = mapTokens("a", "light", root);
  assert.equal(tokens.cluster, "#123456");
  assert.equal(tokens.highlight, "#123456");
  assert.equal(tokens.modes.otobus, "rgb(1, 2, 3)");
  assert.equal(modeColor("otobus", root), "rgb(1, 2, 3)");
});

test("without a DOM the helper falls back per theme and never throws", (t) => {
  assert.equal(typeof globalThis.getComputedStyle, "undefined");
  for (const [theme, mode] of [["a", "light"], ["a", "dark"], ["b", "light"], ["b", "dark"]]) {
    const tokens = mapTokens(theme, mode);
    const fallback = fallbackTokens(theme, mode);
    assert.equal(tokens.cluster, fallback["--color-accent"]);
    assert.equal(tokens.water, fallback["--map-water"]);
    assert.equal(tokens.modes.vapur, fallback["--mod-vapur"]);
    assert.equal(tokens.modes.minibus, fallback["--mod-aktarma"]);
  }
  assert.equal(pilotModeColor("maritime"), fallbackTokens()["--mod-vapur"]);
  assert.equal(pilotModeColor("unknown"), fallbackTokens()["--mod-aktarma"]);
  withGlobals(t, { getComputedStyle: () => { throw new Error("no layout"); } });
  assert.equal(mapTokens("b", "dark", {}).cluster, fallbackTokens("b", "dark")["--color-accent"]);
});

test("mode colour and priority expressions cover every stop type", () => {
  const tokens = mapTokens("a", "light");
  const colour = modeColorExpression(tokens);
  assert.deepEqual(colour.slice(0, 2), ["match", ["get", "tur"]]);
  for (const tur of ["rayli", "tram", "marmaray", "vapur", "minibus"]) {
    assert.equal(colour[colour.indexOf(tur) + 1], tokens.modes[tur]);
  }
  assert.equal(colour.at(-1), tokens.modes.otobus, "bus is the default");
  assert.equal(JSON.stringify(colour).includes("null"), false);
  const priority = modePriorityExpression();
  assert.ok(priority[priority.indexOf("rayli") + 1] < priority[priority.indexOf("minibus") + 1]);
  assert.ok(priority.at(-1) < priority[priority.indexOf("minibus") + 1], "bus outranks minibus");
});

test("zoom thresholds are ordered and convert to MapLibre's 512 px scale", () => {
  assert.equal(toNativeZoom(13), 12);
  assert.ok(MAP_ZOOM.STOP_CLUSTER_MIN < MAP_ZOOM.STOP_POINT_MIN);
  assert.ok(MAP_ZOOM.STOP_POINT_MIN <= MAP_ZOOM.STOP_CLUSTER_MAX);
  assert.ok(MAP_ZOOM.MINIBUS_STOP_MIN > MAP_ZOOM.STOP_POINT_MIN, "minibus stops appear later than other stops");
  assert.ok(MAP_ZOOM.STOP_LABEL_MIN >= MAP_ZOOM.STOP_ICON_MIN);
  assert.ok(MAP_ZOOM.STOP_LABEL_MINOR_MIN > MAP_ZOOM.STOP_LABEL_MIN);
  assert.ok(PILOT_LAYER_MIN_ZOOM.minibus_duraklar > PILOT_LAYER_MIN_ZOOM.minibus_hatlar);
  assert.ok(PILOT_LAYER_MIN_ZOOM.minibus_hatlar > PILOT_LAYER_MIN_ZOOM.deniz);
});
