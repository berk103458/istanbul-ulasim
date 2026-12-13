import test from "node:test";
import assert from "node:assert/strict";
import { odakDuraklariSec, ODAK_YARICAP_M } from "../../src/map/mapController.js";

const stop = (kod, m) => ({ tur: "otobus", ad: `D${kod}`, kod, lat: 40.99 + m / 1e6, lon: 29.02, m });

test("haritada yalnız 200 m içindeki duraklar gösterilir", () => {
  const list = [stop("1", 40), stop("2", 90), stop("3", 150), stop("4", 199), stop("5", 260), stop("6", 900)];
  assert.equal(ODAK_YARICAP_M, 200);
  assert.deepEqual(odakDuraklariSec(list).map((d) => d.kod), ["1", "2", "3", "4"]);
});

test("200 m içinde az durak varsa en yakın 6 durak gösterilir", () => {
  const list = [stop("1", 120), stop("2", 320), stop("3", 410), stop("4", 500), stop("5", 650), stop("6", 700), stop("7", 800)];
  assert.deepEqual(odakDuraklariSec(list).map((d) => d.kod), ["1", "2", "3", "4", "5", "6"]);
});

test("geçersiz konumlar ve boş girdi elenir", () => {
  assert.deepEqual(odakDuraklariSec(null), []);
  assert.deepEqual(odakDuraklariSec([{ ad: "x", lat: NaN, lon: 29, m: 10 }]), []);
});
