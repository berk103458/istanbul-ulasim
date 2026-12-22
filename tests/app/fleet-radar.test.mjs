// "Canlı araçları göster": harita sınırı → /api/fleet → haritadaki araç işareti zinciri, yalnız `fetch` taklit.
import assert from "node:assert/strict";
import test from "node:test";

import { createMapController } from "../../src/map/mapController.js";

const FLEET = [
  { k: "A-101", p: "34 TST 01", lat: 41.01, lon: 29.0, v: 20, s: "12:00:00", op: "İETT" },
  { k: "B-202", p: "34 TST 02", lat: 41.0101, lon: 29.0101, v: 0, s: "12:00:00", op: "İETT" },
];

function kur(t) {
  const element = () => ({
    setAttribute() {}, appendChild() {}, replaceChildren() {}, remove() {}, style: {},
    addEventListener() {}, removeEventListener() {}, removeAttribute() {}, getAttribute: () => null, textContent: "",
    classList: { toggle() {}, add() {}, remove() {} },
  });
  const calls = [];
  const globals = {
    document: {
      documentElement: { dataset: { theme: "a", colorMode: "light" } },
      getElementById: element, createElement: element, querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
    },
    window: { addEventListener() {}, removeEventListener() {} },
    fetch: async (url) => {
      calls.push(String(url));
      return Response.json(String(url).includes("/api/fleet") ? { ts: 1, count: FLEET.length, buses: FLEET } : { ok: true });
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  const S = { mapStyle: "standart", arac: new Map(), hatVeri: {}, aktifHatlar: new Set(), canliHata: {}, filoRadar: false };
  // WebGL yok: denetleyici haritasız çalışır, sınırlar merkez ve yakınlıktan hesaplanır.
  const mc = createMapController(S, { aracAc() {}, panelYenile() {} }, { MapClass: class { constructor() { throw new Error("no webgl"); } } });
  mc.map.setView([41.01, 29.0], 14);
  return { S, mc, filo: () => calls.filter((u) => u.includes("/api/fleet")), calls };
}

test("açıkken sunucunun beklediği sınırla ister ve gelen araçları çizer; kapalıyken istek gitmez", async (t) => {
  const { S, mc, filo, calls } = kur(t);
  await mc.filoRadarYukle(true);
  assert.deepEqual(calls, [], "düğme kapalı: istek yok");

  S.filoRadar = true;
  await mc.filoRadarYukle(true);
  assert.equal(filo().length, 1);
  const [minLat, minLon, maxLat, maxLon] = new URL(filo()[0], "http://localhost").searchParams.get("bbox").split(",").map(Number);
  assert.ok(minLat < 41.01 && maxLat > 41.01 && minLon < 29.0 && maxLon > 29.0, filo()[0]);
  assert.equal(mc.getFiloCount(), 2);
  assert.deepEqual([...mc.filoKatmani.items].map((m) => m.getLatLng()).map(({ lat, lng }) => [lat, lng]), FLEET.map((v) => [v.lat, v.lon]));

  await mc.filoRadarYukle(false);
  assert.equal(filo().length, 1, "12 sn içinde harita kaydırma yeni istek açmaz");

  S.filoRadar = false;
  await mc.filoRadarYukle(true);
  assert.equal(filo().length, 1, "kapatınca istek kesilir");
});
