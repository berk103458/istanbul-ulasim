import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { API, MARMARAY_STATIONS as fromApi } from "../../src/core/api.js";
import { Plan } from "../../src/core/router.js";
import {
  MARMARAY_STATIONS,
  findMarmarayStationIndex,
  marmarayStationList,
} from "../../src/core/marmaray.js";

const source = (path) => readFileSync(new URL(`../../src/${path}`, import.meta.url), "utf8");

test("Marmaray istasyon listesi tek kaynaktan okunur (api, rota planlayıcı, raylı görünüm)", async () => {
  assert.equal(MARMARAY_STATIONS.length, 43);
  assert.equal(fromApi, MARMARAY_STATIONS, "api.js aynı diziyi yeniden dışa aktarır");
  assert.equal(Plan.MARMARAY, MARMARAY_STATIONS, "rota planlayıcı aynı diziyi kullanır");

  const apiList = await API.marmaray.istasyonlar();
  assert.deepEqual(apiList, marmarayStationList());
  assert.deepEqual(apiList.map((s) => s.ad), MARMARAY_STATIONS.map((s) => s[0]));
  assert.deepEqual(apiList[0], {
    id: "mr:0", idx: 0, ad: "Gebze", lat: 40.78425, lon: 29.40956,
    hat: "Marmaray", hatId: "MR", sira: 1, dk: 0, aktarmalar: [],
  });
  assert.equal(apiList.at(-1).ad, "Halkalı");

  // Kopya liste kalmadı: koordinat sabitleri yalnız core/marmaray.js içinde.
  for (const file of ["core/api.js", "views/railView.js", "core/router.js"]) {
    const text = source(file);
    assert.doesNotMatch(text, /40\.78425|29\.40956|"Darıca"|"Osmangazi"/, `${file} istasyon kopyası içermemeli`);
  }
  assert.match(source("views/railView.js"), /from "\.\.\/core\/marmaray\.js"/);
  assert.match(source("core/api.js"), /from "\.\/marmaray\.js"/);
  assert.match(source("core/router.js"), /from "\.\/marmaray\.js"/);
  assert.doesNotMatch(source("core/marmaray.js"), /^import /m, "tek kaynak başka modüle bağımlı olmamalı");
});

test("Marmaray istasyon kimliği hem sıra hem ad biçimiyle çözülür", () => {
  const list = marmarayStationList();
  assert.equal(findMarmarayStationIndex(list, "mr:11"), 11);
  assert.equal(list[11].ad, "Pendik");
  assert.equal(findMarmarayStationIndex(list, "mr:Pendik"), 11);
  assert.equal(findMarmarayStationIndex(list, "mr:Üsküdar"), 28);
  assert.equal(findMarmarayStationIndex(list, "mr:Yok"), -1);
  assert.equal(findMarmarayStationIndex(list, "mr:99"), -1);
  assert.equal(findMarmarayStationIndex(list, ""), -1);
  assert.equal(findMarmarayStationIndex(null, "mr:1"), -1);
});
