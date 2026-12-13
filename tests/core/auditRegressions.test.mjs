// Regression tests for the core audit fixes (proxy URL restore, empty-cache, Istanbul time,
// route assembly, fare transfer cap, stop-code matching, traffic geometry, notice times).
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { stubFetch, stubLocalStorage, freezeTime, freshImport } from "../fixtures/helpers.mjs";
import { Zaman, hizmetGunu } from "../../src/core/time.js";
import { Plan } from "../../src/core/router.js";
import { hesaplaRotaUcreti } from "../../src/core/fareEngine.js";
import { DEFAULT_TARIFE } from "../../src/core/fareData.js";
import { filterStopAnnouncements } from "../../src/core/stopDiscovery.js";
import { parseNoticeTime } from "../../src/core/disruptionFormat.js";
import { metroLine } from "../fixtures/helpers.mjs";

// Saturday 2026-11-28 01:30 in Istanbul (UTC+3) = Friday 22:30 UTC. Still Friday's service day.
const SAT_0130_IST = Date.UTC(2026, 10, 27, 22, 30, 0);

function soapResponse(method, json) {
  const text = `<?xml version="1.0"?><soap:Envelope><soap:Body><${method}Response>` +
    `<${method}Result>${json}</${method}Result></${method}Response></soap:Body></soap:Envelope>`;
  return { status: 200, ok: true, headers: { get: () => null }, async text() { return text; } };
}

describe("bridge: saved proxy URL", () => {
  test("a cleared proxy ({ d: \"\" } record) restores as no proxy, not as an object", async (t) => {
    const ls = stubLocalStorage(t);
    ls.setItem("ulasim.proxyUrl", JSON.stringify({ t: 1, d: "" }));
    const { Bridge } = await freshImport("../../src/core/bridge.js");
    assert.equal(Bridge.getProxyUrl(), "");
  });

  test("a saved proxy URL record restores its string value", async (t) => {
    const ls = stubLocalStorage(t);
    ls.setItem("ulasim.proxyUrl", JSON.stringify({ t: 1, d: "https://proxy.example/" }));
    const { Bridge } = await freshImport("../../src/core/bridge.js");
    assert.equal(Bridge.getProxyUrl(), "https://proxy.example");
  });
});

describe("api: empty live results are not cached as data", () => {
  test("bosVeri recognises empty arrays/objects/maps", async () => {
    const { bosVeri } = await import("../../src/core/api.js");
    for (const v of [null, undefined, [], {}, new Map()]) assert.equal(bosVeri(v), true);
    for (const v of [[1], { a: 1 }, new Map([[1, 1]]), "x"]) assert.equal(bosVeri(v), false);
  });

  test("an empty timetable is retried after a short TTL instead of being kept for a day", async (t) => {
    freezeTime(t, Date.UTC(2026, 10, 26, 9, 0, 0));
    let calls = 0;
    let body = "[]";
    stubFetch(t, async () => {
      calls++;
      return soapResponse("GetPlanlananSeferSaati_json", body);
    });
    const { API } = await freshImport("../../src/core/api.js");
    const kod = "TEST-EMPTY-" + Math.random();
    assert.deepEqual(await API.iett.seferler(kod), {});
    assert.equal(calls, 1);
    assert.deepEqual(await API.iett.seferler(kod), {}, "short in-memory TTL");
    assert.equal(calls, 1);

    t.mock.timers.setTime(Date.UTC(2026, 10, 26, 9, 6, 0));
    body = JSON.stringify([{ SYON: "G", SGUNTIPI: "I", DT: "06:15" }]);
    assert.deepEqual(await API.iett.seferler(kod), { G: { I: ["06:15"] } });
    assert.equal(calls, 2, "refetched after the empty TTL");

    t.mock.timers.setTime(Date.UTC(2026, 10, 26, 9, 20, 0));
    assert.deepEqual(await API.iett.seferler(kod), { G: { I: ["06:15"] } });
    assert.equal(calls, 2, "real data is cached normally");
  });
});

describe("time: Istanbul wall clock independent of device timezone", () => {
  test("yerelISO and saatDakika format in Europe/Istanbul", () => {
    const d = new Date(SAT_0130_IST);
    assert.equal(Zaman.yerelISO(d), "2026-11-28T01:30:00");
    assert.equal(Zaman.saatDakika(d), "01:30");
    assert.equal(Zaman.saatDakika(new Date(NaN)), "");
  });
});

describe("router: service-day weekday", () => {
  test("Saturday 01:30 Istanbul still uses Friday's (weekday) ferry tables", (t) => {
    freezeTime(t, SAT_0130_IST);
    assert.equal(hizmetGunu(new Date()).haftaGunu, 5);
    assert.equal(Plan.tabloGunUygun("HAFTA İÇİ"), true);
    assert.equal(Plan.tabloGunUygun("CUMARTESİ"), false);
  });
});

describe("router: ferry table day with starred footnote", () => {
  test("yıldızlı 'yapılmaz' dipnotu tabloyu her gün geçerli yapmaz", () => {
    const not = "Hafta İçi ve Cumartesi Günleri *CUMARTESİ günleri yapılmaz.";
    assert.equal(Plan.tabloGunUygun(not, 0), false, "pazar");
    assert.equal(Plan.tabloGunUygun(not, 3), true, "çarşamba");
    assert.equal(Plan.tabloGunUygun(not, 6), true, "cumartesi: tablo geçerli, işaretli seferler ayrıca düşer");
    assert.equal(Plan.tabloGunUygun("*PAZAR günleri yapılmaz", 0), true, "gün başlığı yoksa her gün");
  });
});

