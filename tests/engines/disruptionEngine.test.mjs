import assert from "node:assert/strict";
import test from "node:test";
import { loadDisruptions, normalizeDisruptions } from "../../src/engines/disruptionEngine.js";
import { TrafficEngine } from "../../src/engines/trafficEngine.js";
import { fakeResponse, stubFetch } from "../fixtures/helpers.mjs";

const iettSoap = (rows) =>
  `<GetDuyurular_jsonResult>${JSON.stringify(rows)}</GetDuyurular_jsonResult>`;
const tkmRow = {
  Id: 1476697, Baslik: "Bakım", Metin: "Sağ şerit kapalı",
  xKoordinat: "28.750017", yKoordinat: "40.979798",
  GirisTarihi: "2026-11-27T19:45:41", BitisTarihi: "2026-11-27T20:15:00",
};

test("bir kaynak hata verince diğer kaynaklar birleşir, HTTP 500 boş sayılmaz", async (t) => {
  stubFetch(t, async (url, options) => {
    if (url.endsWith("/Duyurular.asmx")) {
      assert.equal(options.method, "POST");
      assert.match(options.body, /GetDuyurular_json/);
      return fakeResponse(iettSoap([
        null,
        { HATKODU: " 11üs ", HAT: "Sultanbeyli - Üsküdar", MESAJ: "Sefer yapilamayacaktir" },
      ]));
    }
    if (url.endsWith("/GetServiceStatuses")) {
      return fakeResponse({ Success: true, Data: [] }, { status: 500 });
    }
    assert.match(url, /CurrentAnnouncement$/);
    return fakeResponse({ Data: [null, tkmRow] });
  });

  const { items, sources } = await loadDisruptions();
  assert.deepEqual(sources, { iett: "ok", metro: "error", tkm: "ok" });
  assert.deepEqual(items.map(({ source, lineCode, kind }) => [source, lineCode, kind]), [
    ["iett", "11ÜS", "cancellation"],
    ["tkm", null, "traffic"],
  ]);
  assert.deepEqual(items[1].location, { lat: 40.979798, lon: 28.750017 });
  assert.equal(items[1].endsAt, tkmRow.BitisTarihi);
});

test("doğrulanmış boş yanıt ile eksik veri zarfı ayırt edilir", async (t) => {
  stubFetch(t, async (url) => {
    if (url.endsWith("/Duyurular.asmx")) return fakeResponse(iettSoap([]));
    if (url.endsWith("/GetServiceStatuses")) return fakeResponse({ Success: true, Data: [
      null,
      { IsActive: false, LineName: "M4", Description: "Eski duyuru" },
      { IsActive: true, LineId: 7, LineName: "M7", Description: "Teknik arıza", UpdateDate: "2026-10-15T19:45:11.910" },
      { IsActive: true, LineId: 5 },
    ] });
    return fakeResponse({ Data: null });
  });

  const { items, sources } = await loadDisruptions();
  assert.deepEqual(sources, { iett: "ok", metro: "ok", tkm: "error" });
  assert.equal(items.length, 1);
  assert.equal(items[0].lineId, "7");
  assert.equal(items[0].kind, "interruption");
  assert.equal(items[0].updatedAt, "2026-10-15T19:45:11.910");
});

test("eksik alanlar null kalır ve kimlik tekrar eden duyurularda sabittir", () => {
  const row = { HATKODU: "10B", MESAJ: "GÜZERGAH DIŞINA ÇIKARAK devam eder." };
  const [item] = normalizeDisruptions("iett", [row]);
  assert.equal(item.kind, "reroute");
  assert.equal(item.updatedAt, null);
  const again = normalizeDisruptions("iett", [null, {}, row, { ...row, GUNCELLEME_SAATI: "10:30" }]);
  assert.equal(again.length, 1);
  assert.equal(again[0].id, item.id);

  const road = normalizeDisruptions("tkm", [
    null, {}, { ...tkmRow, xKoordinat: "" }, { Id: 8, Metin: "Kaza", yKoordinat: 91, xKoordinat: 29 },
  ]);
  assert.equal(road.length, 2);
  assert.ok(road.every(({ location, lineCode }) => location === null && lineCode === null));
  assert.equal(road[0].sourceId, String(tkmRow.Id));
});

test("canlı TKM koordinatları mevcut trafik motorunda da kullanılabilir", async (t) => {
  stubFetch(t, async () => fakeResponse([null, tkmRow]));
  const incidents = await TrafficEngine.fetchIncidents();
  assert.equal(incidents.length, 1);
  assert.equal(incidents[0].lon, 28.750017);
  assert.equal(incidents[0].lat, 40.979798);
});
