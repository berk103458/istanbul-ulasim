import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_TARIFE,
  parseTurkishPrice,
  parseMetroTicketPriceResponse,
  parseSehirHatlariTarifeHtml,
  validateTarife,
} from "../../src/core/fareData.js";
import {
  FareEngine,
  hesaplaRotaUcreti,
  hesaplaMetrobusUcreti,
  hesaplaMarmarayIade,
  hesaplaVapurUcreti,
} from "../../src/core/fareEngine.js";
import { Plan } from "../../src/core/router.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..", "..");
const NOW = Date.parse("2026-11-27T16:00:00.000Z");

describe("fareData — tarife ayrıştırıcıları ve doğrulama", () => {
  test("parseTurkishPrice: TL, binlik nokta ve virgül biçimleri", () => {
    assert.equal(parseTurkishPrice("46,20 ₺"), 46.2);
    assert.equal(parseTurkishPrice("3.628 ₺"), 3628);
    assert.equal(parseTurkishPrice("65.21"), 65.21);
    assert.equal(parseTurkishPrice("151,23"), 151.23);
    assert.equal(parseTurkishPrice("abc"), null);
    assert.equal(parseTurkishPrice(null), null);
  });

  test("parseMetroTicketPriceResponse: canlı Metro API JSON şemasını ayrıştırır, bozukta null döner", () => {
    const parsed = parseMetroTicketPriceResponse({
      Success: true,
      Data: [
        { Type: "Anonim İstanbul Kart", TicketPrices: [{ Name: "Tam", Price: "46,20 ₺" }, { Name: "Öğrenci Kartı", Price: "22,55 ₺" }, { Name: "Sosyal", Price: "33,08 ₺" }] },
        { Type: "Mavi İstanbul Kart", TicketPrices: [{ Name: "Tam/180 Geçiş", Price: "3.628 ₺" }, { Name: "Öğrenci/200 Geçiş", Price: "653 ₺" }, { Name: "Sosyal/200 Geçiş", Price: "2.256 ₺" }] },
        { Type: "Elektronik İstanbul Kart", TicketPrices: [{ Name: "Bir Geçişlik Kart", Price: "65 ₺" }, { Name: "On Geçişlik Kart", Price: "530 ₺" }] },
      ],
    });
    assert.ok(parsed);
    assert.equal(parsed.standart.tam, 46.2);
    assert.equal(parsed.standart.ogrenci, 22.55);
    assert.equal(parsed.aylik.tam.ucret, 3628);
    assert.equal(parsed.aylik.tam.gecis, 180);
    assert.equal(parsed.elektronikBilet.on, 530);

    assert.equal(parseMetroTicketPriceResponse({ Success: false }), null);
    assert.equal(parseMetroTicketPriceResponse(null), null);
  });

  test("parseSehirHatlariTarifeHtml: merkez hat, rowspan Eminönü-Kadıköy, aktarma ve Adalar satırlarını çıkarır", () => {
    const html = `
      <table>
        <tr><td>Merkez Hatlar</td><td>İstanbul Kart</td></tr>
        <tr><td>Tam (TL)</td><td>Öğrenci 30 Yaş (TL)</td><td>Öğrenci (TL)</td><td>İndirimli (TL)</td></tr>
        <tr><td>KARAK&Ouml;Y - KADIK&Ouml;Y</td><td>65.21</td><td>58.68</td><td>31.76</td><td>46.79</td></tr>
        <tr><td>EMİN&Ouml;N&Uuml; - KADIK&Ouml;Y</td></tr>
        <tr><td>Aktarma</td><td>Tam (TL)</td><td>Öğrenci 30 Yaş (TL)</td><td>Öğrenci (TL)</td><td>İndirimli (TL)</td></tr>
        <tr><td>1. AKTARMA</td><td>41.43</td><td>37.28</td><td>12.03</td><td>22.85</td></tr>
        <tr><td>Adalar Hattı</td><td>Tam (TL)</td><td>Öğrenci 30 Yaş (TL)</td><td>Öğrenci (TL)</td><td>İndirimli (TL)</td></tr>
        <tr><td>BOSTANCI - ADALAR</td><td>151,23 / 90,70</td><td>136.10</td><td>75.64</td><td>105.85</td></tr>
      </table>`;
    const parsed = parseSehirHatlariTarifeHtml(html);
    assert.ok(parsed);
    assert.ok(parsed.hatlar.some((h) => h.anahtar === "karakoy-kadikoy" && h.tam === 65.21));
    assert.ok(parsed.hatlar.some((h) => h.anahtar === "eminonu-kadikoy" && h.tam === 65.21));
    assert.ok(parsed.hatlar.some((h) => h.adalar && h.tam === 151.23 && h.adakartTam === 90.7));
    assert.equal(parsed.aktarma[0].tam, 41.43);

    assert.equal(parseSehirHatlariTarifeHtml("<html>no table</html>"), null);
  });

  test("validateTarife: eksik, bozuk ve eski tarife durumlarını yakalar", () => {
    const missing = validateTarife(null, { now: NOW });
    assert.equal(missing.ok, false);
    assert.equal(missing.status, "missing");
    assert.ok(missing.tarife, "fallback tarife sağlanır");

    const corrupt = validateTarife({ standart: { tam: -5 } }, { now: NOW });
    assert.equal(corrupt.ok, false);
    assert.equal(corrupt.status, "corrupt");

    const oldTarife = structuredClone(DEFAULT_TARIFE);
    oldTarife.meta.guncellemeTarihi = "2024-01-01T00:00:00.000Z";
    const stale = validateTarife(oldTarife, { now: NOW, maxAgeDays: 365 });
    assert.equal(stale.ok, true);
    assert.equal(stale.status, "stale");
    assert.ok(stale.warnings.includes("stale_tariff"));
  });

  test("public/data/tarife.json doğrulanmış şema ve Eminönü-Kadıköy eşleşmesi içerir", () => {
    const raw = JSON.parse(fs.readFileSync(path.join(root, "public", "data", "tarife.json"), "utf8"));
    const check = validateTarife(raw, { now: NOW, allowFallback: false });
    assert.equal(check.ok, true);
    assert.equal(raw.meta.yururlukTarihi, "2026-07-20");
    assert.equal(raw.standart.tam, 46.2);
    assert.equal(raw.marmaray.dogrulandi, false);
    assert.ok(raw.vapur.hatlar.some((h) => h.anahtar === "eminonu-kadikoy"));
  });
});