describe("router: walk meters are street estimates", () => {
  test("kuş uçuşu yürüyüş 1,25 ile yol metresine çevrilir, ikinci düzenlemede tekrar çarpılmaz", () => {
    const from = { ad: "Kabataş", lat: 41.03419, lon: 28.99271 };
    const to = { ad: "Taksim", lat: 41.0367, lon: 28.98682 };
    const r = Plan.duzenle({ bacaklar: [{ tur: "yuru", m: 553, kalkis: 0, varis: 9, from, to }] }, 0, null);
    assert.equal(r.bacaklar[0].m, 691);
    const r2 = Plan.duzenle({ bacaklar: r.bacaklar }, 0, null);
    assert.equal(r2.bacaklar[0].m, 691);
  });
});

describe("router: duzenle copies seed legs", () => {
  test("merging a walk after a seed walk does not mutate the seed", () => {
    const from = { ad: "O", lat: 41, lon: 29 };
    const mid = { ad: "S", lat: 41, lon: 29.01 };
    const to = { ad: "T", lat: 41, lon: 29.02 };
    const seedWalk = { tur: "yuru", m: 100, kalkis: 0, varis: 2, from, to: mid };
    const seed = { tur: "dis", bacaklar: [seedWalk], kalkis: 0, varis: 2 };
    const walk = { tur: "yuru", m: 50, kalkis: 2, varis: 3, from: mid, to };
    for (let i = 0; i < 3; i++) {
      const r = Plan.duzenle({ bacaklar: [seed, walk] }, 0, null);
      assert.equal(r.bacaklar[0].m, 150);
    }
    assert.equal(seedWalk.m, 100);
    assert.equal(seedWalk.varis, 2);
    assert.equal(seedWalk.to, mid);
    assert.equal(seedWalk.yol, undefined);
  });
});

describe("router: direkler alighting stop", () => {
  test("does not alight at the first stop within 900 m when a later stop is next to the destination", () => {
    const line = metroLine(1, "M-DIR", ["A1", "B1", "C1", "D1"], [
      [41.0, 29.0], [41.0, 29.01], [41.0, 29.015], [41.0, 29.022],
    ]);
    const ag = Plan.kur({ hatlar: [line.hat], istasyonlar: line.stations, marmaray: false, gun: 3, saat: 600 });
    const from = { lat: 41.0, lon: 29.0 };
    const to = { lat: 41.0, lon: 29.0222 };
    const routes = Plan.direkler(ag, from, to, 600);
    assert.ok(routes.length >= 1);
    const transit = routes[0].bacaklar.find((b) => b.tur !== "yuru");
    assert.equal(transit.to.ad, "D1");
  });
});

describe("fareEngine: transfer cap", () => {
  test("boardings after the 5th transfer in a chain pay the full fare", () => {
    const bacaklar = Array.from({ length: 7 }, (_, i) => ({ tur: "otobus", hat: "L" + i, kalkis: 600 + i * 10, durakSayisi: 2 }));
    const r = hesaplaRotaUcreti({ bacaklar }, { kartTipi: "tam" });
    assert.equal(r.bacaklar[0].aktarmaIndirimi, false);
    for (let i = 1; i <= 5; i++) assert.equal(r.bacaklar[i].aktarmaIndirimi, true, `leg ${i}`);
    assert.equal(r.bacaklar[6].aktarmaIndirimi, false);
    assert.equal(r.bacaklar[6].seciliTL, DEFAULT_TARIFE.standart.tam);
    assert.equal(r.aktarmaSayisi, 5);
  });
});

describe("stopDiscovery: stop code matching", () => {
  test("stop code matches only as a whole number", () => {
    const stop = { kod: "100", ad: "Xy" };
    const items = [
      { hatKod: "", mesaj: "1000 TL ceza uygulanacaktır" },
      { hatKod: "", mesaj: "21004 nolu durak kapalı" },
      { hatKod: "", mesaj: "100 nolu durak taşındı" },
    ];
    const out = filterStopAnnouncements(items, stop, []);
    assert.deepEqual(out.map((x) => x.mesaj), ["100 nolu durak taşındı"]);
  });
});

describe("api: traffic geometry", () => {
  test("a segment whose geometry is not an array is skipped, not fatal", async (t) => {
    stubFetch(t, async () => ({
      status: 200, ok: true, headers: { get: () => null },
      async text() {
        return JSON.stringify([
          { S: 1, G: "null" },
          { S: 2, G: "{}" },
          { S: 3, G: JSON.stringify([[41, 29], 5, [41.001, 29.001]]) },
        ]);
      },
    }));
    const { API } = await freshImport("../../src/core/api.js");
    const out = await API.trafik.geometri("audit-" + Math.random());
    assert.equal(out.length, 1);
    assert.equal(out[0][0], 3);
    assert.deepEqual(out[0][1], [41, 29, 41.001, 29.001]);
  });
});

describe("disruptionFormat: notice time", () => {
  test("ISO with an offset is shown in Istanbul time; zone-less ISO stays as written", () => {
    assert.equal(parseNoticeTime("2026-12-13T10:05:00Z"), "13:05");
    assert.equal(parseNoticeTime("2026-12-13T23:30:00+00:00"), "02:30");
    assert.equal(parseNoticeTime("2026-12-13T10:05:00"), "10:05");
    assert.equal(parseNoticeTime("Kayit Saati: 16:07"), "16:07");
  });
});
