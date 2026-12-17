import test from "node:test";
import assert from "node:assert/strict";

import {
  IETT_LIVE_HOURLY_LIMIT,
  IETT_LIVE_MIN_INTERVAL_SEC,
  RequestBudget,
  iettDemandKey,
  iettLiveBudget,
  isIettLiveService,
} from "../../server/iettBudget.js";
import { handleProxyRequest } from "../../server/proxyCore.js";
import { sharedCache } from "../../server/cacheLayer.js";
import { isIettLiveUrl } from "../../src/core/bridge.js";

const LIVE_URL = "https://api.ibb.gov.tr/iett/FiloDurum/SeferGerceklesme.asmx";

function clock(start = Date.UTC(2026, 11, 17, 6, 0, 0)) {
  let t = start;
  return { now: () => t, advance: (sec) => (t += sec * 1000) };
}

test("bütçe: herhangi bir 60 dakikalık pencerede 100 isteği geçmez", () => {
  const c = clock();
  const b = new RequestBudget({ now: c.now });
  const sent = [];
  // Her saniye istek dener; 3 saat boyunca.
  for (let s = 0; s < 3 * 3600; s++) {
    if (b.tryTake()) sent.push(c.now());
    c.advance(1);
  }
  let worst = 0;
  for (let i = 0, j = 0; i < sent.length; i++) {
    while (sent[i] - sent[j] >= 3600_000) j++;
    worst = Math.max(worst, i - j + 1);
  }
  assert.ok(worst < IETT_LIVE_HOURLY_LIMIT, `en yoğun saat ${worst}`);
  assert.ok(worst >= 90, `bütçe boşa harcanmamalı (${worst})`);
});

test("bütçe: jeton yoksa bekleme süresi bildirilir, dolunca yeniden verilir", () => {
  const c = clock();
  const b = new RequestBudget({ now: c.now, burst: 1 });
  assert.equal(b.tryTake(), true);
  assert.equal(b.tryTake(), false);
  assert.equal(b.secondsUntilToken(), IETT_LIVE_MIN_INTERVAL_SEC);
  c.advance(IETT_LIVE_MIN_INTERVAL_SEC);
  assert.equal(b.tryTake(), true);
});

test("aralık etkin hat sayısıyla uzar, eski talep düşer", () => {
  const c = clock();
  const b = new RequestBudget({ now: c.now });
  assert.equal(b.intervalSec(), IETT_LIVE_MIN_INTERVAL_SEC);
  for (let i = 0; i < 10; i++) b.noteDemand(`GetHatOtoKonum:L${i}`);
  assert.equal(b.intervalSec(), 400);
  c.advance(600);
  assert.equal(b.intervalSec(), IETT_LIVE_MIN_INTERVAL_SEC);
});

test("servis ve talep anahtarı tanınır", () => {
  assert.equal(isIettLiveService(LIVE_URL), true);
  assert.equal(isIettLiveUrl(LIVE_URL), true);
  assert.equal(isIettLiveService("https://api.ibb.gov.tr/iett/ibb/ibb.asmx"), false);
  assert.equal(isIettLiveUrl("https://api.ibb.gov.tr/iett/UlasimDinamikVeri/Duyurular.asmx"), false);
  assert.equal(
    iettDemandKey('<GetHatOtoKonum_json xmlns="http://tempuri.org/"><HatKodu> 500T </HatKodu></GetHatOtoKonum_json>'),
    "GetHatOtoKonum:500T",
  );
  assert.equal(iettDemandKey("<GetFiloAracKonum_json/>"), "GetFiloAracKonum:");
});

test("proxy: çok hat ve sık yoklamada İETT'ye saatte 100'den az istek gider, eski kopya yaşıyla döner", async (t) => {
  let now = Date.UTC(2026, 11, 17, 7, 0, 0);
  t.mock.method(Date, "now", () => now);
  iettLiveBudget.reset();
  sharedCache.mem.clear();
  let upstream = 0;
  t.mock.method(globalThis, "fetch", async () => {
    upstream++;
    return new Response('<GetHatOtoKonum_jsonResult>[{"kapino":"A-1"}]</GetHatOtoKonum_jsonResult>', {
      status: 200,
      headers: { "content-type": "text/xml" },
    });
  });
  const req = (hat) => ({
    url: LIVE_URL,
    method: "POST",
    headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '"http://tempuri.org/GetHatOtoKonum_json"' },
    body: `<GetHatOtoKonum_json xmlns="http://tempuri.org/"><HatKodu>${hat}</HatKodu></GetHatOtoKonum_json>`,
  });

  const lines = ["34", "500T", "15F", "19F"];
  let ok = 0;
  let sawAge = false;
  for (let s = 0; s < 3600; s += 5) {
    now += 5000;
    for (const r of await Promise.all(lines.map((h) => handleProxyRequest(req(h))))) {
      if (r.status === 200) ok++;
      if (Number(r.headers["X-Data-Age"]) > 0) sawAge = true;
    }
  }
  assert.ok(upstream < IETT_LIVE_HOURLY_LIMIT, `İETT isteği ${upstream}`);
  assert.ok(upstream >= 80, `bütçe kullanılmalı (${upstream})`);
  assert.ok(ok > lines.length * 700, `yanıtların çoğu kopyadan verilmeli (${ok})`);
  assert.ok(sawAge, "X-Data-Age başlığı dönmeli");
  assert.ok(iettLiveBudget.stats().sentLastHour < IETT_LIVE_HOURLY_LIMIT);
  iettLiveBudget.reset();
});

test("proxy: hiç kopya yokken bütçe biterse Retry-After ile 503 rate_budget", async (t) => {
  let now = Date.UTC(2026, 11, 17, 8, 0, 0);
  t.mock.method(Date, "now", () => now);
  iettLiveBudget.reset();
  sharedCache.mem.clear();
  t.mock.method(globalThis, "fetch", async () =>
    new Response("<GetHatOtoKonum_jsonResult>[]</GetHatOtoKonum_jsonResult>", { status: 200 }));
  const statuses = [];
  for (let i = 0; i < 7; i++) {
    const r = await handleProxyRequest({
      url: LIVE_URL,
      method: "POST",
      body: `<GetHatOtoKonum_json><HatKodu>H${i}</HatKodu></GetHatOtoKonum_json>`,
    });
    statuses.push(r.status);
    if (r.status === 503) {
      assert.match(r.text, /rate_budget/);
      assert.ok(Number(r.headers["Retry-After"]) > 0);
    }
  }
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 503, 503]);
  iettLiveBudget.reset();
});
