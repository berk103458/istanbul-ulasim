// Yeni açılan hat (M12): Metro İstanbul API'si hattı kapalı ve istasyonsuz döndürürken uygulama onu
// yerel kayıttan gösterir, rotada kullanır; API istasyonları yayımlayınca canlı kayıt geçerli olur.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { KV } from "../../src/core/storage.js";
import { Plan } from "../../src/core/router.js";
import { buildRailGraph, railPath } from "../../src/core/routeShapes.js";

const oku = (f) => JSON.parse(readFileSync(new URL(`../../public/data/${f}`, import.meta.url), "utf8"));
const metroAg = oku("metro-ag.json");
const m12Ist = metroAg.istasyonlar.filter((s) => s.hat === "M12");

async function apiKur(t, { lines, stations }) {
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.window = globalThis.window || {};
  globalThis.fetch = async (url, opt) => {
    // Proxy isteğinde asıl adres gövdededir.
    const u = `${url} ${opt?.body || ""}`;
    if (String(url).endsWith("data/metro-ag.json")) return new Response(JSON.stringify(metroAg), { status: 200 });
    const ok = (Data) => new Response(JSON.stringify({ Success: true, Data }), { status: 200 });
    if (u.includes("GetLines")) return ok(lines);
    if (u.includes("GetStations")) return ok(stations);
    return new Response("", { status: 522 });
  };
  t.after(() => {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  });
  // KV modülü testler arasında ortaktır: önceki testin canlı listesi kalmasın.
  for (const k of ["metro.hatlar", "metro.istasyonlar.2"]) await KV.del(k);
  return import(`../../src/core/api.js?yeniHat=${Math.random()}`);
}

const hat = (Id, Name, IsActive) => ({ Id, Name, LongDescription: Name, IsActive, Order: Id, FirstTime: "06:00", LastTime: "00:00", Color: { Color_R: "1", Color_G: "2", Color_B: "3" } });
const ist = (Id, LineId, LineName) => ({ Id, Description: "X" + Id, LineId, LineName, Order: 1, DetailInfo: { Latitude: "41.0", Longitude: "29.1" } });
const canliGelsin = () => new Promise((r) => setTimeout(r, 50));

test("API M12'yi kapalı gösterirken hat ve 9 istasyon listede kalır", async (t) => {
  const { API } = await apiKur(t, { lines: [hat(1, "M2", true), hat(21, "M12", false)], stations: [ist(5, 1, "M2")] });
  await Promise.all([API.metro.hatlar(), API.metro.istasyonlar()]);
  await canliGelsin();
  const [hatlar, istasyonlar] = await Promise.all([API.metro.hatlar(), API.metro.istasyonlar()]);
  assert.equal(hatlar.filter((h) => h.ad === "M12").length, 1);
  assert.equal(istasyonlar.filter((s) => s.hatId === 21).length, 9);
  await assert.rejects(API.metro.saatler(912001, 21, 114), "geçici kimlikle tarife sorulmaz");
});

test("API M12 istasyonlarını yayımlayınca yerel kayıt eklenmez", async (t) => {
  const { API } = await apiKur(t, { lines: [hat(21, "M12", true)], stations: [ist(700, 21, "M12")] });
  await Promise.all([API.metro.hatlar(), API.metro.istasyonlar()]);
  await canliGelsin();
  assert.equal((await API.metro.hatlar()).length, 1);
  assert.deepEqual((await API.metro.istasyonlar()).map((s) => s.id), [700]);
});

test("M12 rota ağında iki yönde, 21 dakikalık seferle yer alır; kapalı istasyonlar yoktur", () => {
  const ag = Plan.kur({ hatlar: metroAg.hatlar, istasyonlar: metroAg.istasyonlar, marmaray: false });
  const d = ag.desenler.filter((x) => x.hat === "M12");
  assert.equal(d.length, 2);
  for (const x of d) assert.ok(Math.abs(x.t.at(-1) - 21) < 0.01);
  assert.ok(!m12Ist.some((s) => /Atakent|SBÜ/.test(s.ad)));
});

test("M12 ray çizgisi bütün istasyonlardan geçer", () => {
  const g = buildRailGraph(oku("rayli-ag.json"));
  for (let i = 1; i < m12Ist.length; i++) {
    const [a, b] = [m12Ist[i - 1], m12Ist[i]];
    assert.ok(railPath(g, [a.lat, a.lon], [b.lat, b.lon], { hat: "M12" }), `${a.ad} → ${b.ad}`);
  }
});

test("yer araması: uzak aynı adlı istasyonlar ayrı, aktarma istasyonu tek satır", () => {
  const ag = Plan.kur({ hatlar: metroAg.hatlar, istasyonlar: metroAg.istasyonlar, marmaray: false });
  const kk = Plan.yerAra(ag, "Kazım Karabekir", 8).map((x) => x.alt);
  assert.deepEqual(kk.sort(), ["Metro M12", "Metro M7"]);
  const ys = Plan.yerAra(ag, "Yenisahra", 8);
  assert.equal(ys.length, 1);
  assert.match(ys[0].alt, /M4/);
  assert.match(ys[0].alt, /M12/);
});