describe("fareEngine — ücret, aktarma, abonman, Metrobüs ve Marmaray iadesi", () => {
  test("boş veya sadece yürüme rotası → 0 TL", () => {
    const r = hesaplaRotaUcreti({ bacaklar: [{ tur: "yuru", m: 400 }] }, { now: NOW });
    assert.equal(r.tamTL, 0);
    assert.equal(r.ogrenciTL, 0);
    assert.equal(r.abonman.toplamGecis, 0);
  });

  test("standart tek biniş + 1., 2., 3. aktarma ve tüm kart tipleri (2026-07-20)", () => {
    const route = {
      kalkis: 600,
      bacaklar: [
        { tur: "otobus", hat: "14BK", kalkis: 600, varis: 620, durakSayisi: 5 },
        { tur: "metro", hat: "M4", kalkis: 625, varis: 645, durakSayisi: 6 },
        { tur: "tram", hat: "T1", kalkis: 650, varis: 665, durakSayisi: 4 },
        { tur: "fun", hat: "F1", kalkis: 670, varis: 673, durakSayisi: 1 },
      ],
    };
    const r = hesaplaRotaUcreti(route, { now: NOW });
    assert.equal(r.tamTL, 124.2); // 46.20 + 34.40 + 26.42 + 17.18
    assert.equal(r.ogrenciTL, 53.64); // 22.55 + 11.21 + 10.62 + 9.26
    assert.equal(r.toplamlar.ogrenci30, 111.78); // 41.58 + 30.96 + 23.78 + 15.46
    assert.equal(r.toplamlar.sosyal, 81.95); // 33.08 + 21.16 + 16.50 + 11.21
    assert.equal(r.aktarmaSayisi, 3);
    assert.equal(r.abonman.toplamGecis, 4);
    assert.equal(r.abonman.tahminiBirimMaliyetTL.tam, 80.62); // (3628/180)*4
    assert.equal(r.abonman.tahminiBirimMaliyetTL.ogrenci, 13.06); // (653/200)*4
    assert.equal(r.abonman.tahminiBirimMaliyetTL.ogrenci30, null);
    assert.equal(r.tarifeMeta.dogrulandi, true);
  });

  test("120 dk aktarma süresi aşılırsa yeni tam biniş başlar; anonim kartta aktarma indirimi yok", () => {
    const expired = hesaplaRotaUcreti(
      {
        kalkis: 600,
        bacaklar: [
          { tur: "metro", hat: "M2", kalkis: 600, varis: 630, durakSayisi: 5 },
          { tur: "otobus", hat: "500T", kalkis: 730, varis: 760, durakSayisi: 8 }, // +130 dk
        ],
      },
      { now: NOW }
    );
    assert.equal(expired.aktarmaSuresiAsildi, true);
    assert.equal(expired.aktarmaSayisi, 0);
    assert.equal(expired.tamTL, 92.4); // 46.20 + 46.20

    const anon = hesaplaRotaUcreti(
      {
        kalkis: 600,
        bacaklar: [
          { tur: "metro", hat: "M2", kalkis: 600, varis: 615 },
          { tur: "otobus", hat: "40", kalkis: 620, varis: 635 },
        ],
      },
      { kisisellestirilmis: false, now: NOW }
    );
    assert.equal(anon.aktarmaSayisi, 0);
    assert.equal(anon.tamTL, 92.4);
  });

  test("Metrobüs: 9 kademe, çıkış iadesi, 01:00-06:00 gece düz tarife ve aktarma yön kuralı", () => {
    const mb2 = hesaplaMetrobusUcreti(2, { saatDk: 600 });
    assert.equal(mb2.ucretler.tam, 39.57);
    assert.equal(mb2.abonmanGecis, 1);
    assert.equal(mb2.iade.girisBlokeTL, 68.59);
    assert.equal(mb2.iade.iadeTL, 29.02);
    assert.equal(mb2.iade.iadeGerekli, true);
    assert.equal(mb2.iade.iadeSuresiDk, 120);

    const mbNight = hesaplaMetrobusUcreti(2, { saatDk: 120 }); // 02:00
    assert.equal(mbNight.ucretler.tam, 68.59);
    assert.equal(mbNight.iade.iadeTL, 0);
    assert.equal(mbNight.iade.durum, "no_refund_night_flat");

    // Metro -> Metrobüs: Metrobüs'e girişte aktarma indirimi YOK; Metrobüs -> Metro: çıkışta indirim VAR
    const intoMb = hesaplaRotaUcreti(
      {
        kalkis: 600,
        bacaklar: [
          { tur: "metro", hat: "M2", kalkis: 600, varis: 615, durakSayisi: 4 },
          { tur: "mb", hat: "34G", kalkis: 620, varis: 635, durakSayisi: 6 },
        ],
      },
      { now: NOW }
    );
    assert.equal(intoMb.tamTL, 99.01); // 46.20 + 52.81 (indirimsiz)
    assert.equal(intoMb.abonman.toplamGecis, 3); // 1 + 2

    const fromMb = hesaplaRotaUcreti(
      {
        kalkis: 600,
        bacaklar: [
          { tur: "mb", hat: "34G", kalkis: 600, varis: 615, durakSayisi: 3 },
          { tur: "metro", hat: "M4", kalkis: 620, varis: 635, durakSayisi: 4 },
        ],
      },
      { now: NOW }
    );
    assert.equal(fromMb.tamTL, 80.6); // 46.20 + 34.40 (1. aktarma indirimli)
    assert.equal(fromMb.aktarmaSayisi, 1);
  });

  test("Şehir Hatları vapur: hat eşleşmesi, aktarma, Adalar hariç tutma ve gece 2x", () => {
    const uskudar = hesaplaVapurUcreti({ tur: "vapur", hat: "Üsküdar - Eminönü" }, { saatDk: 600 });
    assert.equal(uskudar.ucretler.tam, 58.52);
    assert.equal(uskudar.abonmanGecis, 1);

    const transferToFerry = hesaplaVapurUcreti(
      { tur: "vapur", hat: "Kadıköy - Karaköy" },
      { aktarmaSira: 1, kisisellestirilmis: true, saatDk: 600 }
    );
    assert.equal(transferToFerry.aktarmaIndirimiUygulandi, true);
    assert.equal(transferToFerry.ucretler.tam, 41.43);

    const adalarTransfer = hesaplaVapurUcreti(
      { tur: "vapur", hat: "Bostancı - Adalar" },
      { aktarmaSira: 1, kisisellestirilmis: true, saatDk: 600 }
    );
    assert.equal(adalarTransfer.aktarmaIndirimiUygulandi, false);
    assert.equal(adalarTransfer.ucretler.tam, 151.23);
    assert.equal(adalarTransfer.abonmanGecis, 4);

    const nightFerry = hesaplaVapurUcreti(
      { tur: "vapur", hat: "Üsküdar - Eminönü" },
      { aktarmaSira: 1, kisisellestirilmis: true, saatDk: 120 } // 02:00
    );
    assert.equal(nightFerry.aktarmaIndirimiUygulandi, false);
    assert.equal(nightFerry.ucretler.tam, 117.04); // 58.52 * 2
  });

  test("Marmaray iadesi (varsayılan doğrulanmamış TCDD): TL uydurmaz, unverified_tariff işaretler", () => {
    const shortMr = hesaplaMarmarayIade(5);
    assert.equal(shortMr.dogrulandi, false);
    assert.equal(shortMr.durum, "unverified_tariff");
    assert.equal(shortMr.kademe, "1-7");
    assert.equal(shortMr.iade.iadeGerekli, true);
    assert.equal(shortMr.iade.iadeTL, null);
    assert.equal(shortMr.iade.girisBlokeTL, null);

    const fullMr = hesaplaMarmarayIade(40);
    assert.equal(fullMr.kademe, "36-43");
    assert.equal(fullMr.iade.iadeGerekli, false);

    // Rota düzeyinde sıralama uyumu için tamTL > 0 kalır ama dogrulandi=false ve uyarı açık
    const routeRes = Plan.ucretHesapla({
      kalkis: 720,
      bacaklar: [{ tur: "marmaray", hat: "Marmaray", kalkis: 720, varis: 740, durakSayisi: 6 }],
    });
    assert.equal(routeRes.marmarayIade.var, true);
    assert.equal(routeRes.marmarayIade.dogrulandi, false);
    assert.equal(routeRes.marmarayIade.durum, "unverified_tariff");
    assert.equal(routeRes.marmarayIade.iadeTL, null);
    assert.equal(routeRes.abonman.toplamGecis, null);
    assert.equal(routeRes.tarifeMeta.dogrulandi, false);
    assert.ok(routeRes.tarifeMeta.uyarilar.includes("marmaray_tarife_dogrulanamadi"));
    assert.ok(routeRes.tamTL >= 46.2, "cheapest sıralaması için taban korunmalı");
    assert.ok(Number.isFinite(Plan.puanla({ varis: 740, bacaklar: [{ tur: "marmaray", durakSayisi: 6 }] }, "cheapest")));
  });

  test("Marmaray iadesi (doğrulanmış kademe verisi sağlandığında): blokaj, net ücret, iade ve abonman hesaplanır", () => {
    const verifiedTarife = structuredClone(DEFAULT_TARIFE);
    verifiedTarife.marmaray = {
      ...verifiedTarife.marmaray,
      dogrulandi: true,
      kaynakDurumu: "verified",
      iadeSuresiDk: 240,
      kademeler: [
        { minDurak: 1, maxDurak: 7, etiket: "1-7", tam: 40, ogrenci: 20, ogrenci30: 36, sosyal: 28, abonmanGecis: 1 },
        { minDurak: 8, maxDurak: 21, etiket: "8-21", tam: 55, ogrenci: 27, ogrenci30: 49.5, sosyal: 38, abonmanGecis: 2 },
        { minDurak: 22, maxDurak: 43, etiket: "22-43", tam: 80, ogrenci: 37, ogrenci30: 72, sosyal: 55, abonmanGecis: 4 },
      ],
    };

    const res = hesaplaRotaUcreti(
      {
        kalkis: 720,
        bacaklar: [{ tur: "marmaray", hat: "Marmaray", kalkis: 720, varis: 735, durakSayisi: 5 }],
      },
      { tarife: verifiedTarife, now: NOW }
    );

    assert.equal(res.tamTL, 40);
    assert.equal(res.ogrenciTL, 20);
    assert.equal(res.marmarayIade.dogrulandi, true);
    assert.equal(res.marmarayIade.durum, "verified");
    assert.equal(res.marmarayIade.girisBlokeTL, 80);
    assert.equal(res.marmarayIade.netUcretTL, 40);
    assert.equal(res.marmarayIade.iadeTL, 40);
    assert.equal(res.marmarayIade.iadeSuresiDk, 240);
    assert.equal(res.abonman.toplamGecis, 1);
    assert.equal(res.tarifeMeta.dogrulandi, true);

    // Tam parkurda iade 0 ve durum no_refund_max_tier
    const full = FareEngine.hesaplaMarmarayIade(40, { tarife: verifiedTarife });
    assert.equal(full.iade.iadeTL, 0);
    assert.equal(full.iade.iadeGerekli, false);
    assert.equal(full.durum, "no_refund_max_tier");
  });
});
