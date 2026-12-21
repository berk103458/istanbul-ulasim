// Rota detayında Sonraki/Önceki sefer: art arda ilerler/geriler, bitince formun zaman modu geri gelir.
import assert from "node:assert/strict";
import test from "node:test";

import { bindViewEvents } from "../../src/app/viewEvents.js";
import { Zaman } from "../../src/core/time.js";
import { setLang } from "../../src/i18n/index.js";

// Formdaki tarih-saat cihazın yerel saatidir; test İstanbul'daki bir cihazı anlatır (CI UTC'dedir).
process.env.TZ = "Europe/Istanbul";

const YURU = 5;
const dkYaz = (s) => Zaman.dk(s);

/** 27 Kasım 2026 Cuma 12:00:30 (İstanbul) olarak sabitlenmiş saatle, verilen kalkışlı tek hatlı tarife. */
function kur(t, kalkislar, { zaman = null, hatlar = () => ["18D"] } = {}) {
  setLang("tr");
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-27T09:00:30Z") });
  const dinleyiciler = {};
  const asil = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    writable: true,
    value: {
      querySelector: () => null,
      body: { classList: { add() {}, remove() {} } },
      addEventListener: (tur, fn) => (dinleyiciler[tur] ??= []).push(fn),
    },
  });
  t.after(() => {
    if (asil) Object.defineProperty(globalThis, "document", asil);
    else delete globalThis.document;
  });

  // Gerçek aramadaki gibi: verilen andan yürüyüp yetişilen ilk sefer (rota.kalkis = arama anı, bekleme dahil).
  const rotaAra = (an) => {
    const biner = kalkislar.map(dkYaz).find((k) => k >= an + YURU - 0.5);
    if (biner == null) return [];
    const [hat, ...ek] = hatlar(biner);
    return [{
      kalkis: an, varis: biner + 30, bacaklar: [
        { tur: "yuru", kalkis: an, varis: an + YURU },
        { tur: "otobus", iett: true, hat, ekHat: ek, kalkis: biner, varis: biner + 30 },
      ],
    }];
  };
  const aramalar = [];
  const R = { nereden: {}, nereye: {}, zaman, zamanKesin: false, filtre: "hizli", tumunuGoster: true, durum: "", hesaplandi: Date.now() };
  R.sonuclar = rotaAra(Zaman.simdi(zaman ? new Date(zaman) : new Date()));
  const rotaBul = async () => {
    aramalar.push(R.zaman);
    R.sonuclar = rotaAra(Zaman.simdi(new Date(R.zaman)));
    R.filtre = "tercih";
    R.tumunuGoster = false;
    R.hesaplandi = 0;
  };
  const p = { tur: "rdetay", i: 0, route: R.sonuclar[0] };
  const S = { rota: R };
  bindViewEvents({ get: () => S, set() {} }, {}, {
    navigation: { sayfa: () => p },
    panelView: { ciz: async () => {}, getNearbyStop: () => null },
    views: { modal: {}, disruptionView: {}, routeView: { peek: () => null, get: async () => ({ rotaBul }) } },
    pwaInstall: { handleClick: () => null },
  });
  const dugme = (yon) => ({ dataset: { seferKaydir: yon } });
  const bas = async (yon) => {
    const target = { closest: (secici) => (secici.includes("[data-sefer-kaydir]") ? dugme(yon) : null) };
    for (const fn of dinleyiciler.click) await fn({ target });
    return Zaman.saatFormat(p.route.bacaklar.find((b) => b.tur !== "yuru").kalkis);
  };
  return { p, R, bas, aramalar };
}

const TARIFE = ["11:40", "12:20", "12:40", "13:00", "13:20"];

test("üç kez sonraki, iki kez önceki: her basış bir sefer ilerler/geriler, form 'Şimdi'de kalır", async (t) => {
  const { p, R, bas, aramalar } = kur(t, TARIFE);
  const onceki = { ...R };
  assert.equal(p.route.kalkis, 720, "ilk sefer 12:20; 15 dk bekleme rotanın içinde");
  assert.deepEqual([await bas("sonraki"), await bas("sonraki"), await bas("sonraki")], ["12:40", "13:00", "13:20"]);
  assert.match(p.kaydirMesaj, /13:20/);
  assert.equal(aramalar.length, 3, "sefer başına tek arama");
  assert.deepEqual([await bas("onceki"), await bas("onceki")], ["13:00", "12:40"]);
  assert.equal(aramalar.length, 3, "geçilen sefere aramasız dönülür");
  assert.deepEqual({ ...R }, onceki, "zaman modu, sonuç listesi ve süzgeç eski hâlinde");
});

test("sefer kalmayınca söylenir, gösterilen sefer ve zaman modu değişmez", async (t) => {
  const { p, R, bas } = kur(t, ["12:20", "12:40"]);
  assert.equal(await bas("sonraki"), "12:40");
  assert.equal(await bas("sonraki"), "12:40");
  assert.equal(p.kaydirMesaj, "Bu yönde tarifede başka sefer bulunamadı.");
  assert.equal(R.zaman, null);
  assert.equal(await bas("onceki"), "12:20");
  assert.equal(await bas("onceki"), "12:20", "bundan öncekine yetişilemez");
  assert.equal(p.kaydirMesaj, "Bu yönde tarifede başka sefer bulunamadı.");
});

test("ileri tarihli arama: önceki, hemen önceki seferi bulur ve seçilen saat korunur", async (t) => {
  const { p, R, bas, aramalar } = kur(t, ["07:00", "08:00", "08:12", "08:24", "09:30"], { zaman: "2026-11-28T08:15" });
  assert.equal(await bas("onceki"), "08:12");
  assert.equal(await bas("onceki"), "08:00");
  assert.equal(await bas("onceki"), "07:00", "seyrek sefer: pencere genişler");
  assert.ok(aramalar.every((z) => z.startsWith("2026-11-28T")), aramalar.join(" "));
  assert.equal(R.zaman, "2026-11-28T08:15");
  assert.equal(R.zamanKesin, false);
  assert.ok(p.kaydirZaman.startsWith("2026-11-28T06"));
});

test("aynı durakları birleşik gösterilen başka hat da sıradaki sefer sayılır", async (t) => {
  const { bas } = kur(t, TARIFE, { hatlar: (biner) => (biner === dkYaz("12:20") ? ["18D", "18K"] : ["18K", "18D"]) });
  assert.equal(await bas("sonraki"), "12:40");
});
