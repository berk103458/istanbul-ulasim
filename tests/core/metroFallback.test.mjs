// Metro hat ve istasyon listesi yerel metro-ag.json'dan hemen gelir (canlı servis 522/zaman aşımı
// verse de); canlı liste arka planda alınıp önbelleğe yazılır.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const metroAg = JSON.parse(readFileSync(new URL("../../public/data/metro-ag.json", import.meta.url), "utf8"));

test("Metro API düşükken hat ve istasyonlar yerel envanterden gelir", async (t) => {
  const calls = [];
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.window = globalThis.window || {};
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.endsWith("data/metro-ag.json")) return new Response(JSON.stringify(metroAg), { status: 200 });
    // Proxy: Cloudflare'in İBB'ye ulaşamadığı durum.
    return new Response("error code: 522", { status: 522 });
  };
  t.after(() => {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  });
  const { API } = await import(`../../src/core/api.js?fallback=${Date.now()}`);
  const [hatlar, istasyonlar] = await Promise.all([API.metro.hatlar(), API.metro.istasyonlar()]);
  assert.equal(hatlar.length, metroAg.hatlar.length);
  assert.ok(hatlar.some((h) => h.ad === "M2"));
  assert.equal(istasyonlar.length, metroAg.istasyonlar.length);
  assert.ok(istasyonlar.every((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon)));
  // Yerel envanter beklemeden döner; canlı liste arka planda istenir (önbelleği tazelemek için).
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(calls.some((u) => u.includes("proxy")), "canlı servis arka planda denenir");
  // Diğer Metro uçları canlı kalır ve tanımlıdır.
  assert.equal(typeof API.metro.yonler, "function");
});
